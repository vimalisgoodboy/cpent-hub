import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, firebaseProjectId, isFirebaseConfigured, storage } from '../firebase';
import type {
  KnowledgeChunkRecord,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryConflictNotice,
  MemoryLink,
  MemoryProvenanceType,
  MemoryStorageBackend,
  MemoryVerificationLabel,
  MemoryVersionSnapshot,
} from '../types/memory';
import type {
  ChatMessage,
  CitationReference,
  ResearchProject,
  ResearchThread,
} from '../types/workspace';
import { handleFirestoreError, OperationType } from './firestoreErrors';

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return clean || `id-${Date.now()}`;
}

function asIsoTimestamp(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function strArr(arr: string[] | undefined, maxLen: number, maxItemLen = 240): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim().slice(0, maxItemLen))
    .slice(0, maxLen);
}

function sanitizeLinks(links: MemoryLink[] | undefined): MemoryLink[] {
  if (!Array.isArray(links)) return [];
  return links
    .filter((l) => l && typeof l.targetId === 'string' && typeof l.targetTitle === 'string')
    .slice(0, 25)
    .map((l) => ({
      targetType: l.targetType || 'memory',
      targetId: String(l.targetId).slice(0, 128),
      targetTitle: String(l.targetTitle).slice(0, 200),
      reason: String(l.reason || '').slice(0, 240),
      score: typeof l.score === 'number' ? l.score : 0.5,
    }));
}

function sanitizeConflicts(
  conflicts: MemoryConflictNotice[] | undefined,
): MemoryConflictNotice[] {
  if (!Array.isArray(conflicts)) return [];
  return conflicts
    .filter((c) => c && typeof c.conflictingMemoryId === 'string')
    .slice(0, 20)
    .map((c) => ({
      conflictingMemoryId: String(c.conflictingMemoryId).slice(0, 128),
      conflictingTitle: String(c.conflictingTitle || '').slice(0, 200),
      conflictSummary: String(c.conflictSummary || '').slice(0, 500),
      detectedAt: String(c.detectedAt || new Date().toISOString()).slice(0, 64),
    }));
}

function mapFirestoreDocToMemory(
  id: string,
  data: Record<string, unknown>,
  versions: MemoryVersionSnapshot[] = [],
): KnowledgeMemoryRecord {
  const title = String(data.title || 'Untitled Knowledge');
  const category = (data.category as MemoryCategoryFolder) || 'personal-notes';
  const provenance = (data.provenance as MemoryProvenanceType) || 'personal_notes';
  const verificationLabel =
    (data.verificationLabel as MemoryVerificationLabel) || '[UNVERIFIED]';
  const storageBackend =
    (data.storageBackend as MemoryStorageBackend) || 'text_only';

  return {
    id,
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
    recordType:
      (data.recordType as KnowledgeMemoryRecord['recordType']) || 'pasted_text',
    title,
    slug:
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || id,
    description: String(data.description || ''),
    category,
    provenance,
    verificationLabel,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    sourceInfo: String(data.sourceInfo || ''),
    relatedProjectId:
      typeof data.relatedProjectId === 'string' && data.relatedProjectId
        ? data.relatedProjectId
        : undefined,
    relatedDocumentIds: Array.isArray(data.relatedDocumentIds)
      ? data.relatedDocumentIds.map(String)
      : [],
    originalText: String(data.originalText || ''),
    originalFilename:
      typeof data.originalFilename === 'string' && data.originalFilename
        ? data.originalFilename
        : undefined,
    originalMimeType:
      typeof data.originalMimeType === 'string' && data.originalMimeType
        ? data.originalMimeType
        : undefined,
    originalSizeBytes:
      typeof data.originalSizeBytes === 'number' ? data.originalSizeBytes : undefined,
    pageCount: typeof data.pageCount === 'number' ? data.pageCount : undefined,
    contentHash: typeof data.contentHash === 'string' ? data.contentHash : undefined,
    storageBackend,
    storagePath: typeof data.storagePath === 'string' ? data.storagePath : undefined,
    storageDownloadUrl:
      typeof data.storageDownloadUrl === 'string' && data.storageDownloadUrl
        ? data.storageDownloadUrl
        : undefined,
    semanticKeywords: Array.isArray(data.semanticKeywords)
      ? data.semanticKeywords.map(String)
      : [],
    analysis: {
      mainTopic: String(data.mainTopic || title),
      shortSummary: String(data.shortSummary || ''),
      aiSummary: String(data.aiSummary || ''),
      importantFacts: Array.isArray(data.importantFacts)
        ? data.importantFacts.map(String)
        : [],
      examInstructions: Array.isArray(data.examInstructions)
        ? data.examInstructions.map(String)
        : [],
      technicalConcepts: Array.isArray(data.technicalConcepts)
        ? data.technicalConcepts.map(String)
        : [],
      methodologiesIdentified: Array.isArray(data.methodologiesIdentified)
        ? data.methodologiesIdentified.map(String)
        : [],
      toolsIdentified: Array.isArray(data.toolsIdentified)
        ? data.toolsIdentified.map(String)
        : [],
      commandsIdentified: Array.isArray(data.commandsIdentified)
        ? data.commandsIdentified.map(String)
        : [],
      scriptsIdentified: Array.isArray(data.scriptsIdentified)
        ? data.scriptsIdentified.map(String)
        : [],
      importantParameters: Array.isArray(data.importantParameters)
        ? data.importantParameters.map(String)
        : [],
      prerequisites: Array.isArray(data.prerequisites)
        ? data.prerequisites.map(String)
        : [],
      procedures: Array.isArray(data.procedures)
        ? data.procedures.map(String)
        : [],
      practicalTips: Array.isArray(data.practicalTips)
        ? data.practicalTips.map(String)
        : [],
      warnings: Array.isArray(data.warnings) ? data.warnings.map(String) : [],
      importantDates: Array.isArray(data.importantDates)
        ? data.importantDates.map(String)
        : [],
      dependencies: Array.isArray(data.dependencies)
        ? data.dependencies.map(String)
        : [],
      suggestedProvenance: provenance,
      suggestedVerificationLabel: verificationLabel,
      usedLiveNemotron: true,
    },
    analysisStatus: 'analyzed',
    links: Array.isArray(data.links) ? (data.links as MemoryLink[]) : [],
    conflicts: Array.isArray(data.conflicts)
      ? (data.conflicts as MemoryConflictNotice[])
      : [],
    versions,
    originalFilePath: String(data.storagePath || `firestore://knowledgeRecords/${id}`),
    analysisFilePath: `firestore://knowledgeRecords/${id}`,
    metadataFilePath: `firestore://knowledgeRecords/${id}`,
    createdAt: asIsoTimestamp(data.createdAt),
    updatedAt: asIsoTimestamp(data.updatedAt),
  };
}

function buildKnowledgeFirestorePayload(
  uid: string,
  record: KnowledgeMemoryRecord,
) {
  return {
    ownerId: uid,
    title: record.title.slice(0, 200) || 'Untitled Knowledge',
    description: (record.description || '').slice(0, 600),
    recordType: record.recordType || 'pasted_text',
    category: (record.category || 'personal-notes').slice(0, 64),
    provenance: (record.provenance || 'personal_notes').slice(0, 64),
    verificationLabel: (record.verificationLabel || '[ORIGINAL INPUT]').slice(0, 64),
    sourceInfo: (record.sourceInfo || '').slice(0, 400),
    tags: strArr(record.tags, 20, 48),
    originalText: (record.originalText || '').slice(0, 300000),
    originalFilename: (record.originalFilename || '').slice(0, 255),
    originalMimeType: (record.originalMimeType || 'text/markdown').slice(0, 128),
    originalSizeBytes: Math.max(
      0,
      Math.min(104857600, Math.round(record.originalSizeBytes || 0)),
    ),
    pageCount: Math.max(0, Math.min(5000, Math.round(record.pageCount || 1))),
    contentHash: (record.contentHash || '').slice(0, 128),
    storageBackend: record.storageBackend || 'text_only',
    storagePath: (record.storagePath || '').slice(0, 512),
    storageDownloadUrl: (record.storageDownloadUrl || '').slice(0, 2000),
    mainTopic: (record.analysis?.mainTopic || record.title).slice(0, 200),
    shortSummary: (record.analysis?.shortSummary || '').slice(0, 1000),
    aiSummary: (record.analysis?.aiSummary || '').slice(0, 5000),
    importantFacts: strArr(record.analysis?.importantFacts, 25),
    examInstructions: strArr(record.analysis?.examInstructions, 25),
    technicalConcepts: strArr(record.analysis?.technicalConcepts, 25),
    methodologiesIdentified: strArr(record.analysis?.methodologiesIdentified, 25),
    toolsIdentified: strArr(record.analysis?.toolsIdentified, 30),
    commandsIdentified: strArr(record.analysis?.commandsIdentified, 40),
    scriptsIdentified: strArr(record.analysis?.scriptsIdentified, 25),
    importantParameters: strArr(record.analysis?.importantParameters, 25),
    prerequisites: strArr(record.analysis?.prerequisites, 25),
    procedures: strArr(record.analysis?.procedures, 30),
    practicalTips: strArr(record.analysis?.practicalTips, 25),
    warnings: strArr(record.analysis?.warnings, 25),
    importantDates: strArr(record.analysis?.importantDates, 20),
    dependencies: strArr(record.analysis?.dependencies, 25),
    relatedProjectId: (record.relatedProjectId || '').slice(0, 128),
    relatedDocumentIds: strArr(record.relatedDocumentIds, 30, 128),
    links: sanitizeLinks(record.links),
    conflicts: sanitizeConflicts(record.conflicts),
    semanticKeywords: strArr(record.semanticKeywords, 80, 64),
    versionCount: Math.max(1, (record.versions?.length || 0) + 1),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function ensureUserProfile(
  user: User,
  selectedModel?: string,
): Promise<void> {
  if (!isFirebaseConfigured || !user.uid) return;
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const refDoc = doc(db, 'users', uid);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        uid,
        email: (user.email || 'user@example.com').slice(0, 254),
        displayName: (user.displayName || user.email || 'Researcher').slice(0, 160),
        selectedModel: (selectedModel || 'nvidia/nemotron-3.5-super-vl-120b-a12b').slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        displayName: (user.displayName || user.email || 'Researcher').slice(0, 160),
        ...(selectedModel ? { selectedModel: selectedModel.slice(0, 160) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, snapErrorOp(err), path);
  }
}

function snapErrorOp(err: unknown): OperationType {
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('not found') || msg.includes('get')) return OperationType.GET;
  return OperationType.WRITE;
}

export async function saveRecordAndChunksToFirestore(params: {
  uid: string;
  record: KnowledgeMemoryRecord;
  chunks: KnowledgeChunkRecord[];
  rawFile?: File;
}): Promise<{
  record: KnowledgeMemoryRecord;
  storageWarning?: string;
}> {
  const uid = sanitizeId(params.uid);
  const recordId = sanitizeId(params.record.id);
  const recordPath = `knowledgeRecords/${recordId}`;
  const recordRef = doc(db, 'knowledgeRecords', recordId);

  let updatedRecord: KnowledgeMemoryRecord = {
    ...params.record,
    id: recordId,
    ownerId: uid,
  };
  let storageWarning: string | undefined;

  try {
    const batch = writeBatch(db);
    batch.set(recordRef, buildKnowledgeFirestorePayload(uid, updatedRecord));

    const cappedChunks = params.chunks.slice(0, 80);
    for (const chunk of cappedChunks) {
      const chunkId = sanitizeId(chunk.id || `chk-${recordId}-${chunk.chunkIndex}`);
      const chunkRef = doc(db, 'knowledgeRecords', recordId, 'chunks', chunkId);
      const cleanText = (chunk.text || '').trim().slice(0, 16000) || updatedRecord.title;
      batch.set(chunkRef, {
        ownerId: uid,
        recordId,
        chunkIndex: Math.max(0, Math.min(5000, chunk.chunkIndex || 0)),
        pageNumber: Math.max(1, Math.min(5000, chunk.pageNumber || 1)),
        sectionHeading: (chunk.sectionHeading || 'Section').slice(0, 240),
        sourceFilename: (chunk.sourceFilename || updatedRecord.originalFilename || updatedRecord.title).slice(0, 255),
        text: cleanText,
        tokens: strArr(chunk.tokens, 150, 64),
        semanticTerms: strArr(chunk.semanticTerms, 80, 64),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, recordPath);
  }

  // Persist original binary file if provided
  if (params.rawFile) {
    const safeFilename = params.rawFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
    const objectPath = `users/${uid}/knowledge/${recordId}/${safeFilename}`;
    try {
      const storageRef = ref(storage, objectPath);
      await uploadBytes(storageRef, params.rawFile, {
        contentType: params.rawFile.type || 'application/octet-stream',
      });
      const downloadUrl = await getDownloadURL(storageRef);
      await updateDoc(recordRef, {
        storageBackend: 'firebase_storage',
        storagePath: objectPath,
        storageDownloadUrl: downloadUrl.slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      updatedRecord = {
        ...updatedRecord,
        storageBackend: 'firebase_storage',
        storagePath: objectPath,
        storageDownloadUrl: downloadUrl,
      };
    } catch (storageErr) {
      const storageMsg =
        storageErr instanceof Error ? storageErr.message : String(storageErr);

      // Honest fallback: store raw bytes in Firestore fileBlobs subcollection if <= 1.5 MB
      if (params.rawFile.size <= 1_500_000) {
        try {
          const buf = await params.rawFile.arrayBuffer();
          const b64 = arrayBufferToBase64(buf);
          const sliceSize = 500_000;
          const parts: string[] = [];
          for (let i = 0; i < b64.length; i += sliceSize) {
            parts.push(b64.slice(i, i + sliceSize));
          }
          if (parts.length > 0 && parts.length <= 50) {
            const blobBatch = writeBatch(db);
            parts.forEach((part, idx) => {
              const blobRef = doc(
                db,
                'knowledgeRecords',
                recordId,
                'fileBlobs',
                `part-${idx}`,
              );
              blobBatch.set(blobRef, {
                ownerId: uid,
                recordId,
                partIndex: idx,
                totalParts: parts.length,
                base64Data: part,
                createdAt: serverTimestamp(),
              });
            });
            await blobBatch.commit();

            const inlinePath = `firestore://knowledgeRecords/${recordId}/fileBlobs`;
            await updateDoc(recordRef, {
              storageBackend: 'firestore_inline',
              storagePath: inlinePath,
              storageDownloadUrl: updatedRecord.storageDownloadUrl || '',
              updatedAt: serverTimestamp(),
            });
            updatedRecord = {
              ...updatedRecord,
              storageBackend: 'firestore_inline',
              storagePath: inlinePath,
            };
            storageWarning = `Firebase Storage bucket is not yet active (${storageMsg}). Original file binary (${params.rawFile.size.toLocaleString()} bytes) was preserved in Cloud Firestore fileBlobs + server disk. Enable Storage in https://console.firebase.google.com/project/${firebaseProjectId}/storage for large bucket storage.`;
          }
        } catch (blobErr) {
          storageWarning = `Firebase Storage unavailable (${storageMsg}); inline binary backup failed (${blobErr instanceof Error ? blobErr.message : String(blobErr)}). Original file remains preserved on server disk.`;
        }
      } else {
        storageWarning = `Firebase Storage bucket upload failed (${storageMsg}). Original file (>1.5 MB) is preserved on server disk. Enable Firebase Storage in https://console.firebase.google.com/project/${firebaseProjectId}/storage for cloud bucket uploads.`;
      }
    }
  }

  return { record: updatedRecord, storageWarning };
}

export async function downloadCloudFileBlob(
  recordId: string,
  filename: string,
  mimeType = 'application/octet-stream',
): Promise<boolean> {
  const cleanId = sanitizeId(recordId);
  const path = `knowledgeRecords/${cleanId}/fileBlobs`;
  try {
    const q = query(
      collection(db, 'knowledgeRecords', cleanId, 'fileBlobs'),
      where('ownerId', '==', authUidOrEmpty()),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return false;
    }
    const parts = snap.docs
      .map((d) => d.data() as { partIndex: number; base64Data: string })
      .sort((a, b) => a.partIndex - b.partIndex);

    const b64 = parts.map((p) => p.base64Data).join('');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

function authUidOrEmpty(): string {
  // Imported lazily to avoid circular init
  return lastKnownUid;
}

let lastKnownUid = '';
export function setActiveCloudUid(uid: string): void {
  lastKnownUid = uid ? sanitizeId(uid) : '';
}

export async function loadCloudKnowledgeRecords(
  uid: string,
): Promise<KnowledgeMemoryRecord[]> {
  const cleanUid = sanitizeId(uid);
  const path = 'knowledgeRecords';
  try {
    const q = query(
      collection(db, 'knowledgeRecords'),
      where('ownerId', '==', cleanUid),
    );
    const snap = await getDocs(q);
    const records: KnowledgeMemoryRecord[] = [];
    for (const d of snap.docs) {
      const verSnap = await getDocs(
        query(
          collection(db, 'knowledgeRecords', d.id, 'versions'),
          where('ownerId', '==', cleanUid),
        ),
      );
      const versions: MemoryVersionSnapshot[] = verSnap.docs
        .map((vd) => {
          const v = vd.data();
          return {
            versionNumber: Number(v.versionNumber || 1),
            savedAt: asIsoTimestamp(v.createdAt),
            title: String(v.title || ''),
            category: (v.category as MemoryCategoryFolder) || 'personal-notes',
            originalText: String(v.originalText || ''),
            aiSummary: String(v.aiSummary || ''),
            verificationLabel:
              (v.verificationLabel as MemoryVerificationLabel) || '[UNVERIFIED]',
            changeNote: String(v.changeNote || ''),
            snapshotFilePath: `firestore://knowledgeRecords/${d.id}/versions/${vd.id}`,
          };
        })
        .sort((a, b) => a.versionNumber - b.versionNumber);

      records.push(mapFirestoreDocToMemory(d.id, d.data(), versions));
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateCloudMemoryRecord(params: {
  uid: string;
  previous: KnowledgeMemoryRecord;
  updated: KnowledgeMemoryRecord;
  changeNote: string;
}): Promise<void> {
  const cleanUid = sanitizeId(params.uid);
  const recordId = sanitizeId(params.updated.id);
  const recordRef = doc(db, 'knowledgeRecords', recordId);
  const path = `knowledgeRecords/${recordId}`;

  try {
    const existingSnap = await getDoc(recordRef);
    if (!existingSnap.exists()) {
      await saveRecordAndChunksToFirestore({
        uid: cleanUid,
        record: params.updated,
        chunks: [],
      });
      return;
    }

    const existingData = existingSnap.data();
    const prevVersionCount = Number(existingData.versionCount || 1);
    const versionRef = doc(
      db,
      'knowledgeRecords',
      recordId,
      'versions',
      `v${prevVersionCount}-${Date.now()}`,
    );

    const batch = writeBatch(db);
    batch.set(versionRef, {
      ownerId: cleanUid,
      recordId,
      versionNumber: prevVersionCount,
      title: String(existingData.title || params.previous.title).slice(0, 200),
      category: String(existingData.category || params.previous.category).slice(0, 64),
      originalText: String(existingData.originalText || params.previous.originalText).slice(
        0,
        300000,
      ),
      aiSummary: String(existingData.aiSummary || params.previous.analysis.aiSummary).slice(
        0,
        5000,
      ),
      verificationLabel: String(
        existingData.verificationLabel || params.previous.verificationLabel,
      ).slice(0, 64),
      changeNote: params.changeNote.slice(0, 300),
      createdAt: serverTimestamp(),
    });

    const fullPayload = buildKnowledgeFirestorePayload(cleanUid, params.updated);
    batch.update(recordRef, {
      title: fullPayload.title,
      description: fullPayload.description,
      category: fullPayload.category,
      verificationLabel: fullPayload.verificationLabel,
      sourceInfo: fullPayload.sourceInfo,
      tags: fullPayload.tags,
      originalText: fullPayload.originalText,
      mainTopic: fullPayload.mainTopic,
      shortSummary: fullPayload.shortSummary,
      aiSummary: fullPayload.aiSummary,
      importantFacts: fullPayload.importantFacts,
      examInstructions: fullPayload.examInstructions,
      technicalConcepts: fullPayload.technicalConcepts,
      methodologiesIdentified: fullPayload.methodologiesIdentified,
      toolsIdentified: fullPayload.toolsIdentified,
      commandsIdentified: fullPayload.commandsIdentified,
      scriptsIdentified: fullPayload.scriptsIdentified,
      importantParameters: fullPayload.importantParameters,
      prerequisites: fullPayload.prerequisites,
      procedures: fullPayload.procedures,
      practicalTips: fullPayload.practicalTips,
      warnings: fullPayload.warnings,
      importantDates: fullPayload.importantDates,
      dependencies: fullPayload.dependencies,
      relatedProjectId: fullPayload.relatedProjectId,
      relatedDocumentIds: fullPayload.relatedDocumentIds,
      links: fullPayload.links,
      conflicts: fullPayload.conflicts,
      semanticKeywords: fullPayload.semanticKeywords,
      versionCount: prevVersionCount + 1,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCloudMemoryRecord(
  uid: string,
  recordId: string,
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const cleanId = sanitizeId(recordId);
  const path = `knowledgeRecords/${cleanId}`;
  try {
    const subcollections = ['chunks', 'versions', 'fileBlobs'] as const;
    for (const sub of subcollections) {
      const subSnap = await getDocs(
        query(collection(db, 'knowledgeRecords', cleanId, sub), where('ownerId', '==', cleanUid)),
      );
      if (!subSnap.empty) {
        const batch = writeBatch(db);
        subSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'knowledgeRecords', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadCloudWorkspaceData(uid: string): Promise<{
  projects: ResearchProject[];
  threads: ResearchThread[];
}> {
  const cleanUid = sanitizeId(uid);
  try {
    const projSnap = await getDocs(
      query(collection(db, 'researchProjects'), where('ownerId', '==', cleanUid)),
    );
    const projects: ResearchProject[] = projSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || 'Untitled Project'),
          domain: String(data.domain || 'Cybersecurity Research'),
          description: String(data.description || ''),
          createdAt: asIsoTimestamp(data.createdAt),
          updatedAt: asIsoTimestamp(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const threadSnap = await getDocs(
      query(collection(db, 'researchThreads'), where('ownerId', '==', cleanUid)),
    );
    const threads: ResearchThread[] = [];
    for (const td of threadSnap.docs) {
      const tData = td.data();
      const msgSnap = await getDocs(
        query(
          collection(db, 'researchThreads', td.id, 'messages'),
          where('ownerId', '==', cleanUid),
          orderBy('createdAt', 'asc'),
        ),
      );
      const messages: ChatMessage[] = msgSnap.docs.map((md) => {
        const m = md.data();
        return {
          id: md.id,
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
          model: typeof m.model === 'string' ? m.model : undefined,
          citations: Array.isArray(m.citations)
            ? (m.citations as CitationReference[])
            : undefined,
          createdAt: asIsoTimestamp(m.createdAt),
        };
      });
      threads.push({
        id: td.id,
        projectId: String(tData.projectId || ''),
        title: String(tData.title || 'Research Session'),
        createdAt: asIsoTimestamp(tData.createdAt),
        updatedAt: asIsoTimestamp(tData.updatedAt),
        messages,
      });
    }

    return {
      projects,
      threads: threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'researchProjects');
  }
}

export async function saveCloudProject(
  uid: string,
  project: ResearchProject,
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const projectId = sanitizeId(project.id);
  const path = `researchProjects/${projectId}`;
  try {
    const refDoc = doc(db, 'researchProjects', projectId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        ownerId: cleanUid,
        name: project.name.slice(0, 140),
        domain: project.domain.slice(0, 100),
        description: project.description.slice(0, 600),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        name: project.name.slice(0, 140),
        domain: project.domain.slice(0, 100),
        description: project.description.slice(0, 600),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveCloudThread(
  uid: string,
  thread: ResearchThread,
  parentProject?: ResearchProject,
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const threadId = sanitizeId(thread.id);
  const projectId = sanitizeId(thread.projectId);
  const path = `researchThreads/${threadId}`;

  try {
    if (parentProject) {
      await saveCloudProject(cleanUid, parentProject);
    }
    const refDoc = doc(db, 'researchThreads', threadId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        ownerId: cleanUid,
        projectId,
        title: thread.title.slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        title: thread.title.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveCloudMessages(
  uid: string,
  thread: ResearchThread,
  messages: ChatMessage[],
  parentProject?: ResearchProject,
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const threadId = sanitizeId(thread.id);
  const path = `researchThreads/${threadId}/messages`;

  try {
    await saveCloudThread(cleanUid, thread, parentProject);
    const batch = writeBatch(db);
    for (const msg of messages) {
      if (msg.role !== 'user' && msg.role !== 'assistant') continue;
      const msgId = sanitizeId(msg.id);
      const msgRef = doc(db, 'researchThreads', threadId, 'messages', msgId);
      const payload: Record<string, unknown> = {
        ownerId: cleanUid,
        threadId,
        role: msg.role,
        content: msg.content.slice(0, 60000) || '(empty)',
        createdAt: serverTimestamp(),
      };
      if (msg.model) {
        payload.model = msg.model.slice(0, 160);
      }
      if (msg.citations && msg.citations.length > 0) {
        payload.citations = msg.citations.slice(0, 20).map((c) => ({
          documentId: String(c.documentId || '').slice(0, 128),
          documentName: String(c.documentName || '').slice(0, 255),
          pageNumber: typeof c.pageNumber === 'number' ? c.pageNumber : null,
          excerpt: String(c.excerpt || '').slice(0, 400),
        }));
      }
      batch.set(msgRef, payload);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudThread(uid: string, threadId: string): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const cleanId = sanitizeId(threadId);
  const path = `researchThreads/${cleanId}`;
  try {
    const msgSnap = await getDocs(
      query(collection(db, 'researchThreads', cleanId, 'messages'), where('ownerId', '==', cleanUid)),
    );
    if (!msgSnap.empty) {
      const batch = writeBatch(db);
      msgSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'researchThreads', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteCloudProject(uid: string, projectId: string): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const cleanId = sanitizeId(projectId);
  const path = `researchProjects/${cleanId}`;
  try {
    const threadSnap = await getDocs(
      query(
        collection(db, 'researchThreads'),
        where('ownerId', '==', cleanUid),
        where('projectId', '==', cleanId),
      ),
    );
    for (const td of threadSnap.docs) {
      await deleteCloudThread(cleanUid, td.id);
    }
    await deleteDoc(doc(db, 'researchProjects', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
