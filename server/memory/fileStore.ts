import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryVersionSnapshot,
} from '../../src/types/memory.ts';

export const MEMORY_CATEGORY_FOLDERS: Array<{
  id: MemoryCategoryFolder;
  label: string;
}> = [
  { id: 'official-information', label: 'Official Documentation' },
  { id: 'exam-instructions', label: 'Scope & Rules' },
  { id: 'methodologies', label: 'Methodologies' },
  { id: 'commands', label: 'Commands' },
  { id: 'scripts', label: 'Scripts' },
  { id: 'lab-experiences', label: 'Lab Experiences' },
  { id: 'personal-notes', label: 'Personal Notes' },
  { id: 'exam-tips', label: 'Operational Tips' },
  { id: 'important-observations', label: 'Important Observations' },
  { id: 'saved-solutions', label: 'Saved Solutions' },
];

const VALID_CATEGORIES = new Set<MemoryCategoryFolder>(
  MEMORY_CATEGORY_FOLDERS.map((c) => c.id),
);

export const KB_ROOT = path.resolve(process.cwd(), 'knowledge-base', 'ec-council');
const MEMORY_INDEX_DIR = path.resolve(KB_ROOT, 'memory-index');
const VERSIONS_DIR = path.resolve(MEMORY_INDEX_DIR, 'versions');
const UPLOADS_DIR = path.resolve(KB_ROOT, 'uploads');
const CENTRAL_INDEX_FILE = path.resolve(MEMORY_INDEX_DIR, 'index.json');

function assertInsideKbRoot(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (resolved !== KB_ROOT && !resolved.startsWith(KB_ROOT + path.sep)) {
    throw new Error('Access outside knowledge base root is forbidden.');
  }
  return resolved;
}

export function normalizeCategoryFolder(raw?: string): MemoryCategoryFolder {
  if (raw && VALID_CATEGORIES.has(raw as MemoryCategoryFolder)) {
    return raw as MemoryCategoryFolder;
  }
  return 'personal-notes';
}

export function toSafeSlug(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `entry-${Date.now()}`;
}

async function ensureDirectoryStructure(): Promise<void> {
  await fs.mkdir(KB_ROOT, { recursive: true });
  await Promise.all(
    MEMORY_CATEGORY_FOLDERS.map((folder) =>
      fs.mkdir(assertInsideKbRoot(path.resolve(KB_ROOT, folder.id)), {
        recursive: true,
      }),
    ),
  );
  await fs.mkdir(assertInsideKbRoot(MEMORY_INDEX_DIR), { recursive: true });
  await fs.mkdir(assertInsideKbRoot(VERSIONS_DIR), { recursive: true });
  await fs.mkdir(assertInsideKbRoot(UPLOADS_DIR), { recursive: true });
}

export function computeSha256(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export async function saveUploadedBinaryOnDisk(params: {
  recordId: string;
  originalFilename: string;
  buffer: Buffer;
}): Promise<string> {
  await ensureDirectoryStructure();
  const safeName =
    params.originalFilename
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'uploaded-file.bin';
  const absPath = assertInsideKbRoot(
    path.resolve(UPLOADS_DIR, `${params.recordId}-${safeName}`),
  );
  await fs.writeFile(absPath, params.buffer);
  return toRelativeKbPath(absPath);
}

export async function resolveUploadedBinaryPath(
  storagePath: string,
): Promise<string | null> {
  if (!storagePath) {
    return null;
  }
  try {
    const absPath = assertInsideKbRoot(path.resolve(process.cwd(), storagePath));
    if (!absPath.startsWith(UPLOADS_DIR + path.sep)) {
      return null;
    }
    await fs.access(absPath);
    return absPath;
  } catch {
    return null;
  }
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveUniqueSlug(
  category: MemoryCategoryFolder,
  baseTitle: string,
  ignoreRecordId?: string,
): Promise<string> {
  await ensureDirectoryStructure();
  const baseSlug = toSafeSlug(baseTitle);
  const folderPath = assertInsideKbRoot(path.resolve(KB_ROOT, category));

  let candidate = baseSlug;
  let counter = 2;
  while (counter < 1000) {
    const origPath = assertInsideKbRoot(
      path.resolve(folderPath, `${candidate}-original.md`),
    );
    const metaPath = assertInsideKbRoot(
      path.resolve(folderPath, `${candidate}-metadata.json`),
    );
    const existsOrig = await fileExists(origPath);
    const existsMeta = await fileExists(metaPath);

    if (!existsOrig && !existsMeta) {
      return candidate;
    }

    if (ignoreRecordId && existsMeta) {
      try {
        const existingMeta = JSON.parse(await fs.readFile(metaPath, 'utf8')) as {
          id?: string;
        };
        if (existingMeta.id === ignoreRecordId) {
          return candidate;
        }
      } catch {
        // Treat unreadable file as collision
      }
    }

    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }

  return `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`;
}

function renderOriginalMarkdown(record: KnowledgeMemoryRecord): string {
  return [
    `# ${record.title}`,
    '',
    `> Classification: [ORIGINAL INPUT]`,
    `> Verification Status: ${record.verificationLabel}`,
    `> Provenance: ${record.provenance}`,
    `> Category Folder: ${record.category}`,
    `> Source Attribution: ${record.sourceInfo || 'Direct user entry'}`,
    `> Created: ${record.createdAt}`,
    `> Last Updated: ${record.updatedAt}`,
    record.tags.length > 0 ? `> Tags: ${record.tags.join(', ')}` : '',
    '',
    '---',
    '',
    record.originalText,
    '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

function renderAnalysisMarkdown(record: KnowledgeMemoryRecord): string {
  const a = record.analysis;
  const listOrNone = (items: string[]) =>
    items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- None identified';

  return [
    `# Structured Knowledge Analysis: ${record.title}`,
    '',
    `- **Memory ID:** ${record.id}`,
    `- **Verification Label:** ${record.verificationLabel}`,
    `- **Provenance:** ${record.provenance}`,
    `- **Main Topic:** ${a.mainTopic}`,
    `- **Analysis Engine:** ${a.usedLiveNemotron ? 'NVIDIA Nemotron + Resource Indexer' : 'Deterministic Resource Indexer'}`,
    `- **Updated:** ${record.updatedAt}`,
    '',
    '## [AI ANALYSIS] Summary',
    a.aiSummary,
    '',
    '## Important Facts',
    listOrNone(a.importantFacts),
    '',
    '## Scope & Operational Rules',
    listOrNone(a.examInstructions),
    '',
    '## Methodologies & Procedures',
    listOrNone([...a.methodologiesIdentified, ...a.procedures]),
    '',
    '## Tools, Commands & Scripts',
    listOrNone([
      ...a.toolsIdentified.map((t) => `Tool: ${t}`),
      ...a.commandsIdentified.map((c) => `Command: \`${c}\``),
      ...a.scriptsIdentified.map((s) => `Script: ${s}`),
    ]),
    '',
    '## Parameters, Prerequisites & Dependencies',
    listOrNone([...a.importantParameters, ...a.prerequisites, ...a.dependencies]),
    '',
    '## Practical Tips, Warnings & Dates',
    listOrNone([
      ...a.practicalTips.map((t) => `Tip: ${t}`),
      ...a.warnings.map((w) => `Warning: ${w}`),
      ...a.importantDates.map((d) => `Date: ${d}`),
    ]),
    '',
    '## Linked Knowledge Records',
    record.links.length > 0
      ? record.links
          .map((l) => `- [${l.targetType}] ${l.targetTitle} (${l.reason})`)
          .join('\n')
      : '- No linked records yet',
    '',
    '## Conflict Notices',
    record.conflicts.length > 0
      ? record.conflicts
          .map((c) => `- Conflicts with "${c.conflictingTitle}": ${c.conflictSummary}`)
          .join('\n')
      : '- No conflicts detected',
    '',
  ].join('\n');
}

function toRelativeKbPath(absPath: string): string {
  return path.relative(process.cwd(), absPath).replace(/\\/g, '/');
}

async function readCentralIndex(): Promise<KnowledgeMemoryRecord[]> {
  await ensureDirectoryStructure();
  try {
    const raw = await fs.readFile(assertInsideKbRoot(CENTRAL_INDEX_FILE), 'utf8');
    const parsed = JSON.parse(raw) as { entries?: KnowledgeMemoryRecord[] };
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

async function writeCentralIndex(entries: KnowledgeMemoryRecord[]): Promise<void> {
  await ensureDirectoryStructure();
  const payload = {
    updatedAt: new Date().toISOString(),
    totalEntries: entries.length,
    entries,
  };
  await fs.writeFile(
    assertInsideKbRoot(CENTRAL_INDEX_FILE),
    JSON.stringify(payload, null, 2),
    'utf8',
  );
}

async function writeRecordFiles(record: KnowledgeMemoryRecord): Promise<KnowledgeMemoryRecord> {
  await ensureDirectoryStructure();
  const folderAbs = assertInsideKbRoot(path.resolve(KB_ROOT, record.category));
  const origAbs = assertInsideKbRoot(path.resolve(folderAbs, `${record.slug}-original.md`));
  const analysisAbs = assertInsideKbRoot(
    path.resolve(folderAbs, `${record.slug}-analysis.md`),
  );
  const metaAbs = assertInsideKbRoot(path.resolve(folderAbs, `${record.slug}-metadata.json`));

  const updatedRecord: KnowledgeMemoryRecord = {
    ...record,
    originalFilePath: toRelativeKbPath(origAbs),
    analysisFilePath: toRelativeKbPath(analysisAbs),
    metadataFilePath: toRelativeKbPath(metaAbs),
  };

  await fs.writeFile(origAbs, renderOriginalMarkdown(updatedRecord), 'utf8');
  await fs.writeFile(analysisAbs, renderAnalysisMarkdown(updatedRecord), 'utf8');
  await fs.writeFile(metaAbs, JSON.stringify(updatedRecord, null, 2), 'utf8');

  return updatedRecord;
}

export async function listMemoryRecords(): Promise<KnowledgeMemoryRecord[]> {
  return readCentralIndex();
}

export async function createMemoryRecordOnDisk(
  record: Omit<
    KnowledgeMemoryRecord,
    'slug' | 'originalFilePath' | 'analysisFilePath' | 'metadataFilePath' | 'versions'
  >,
): Promise<KnowledgeMemoryRecord> {
  const entries = await readCentralIndex();
  const slug = await resolveUniqueSlug(record.category, record.title);

  const initialRecord: KnowledgeMemoryRecord = {
    ...record,
    slug,
    versions: [],
    originalFilePath: '',
    analysisFilePath: '',
    metadataFilePath: '',
  };

  const written = await writeRecordFiles(initialRecord);
  entries.unshift(written);
  await writeCentralIndex(entries);
  return written;
}

async function archiveVersionSnapshot(
  existing: KnowledgeMemoryRecord,
  changeNote: string,
): Promise<MemoryVersionSnapshot> {
  const versionNumber = existing.versions.length + 1;
  const snapFilename = `${existing.id}-v${versionNumber}.json`;
  const snapAbs = assertInsideKbRoot(path.resolve(VERSIONS_DIR, snapFilename));

  const snapshot: MemoryVersionSnapshot = {
    versionNumber,
    savedAt: new Date().toISOString(),
    title: existing.title,
    category: existing.category,
    originalText: existing.originalText,
    aiSummary: existing.analysis.aiSummary,
    verificationLabel: existing.verificationLabel,
    changeNote,
    snapshotFilePath: toRelativeKbPath(snapAbs),
  };

  await fs.writeFile(snapAbs, JSON.stringify(existing, null, 2), 'utf8');
  return snapshot;
}

async function removeOldRecordFiles(record: KnowledgeMemoryRecord): Promise<void> {
  const paths = [
    record.originalFilePath,
    record.analysisFilePath,
    record.metadataFilePath,
  ];
  for (const rel of paths) {
    if (!rel) {
      continue;
    }
    try {
      const abs = assertInsideKbRoot(path.resolve(process.cwd(), rel));
      await fs.unlink(abs);
    } catch {
      // File may already be missing or moved
    }
  }
}

export async function updateMemoryRecordOnDisk(
  memoryId: string,
  updater: (
    existing: KnowledgeMemoryRecord,
  ) => Promise<{
    next: KnowledgeMemoryRecord;
    changeNote: string;
    recomputeSlug?: boolean;
  }>,
): Promise<KnowledgeMemoryRecord | null> {
  const entries = await readCentralIndex();
  const idx = entries.findIndex((e) => e.id === memoryId);
  if (idx === -1) {
    return null;
  }

  const existing = entries[idx];
  const snapshot = await archiveVersionSnapshot(existing, 'Edited memory record');
  const { next, changeNote, recomputeSlug } = await updater(existing);
  snapshot.changeNote = changeNote;

  let nextSlug = existing.slug;
  if (recomputeSlug || next.category !== existing.category || next.title !== existing.title) {
    nextSlug = await resolveUniqueSlug(next.category, next.title, existing.id);
    if (nextSlug !== existing.slug || next.category !== existing.category) {
      await removeOldRecordFiles(existing);
    }
  }

  const merged: KnowledgeMemoryRecord = {
    ...next,
    slug: nextSlug,
    versions: [...existing.versions, snapshot],
    updatedAt: new Date().toISOString(),
  };

  const written = await writeRecordFiles(merged);
  entries[idx] = written;
  await writeCentralIndex(entries);
  return written;
}

export async function restoreMemoryVersionOnDisk(
  memoryId: string,
  versionNumber: number,
): Promise<KnowledgeMemoryRecord | null> {
  const entries = await readCentralIndex();
  const idx = entries.findIndex((e) => e.id === memoryId);
  if (idx === -1) {
    return null;
  }

  const existing = entries[idx];
  const targetSnap = existing.versions.find((v) => v.versionNumber === versionNumber);
  if (!targetSnap) {
    return null;
  }

  const currentSnapshot = await archiveVersionSnapshot(
    existing,
    `Archived before restoring v${versionNumber}`,
  );

  let restoredFull: KnowledgeMemoryRecord | null = null;
  try {
    const snapAbs = assertInsideKbRoot(
      path.resolve(process.cwd(), targetSnap.snapshotFilePath),
    );
    restoredFull = JSON.parse(await fs.readFile(snapAbs, 'utf8')) as KnowledgeMemoryRecord;
  } catch {
    restoredFull = null;
  }

  const nextCategory = restoredFull?.category || targetSnap.category;
  const nextTitle = restoredFull?.title || targetSnap.title;
  const nextSlug = await resolveUniqueSlug(nextCategory, nextTitle, existing.id);
  if (nextSlug !== existing.slug || nextCategory !== existing.category) {
    await removeOldRecordFiles(existing);
  }

  const restored: KnowledgeMemoryRecord = {
    ...existing,
    title: nextTitle,
    category: nextCategory,
    slug: nextSlug,
    originalText: restoredFull?.originalText || targetSnap.originalText,
    verificationLabel: restoredFull?.verificationLabel || targetSnap.verificationLabel,
    analysis: restoredFull?.analysis || {
      ...existing.analysis,
      aiSummary: targetSnap.aiSummary,
    },
    versions: [...existing.versions, currentSnapshot],
    updatedAt: new Date().toISOString(),
  };

  const written = await writeRecordFiles(restored);
  entries[idx] = written;
  await writeCentralIndex(entries);
  return written;
}

export async function deleteMemoryRecordOnDisk(memoryId: string): Promise<boolean> {
  const entries = await readCentralIndex();
  const target = entries.find((e) => e.id === memoryId);
  if (!target) {
    return false;
  }
  await removeOldRecordFiles(target);
  if (target.storagePath) {
    const uploadedAbs = await resolveUploadedBinaryPath(target.storagePath);
    if (uploadedAbs) {
      await fs.rm(uploadedAbs, { force: true }).catch(() => {});
    }
  }
  const next = entries.filter((e) => e.id !== memoryId);
  await writeCentralIndex(next);
  return true;
}

export async function updateMemoryLinksOnDisk(
  memoryId: string,
  links: KnowledgeMemoryRecord['links'],
  conflicts?: KnowledgeMemoryRecord['conflicts'],
): Promise<KnowledgeMemoryRecord | null> {
  const entries = await readCentralIndex();
  const idx = entries.findIndex((e) => e.id === memoryId);
  if (idx === -1) {
    return null;
  }
  const updated: KnowledgeMemoryRecord = {
    ...entries[idx],
    links,
    conflicts: conflicts ?? entries[idx].conflicts,
  };
  const written = await writeRecordFiles(updated);
  entries[idx] = written;
  await writeCentralIndex(entries);
  return written;
}
