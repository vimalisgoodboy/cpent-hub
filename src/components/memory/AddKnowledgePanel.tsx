import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  FileText,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import {
  mergeTechnicalCategoryTag,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import { saveRecordAndChunksToFirestore } from '../../services/firestoreKnowledge';
import {
  createMemoryApi,
  uploadMemoryFilesApi,
  type UploadedMemoryResult,
} from '../../services/memoryApi';
import type {
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryProvenanceType,
} from '../../types/memory';

interface AddKnowledgePanelProps {
  relatedDocuments: Array<{ id: string; filename: string; fileType: string }>;
  relatedProjects: Array<{ id: string; name: string; domain: string }>;
  cloudUser: User | null;
  initialMode?: 'paste_text' | 'upload_files' | 'manual_entry';
  onSaved: () => Promise<void>;
}

type InputMethod = 'paste_text' | 'upload_files' | 'manual_entry';

const CATEGORY_OPTIONS: Array<{ id: MemoryCategoryFolder; label: string }> = [
  { id: 'methodologies', label: 'Methodologies' },
  { id: 'commands', label: 'Commands' },
  { id: 'scripts', label: 'Scripts' },
  { id: 'lab-experiences', label: 'Lab Experiences' },
  { id: 'personal-notes', label: 'Personal Notes' },
  { id: 'important-observations', label: 'Important Observations' },
  { id: 'saved-solutions', label: 'Saved Solutions' },
  { id: 'official-information', label: 'Official Documentation' },
  { id: 'exam-instructions', label: 'Scope & Rules' },
  { id: 'exam-tips', label: 'Operational Tips' },
];

const PROVENANCE_OPTIONS: Array<{ id: MemoryProvenanceType; label: string }> = [
  { id: 'technical_reference', label: 'Technical reference' },
  { id: 'practical_lab_experience', label: 'Practical lab experience' },
  { id: 'personal_notes', label: 'Personal notes' },
  { id: 'official_exam_info', label: 'Scope & rules documentation' },
  { id: 'ec_council_material', label: 'Vendor / official manual' },
  { id: 'instructor_provided', label: 'Team / mentor guidance' },
  { id: 'unverified_observation', label: 'Unverified observation' },
];

export function AddKnowledgePanel({
  relatedDocuments,
  relatedProjects,
  cloudUser,
  initialMode = 'paste_text',
  onSaved,
}: AddKnowledgePanelProps) {
  const [inputMethod, setInputMethod] = useState<InputMethod>(initialMode);
  const [title, setTitle] = useState('');
  const [originalText, setOriginalText] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<MemoryCategoryFolder>(
    initialMode === 'manual_entry' ? 'personal-notes' : 'methodologies',
  );
  const [technicalCategory, setTechnicalCategory] = useState<string>('');
  const [provenance, setProvenance] =
    useState<MemoryProvenanceType>('personal_notes');
  const [tagsText, setTagsText] = useState('');
  const [sourceInfo, setSourceInfo] = useState('');
  const [relatedProjectId, setRelatedProjectId] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedRecord, setSavedRecord] = useState<KnowledgeMemoryRecord | null>(null);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);
  const [storageWarnings, setStorageWarnings] = useState<string[]>([]);

  // File upload sub-mode
  const [files, setFiles] = useState<File[]>([]);
  const [fileDesc, setFileDesc] = useState('');
  const [fileCategory, setFileCategory] = useState<MemoryCategoryFolder | ''>('');
  const [fileSource, setFileSource] = useState('');
  const [uploadResults, setUploadResults] = useState<UploadedMemoryResult[]>([]);

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const handleSaveMemory = async (runAiAnalysis: boolean) => {
    if (!title.trim()) {
      setError('Enter a clear title for this knowledge record.');
      return;
    }
    if (!originalText.trim()) {
      setError('Enter or paste the knowledge text, commands, or notes to save.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSavedRecord(null);
    setCloudStatusMsg(null);
    setStorageWarnings([]);

    try {
      const parsedTags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const tags = mergeTechnicalCategoryTag(parsedTags, technicalCategory);

      const { memory, chunks } = await createMemoryApi({
        title: title.trim(),
        originalText,
        description: description.trim(),
        category,
        provenance,
        recordType: inputMethod === 'manual_entry' ? 'manual_note' : 'pasted_text',
        tags,
        sourceInfo: sourceInfo.trim(),
        relatedProjectId: relatedProjectId || undefined,
        relatedDocumentIds: selectedDocIds,
        runAiAnalysis,
      });

      let finalRecord = memory;
      if (cloudUser && cloudUser.emailVerified) {
        const synced = await saveRecordAndChunksToFirestore({
          uid: cloudUser.uid,
          record: memory,
          chunks: chunks || [],
        });
        finalRecord = synced.record;
        setCloudStatusMsg('Synced permanently to Cloud Firestore + hybrid vector index.');
      } else {
        setCloudStatusMsg(
          'Saved to server disk. Sign in with Google in the sidebar to replicate to Cloud Firestore.',
        );
      }

      setSavedRecord(finalRecord);
      setTitle('');
      setOriginalText('');
      setDescription('');
      setTagsText('');
      setSourceInfo('');
      setSelectedDocIds([]);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save knowledge entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadFiles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) {
      setError('Select one or more files to upload.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setUploadResults([]);
    setCloudStatusMsg(null);
    setStorageWarnings([]);

    try {
      const mergedFileTags = mergeTechnicalCategoryTag(
        tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        technicalCategory,
      ).join(', ');

      const res = await uploadMemoryFilesApi({
        files,
        description: fileDesc.trim() || undefined,
        category: fileCategory || undefined,
        provenance: provenance === 'personal_notes' ? 'technical_reference' : provenance,
        sourceInfo: fileSource.trim() || undefined,
        tags: mergedFileTags || undefined,
        relatedProjectId: relatedProjectId || undefined,
      });

      const warnings: string[] = [];
      const syncedResults: UploadedMemoryResult[] = [];

      for (let i = 0; i < res.results.length; i += 1) {
        const item = res.results[i];
        const rawFile = files[i] || files.find((f) => f.name === item.memory.originalFilename);
        if (item.duplicateWarning) {
          warnings.push(`${item.memory.title}: ${item.duplicateWarning}`);
        }

        if (cloudUser && cloudUser.emailVerified) {
          try {
            const synced = await saveRecordAndChunksToFirestore({
              uid: cloudUser.uid,
              record: item.memory,
              chunks: item.chunks,
              rawFile,
            });
            if (synced.storageWarning) {
              warnings.push(`${item.memory.title}: ${synced.storageWarning}`);
            }
            syncedResults.push({ ...item, memory: synced.record });
          } catch (cloudErr) {
            warnings.push(
              `${item.memory.title}: Firestore sync failed (${cloudErr instanceof Error ? cloudErr.message : String(cloudErr)}).`,
            );
            syncedResults.push(item);
          }
        } else {
          syncedResults.push(item);
        }
      }

      setUploadResults(syncedResults);
      setStorageWarnings(warnings);
      setCloudStatusMsg(
        cloudUser && cloudUser.emailVerified
          ? `Processed ${syncedResults.length} file(s) and synced metadata/chunks to Cloud Firestore.`
          : `Processed ${syncedResults.length} file(s) on server disk. Sign in with Google to sync permanently to Cloud Firestore.`,
      );
      setFiles([]);
      setFileDesc('');
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Input Method Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800/80 bg-[#111723] p-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Add Permanent Knowledge
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Original submissions and uploaded files are preserved intact alongside separate structured AI analysis and hybrid search chunks.
          </p>
        </div>

        <div className="flex gap-1 rounded-lg bg-[#0B0F17] p-1">
          {(
            [
              ['paste_text', 'Paste Text'],
              ['upload_files', 'Upload Files'],
              ['manual_entry', 'Create Manually'],
            ] as Array<[InputMethod, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setInputMethod(id);
                setError(null);
                if (id === 'manual_entry' && category === 'exam-instructions') {
                  setCategory('personal-notes');
                }
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                inputMethod === id
                  ? 'bg-[#172133] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {inputMethod === 'upload_files' ? (
        <form
          onSubmit={handleUploadFiles}
          className="space-y-4 rounded-xl border border-slate-800/80 bg-[#111723] p-6"
        >
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-[#0B0F17] px-6 py-8 text-center hover:border-slate-500">
            <Upload className="h-6 w-6 text-[#76B900]" />
            <span className="mt-2 text-xs font-medium text-slate-200">
              Upload PDFs, DOCX, TXT, Markdown, CSV, JSON, scripts (.py/.sh/.ps1), or screenshots (OCR)
            </span>
            <span className="mt-1 text-[11px] text-slate-500">
              Preserves original binary bytes, page numbers, AI analysis, and hybrid full-text + vector index.
            </span>
            <input
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="sr-only"
            />
          </label>

          {files.length > 0 && (
            <div className="space-y-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs text-slate-300">
              {files.map((f) => (
                <div
                  key={`${f.name}-${f.size}`}
                  className="flex justify-between border-b border-slate-800/60 py-1 font-mono last:border-0"
                >
                  <span className="truncate">{f.name}</span>
                  <span className="text-slate-500 tabular-nums">
                    {Math.max(1, Math.round(f.size / 1024))} KB
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="kb-file-category"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Category Folder (Optional)
              </label>
              <select
                id="kb-file-category"
                value={fileCategory}
                onChange={(e) =>
                  setFileCategory(e.target.value as MemoryCategoryFolder | '')
                }
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                <option value="">Auto-detect from file</option>
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="kb-file-source"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Source / Origin
              </label>
              <input
                id="kb-file-source"
                type="text"
                value={fileSource}
                onChange={(e) => setFileSource(e.target.value)}
                placeholder="e.g., Internal AD Playbook, Tool Docs"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="kb-file-tech-cat"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Technical Category (Optional)
              </label>
              <select
                id="kb-file-tech-cat"
                value={technicalCategory}
                onChange={(e) => setTechnicalCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                <option value="">None specified</option>
                {TECHNICAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="kb-file-desc"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Description
            </label>
            <input
              id="kb-file-desc"
              type="text"
              value={fileDesc}
              onChange={(e) => setFileDesc(e.target.value)}
              placeholder="Target service, technical domain, or lab notes"
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-50"
            >
              {submitting ? 'Preserving & Indexing Files...' : 'Upload, Analyse & Store Permanently'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-5 rounded-xl border border-slate-800/80 bg-[#111723] p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="mem-title"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Title
              </label>
              <input
                id="mem-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  inputMethod === 'manual_entry'
                    ? 'e.g., Active Directory Kerberoasting Observations'
                    : 'e.g., Chisel SOCKS5 Pivoting Command & Syntax'
                }
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mem-category"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Knowledge Folder
              </label>
              <select
                id="mem-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategoryFolder)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="mem-tech-category"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Technical Category (Optional)
              </label>
              <select
                id="mem-tech-category"
                value={technicalCategory}
                onChange={(e) => setTechnicalCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                <option value="">None specified</option>
                {TECHNICAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="mem-provenance"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Source Classification
              </label>
              <select
                id="mem-provenance"
                value={provenance}
                onChange={(e) => setProvenance(e.target.value as MemoryProvenanceType)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                {PROVENANCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="mem-source"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Source Attribution
              </label>
              <input
                id="mem-source"
                type="text"
                value={sourceInfo}
                onChange={(e) => setSourceInfo(e.target.value)}
                placeholder="e.g., Internal Lab 04, Tool Documentation, Runbook"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mem-desc"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Optional Description
              </label>
              <input
                id="mem-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short context note for Knowledge Base"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mem-tags"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Tags (comma-separated)
              </label>
              <input
                id="mem-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="e.g., smb, port-445, pivoting, kerberoasting"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mem-project"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Related Project (Optional)
              </label>
              <select
                id="mem-project"
                value={relatedProjectId}
                onChange={(e) => setRelatedProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              >
                <option value="">None (Global Knowledge Base)</option>
                {relatedProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-slate-300">
                Related Indexed Documents
              </span>
              {relatedDocuments.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-500">
                  No uploaded documents yet (automatic linking still matches future uploads).
                </div>
              ) : (
                <div className="max-h-24 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-2 text-xs">
                  {relatedDocuments.map((doc) => (
                    <label
                      key={doc.id}
                      className="flex cursor-pointer items-center gap-2 text-slate-300"
                    >
                      <input
                        type="checkbox"
                        checked={selectedDocIds.includes(doc.id)}
                        onChange={() => toggleDoc(doc.id)}
                        className="accent-[#76B900]"
                      />
                      <span className="truncate font-mono text-[11px]">{doc.filename}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="mem-body"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Knowledge Content (Plain Text, Markdown, Commands, Scripts, or Technical Notes)
            </label>
            <textarea
              id="mem-body"
              rows={11}
              value={originalText}
              onChange={(e) => setOriginalText(e.target.value)}
              placeholder="Paste technical procedures, commands, scripts, target observations, or lab solutions. Your original text is preserved verbatim..."
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-4 py-3 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveMemory(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Save to Knowledge Base
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveMemory(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {submitting ? 'Analysing & Saving...' : 'Analyse and Save'}
            </button>
          </div>
        </div>
      )}

      {cloudStatusMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#111723] px-4 py-3 text-xs text-slate-200">
          <Cloud className="h-4 w-4 shrink-0 text-[#76B900]" />
          <span>{cloudStatusMsg}</span>
        </div>
      )}

      {storageWarnings.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Storage & Duplicate Notices</span>
          </div>
          {storageWarnings.map((w, i) => (
            <p key={i} className="leading-relaxed">
              {w}
            </p>
          ))}
        </div>
      )}

      {uploadResults.length > 0 && (
        <div className="space-y-2 rounded-xl border border-slate-700 bg-[#111723] p-5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <CheckCircle2 className="h-4 w-4 text-[#76B900]" />
            <span>Uploaded & Permanently Stored Files ({uploadResults.length})</span>
          </div>
          <div className="space-y-2">
            {uploadResults.map((item) => (
              <div
                key={item.memory.id}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-100">
                    {item.memory.originalFilename || item.memory.title}
                  </span>
                  <span className="text-[#76B900] tabular-nums">
                    {item.memory.pageCount || 1} page(s) · {item.chunks.length} chunk(s) ·{' '}
                    {item.memory.storageBackend || 'server_disk'}
                  </span>
                </div>
                <p className="mt-1 text-slate-300">{item.memory.analysis.aiSummary}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {savedRecord && (
        <div className="space-y-3 rounded-xl border border-slate-700 bg-[#111723] p-5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <CheckCircle2 className="h-4 w-4 text-[#76B900]" />
              <span>Permanent Knowledge Record Saved: {savedRecord.title}</span>
            </div>
            <span className="font-mono text-[11px] text-slate-300">
              {savedRecord.verificationLabel}
            </span>
          </div>

          {savedRecord.duplicateWarning && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5 text-amber-200">
              {savedRecord.duplicateWarning}
            </div>
          )}

          <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] p-3 font-mono text-[11px] text-slate-300">
            <div>Original: {savedRecord.originalFilePath}</div>
            <div>Analysis: {savedRecord.analysisFilePath}</div>
            <div>Metadata: {savedRecord.metadataFilePath}</div>
          </div>

          <p className="text-slate-300">{savedRecord.analysis.aiSummary}</p>

          {savedRecord.links.length > 0 && (
            <div className="text-slate-400">
              <span className="font-medium text-slate-200">
                Linked Entries ({savedRecord.links.length}):
              </span>{' '}
              {savedRecord.links.map((l) => l.targetTitle).join(' · ')}
            </div>
          )}

          {savedRecord.conflicts.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold">
                  Conflict / Overlap Detected (Both Original Entries Preserved)
                </div>
                {savedRecord.conflicts.map((c) => (
                  <p key={c.conflictingMemoryId} className="mt-1">
                    {c.conflictSummary}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
