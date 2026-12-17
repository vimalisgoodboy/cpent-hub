import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import type {
  KnowledgeChunkRecord,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryLink,
  MemoryProvenanceType,
  MemoryVerificationLabel,
} from '../../src/types/memory.ts';
import { buildResourceRecord } from '../eccouncil/extractor.ts';
import { parseUploadedResource } from '../eccouncil/parser.ts';
import { buildChunksForResource } from '../eccouncil/rag.ts';
import { getEcCouncilData, saveIngestedResource } from '../eccouncil/store.ts';
import { analyzeKnowledgeText } from '../memory/analyzer.ts';
import {
  MEMORY_CATEGORY_FOLDERS,
  computeSha256,
  createMemoryRecordOnDisk,
  deleteMemoryRecordOnDisk,
  listMemoryRecords,
  normalizeCategoryFolder,
  resolveUploadedBinaryPath,
  restoreMemoryVersionOnDisk,
  saveUploadedBinaryOnDisk,
  updateMemoryLinksOnDisk,
  updateMemoryRecordOnDisk,
} from '../memory/fileStore.ts';
import {
  extractBearerIdToken,
  fetchUserFirestoreKnowledge,
} from '../memory/firestoreRest.ts';
import { discoverMemoryLinksAndConflicts } from '../memory/linker.ts';
import {
  buildChunkSearchMetadata,
  extractSemanticTerms,
  hybridSearchKnowledge,
} from '../memory/vectorSearch.ts';
import { getWorkspaceData } from '../store.ts';

export const memoryRouter = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 10,
  },
});

function inferCategoryForUpload(
  filename: string,
  extractedCategories: string[],
  requested?: string,
): MemoryCategoryFolder {
  if (requested) {
    return normalizeCategoryFolder(requested);
  }
  const lowerName = filename.toLowerCase();
  if (/\.(py|sh|ps1|js|ts|rb|pl)$/.test(lowerName)) {
    return 'scripts';
  }
  const joined = extractedCategories.join(' ').toLowerCase();
  if (joined.includes('methodology') || joined.includes('enumeration') || joined.includes('exploitation')) {
    return 'methodologies';
  }
  return 'official-information';
}

function buildMemoryChunksFromText(params: {
  recordId: string;
  title: string;
  text: string;
  pages?: Array<{ pageNumber: number; sectionHeading: string; text: string }>;
}): KnowledgeChunkRecord[] {
  if (params.pages && params.pages.length > 0) {
    const out: KnowledgeChunkRecord[] = [];
    let chunkIndex = 0;
    for (const page of params.pages) {
      const clean = page.text.trim();
      if (!clean) continue;
      // Split large pages into <= 3500-char chunks while keeping pageNumber
      for (let i = 0; i < clean.length; i += 3500) {
        const slice = clean.slice(i, i + 3500);
        const { tokens, semanticTerms } = buildChunkSearchMetadata(
          `${params.title} ${page.sectionHeading} ${slice}`,
        );
        out.push({
          id: `chk-${params.recordId}-${chunkIndex}`,
          recordId: params.recordId,
          chunkIndex,
          pageNumber: page.pageNumber,
          sectionHeading: page.sectionHeading.slice(0, 200),
          sourceFilename: params.title.slice(0, 240),
          text: slice,
          tokens,
          semanticTerms,
          createdAt: undefined as unknown as string,
        } as KnowledgeChunkRecord);
        chunkIndex += 1;
      }
    }
    return out;
  }

  const clean = params.text.trim();
  if (!clean) {
    return [];
  }
  const out: KnowledgeChunkRecord[] = [];
  let chunkIndex = 0;
  for (let i = 0; i < clean.length; i += 3500) {
    const slice = clean.slice(i, i + 3500);
    const { tokens, semanticTerms } = buildChunkSearchMetadata(`${params.title} ${slice}`);
    out.push({
      id: `chk-${params.recordId}-${chunkIndex}`,
      recordId: params.recordId,
      chunkIndex,
      pageNumber: 1,
      sectionHeading: params.title.slice(0, 200),
      sourceFilename: params.title.slice(0, 240),
      text: slice,
      tokens,
      semanticTerms,
    });
    chunkIndex += 1;
  }
  return out.slice(0, 80);
}

function mergeRecords(
  cloudMemories: KnowledgeMemoryRecord[],
  localMemories: KnowledgeMemoryRecord[],
): KnowledgeMemoryRecord[] {
  const byId = new Map<string, KnowledgeMemoryRecord>();
  for (const m of localMemories) {
    byId.set(m.id, m);
  }
  for (const m of cloudMemories) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

memoryRouter.get('/', async (req, res) => {
  const idToken = extractBearerIdToken(req.headers.authorization);
  const [localMemories, ecData, workspace, cloudData] = await Promise.all([
    listMemoryRecords(),
    getEcCouncilData(),
    getWorkspaceData(),
    idToken ? fetchUserFirestoreKnowledge(idToken) : Promise.resolve({ memories: [], chunks: [] }),
  ]);

  const memories = mergeRecords(cloudData.memories, localMemories);

  const folderSummaries = MEMORY_CATEGORY_FOLDERS.map((folder) => ({
    folder: folder.id,
    label: folder.label,
    count: memories.filter((m) => m.category === folder.id).length,
  }));

  res.json({
    memories,
    folderSummaries,
    relatedDocuments: ecData.resources.map((r) => ({
      id: r.id,
      filename: r.filename,
      fileType: r.fileType,
    })),
    relatedProjects: workspace.projects.map((p) => ({
      id: p.id,
      name: p.name,
      domain: p.domain,
    })),
  });
});

memoryRouter.get('/search', async (req, res) => {
  const q = typeof req.query?.q === 'string' ? req.query.q : '';
  const category =
    typeof req.query?.category === 'string'
      ? (req.query.category as MemoryCategoryFolder | 'all')
      : 'all';
  const provenance =
    typeof req.query?.provenance === 'string'
      ? (req.query.provenance as MemoryProvenanceType | 'all')
      : 'all';
  const verification =
    typeof req.query?.verification === 'string'
      ? (req.query.verification as 'all' | 'unverified' | 'confirmed')
      : 'all';

  const idToken = extractBearerIdToken(req.headers.authorization);
  const [localMemories, ecData, cloudData] = await Promise.all([
    listMemoryRecords(),
    getEcCouncilData(),
    idToken ? fetchUserFirestoreKnowledge(idToken) : Promise.resolve({ memories: [], chunks: [] }),
  ]);

  const memories = mergeRecords(cloudData.memories, localMemories);
  const hits = hybridSearchKnowledge({
    query: q,
    memories,
    memoryChunks: cloudData.chunks,
    ecData,
    categoryFilter: category,
    provenanceFilter: provenance,
    verificationFilter: verification,
    limit: 40,
  });

  // Preserve backward compatibility (`results` includes full record fields + hybrid score & page citations)
  const results = hits.map((h) => ({
    ...(h.record || {}),
    recordId: h.recordId,
    title: h.title,
    sourceType: h.sourceType,
    category: h.category,
    verificationLabel: h.verificationLabel,
    filename: h.filename,
    pageNumber: h.pageNumber,
    sectionHeading: h.sectionHeading,
    excerpt: h.excerpt,
    sourceFilePath: h.sourceFilePath,
    originalFilePath: h.record?.originalFilePath || h.sourceFilePath,
    score: h.score,
    fullTextScore: h.fullTextScore,
    vectorScore: h.vectorScore,
  }));

  res.json({ results, hits });
});

memoryRouter.get('/export', async (req, res) => {
  const idToken = extractBearerIdToken(req.headers.authorization);
  const [localMemories, cloudData] = await Promise.all([
    listMemoryRecords(),
    idToken ? fetchUserFirestoreKnowledge(idToken) : Promise.resolve({ memories: [], chunks: [] }),
  ]);
  const memories = mergeRecords(cloudData.memories, localMemories);
  res.json({
    exportedAt: new Date().toISOString(),
    totalRecords: memories.length,
    records: memories,
  });
});

memoryRouter.get('/files/:id/download', async (req, res) => {
  const memories = await listMemoryRecords();
  const record = memories.find((m) => m.id === req.params.id);
  if (!record || !record.storagePath) {
    res.status(404).json({ error: 'Stored original file not found on server disk.' });
    return;
  }
  const absPath = await resolveUploadedBinaryPath(record.storagePath);
  if (!absPath) {
    res.status(404).json({ error: 'Stored original file path is unavailable.' });
    return;
  }
  res.download(absPath, record.originalFilename || `${record.slug}.bin`);
});

memoryRouter.post('/upload-file', upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Select at least one file to upload.' });
    return;
  }

  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 500)
      : '';
  const requestedCategory =
    typeof req.body?.category === 'string' && req.body.category.trim()
      ? req.body.category.trim()
      : undefined;
  const requestedProvenance =
    typeof req.body?.provenance === 'string' && req.body.provenance.trim()
      ? (req.body.provenance.trim() as MemoryProvenanceType)
      : undefined;
  const sourceInfo =
    typeof req.body?.sourceInfo === 'string'
      ? req.body.sourceInfo.trim().slice(0, 300)
      : 'Uploaded original file';
  const relatedProjectId =
    typeof req.body?.relatedProjectId === 'string' && req.body.relatedProjectId.trim()
      ? req.body.relatedProjectId.trim()
      : undefined;
  const userTags =
    typeof req.body?.tags === 'string'
      ? req.body.tags
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
          .slice(0, 12)
      : [];

  const [existingMemories, ecData, workspace] = await Promise.all([
    listMemoryRecords(),
    getEcCouncilData(),
    getWorkspaceData(),
  ]);

  const results = [];

  for (const file of files) {
    const recordId = `mem-${crypto.randomUUID().slice(0, 8)}`;
    const contentHash = computeSha256(file.buffer);
    const duplicate = existingMemories.find((m) => m.contentHash === contentHash);

    const parsed = await parseUploadedResource({
      filename: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });

    const storagePath = await saveUploadedBinaryOnDisk({
      recordId,
      originalFilename: file.originalname,
      buffer: file.buffer,
    });

    const extractedText = parsed.success
      ? parsed.rawText
      : `File "${file.originalname}" preserved intact (${file.size} bytes). Automatic text extraction reported: ${parsed.error || 'binary/unreadable content'}`;

    const ecBundle = buildResourceRecord({
      resourceId: `res-${recordId.slice(4)}`,
      parsed,
      sizeBytes: file.size,
      mimeType: file.mimetype,
      description: description || undefined,
    });
    const ecChunks = buildChunksForResource(ecBundle.resource);
    await saveIngestedResource({
      ...ecBundle,
      chunks: ecChunks,
    });

    const category = inferCategoryForUpload(
      file.originalname,
      ecBundle.resource.categories,
      requestedCategory,
    );

    const analysis = await analyzeKnowledgeText({
      title: file.originalname,
      text: extractedText,
      category,
      sourceInfo: sourceInfo || file.originalname,
      requestedProvenance: requestedProvenance || 'ec_council_material',
      runAiAnalysis: true,
      model: workspace.settings.selectedModel,
    });

    const verificationLabel: MemoryVerificationLabel =
      requestedProvenance === 'official_exam_info' ||
      requestedProvenance === 'ec_council_material'
        ? '[ORIGINAL UPLOADED FILE]'
        : analysis.suggestedVerificationLabel;

    const semanticKeywords = extractSemanticTerms(
      `${file.originalname} ${extractedText.slice(0, 8000)} ${userTags.join(' ')}`,
    );

    const now = new Date().toISOString();
    const draftRecord: Omit<
      KnowledgeMemoryRecord,
      'slug' | 'originalFilePath' | 'analysisFilePath' | 'metadataFilePath' | 'versions'
    > = {
      id: recordId,
      recordType: 'uploaded_file',
      title: file.originalname,
      description:
        description ||
        `Original uploaded ${parsed.fileType.toUpperCase()} (${Math.max(1, parsed.pages.length)} page(s), ${file.size} bytes)`,
      category,
      provenance: analysis.suggestedProvenance,
      verificationLabel,
      tags: Array.from(
        new Set([...userTags, ...analysis.toolsIdentified.slice(0, 5), parsed.fileType]),
      ).slice(0, 15),
      sourceInfo: sourceInfo || `Uploaded file: ${file.originalname}`,
      relatedProjectId,
      relatedDocumentIds: [ecBundle.resource.id],
      originalText: extractedText.slice(0, 290000),
      originalFilename: file.originalname,
      originalMimeType: file.mimetype || 'application/octet-stream',
      originalSizeBytes: file.size,
      pageCount: Math.max(1, parsed.pages.length),
      contentHash,
      storageBackend: 'server_disk',
      storagePath,
      storageDownloadUrl: `/api/memory/files/${recordId}/download`,
      semanticKeywords,
      duplicateWarning: duplicate
        ? `Identical file content (SHA-256) already exists under "${duplicate.title}". Both records are preserved.`
        : undefined,
      analysis,
      analysisStatus: 'analyzed',
      links: [],
      conflicts: [],
      createdAt: now,
      updatedAt: now,
    };

    const saved = await createMemoryRecordOnDisk(draftRecord);
    const { links, conflicts } = discoverMemoryLinksAndConflicts({
      target: saved,
      existingMemories,
      ecData,
    });
    const finalRecord =
      links.length > 0 || conflicts.length > 0
        ? (await updateMemoryLinksOnDisk(saved.id, links, conflicts)) || saved
        : saved;

    existingMemories.unshift(finalRecord);

    const chunks = buildMemoryChunksFromText({
      recordId: finalRecord.id,
      title: file.originalname,
      text: extractedText,
      pages: parsed.pages,
    });

    results.push({
      memory: finalRecord,
      chunks,
      ecResource: ecBundle.resource,
      extractionSuccess: parsed.success,
      extractionError: parsed.error,
      duplicateWarning: finalRecord.duplicateWarning,
    });
  }

  res.status(201).json({ results });
});

memoryRouter.post('/', async (req, res) => {
  const body = req.body as {
    title?: unknown;
    originalText?: unknown;
    description?: unknown;
    category?: unknown;
    provenance?: unknown;
    recordType?: unknown;
    tags?: unknown;
    sourceInfo?: unknown;
    relatedProjectId?: unknown;
    relatedDocumentIds?: unknown;
    runAiAnalysis?: unknown;
  };

  if (typeof body?.title !== 'string' || !body.title.trim()) {
    res.status(400).json({ error: 'Entry title is required.' });
    return;
  }
  if (typeof body?.originalText !== 'string' || !body.originalText.trim()) {
    res.status(400).json({ error: 'Knowledge text content cannot be empty.' });
    return;
  }

  const title = body.title.trim().slice(0, 160);
  const originalText = body.originalText;
  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
  const category = normalizeCategoryFolder(
    typeof body.category === 'string' ? body.category : undefined,
  );
  const requestedProvenance =
    typeof body.provenance === 'string'
      ? (body.provenance as MemoryProvenanceType)
      : undefined;
  const recordType: KnowledgeMemoryRecord['recordType'] =
    body.recordType === 'manual_note' || body.recordType === 'lab_record'
      ? body.recordType
      : 'pasted_text';
  const sourceInfo =
    typeof body.sourceInfo === 'string' ? body.sourceInfo.trim().slice(0, 300) : '';
  const tags = Array.isArray(body.tags)
    ? body.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 40))
        .slice(0, 15)
    : [];
  const relatedProjectId =
    typeof body.relatedProjectId === 'string' && body.relatedProjectId.trim()
      ? body.relatedProjectId.trim()
      : undefined;
  const relatedDocumentIds = Array.isArray(body.relatedDocumentIds)
    ? body.relatedDocumentIds.filter((id): id is string => typeof id === 'string')
    : [];
  const runAiAnalysis = body.runAiAnalysis !== false;

  const [existingMemories, ecData, workspace] = await Promise.all([
    listMemoryRecords(),
    getEcCouncilData(),
    getWorkspaceData(),
  ]);

  const contentHash = computeSha256(originalText.trim());
  const duplicate = existingMemories.find((m) => m.contentHash === contentHash);

  const analysis = await analyzeKnowledgeText({
    title,
    text: originalText,
    category,
    sourceInfo,
    requestedProvenance,
    runAiAnalysis,
    model: workspace.settings.selectedModel,
  });

  const semanticKeywords = extractSemanticTerms(
    `${title} ${originalText.slice(0, 8000)} ${tags.join(' ')}`,
  );

  const now = new Date().toISOString();
  const id = `mem-${crypto.randomUUID().slice(0, 8)}`;
  const draftRecord: Omit<
    KnowledgeMemoryRecord,
    'slug' | 'originalFilePath' | 'analysisFilePath' | 'metadataFilePath' | 'versions'
  > = {
    id,
    recordType,
    title,
    description,
    category,
    provenance: analysis.suggestedProvenance,
    verificationLabel: analysis.suggestedVerificationLabel,
    tags: Array.from(
      new Set([...tags, ...analysis.toolsIdentified.slice(0, 4)]),
    ),
    sourceInfo,
    relatedProjectId,
    relatedDocumentIds,
    originalText,
    originalFilename: '',
    originalMimeType: 'text/markdown',
    originalSizeBytes: Buffer.byteLength(originalText, 'utf8'),
    pageCount: 1,
    contentHash,
    storageBackend: 'server_disk',
    storagePath: '',
    storageDownloadUrl: '',
    semanticKeywords,
    duplicateWarning: duplicate
      ? `Identical content already exists in "${duplicate.title}". Both original submissions are preserved.`
      : undefined,
    analysis,
    analysisStatus: runAiAnalysis ? 'analyzed' : 'saved_without_ai',
    links: [],
    conflicts: [],
    createdAt: now,
    updatedAt: now,
  };

  try {
    const saved = await createMemoryRecordOnDisk(draftRecord);
    const { links, conflicts } = discoverMemoryLinksAndConflicts({
      target: saved,
      existingMemories,
      ecData,
    });

    const finalRecord =
      links.length > 0 || conflicts.length > 0
        ? (await updateMemoryLinksOnDisk(saved.id, links, conflicts)) || saved
        : saved;

    for (const conflict of conflicts) {
      const peer = existingMemories.find((m) => m.id === conflict.conflictingMemoryId);
      if (peer) {
        const peerConflicts = [
          ...peer.conflicts,
          {
            conflictingMemoryId: finalRecord.id,
            conflictingTitle: finalRecord.title,
            conflictSummary: conflict.conflictSummary,
            detectedAt: now,
          },
        ];
        const peerLinks: MemoryLink[] = [
          ...peer.links,
          {
            targetType: 'memory',
            targetId: finalRecord.id,
            targetTitle: finalRecord.title,
            reason: 'Linked overlapping/conflicting entry',
            score: 0.7,
          },
        ];
        await updateMemoryLinksOnDisk(peer.id, peerLinks, peerConflicts);
      }
    }

    const chunks = buildMemoryChunksFromText({
      recordId: finalRecord.id,
      title: finalRecord.title,
      text: originalText,
    });

    res.status(201).json({ memory: finalRecord, chunks });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? `Failed to persist knowledge files: ${err.message}`
          : 'Failed to persist knowledge files.',
    });
  }
});

memoryRouter.patch('/:id', async (req, res) => {
  const body = req.body as {
    title?: unknown;
    description?: unknown;
    category?: unknown;
    originalText?: unknown;
    appendNote?: unknown;
    tags?: unknown;
    sourceInfo?: unknown;
    verificationLabel?: unknown;
    addLink?: unknown;
    reanalyze?: unknown;
  };

  const [ecData, workspace, existingMemories] = await Promise.all([
    getEcCouncilData(),
    getWorkspaceData(),
    listMemoryRecords(),
  ]);

  const updated = await updateMemoryRecordOnDisk(req.params.id, async (existing) => {
    const nextTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 160)
        : existing.title;
    const nextCategory =
      typeof body.category === 'string'
        ? normalizeCategoryFolder(body.category)
        : existing.category;
    const nextDescription =
      typeof body.description === 'string'
        ? body.description.trim().slice(0, 500)
        : existing.description;
    const nextSource =
      typeof body.sourceInfo === 'string'
        ? body.sourceInfo.trim().slice(0, 300)
        : existing.sourceInfo;
    const nextTags = Array.isArray(body.tags)
      ? body.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : existing.tags;

    let nextOriginal = existing.originalText;
    let changeNote = 'Updated metadata';
    if (typeof body.originalText === 'string' && body.originalText.trim()) {
      nextOriginal = body.originalText;
      changeNote = 'Edited original text (previous version archived)';
    } else if (typeof body.appendNote === 'string' && body.appendNote.trim()) {
      nextOriginal = `${existing.originalText}\n\n[Addendum ${new Date().toISOString()}]\n${body.appendNote.trim()}`;
      changeNote = 'Appended additional information';
    } else if (nextTitle !== existing.title || nextCategory !== existing.category) {
      changeNote = `Renamed or moved to ${nextCategory}/${nextTitle}`;
    }

    const validLabels = new Set<MemoryVerificationLabel>([
      '[ORIGINAL INPUT]',
      '[ORIGINAL UPLOADED FILE]',
      '[AI ANALYSIS]',
      '[OFFICIAL REFERENCE]',
      '[PERSONAL EXPERIENCE]',
      '[USER-CONFIRMED RESULT]',
      '[UNVERIFIED]',
    ]);
    const nextVerification =
      typeof body.verificationLabel === 'string' &&
      validLabels.has(body.verificationLabel as MemoryVerificationLabel)
        ? (body.verificationLabel as MemoryVerificationLabel)
        : existing.verificationLabel;

    let nextAnalysis = existing.analysis;
    if (body.reanalyze === true || nextOriginal !== existing.originalText) {
      nextAnalysis = await analyzeKnowledgeText({
        title: nextTitle,
        text: nextOriginal,
        category: nextCategory,
        sourceInfo: nextSource,
        requestedProvenance: existing.provenance,
        runAiAnalysis: true,
        model: workspace.settings.selectedModel,
      });
    }

    let nextLinks = [...existing.links];
    if (body.addLink && typeof body.addLink === 'object') {
      const candidate = body.addLink as Partial<MemoryLink>;
      if (candidate.targetId && candidate.targetTitle && candidate.targetType) {
        nextLinks.unshift({
          targetType: candidate.targetType,
          targetId: candidate.targetId,
          targetTitle: candidate.targetTitle,
          reason: candidate.reason || 'Manually linked by user',
          score: 1,
        });
      }
    }

    const draft: KnowledgeMemoryRecord = {
      ...existing,
      title: nextTitle,
      description: nextDescription,
      category: nextCategory,
      tags: nextTags,
      sourceInfo: nextSource,
      originalText: nextOriginal,
      semanticKeywords: extractSemanticTerms(
        `${nextTitle} ${nextOriginal.slice(0, 8000)} ${nextTags.join(' ')}`,
      ),
      verificationLabel: nextVerification,
      analysis: nextAnalysis,
      links: nextLinks,
    };

    const discovered = discoverMemoryLinksAndConflicts({
      target: draft,
      existingMemories,
      ecData,
    });

    const mergedLinksMap = new Map<string, MemoryLink>();
    for (const l of [...nextLinks, ...discovered.links]) {
      mergedLinksMap.set(`${l.targetType}:${l.targetId}`, l);
    }

    return {
      next: {
        ...draft,
        links: Array.from(mergedLinksMap.values()),
        conflicts: discovered.conflicts,
      },
      changeNote,
      recomputeSlug: nextTitle !== existing.title || nextCategory !== existing.category,
    };
  });

  if (!updated) {
    res.status(404).json({ error: 'Memory entry not found.' });
    return;
  }

  res.json({ memory: updated });
});

memoryRouter.post('/:id/restore', async (req, res) => {
  const versionNumber = Number((req.body as { versionNumber?: unknown })?.versionNumber);
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    res.status(400).json({ error: 'Valid versionNumber is required.' });
    return;
  }

  const restored = await restoreMemoryVersionOnDisk(req.params.id, versionNumber);
  if (!restored) {
    res.status(404).json({ error: 'Memory entry or version snapshot not found.' });
    return;
  }

  res.json({ memory: restored });
});

memoryRouter.delete('/:id', async (req, res) => {
  const deleted = await deleteMemoryRecordOnDisk(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Memory entry not found.' });
    return;
  }
  res.json({ deleted: true });
});
