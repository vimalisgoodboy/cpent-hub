import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  Download,
  Eye,
  FileText,
  FolderOpen,
  HardDrive,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  extractTechnicalCategoriesFromTags,
  matchesTechnicalCategoryFilter,
  mergeTechnicalCategoryTag,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import {
  deleteEcCouncilResourceApi,
  fetchEcCouncilWorkspace,
} from '../../services/eccouncilApi';
import {
  deleteCloudMemoryRecord,
  downloadCloudFileBlob,
  loadCloudKnowledgeRecords,
  saveRecordAndChunksToFirestore,
} from '../../services/firestoreKnowledge';
import {
  deleteMemoryApi,
  fetchMemoryWorkspace,
  getOriginalFileDownloadUrl,
  uploadMemoryFilesApi,
} from '../../services/memoryApi';
import type { EcCouncilResource } from '../../types/eccouncil';
import type { KnowledgeMemoryRecord, MemoryCategoryFolder } from '../../types/memory';
import type { ResearchProject, WorkspaceView } from '../../types/workspace';
import { ResourceDetailModal, type InspectTarget } from '../eccouncil/ResourceDetailModal';

interface FilesViewProps {
  activeProject: ResearchProject | null;
  cloudUser: User | null;
  cloudConnected: boolean;
  onSignInGoogle: () => Promise<void>;
  onNavigate: (view: WorkspaceView) => void;
}

const UPLOAD_CATEGORY_OPTIONS: Array<{ id: MemoryCategoryFolder; label: string }> = [
  { id: 'official-information', label: 'Official Documentation' },
  { id: 'methodologies', label: 'Methodologies' },
  { id: 'scripts', label: 'Scripts' },
  { id: 'commands', label: 'Commands' },
  { id: 'personal-notes', label: 'Personal Notes' },
  { id: 'lab-experiences', label: 'Lab Experiences' },
  { id: 'exam-instructions', label: 'Scope & Rules' },
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilesView({
  activeProject,
  cloudUser,
  cloudConnected,
  onSignInGoogle,
  onNavigate,
}: FilesViewProps) {
  const [memories, setMemories] = useState<KnowledgeMemoryRecord[]>([]);
  const [ecResources, setEcResources] = useState<EcCouncilResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [techFilter, setTechFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');

  // Upload state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadCategory, setUploadCategory] =
    useState<MemoryCategoryFolder>('official-information');
  const [uploadTechCategory, setUploadTechCategory] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploading, setUploading] = useState(false);

  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [memSnap, ecSnap] = await Promise.all([
        fetchMemoryWorkspace(),
        fetchEcCouncilWorkspace(),
      ]);

      let mergedMemories = memSnap.memories;
      if (cloudUser && cloudUser.emailVerified) {
        try {
          const cloudRecords = await loadCloudKnowledgeRecords(cloudUser.uid);
          const map = new Map<string, KnowledgeMemoryRecord>();
          for (const m of mergedMemories) map.set(m.id, m);
          for (const c of cloudRecords) {
            const existing = map.get(c.id);
            if (!existing || c.updatedAt >= existing.updatedAt) {
              map.set(c.id, c);
            }
          }
          mergedMemories = Array.from(map.values()).sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          );
        } catch {
          // Keep server list if cloud read is transiently unavailable
        }
      }

      setMemories(mergedMemories);
      setEcResources(ecSnap.resources);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load uploaded files.');
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const fileMemories = memories.filter((m) => m.recordType === 'uploaded_file');

  // Identify any EC resources not already represented by a file memory record
  const fileMemoryNames = new Set(
    fileMemories.map((m) => (m.originalFilename || m.title).toLowerCase()),
  );
  const standaloneEcResources = ecResources.filter(
    (r) => !fileMemoryNames.has(r.filename.toLowerCase()),
  );

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const tags = mergeTechnicalCategoryTag([], uploadTechCategory);
      const { results } = await uploadMemoryFilesApi({
        files: selectedFiles,
        description: uploadDescription.trim() || undefined,
        category: uploadCategory,
        provenance: 'technical_reference',
        sourceInfo: activeProject ? `Project: ${activeProject.name}` : 'Files Vault Upload',
        tags: tags.join(', '),
        relatedProjectId: activeProject?.id,
      });

      const notices: string[] = [];
      for (let i = 0; i < results.length; i++) {
        const res = results[i];
        const rawFile = selectedFiles[i];
        if (res.duplicateWarning) {
          notices.push(res.duplicateWarning);
        }
        if (cloudUser && cloudUser.emailVerified) {
          const cloudSync = await saveRecordAndChunksToFirestore({
            uid: cloudUser.uid,
            record: res.memory,
            chunks: res.chunks,
            rawFile,
          });
          if (cloudSync.storageWarning) {
            notices.push(cloudSync.storageWarning);
          }
        }
      }

      setSelectedFiles([]);
      setUploadDescription('');
      setStatusMessage(
        `Uploaded and indexed ${results.length} ${results.length === 1 ? 'file' : 'files'}.${
          notices.length > 0 ? ` ${notices[0]}` : ''
        }`,
      );
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadMemoryFile = async (mem: KnowledgeMemoryRecord) => {
    const filename = mem.originalFilename || `${mem.slug || mem.id}.txt`;
    if (mem.storageBackend === 'firebase_storage' && mem.storageDownloadUrl) {
      const a = document.createElement('a');
      a.href = mem.storageDownloadUrl;
      a.download = filename;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    if (mem.storageBackend === 'firestore_inline' && cloudUser?.emailVerified) {
      const downloaded = await downloadCloudFileBlob(
        mem.id,
        filename,
        mem.originalMimeType || 'application/octet-stream',
      );
      if (downloaded) return;
    }

    const a = document.createElement('a');
    a.href = getOriginalFileDownloadUrl(mem.id);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleInspectFileMemory = (mem: KnowledgeMemoryRecord) => {
    const matchingResource = ecResources.find(
      (r) =>
        r.filename.toLowerCase() === (mem.originalFilename || mem.title).toLowerCase(),
    );
    if (matchingResource) {
      setInspectTarget({ kind: 'resource', item: matchingResource });
      return;
    }
    const synthetic: EcCouncilResource = {
      id: mem.id,
      filename: mem.originalFilename || mem.title,
      fileType: mem.originalMimeType || 'document',
      mimeType: mem.originalMimeType || 'text/plain',
      uploadedAt: mem.createdAt,
      sizeBytes: mem.originalSizeBytes || mem.originalText.length,
      description: mem.description,
      topics: mem.tags,
      processingStatus: 'processed',
      indexingStatus: 'indexed',
      categories: mem.tags,
      toolsCovered: mem.analysis.toolsIdentified || [],
      scriptsIncluded: mem.analysis.scriptsIdentified || [],
      commandsIncluded: mem.analysis.commandsIdentified || [],
      methodologiesCovered: mem.analysis.methodologiesIdentified || [],
      prerequisites: mem.analysis.prerequisites || [],
      labEnvironmentNotes: [],
      pagesAndSections: [
        {
          pageNumber: 1,
          sectionHeading: mem.analysis.mainTopic || mem.title,
        },
      ],
      pages: [
        {
          pageNumber: 1,
          sectionHeading: mem.analysis.mainTopic || mem.title,
          text: mem.originalText,
        },
      ],
    };
    setInspectTarget({ kind: 'resource', item: synthetic });
  };

  const handleDeleteMemoryFile = async (mem: KnowledgeMemoryRecord) => {
    setDeleting(true);
    try {
      await deleteMemoryApi(mem.id).catch(() => undefined);
      if (cloudUser && cloudUser.emailVerified) {
        await deleteCloudMemoryRecord(cloudUser.uid, mem.id).catch(() => undefined);
      }
      const matchingResource = ecResources.find(
        (r) =>
          r.filename.toLowerCase() === (mem.originalFilename || mem.title).toLowerCase(),
      );
      if (matchingResource) {
        await deleteEcCouncilResourceApi(matchingResource.id).catch(() => undefined);
      }
      setConfirmDeleteKey(null);
      await loadFiles();
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteStandaloneResource = async (resId: string) => {
    setDeleting(true);
    try {
      await deleteEcCouncilResourceApi(resId);
      setConfirmDeleteKey(null);
      await loadFiles();
    } finally {
      setDeleting(false);
    }
  };

  const q = query.trim().toLowerCase();
  const filteredMemories = fileMemories.filter((m) => {
    const filename = (m.originalFilename || m.title).toLowerCase();
    const ext = filename.includes('.') ? filename.split('.').pop() || '' : '';
    if (formatFilter !== 'all' && ext !== formatFilter) return false;
    if (
      !matchesTechnicalCategoryFilter(techFilter, [
        ...m.tags,
        m.description,
        m.sourceInfo,
      ])
    ) {
      return false;
    }
    if (!q) return true;
    return (
      filename.includes(q) ||
      m.description.toLowerCase().includes(q) ||
      m.tags.some((t) => t.toLowerCase().includes(q)) ||
      (m.contentHash || '').toLowerCase().includes(q)
    );
  });

  const filteredStandalone = standaloneEcResources.filter((r) => {
    const ext = r.filename.includes('.') ? r.filename.split('.').pop()?.toLowerCase() || '' : '';
    if (formatFilter !== 'all' && ext !== formatFilter) return false;
    if (!matchesTechnicalCategoryFilter(techFilter, r.categories)) return false;
    if (!q) return true;
    return (
      r.filename.toLowerCase().includes(q) ||
      r.toolsCovered.some((t) => t.toLowerCase().includes(q))
    );
  });

  const totalCount = fileMemories.length + standaloneEcResources.length;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Files & Document Vault
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Original files preserved intact with SHA-256 checksums, extracted page indices, and full download access ·{' '}
            <span className="tabular-nums">{totalCount} stored files</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-slate-300">
            {cloudUser && cloudConnected ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-[#76B900]" />
                <span>Cloud + Disk Synced</span>
              </>
            ) : (
              <>
                <HardDrive className="h-3.5 w-3.5 text-slate-400" />
                <span>Server Disk Archive</span>
              </>
            )}
          </div>
          {!cloudUser && (
            <button
              type="button"
              onClick={() => void onSignInGoogle()}
              className="rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800"
            >
              Sign in for Cloud Sync
            </button>
          )}
        </div>
      </div>

      {/* Direct File Upload Bar */}
      <form
        onSubmit={handleUpload}
        className="space-y-3 rounded-xl border border-slate-800/80 bg-[#111723] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-200">
            Upload Technical Documents, Scripts, Logs, or Screenshots
          </div>
          <span className="text-[11px] text-slate-500">
            Supports PDF, DOCX, TXT, MD, CSV, JSON, PY, SH, PS1, JS, TS, PNG, JPG, WEBP
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-slate-700 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-300 hover:border-[#76B900] md:col-span-4">
            <span className="flex items-center gap-2 truncate">
              <Upload className="h-4 w-4 shrink-0 text-[#76B900]" />
              <span className="truncate">
                {selectedFiles.length === 0
                  ? 'Select one or more files...'
                  : `${selectedFiles.length} file(s): ${selectedFiles.map((f) => f.name).join(', ')}`}
              </span>
            </span>
            <input
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,.csv,.json,.py,.sh,.ps1,.js,.ts,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
              className="sr-only"
            />
          </label>

          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as MemoryCategoryFolder)}
            className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none md:col-span-2"
            aria-label="Storage folder"
          >
            {UPLOAD_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={uploadTechCategory}
            onChange={(e) => setUploadTechCategory(e.target.value)}
            className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none md:col-span-3"
            aria-label="Optional technical category"
          >
            <option value="">Technical Category (Optional)</option>
            {TECHNICAL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="flex gap-2 md:col-span-3">
            <input
              type="text"
              value={uploadDescription}
              onChange={(e) => setUploadDescription(e.target.value)}
              placeholder="Optional description..."
              className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
            <button
              type="submit"
              disabled={selectedFiles.length === 0 || uploading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? 'Uploading...' : 'Upload'}
            </button>
          </div>
        </div>

        {statusMessage && (
          <p className="text-xs text-[#76B900]" role="status">
            {statusMessage}
          </p>
        )}
        {error && (
          <p className="text-xs text-red-400" role="alert">
            {error}
          </p>
        )}
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-5 py-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by filename, description, tag, or SHA-256 hash..."
            className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
          />
        </div>

        <select
          value={techFilter}
          onChange={(e) => setTechFilter(e.target.value)}
          className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
        >
          <option value="all">All Technical Categories</option>
          {TECHNICAL_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
          className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
        >
          <option value="all">All Formats</option>
          <option value="pdf">PDF (.pdf)</option>
          <option value="docx">Word (.docx)</option>
          <option value="md">Markdown (.md)</option>
          <option value="txt">Text (.txt)</option>
          <option value="py">Python (.py)</option>
          <option value="sh">Bash (.sh)</option>
          <option value="ps1">PowerShell (.ps1)</option>
          <option value="csv">CSV (.csv)</option>
          <option value="png">PNG (.png)</option>
        </select>
      </div>

      {/* File Vault Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#111723]">
        {loading ? (
          <div className="p-6 text-xs text-slate-400">Loading stored files...</div>
        ) : filteredMemories.length === 0 && filteredStandalone.length === 0 ? (
          <div className="p-10 text-center">
            <FolderOpen className="mx-auto h-7 w-7 text-slate-500" />
            <h2 className="mt-3 font-display text-sm font-semibold text-slate-200">
              No matching files in vault
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Upload documents, scripts, or screenshots above or attach files directly from the AI Workspace.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('workspace')}
              className="mt-4 rounded-lg border border-slate-700 bg-[#161E2E] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Go to AI Workspace
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400">
                  <th className="px-5 py-3 font-medium">Filename</th>
                  <th className="px-4 py-3 font-medium">Category & Tags</th>
                  <th className="px-4 py-3 font-medium">Size & Pages</th>
                  <th className="px-4 py-3 font-medium">Storage & Integrity</th>
                  <th className="px-4 py-3 font-medium">Uploaded</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredMemories.map((mem) => {
                  const techCats = extractTechnicalCategoriesFromTags(mem.tags);
                  const filename = mem.originalFilename || mem.title;
                  return (
                    <tr key={mem.id} className="hover:bg-[#161E2E]/60">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2 font-mono font-medium text-slate-100">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#76B900]" />
                          <span className="max-w-[260px] truncate">{filename}</span>
                        </div>
                        {mem.description && (
                          <div className="mt-0.5 max-w-xs truncate text-[11px] text-slate-400">
                            {mem.description}
                          </div>
                        )}
                        {mem.duplicateWarning && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>Duplicate hash detected</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-300">
                        <div>{mem.category}</div>
                        {techCats.length > 0 && (
                          <div className="mt-0.5 text-[11px] text-[#A6E22E]">
                            {techCats.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        <div>{formatBytes(mem.originalSizeBytes)}</div>
                        <div className="text-[11px] text-slate-500">
                          {mem.pageCount || 1} {mem.pageCount === 1 ? 'page' : 'pages'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-300">
                        <div className="font-mono text-[11px]">
                          {mem.storageBackend || 'server_disk'}
                        </div>
                        {mem.contentHash && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                            SHA256: {mem.contentHash.slice(0, 14)}…
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(mem.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {confirmDeleteKey === mem.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => void handleDeleteMemoryFile(mem)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleInspectFileMemory(mem)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                              title="Inspect extracted pages"
                            >
                              <Eye className="h-3 w-3" />
                              Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadMemoryFile(mem)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                              title="Download intact original binary"
                            >
                              <Download className="h-3 w-3" />
                              Original
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(mem.id)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                              aria-label={`Delete ${filename}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {filteredStandalone.map((res) => (
                  <tr key={res.id} className="hover:bg-[#161E2E]/60">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 font-mono font-medium text-slate-100">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="max-w-[260px] truncate">{res.filename}</span>
                      </div>
                      {res.description && (
                        <div className="mt-0.5 max-w-xs truncate text-[11px] text-slate-400">
                          {res.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-slate-300">
                      {res.categories.join(', ') || 'Technical Resource'}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      <div>{formatBytes(res.sizeBytes)}</div>
                      <div className="text-[11px] text-slate-500">
                        {res.pages.length} {res.pages.length === 1 ? 'page' : 'pages'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-slate-400">
                      {res.indexingStatus}
                    </td>
                    <td className="px-4 py-3.5 text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(res.uploadedAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {confirmDeleteKey === res.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDeleteStandaloneResource(res.id)}
                            className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectTarget({ kind: 'resource', item: res })}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                          >
                            <Eye className="h-3 w-3" />
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(res.id)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                            aria-label={`Delete ${res.filename}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ResourceDetailModal
        target={inspectTarget}
        onClose={() => setInspectTarget(null)}
      />
    </div>
  );
}
