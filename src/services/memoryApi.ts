import { getFirebaseIdToken } from '../firebase';
import type {
  HybridKnowledgeSearchHit,
  KnowledgeChunkRecord,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryFolderSummary,
  MemoryLink,
  MemoryProvenanceType,
  MemoryRecordType,
  MemoryVerificationLabel,
} from '../types/memory';

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getFirebaseIdToken();
  return {
    ...(extra || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Invalid server response (HTTP ${response.status}).`);
    }
  }
  if (!response.ok) {
    const errObj = data as { error?: string } | null;
    throw new Error(errObj?.error || `Request failed (HTTP ${response.status}).`);
  }
  return data as T;
}

export interface MemoryWorkspaceSnapshot {
  memories: KnowledgeMemoryRecord[];
  folderSummaries: MemoryFolderSummary[];
  relatedDocuments: Array<{ id: string; filename: string; fileType: string }>;
  relatedProjects: Array<{ id: string; name: string; domain: string }>;
}

export async function fetchMemoryWorkspace(): Promise<MemoryWorkspaceSnapshot> {
  const headers = await authHeaders();
  const res = await fetch('/api/memory', { headers });
  return parseJson<MemoryWorkspaceSnapshot>(res);
}

export async function searchMemoriesApi(params: {
  q: string;
  category?: MemoryCategoryFolder | 'all';
  provenance?: MemoryProvenanceType | 'all';
  verification?: 'all' | 'unverified' | 'confirmed';
}): Promise<{
  results: Array<KnowledgeMemoryRecord & { score: number; pageNumber?: number | null; fullTextScore?: number; vectorScore?: number; excerpt?: string; filename?: string; sectionHeading?: string }>;
  hits?: HybridKnowledgeSearchHit[];
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category) qs.set('category', params.category);
  if (params.provenance) qs.set('provenance', params.provenance);
  if (params.verification) qs.set('verification', params.verification);
  const headers = await authHeaders();
  const res = await fetch(`/api/memory/search?${qs.toString()}`, { headers });
  return parseJson<{
    results: Array<KnowledgeMemoryRecord & { score: number; pageNumber?: number | null; fullTextScore?: number; vectorScore?: number; excerpt?: string; filename?: string; sectionHeading?: string }>;
    hits?: HybridKnowledgeSearchHit[];
  }>(res);
}

export async function createMemoryApi(params: {
  title: string;
  originalText: string;
  description?: string;
  category: MemoryCategoryFolder;
  provenance?: MemoryProvenanceType;
  recordType?: MemoryRecordType;
  tags: string[];
  sourceInfo: string;
  relatedProjectId?: string;
  relatedDocumentIds: string[];
  runAiAnalysis: boolean;
}): Promise<{ memory: KnowledgeMemoryRecord; chunks?: KnowledgeChunkRecord[] }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/memory', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJson<{ memory: KnowledgeMemoryRecord; chunks?: KnowledgeChunkRecord[] }>(res);
}

export interface UploadedMemoryResult {
  memory: KnowledgeMemoryRecord;
  chunks: KnowledgeChunkRecord[];
  ecResource: {
    id: string;
    filename: string;
    fileType: string;
    pageCount: number;
    processingStatus: 'processed' | 'failed';
    processingError?: string;
  };
  extractionSuccess: boolean;
  extractionError?: string;
  duplicateWarning?: string;
}

export async function uploadMemoryFilesApi(params: {
  files: File[];
  description?: string;
  category?: MemoryCategoryFolder;
  provenance?: MemoryProvenanceType;
  sourceInfo?: string;
  tags?: string;
  relatedProjectId?: string;
}): Promise<{ results: UploadedMemoryResult[] }> {
  const formData = new FormData();
  for (const f of params.files) {
    formData.append('files', f);
  }
  if (params.description) formData.append('description', params.description);
  if (params.category) formData.append('category', params.category);
  if (params.provenance) formData.append('provenance', params.provenance);
  if (params.sourceInfo) formData.append('sourceInfo', params.sourceInfo);
  if (params.tags) formData.append('tags', params.tags);
  if (params.relatedProjectId) formData.append('relatedProjectId', params.relatedProjectId);

  const headers = await authHeaders();
  const res = await fetch('/api/memory/upload-file', {
    method: 'POST',
    headers,
    body: formData,
  });
  return parseJson<{ results: UploadedMemoryResult[] }>(res);
}

export function getOriginalFileDownloadUrl(recordId: string): string {
  return `/api/memory/files/${encodeURIComponent(recordId)}/download`;
}

export async function updateMemoryApi(
  memoryId: string,
  updates: {
    title?: string;
    description?: string;
    category?: MemoryCategoryFolder;
    originalText?: string;
    appendNote?: string;
    tags?: string[];
    sourceInfo?: string;
    verificationLabel?: MemoryVerificationLabel;
    addLink?: MemoryLink;
    reanalyze?: boolean;
  },
): Promise<{ memory: KnowledgeMemoryRecord }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/memory/${encodeURIComponent(memoryId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(updates),
  });
  return parseJson<{ memory: KnowledgeMemoryRecord }>(res);
}

export async function restoreMemoryVersionApi(
  memoryId: string,
  versionNumber: number,
): Promise<{ memory: KnowledgeMemoryRecord }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(
    `/api/memory/${encodeURIComponent(memoryId)}/restore`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ versionNumber }),
    },
  );
  return parseJson<{ memory: KnowledgeMemoryRecord }>(res);
}

export async function deleteMemoryApi(memoryId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`/api/memory/${encodeURIComponent(memoryId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseJson<{ deleted: boolean }>(res);
}

export async function exportMemoryBackupApi(): Promise<{
  exportedAt: string;
  totalRecords: number;
  records: KnowledgeMemoryRecord[];
}> {
  const headers = await authHeaders();
  const res = await fetch('/api/memory/export', { headers });
  return parseJson<{
    exportedAt: string;
    totalRecords: number;
    records: KnowledgeMemoryRecord[];
  }>(res);
}
