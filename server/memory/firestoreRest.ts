import fs from 'node:fs';
import path from 'node:path';
import type {
  KnowledgeChunkRecord,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryConflictNotice,
  MemoryLink,
  MemoryProvenanceType,
  MemoryVerificationLabel,
} from '../../src/types/memory.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) {
    return cachedConfig;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (
      parsed.projectId &&
      parsed.projectId !== 'remixed-project-id' &&
      parsed.firestoreDatabaseId !== 'remixed-firestore-database-id'
    ) {
      cachedConfig = {
        projectId: parsed.projectId,
        firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
      };
      return cachedConfig;
    }
  } catch {
    // Config not present
  }
  return null;
}

export function extractBearerIdToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
  return match ? match[1] : null;
}

function decodeJwtUid(idToken: string): string | null {
  try {
    const payloadPart = idToken.split('.')[1];
    if (!payloadPart) {
      return null;
    }
    const json = Buffer.from(payloadPart, 'base64url').toString('utf8');
    const payload = JSON.parse(json) as { user_id?: string; sub?: string };
    return payload.user_id || payload.sub || null;
  } catch {
    return null;
  }
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

function unwrapValue(val?: FirestoreRestValue): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => unwrapValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = unwrapValue(v);
    }
    return out;
  }
  return undefined;
}

function unwrapDocFields(docName: string, fields: Record<string, FirestoreRestValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: docName.split('/').pop() || '',
  };
  for (const [k, v] of Object.entries(fields)) {
    out[k] = unwrapValue(v);
  }
  return out;
}

function asStrArray(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
}

function mapDocToMemoryRecord(raw: Record<string, unknown>): KnowledgeMemoryRecord {
  const id = String(raw.id || '');
  const title = String(raw.title || 'Untitled Knowledge');
  const category = (raw.category as MemoryCategoryFolder) || 'personal-notes';
  const provenance = (raw.provenance as MemoryProvenanceType) || 'personal_notes';
  const verificationLabel =
    (raw.verificationLabel as MemoryVerificationLabel) || '[UNVERIFIED]';
  const originalText = String(raw.originalText || '');

  return {
    id,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : undefined,
    recordType:
      (raw.recordType as KnowledgeMemoryRecord['recordType']) || 'pasted_text',
    title,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || id,
    description: String(raw.description || ''),
    category,
    provenance,
    verificationLabel,
    tags: asStrArray(raw.tags),
    sourceInfo: String(raw.sourceInfo || ''),
    relatedProjectId:
      typeof raw.relatedProjectId === 'string' && raw.relatedProjectId
        ? raw.relatedProjectId
        : undefined,
    relatedDocumentIds: asStrArray(raw.relatedDocumentIds),
    originalText,
    originalFilename:
      typeof raw.originalFilename === 'string' && raw.originalFilename
        ? raw.originalFilename
        : undefined,
    originalMimeType:
      typeof raw.originalMimeType === 'string' && raw.originalMimeType
        ? raw.originalMimeType
        : undefined,
    originalSizeBytes:
      typeof raw.originalSizeBytes === 'number' ? raw.originalSizeBytes : undefined,
    pageCount: typeof raw.pageCount === 'number' ? raw.pageCount : undefined,
    contentHash: typeof raw.contentHash === 'string' ? raw.contentHash : undefined,
    storageBackend:
      (raw.storageBackend as KnowledgeMemoryRecord['storageBackend']) || undefined,
    storagePath: typeof raw.storagePath === 'string' ? raw.storagePath : undefined,
    storageDownloadUrl:
      typeof raw.storageDownloadUrl === 'string' && raw.storageDownloadUrl
        ? raw.storageDownloadUrl
        : undefined,
    semanticKeywords: asStrArray(raw.semanticKeywords),
    analysis: {
      mainTopic: String(raw.mainTopic || title),
      shortSummary: String(raw.shortSummary || ''),
      aiSummary: String(raw.aiSummary || ''),
      importantFacts: asStrArray(raw.importantFacts),
      examInstructions: asStrArray(raw.examInstructions),
      technicalConcepts: asStrArray(raw.technicalConcepts),
      methodologiesIdentified: asStrArray(raw.methodologiesIdentified),
      toolsIdentified: asStrArray(raw.toolsIdentified),
      commandsIdentified: asStrArray(raw.commandsIdentified),
      scriptsIdentified: asStrArray(raw.scriptsIdentified),
      importantParameters: asStrArray(raw.importantParameters),
      prerequisites: asStrArray(raw.prerequisites),
      procedures: asStrArray(raw.procedures),
      practicalTips: asStrArray(raw.practicalTips),
      warnings: asStrArray(raw.warnings),
      importantDates: asStrArray(raw.importantDates),
      dependencies: asStrArray(raw.dependencies),
      suggestedProvenance: provenance,
      suggestedVerificationLabel: verificationLabel,
      usedLiveNemotron: true,
    },
    analysisStatus: 'analyzed',
    links: Array.isArray(raw.links) ? (raw.links as MemoryLink[]) : [],
    conflicts: Array.isArray(raw.conflicts)
      ? (raw.conflicts as MemoryConflictNotice[])
      : [],
    versions: [],
    originalFilePath: String(raw.storagePath || `firestore://knowledgeRecords/${id}`),
    analysisFilePath: `firestore://knowledgeRecords/${id}`,
    metadataFilePath: `firestore://knowledgeRecords/${id}`,
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
  };
}

export async function fetchUserFirestoreKnowledge(idToken: string): Promise<{
  memories: KnowledgeMemoryRecord[];
  chunks: KnowledgeChunkRecord[];
}> {
  const cfg = loadFirebaseConfig();
  const uid = decodeJwtUid(idToken);
  if (!cfg || !uid) {
    return { memories: [], chunks: [] };
  }

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId,
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId || '(default)')}/documents:runQuery`;

  try {
    const recordsRes = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'knowledgeRecords' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerId' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          limit: 150,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!recordsRes.ok) {
      return { memories: [], chunks: [] };
    }

    const rows = (await recordsRes.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreRestValue> };
    }>;

    const memories: KnowledgeMemoryRecord[] = [];
    for (const row of rows) {
      if (row.document?.fields) {
        memories.push(
          mapDocToMemoryRecord(unwrapDocFields(row.document.name, row.document.fields)),
        );
      }
    }

    // Also query collectionGroup "chunks" scoped by ownerId == uid for page-level citations
    const chunksRes = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'chunks', allDescendants: true }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerId' },
              op: 'EQUAL',
              value: { stringValue: uid },
            },
          },
          limit: 300,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    const chunks: KnowledgeChunkRecord[] = [];
    if (chunksRes.ok) {
      const chunkRows = (await chunksRes.json()) as Array<{
        document?: { name: string; fields?: Record<string, FirestoreRestValue> };
      }>;
      for (const row of chunkRows) {
        if (row.document?.fields) {
          const obj = unwrapDocFields(row.document.name, row.document.fields);
          chunks.push({
            id: String(obj.id || ''),
            recordId: String(obj.recordId || ''),
            chunkIndex: Number(obj.chunkIndex || 0),
            pageNumber: Number(obj.pageNumber || 1),
            sectionHeading: String(obj.sectionHeading || 'Section'),
            sourceFilename: String(obj.sourceFilename || ''),
            text: String(obj.text || ''),
            tokens: asStrArray(obj.tokens),
            semanticTerms: asStrArray(obj.semanticTerms),
          });
        }
      }
    }

    // Fallback: query /knowledgeRecords/{recordId}/chunks directly if collectionGroup returned 0 chunks
    if (chunks.length === 0 && memories.length > 0) {
      const perRecordResults = await Promise.all(
        memories.slice(0, 15).map(async (mem) => {
          const parentDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            cfg.projectId,
          )}/databases/${encodeURIComponent(
            cfg.firestoreDatabaseId || '(default)',
          )}/documents/knowledgeRecords/${encodeURIComponent(mem.id)}:runQuery`;

          try {
            const subRes = await fetch(parentDocUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                structuredQuery: {
                  from: [{ collectionId: 'chunks' }],
                  where: {
                    fieldFilter: {
                      field: { fieldPath: 'ownerId' },
                      op: 'EQUAL',
                      value: { stringValue: uid },
                    },
                  },
                  limit: 40,
                },
              }),
              signal: AbortSignal.timeout(5000),
            });
            if (!subRes.ok) {
              return [];
            }
            const subRows = (await subRes.json()) as Array<{
              document?: { name: string; fields?: Record<string, FirestoreRestValue> };
            }>;
            const collected: KnowledgeChunkRecord[] = [];
            for (const row of subRows) {
              if (row.document?.fields) {
                const obj = unwrapDocFields(row.document.name, row.document.fields);
                collected.push({
                  id: String(obj.id || ''),
                  recordId: String(obj.recordId || mem.id),
                  chunkIndex: Number(obj.chunkIndex || 0),
                  pageNumber: Number(obj.pageNumber || 1),
                  sectionHeading: String(obj.sectionHeading || 'Section'),
                  sourceFilename: String(obj.sourceFilename || mem.originalFilename || mem.title),
                  text: String(obj.text || ''),
                  tokens: asStrArray(obj.tokens),
                  semanticTerms: asStrArray(obj.semanticTerms),
                });
              }
            }
            return collected;
          } catch {
            return [];
          }
        }),
      );
      for (const batch of perRecordResults) {
        chunks.push(...batch);
      }
    }

    return { memories, chunks };
  } catch {
    return { memories: [], chunks: [] };
  }
}
