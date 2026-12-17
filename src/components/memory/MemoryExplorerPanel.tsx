import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Download,
  Edit3,
  FileDown,
  Folder,
  History,
  Link2,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  matchesTechnicalCategoryFilter,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import {
  deleteCloudMemoryRecord,
  downloadCloudFileBlob,
  updateCloudMemoryRecord,
} from '../../services/firestoreKnowledge';
import {
  deleteMemoryApi,
  exportMemoryBackupApi,
  getOriginalFileDownloadUrl,
  restoreMemoryVersionApi,
  searchMemoriesApi,
  updateMemoryApi,
} from '../../services/memoryApi';
import type {
  HybridKnowledgeSearchHit,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
  MemoryFolderSummary,
  MemoryVerificationLabel,
} from '../../types/memory';

export type ExplorerFilterChip =
  | 'all'
  | 'official'
  | 'methodologies'
  | 'experiences'
  | 'scripts_commands'
  | 'personal_notes'
  | 'exam_tips'
  | 'saved_solutions'
  | 'unverified';

interface MemoryExplorerPanelProps {
  memories: KnowledgeMemoryRecord[];
  folderSummaries: MemoryFolderSummary[];
  cloudUser: User | null;
  initialFilter?: ExplorerFilterChip;
  onRefresh: () => Promise<void>;
}

const FILTER_CHIPS: Array<{ id: ExplorerFilterChip; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'official', label: 'Official & Uploaded' },
  { id: 'methodologies', label: 'Methodologies' },
  { id: 'experiences', label: 'Lab Experiences' },
  { id: 'scripts_commands', label: 'Scripts & Commands' },
  { id: 'personal_notes', label: 'Personal Notes' },
  { id: 'exam_tips', label: 'Operational Tips' },
  { id: 'saved_solutions', label: 'Saved Solutions' },
  { id: 'unverified', label: 'Unverified' },
];

const VERIFICATION_OPTIONS: MemoryVerificationLabel[] = [
  '[ORIGINAL INPUT]',
  '[ORIGINAL UPLOADED FILE]',
  '[AI ANALYSIS]',
  '[OFFICIAL REFERENCE]',
  '[PERSONAL EXPERIENCE]',
  '[USER-CONFIRMED RESULT]',
  '[UNVERIFIED]',
];

export function MemoryExplorerPanel({
  memories,
  folderSummaries,
  cloudUser,
  initialFilter = 'all',
  onRefresh,
}: MemoryExplorerPanelProps) {
  const [selectedFolder, setSelectedFolder] = useState<MemoryCategoryFolder | 'all'>('all');
  const [selectedTechCategory, setSelectedTechCategory] = useState<string>('all');
  const [filterChip, setFilterChip] = useState<ExplorerFilterChip>(initialFilter);
  const [query, setQuery] = useState('');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'split' | 'original' | 'analysis'>('split');

  // Hybrid search hits from backend (full-text + vector)
  const [hybridHits, setHybridHits] = useState<HybridKnowledgeSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  // Edit / Append / Link / History states
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] =
    useState<MemoryCategoryFolder>('personal-notes');
  const [editOriginal, setEditOriginal] = useState('');
  const [editVerification, setEditVerification] =
    useState<MemoryVerificationLabel>('[UNVERIFIED]');
  const [appendText, setAppendText] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [showVersions, setShowVersions] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHybridHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchMemoriesApi({
          q: trimmed,
          category: selectedFolder,
          verification:
            filterChip === 'unverified' ? 'unverified' : 'all',
        });
        if (!cancelled) {
          setHybridHits(res.hits || []);
        }
      } catch {
        if (!cancelled) {
          setHybridHits([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, selectedFolder, filterChip]);

  const q = query.trim().toLowerCase();
  const hitByRecordId = new Map<string, HybridKnowledgeSearchHit>();
  for (const h of hybridHits) {
    if (!hitByRecordId.has(h.recordId)) {
      hitByRecordId.set(h.recordId, h);
    }
  }

  const filteredMemories = memories
    .filter((m) => {
      if (selectedFolder !== 'all' && m.category !== selectedFolder) {
        return false;
      }
      if (
        selectedTechCategory !== 'all' &&
        !matchesTechnicalCategoryFilter(selectedTechCategory, [
          ...m.tags,
          m.analysis.mainTopic,
          ...m.analysis.technicalConcepts,
        ])
      ) {
        return false;
      }
      if (filterChip === 'official') {
        const ok =
          m.provenance === 'official_exam_info' ||
          m.provenance === 'ec_council_material' ||
          m.recordType === 'uploaded_file' ||
          m.category === 'official-information' ||
          m.category === 'exam-instructions';
        if (!ok) return false;
      } else if (filterChip === 'methodologies' && m.category !== 'methodologies') {
        return false;
      } else if (
        filterChip === 'experiences' &&
        m.category !== 'lab-experiences' &&
        m.provenance !== 'practical_lab_experience'
      ) {
        return false;
      } else if (
        filterChip === 'scripts_commands' &&
        m.category !== 'scripts' &&
        m.category !== 'commands'
      ) {
        return false;
      } else if (filterChip === 'personal_notes' && m.category !== 'personal-notes') {
        return false;
      } else if (filterChip === 'exam_tips' && m.category !== 'exam-tips') {
        return false;
      } else if (filterChip === 'saved_solutions' && m.category !== 'saved-solutions') {
        return false;
      } else if (
        filterChip === 'unverified' &&
        m.verificationLabel !== '[UNVERIFIED]'
      ) {
        return false;
      }

      if (!q) {
        return true;
      }
      if (hitByRecordId.has(m.id)) {
        return true;
      }
      return (
        m.title.toLowerCase().includes(q) ||
        m.originalText.toLowerCase().includes(q) ||
        (m.originalFilename || '').toLowerCase().includes(q) ||
        m.analysis.mainTopic.toLowerCase().includes(q) ||
        m.analysis.aiSummary.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q)) ||
        m.analysis.commandsIdentified.some((c) => c.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (!q) return 0;
      const sa = hitByRecordId.get(a.id)?.score ?? 0;
      const sb = hitByRecordId.get(b.id)?.score ?? 0;
      return sb - sa;
    });

  const activeMemory =
    filteredMemories.find((m) => m.id === selectedMemoryId) ||
    filteredMemories[0] ||
    null;

  const activeHit = activeMemory ? hitByRecordId.get(activeMemory.id) : undefined;

  const beginEdit = (mem: KnowledgeMemoryRecord) => {
    setEditTitle(mem.title);
    setEditCategory(mem.category);
    setEditOriginal(mem.originalText);
    setEditVerification(mem.verificationLabel);
    setEditing(true);
    setStatusMsg(null);
  };

  const handleSaveEdit = async () => {
    if (!activeMemory) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const { memory: updated } = await updateMemoryApi(activeMemory.id, {
        title: editTitle.trim(),
        category: editCategory,
        originalText: editOriginal,
        verificationLabel: editVerification,
      });
      if (cloudUser && cloudUser.emailVerified) {
        await updateCloudMemoryRecord({
          uid: cloudUser.uid,
          previous: activeMemory,
          updated,
          changeNote: 'Edited record in Knowledge Explorer',
        });
      }
      setEditing(false);
      setStatusMsg('Saved updated entry and archived previous immutable version.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAppendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMemory || !appendText.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const { memory: updated } = await updateMemoryApi(activeMemory.id, {
        appendNote: appendText.trim(),
      });
      if (cloudUser && cloudUser.emailVerified) {
        await updateCloudMemoryRecord({
          uid: cloudUser.uid,
          previous: activeMemory,
          updated,
          changeNote: 'Appended addendum note',
        });
      }
      setAppendText('');
      setStatusMsg('Appended addendum and archived prior version.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAddManualLink = async () => {
    if (!activeMemory || !linkTargetId) return;
    const target = memories.find((m) => m.id === linkTargetId);
    if (!target) return;
    setBusy(true);
    try {
      const { memory: updated } = await updateMemoryApi(activeMemory.id, {
        addLink: {
          targetType: 'memory',
          targetId: target.id,
          targetTitle: target.title,
          reason: 'Manually linked in Knowledge Explorer',
          score: 1,
        },
      });
      if (cloudUser && cloudUser.emailVerified) {
        await updateCloudMemoryRecord({
          uid: cloudUser.uid,
          previous: activeMemory,
          updated,
          changeNote: `Linked to ${target.title}`,
        });
      }
      setLinkTargetId('');
      setStatusMsg(`Linked to "${target.title}".`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (!activeMemory) return;
    setBusy(true);
    try {
      const { memory: restored } = await restoreMemoryVersionApi(
        activeMemory.id,
        versionNumber,
      );
      if (cloudUser && cloudUser.emailVerified) {
        await updateCloudMemoryRecord({
          uid: cloudUser.uid,
          previous: activeMemory,
          updated: restored,
          changeNote: `Restored version v${versionNumber}`,
        });
      }
      setStatusMsg(`Restored version v${versionNumber} (current version archived).`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      try {
        await deleteMemoryApi(id);
      } catch {
        // Record may exist only in Cloud Firestore after restart
      }
      if (cloudUser && cloudUser.emailVerified) {
        await deleteCloudMemoryRecord(cloudUser.uid, id);
      }
      setConfirmDeleteId(null);
      setSelectedMemoryId('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadOriginalBinary = async (mem: KnowledgeMemoryRecord) => {
    setStatusMsg(null);
    if (mem.storageBackend === 'firebase_storage' && mem.storageDownloadUrl) {
      const a = document.createElement('a');
      a.href = mem.storageDownloadUrl;
      a.download = mem.originalFilename || `${mem.slug}.bin`;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    if (mem.storageBackend === 'firestore_inline' && cloudUser) {
      const ok = await downloadCloudFileBlob(
        mem.id,
        mem.originalFilename || `${mem.slug}.bin`,
        mem.originalMimeType || 'application/octet-stream',
      );
      if (ok) {
        return;
      }
    }

    const a = document.createElement('a');
    a.href = getOriginalFileDownloadUrl(mem.id);
    a.download = mem.originalFilename || `${mem.slug}.bin`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleExportSingle = (mem: KnowledgeMemoryRecord) => {
    const content = [
      `# ${mem.title}`,
      `Category: ${mem.category} | Status: ${mem.verificationLabel}`,
      `Source: ${mem.sourceInfo || 'Direct entry'}`,
      `Storage: ${mem.storageBackend || 'server_disk'} (${mem.originalFilePath})`,
      '',
      '## [ORIGINAL INPUT]',
      mem.originalText,
      '',
      '## [AI ANALYSIS]',
      mem.analysis.aiSummary,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${mem.slug}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportBackup = async () => {
    const backup = await exportMemoryBackupApi();
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nemotron-knowledge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Top Hybrid Search & Filter Bar */}
      <div className="space-y-3 rounded-xl border border-slate-800/80 bg-[#111723] p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Hybrid full-text + semantic vector search (e.g. 'smb enumeration port 445', filename, command, concept)..."
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by technical category"
            value={selectedTechCategory}
            onChange={(e) => setSelectedTechCategory(e.target.value)}
            className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
          >
            <option value="all">All Technical Categories</option>
            {TECHNICAL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export Knowledge Backup
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {FILTER_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  filterChip === chip.id
                    ? 'bg-[#76B900] text-[#081004]'
                    : 'bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
          {q && (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {searching
                ? 'Searching hybrid index...'
                : `${hybridHits.length} ranked hit(s)`}
            </span>
          )}
        </div>
      </div>

      {/* 3-Column Explorer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Folders */}
        <aside className="rounded-xl border border-slate-800/80 bg-[#111723] p-3 lg:col-span-3">
          <div className="mb-2 px-2 text-xs font-semibold text-slate-300">
            Knowledge Categories
          </div>
          <div className="space-y-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedFolder('all')}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left ${
                selectedFolder === 'all'
                  ? 'bg-[#172133] text-white'
                  : 'text-slate-400 hover:bg-[#151D2C]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="h-3.5 w-3.5 text-[#76B900]" />
                <span>All Categories</span>
              </span>
              <span className="font-mono tabular-nums">{memories.length}</span>
            </button>

            {folderSummaries.map((f) => (
              <button
                key={f.folder}
                type="button"
                onClick={() => setSelectedFolder(f.folder)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                  selectedFolder === f.folder
                    ? 'bg-[#172133] text-white'
                    : 'text-slate-400 hover:bg-[#151D2C]'
                }`}
              >
                <span className="truncate">{f.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {f.count}
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* Entries List */}
        <div className="max-h-[75vh] space-y-2 overflow-y-auto rounded-xl border border-slate-800/80 bg-[#111723] p-3 lg:col-span-3">
          <div className="px-1 text-xs font-semibold text-slate-300 tabular-nums">
            Records ({filteredMemories.length})
          </div>
          {filteredMemories.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No saved knowledge entries match this query or filter.
            </div>
          ) : (
            filteredMemories.map((mem) => {
              const hit = hitByRecordId.get(mem.id);
              return (
                <button
                  key={mem.id}
                  type="button"
                  onClick={() => {
                    setSelectedMemoryId(mem.id);
                    setEditing(false);
                    setShowVersions(false);
                    setStatusMsg(null);
                  }}
                  className={`block w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                    activeMemory?.id === mem.id
                      ? 'border-[#76B900]/70 bg-[#172133]'
                      : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
                  }`}
                >
                  <div className="truncate font-medium text-slate-100">{mem.title}</div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                    <span className="truncate">{mem.verificationLabel}</span>
                    <span className="shrink-0 tabular-nums">
                      {mem.pageCount && mem.pageCount > 1
                        ? `${mem.pageCount}p · v${mem.versions.length + 1}`
                        : `v${mem.versions.length + 1}`}
                    </span>
                  </div>
                  {hit && (
                    <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-[#76B900] tabular-nums">
                      <span>
                        {hit.pageNumber ? `Match p.${hit.pageNumber}` : 'Match'}
                      </span>
                      <span>
                        FT {hit.fullTextScore.toFixed(1)} · Vec {hit.vectorScore.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {mem.conflicts.length > 0 && (
                    <div className="mt-1 text-[11px] text-amber-300">
                      Conflict notice ({mem.conflicts.length})
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Memory Record Viewer & Editor */}
        <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-5 text-xs lg:col-span-6">
          {!activeMemory ? (
            <div className="py-12 text-center text-slate-500">
              Select a saved knowledge record to inspect its original text or file, structured AI analysis, relationships, and version history.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Header & Actions */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span className="text-slate-200">{activeMemory.verificationLabel}</span>
                    <span>·</span>
                    <span>{activeMemory.category}</span>
                    <span>·</span>
                    <span>{activeMemory.storageBackend || 'server_disk'}</span>
                    <span>·</span>
                    <span className="tabular-nums">
                      Updated {new Date(activeMemory.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  <h3 className="mt-1 font-display text-base font-semibold text-slate-100">
                    {activeMemory.title}
                  </h3>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 break-all">
                    {activeMemory.storagePath || activeMemory.originalFilePath}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {activeMemory.originalFilename && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadOriginalBinary(activeMemory)}
                      className="inline-flex items-center gap-1 rounded border border-[#76B900]/40 bg-[#161E2E] px-2.5 py-1.5 text-[#76B900] hover:bg-slate-800"
                    >
                      <FileDown className="h-3 w-3" />
                      Original File
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => beginEdit(activeMemory)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVersions((v) => !v)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800 tabular-nums"
                  >
                    <History className="h-3 w-3" />
                    History ({activeMemory.versions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSingle(activeMemory)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    MD
                  </button>
                  {confirmDeleteId === activeMemory.id ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDelete(activeMemory.id)}
                        className="rounded bg-red-600 px-2.5 py-1.5 font-medium text-white hover:bg-red-500"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded border border-slate-700 px-2 py-1.5 text-slate-300"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeMemory.id)}
                      className="rounded border border-slate-800 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                      aria-label="Delete memory record"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {activeHit && (
                <div className="rounded-lg border border-[#76B900]/30 bg-[#0B0F17] p-3 text-[11px]">
                  <div className="flex items-center justify-between font-mono text-[#76B900]">
                    <span>
                      Matched {activeHit.pageNumber ? `Page ${activeHit.pageNumber}` : 'Section'} ({activeHit.sectionHeading})
                    </span>
                    <span className="tabular-nums">
                      Score {activeHit.score.toFixed(2)} (FT {activeHit.fullTextScore.toFixed(2)} · Vec {activeHit.vectorScore.toFixed(2)})
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">{activeHit.excerpt}</p>
                </div>
              )}

              {statusMsg && (
                <div className="text-xs text-[#76B900]" role="status">
                  {statusMsg}
                </div>
              )}

              {/* Conflict Banner */}
              {activeMemory.conflicts.length > 0 && (
                <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-amber-100">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    <span>Conflicting Information Detected (Both Versions Kept)</span>
                  </div>
                  {activeMemory.conflicts.map((c) => (
                    <div key={c.conflictingMemoryId} className="text-[11px]">
                      <span className="font-medium">{c.conflictingTitle}:</span>{' '}
                      {c.conflictSummary}
                    </div>
                  ))}
                </div>
              )}

              {/* Version History Drawer */}
              {showVersions && (
                <div className="space-y-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                  <div className="font-semibold text-slate-200">
                    Archived Version History (Recoverable)
                  </div>
                  {activeMemory.versions.length === 0 ? (
                    <div className="text-slate-500">
                      No previous edits yet (still on initial v1).
                    </div>
                  ) : (
                    activeMemory.versions
                      .slice()
                      .reverse()
                      .map((v) => (
                        <div
                          key={v.versionNumber}
                          className="flex items-center justify-between gap-2 border-b border-slate-800/70 py-2 last:border-0"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-200 tabular-nums">
                              v{v.versionNumber} · {v.changeNote}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              {new Date(v.savedAt).toLocaleString()} · {v.originalText.slice(0, 80)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRestoreVersion(v.versionNumber)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800 shrink-0"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restore
                          </button>
                        </div>
                      ))
                  )}
                </div>
              )}

              {editing ? (
                <div className="space-y-3 rounded-lg border border-slate-700 bg-[#0B0F17] p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="rounded border border-slate-800 bg-[#111723] px-3 py-1.5 text-xs text-slate-100"
                    />
                    <select
                      value={editCategory}
                      onChange={(e) =>
                        setEditCategory(e.target.value as MemoryCategoryFolder)
                      }
                      className="rounded border border-slate-800 bg-[#111723] px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      {folderSummaries.map((f) => (
                        <option key={f.folder} value={f.folder}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editVerification}
                      onChange={(e) =>
                        setEditVerification(e.target.value as MemoryVerificationLabel)
                      }
                      className="rounded border border-slate-800 bg-[#111723] px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      {VERIFICATION_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={7}
                    value={editOriginal}
                    onChange={(e) => setEditOriginal(e.target.value)}
                    className="w-full rounded border border-slate-800 bg-[#111723] p-3 font-mono text-xs text-slate-100"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded border border-slate-700 px-3 py-1.5 text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveEdit()}
                      className="rounded bg-[#76B900] px-3.5 py-1.5 font-semibold text-[#081004]"
                    >
                      {busy ? 'Saving...' : 'Save New Version'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* View Toggle */}
                  <div className="flex gap-1 rounded-lg bg-[#0B0F17] p-1">
                    {(
                      [
                        ['split', 'Original + Analysis'],
                        ['original', '[ORIGINAL INPUT] Only'],
                        ['analysis', '[AI ANALYSIS] Only'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setViewMode(id)}
                        className={`flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                          viewMode === id
                            ? 'bg-[#172133] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {(viewMode === 'split' || viewMode === 'original') && (
                    <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                      <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-[#76B900]">
                        <span>
                          {activeMemory.originalFilename
                            ? `[ORIGINAL UPLOADED FILE] ${activeMemory.originalFilename}`
                            : '[ORIGINAL INPUT] Exact Submitted Text'}
                        </span>
                        <span className="text-slate-500">
                          {activeMemory.sourceInfo || 'Direct entry'}
                        </span>
                      </div>
                      <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-200">
                        {activeMemory.originalText}
                      </pre>
                    </div>
                  )}

                  {(viewMode === 'split' || viewMode === 'analysis') && (
                    <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                      <div className="font-mono text-[11px] text-sky-300">
                        [AI ANALYSIS] Structured Extraction ({activeMemory.analysis.mainTopic})
                      </div>
                      <p className="text-slate-300">{activeMemory.analysis.aiSummary}</p>

                      {activeMemory.analysis.importantFacts.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Important Facts</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.importantFacts.map((fact) => (
                              <li key={fact}>{fact}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeMemory.analysis.methodologiesIdentified.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Methodologies</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.methodologiesIdentified.map((m) => (
                              <li key={m}>{m}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeMemory.analysis.procedures.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Procedures</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.procedures.map((p) => (
                              <li key={p}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeMemory.analysis.commandsIdentified.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Commands & Scripts</div>
                          <div className="mt-1 space-y-1 font-mono text-[11px] text-[#76B900]">
                            {activeMemory.analysis.commandsIdentified.map((cmd) => (
                              <div key={cmd}>{cmd}</div>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeMemory.analysis.prerequisites.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Prerequisites</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.prerequisites.map((pre) => (
                              <li key={pre}>{pre}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeMemory.analysis.warnings.length > 0 && (
                        <div>
                          <div className="font-medium text-amber-300">Warnings</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.warnings.map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeMemory.analysis.importantDates.length > 0 && (
                        <div>
                          <div className="font-medium text-slate-200">Important Dates & Windows</div>
                          <ul className="mt-1 list-disc pl-4 text-slate-300">
                            {activeMemory.analysis.importantDates.map((d) => (
                              <li key={d}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Linked Memories & Manual Linker */}
              <div className="space-y-2 border-t border-slate-800/80 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">
                    Connected Memories & Resources ({activeMemory.links.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      className="rounded border border-slate-800 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="">Link another entry...</option>
                      {memories
                        .filter((m) => m.id !== activeMemory.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!linkTargetId || busy}
                      onClick={() => void handleAddManualLink()}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1 text-[11px] text-slate-200 disabled:opacity-40"
                    >
                      <Link2 className="h-3 w-3" />
                      Link
                    </button>
                  </div>
                </div>

                {activeMemory.links.length > 0 && (
                  <div className="space-y-1">
                    {activeMemory.links.map((link) => (
                      <div
                        key={`${link.targetType}-${link.targetId}`}
                        className="flex items-center justify-between rounded bg-[#0B0F17] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="text-slate-200">
                          [{link.targetType}] {link.targetTitle}
                        </span>
                        <span className="text-slate-500">{link.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Append Addendum */}
              <form
                onSubmit={handleAppendNote}
                className="flex gap-2 border-t border-slate-800/80 pt-3"
              >
                <input
                  type="text"
                  value={appendText}
                  onChange={(e) => setAppendText(e.target.value)}
                  placeholder="Append additional observation or lab update (preserves original above)..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!appendText.trim() || busy}
                  className="rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  Append Note
                </button>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
