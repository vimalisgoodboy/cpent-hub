export type MemoryCategoryFolder =
  | 'official-information'
  | 'exam-instructions'
  | 'methodologies'
  | 'commands'
  | 'scripts'
  | 'lab-experiences'
  | 'personal-notes'
  | 'exam-tips'
  | 'important-observations'
  | 'saved-solutions';

export type MemoryProvenanceType =
  | 'official_exam_info'
  | 'ec_council_material'
  | 'instructor_provided'
  | 'personal_notes'
  | 'practical_lab_experience'
  | 'technical_reference'
  | 'unverified_observation';

export type MemoryVerificationLabel =
  | '[ORIGINAL INPUT]'
  | '[ORIGINAL UPLOADED FILE]'
  | '[AI ANALYSIS]'
  | '[OFFICIAL REFERENCE]'
  | '[PERSONAL EXPERIENCE]'
  | '[USER-CONFIRMED RESULT]'
  | '[UNVERIFIED]';

export type MemoryRecordType =
  | 'pasted_text'
  | 'uploaded_file'
  | 'manual_note'
  | 'lab_record';

export type MemoryStorageBackend =
  | 'firebase_storage'
  | 'firestore_inline'
  | 'server_disk'
  | 'text_only';

export interface MemoryLink {
  targetType: 'memory' | 'resource' | 'methodology' | 'script' | 'task';
  targetId: string;
  targetTitle: string;
  reason: string;
  score: number;
}

export interface MemoryConflictNotice {
  conflictingMemoryId: string;
  conflictingTitle: string;
  conflictSummary: string;
  detectedAt: string;
}

export interface MemoryVersionSnapshot {
  versionNumber: number;
  savedAt: string;
  title: string;
  category: MemoryCategoryFolder;
  originalText: string;
  aiSummary: string;
  verificationLabel: MemoryVerificationLabel;
  changeNote: string;
  snapshotFilePath: string;
}

export interface MemoryStructuredAnalysis {
  mainTopic: string;
  shortSummary: string;
  aiSummary: string;
  importantFacts: string[];
  examInstructions: string[];
  technicalConcepts: string[];
  methodologiesIdentified: string[];
  toolsIdentified: string[];
  commandsIdentified: string[];
  scriptsIdentified: string[];
  importantParameters: string[];
  prerequisites: string[];
  procedures: string[];
  practicalTips: string[];
  warnings: string[];
  importantDates: string[];
  dependencies: string[];
  suggestedProvenance: MemoryProvenanceType;
  suggestedVerificationLabel: MemoryVerificationLabel;
  usedLiveNemotron: boolean;
}

export interface KnowledgeChunkRecord {
  id: string;
  recordId: string;
  chunkIndex: number;
  pageNumber: number;
  sectionHeading: string;
  sourceFilename: string;
  text: string;
  tokens: string[];
  semanticTerms: string[];
}

export interface KnowledgeMemoryRecord {
  id: string;
  ownerId?: string;
  recordType?: MemoryRecordType;
  title: string;
  slug: string;
  description: string;
  category: MemoryCategoryFolder;
  provenance: MemoryProvenanceType;
  verificationLabel: MemoryVerificationLabel;
  tags: string[];
  sourceInfo: string;
  relatedProjectId?: string;
  relatedDocumentIds: string[];
  originalText: string;
  originalFilename?: string;
  originalMimeType?: string;
  originalSizeBytes?: number;
  pageCount?: number;
  contentHash?: string;
  storageBackend?: MemoryStorageBackend;
  storagePath?: string;
  storageDownloadUrl?: string;
  semanticKeywords?: string[];
  duplicateWarning?: string;
  analysis: MemoryStructuredAnalysis;
  analysisStatus: 'analyzed' | 'saved_without_ai';
  links: MemoryLink[];
  conflicts: MemoryConflictNotice[];
  versions: MemoryVersionSnapshot[];
  originalFilePath: string;
  analysisFilePath: string;
  metadataFilePath: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryFolderSummary {
  folder: MemoryCategoryFolder;
  label: string;
  count: number;
}

export interface HybridKnowledgeSearchHit {
  recordId: string;
  title: string;
  sourceType: 'uploaded_file' | 'memory_record' | 'ec_resource';
  category: MemoryCategoryFolder | string;
  verificationLabel: string;
  filename: string;
  pageNumber: number | null;
  sectionHeading: string;
  excerpt: string;
  sourceFilePath: string;
  storageBackend?: MemoryStorageBackend;
  storageDownloadUrl?: string;
  score: number;
  fullTextScore: number;
  vectorScore: number;
  record?: KnowledgeMemoryRecord;
}
