import type { User } from 'firebase/auth';
import { Cloud, Code2, Database, FileText, Image, LogIn, Table2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { firebaseProjectId, firebaseStorageBucket } from '../../firebase';
import { loadCloudKnowledgeRecords } from '../../services/firestoreKnowledge';
import {
  fetchMemoryWorkspace,
  type MemoryWorkspaceSnapshot,
} from '../../services/memoryApi';
import type { KnowledgeMemoryRecord } from '../../types/memory';
import type { ResearchProject } from '../../types/workspace';
import { AddKnowledgePanel } from '../memory/AddKnowledgePanel';
import { MemoryExplorerPanel, type ExplorerFilterChip } from '../memory/MemoryExplorerPanel';

interface KnowledgeBaseViewProps {
  activeProject: ResearchProject | null;
  cloudUser: User | null;
  cloudConnected: boolean;
  onSignInGoogle: () => Promise<void>;
}

type MemoryCentreTab =
  | 'add'
  | 'upload'
  | 'explorer'
  | 'methodologies'
  | 'scripts_commands'
  | 'notes_labs'
  | 'formats';

const CATEGORY_LABELS: Record<string, string> = {
  'official-information': 'Official Documentation',
  'exam-instructions': 'Scope & Rules',
  methodologies: 'Methodologies',
  commands: 'Commands',
  scripts: 'Scripts',
  'lab-experiences': 'Lab Experiences',
  'personal-notes': 'Personal Notes',
  'exam-tips': 'Operational Tips',
  'important-observations': 'Important Observations',
  'saved-solutions': 'Saved Solutions',
};

const SUPPORTED_FORMATS = [
  {
    format: 'PDF Documents',
    extensions: '.pdf',
    extraction: 'Page-preserving text extraction with explicit page number mapping + intact binary archive.',
    icon: FileText,
  },
  {
    format: 'Word Documents',
    extensions: '.docx',
    extraction: 'Section and heading structural parsing for security policies, manuals, and reports.',
    icon: FileText,
  },
  {
    format: 'Text & Markdown',
    extensions: '.txt, .md',
    extraction: 'Heading-aware chunking and permanent Markdown + Firestore knowledge storage.',
    icon: FileText,
  },
  {
    format: 'Structured Tables',
    extensions: '.csv, .json',
    extraction: 'Schema-preserving indexing for vulnerability exports, CVE logs, and metadata.',
    icon: Table2,
  },
  {
    format: 'Source Code & Scripts',
    extensions: '.py, .sh, .ps1, .js, .ts',
    extraction: 'Intact source preservation + line-numbered indexing and command/risk extraction.',
    icon: Code2,
  },
  {
    format: 'Security Artifacts & Screenshots',
    extensions: '.png, .jpg, .webp',
    extraction: 'Tesseract OCR text extraction with intact original image storage.',
    icon: Image,
  },
];

function mergeMemoryLists(
  cloudMemories: KnowledgeMemoryRecord[],
  localMemories: KnowledgeMemoryRecord[],
): KnowledgeMemoryRecord[] {
  const byId = new Map<string, KnowledgeMemoryRecord>();
  for (const m of localMemories) {
    byId.set(m.id, m);
  }
  for (const m of cloudMemories) {
    const existing = byId.get(m.id);
    if (!existing) {
      byId.set(m.id, m);
    } else {
      byId.set(m.id, {
        ...existing,
        ...m,
        versions: m.versions.length >= existing.versions.length ? m.versions : existing.versions,
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function KnowledgeBaseView({
  activeProject,
  cloudUser,
  cloudConnected,
  onSignInGoogle,
}: KnowledgeBaseViewProps) {
  const [tab, setTab] = useState<MemoryCentreTab>('add');
  const [snapshot, setSnapshot] = useState<MemoryWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  const loadMemoryData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCloudNotice(null);
    try {
      const serverData = await fetchMemoryWorkspace();
      let mergedMemories = serverData.memories;

      if (cloudUser && cloudUser.emailVerified) {
        try {
          const cloudRecords = await loadCloudKnowledgeRecords(cloudUser.uid);
          mergedMemories = mergeMemoryLists(cloudRecords, serverData.memories);
        } catch (cloudErr) {
          setCloudNotice(
            cloudErr instanceof Error
              ? `Cloud Firestore sync notice: ${cloudErr.message}`
              : 'Unable to load Cloud Firestore records right now; showing server records.',
          );
        }
      }

      const folderCounts = new Map<string, number>();
      for (const f of serverData.folderSummaries) {
        folderCounts.set(f.folder, 0);
      }
      for (const m of mergedMemories) {
        folderCounts.set(m.category, (folderCounts.get(m.category) || 0) + 1);
      }

      const folderSummaries = serverData.folderSummaries.map((f) => ({
        ...f,
        label: CATEGORY_LABELS[f.folder] || f.label,
        count: folderCounts.get(f.folder) || 0,
      }));

      setSnapshot({
        ...serverData,
        memories: mergedMemories,
        folderSummaries,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load Knowledge & Memory Centre.',
      );
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadMemoryData();
  }, [loadMemoryData]);

  const explorerInitialFilter: ExplorerFilterChip =
    tab === 'methodologies'
      ? 'methodologies'
      : tab === 'scripts_commands'
        ? 'scripts_commands'
        : tab === 'notes_labs'
          ? 'personal_notes'
          : 'all';

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header + Cloud Persistence Status */}
      <div className="space-y-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h1 className="font-display text-lg font-semibold text-slate-100">
              Knowledge Base & Persistent Memory
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Active Project: {activeProject ? activeProject.name : 'Global Workbench'} ·{' '}
              <span className="tabular-nums">
                {snapshot ? `${snapshot.memories.length} permanent records` : 'Loading...'}
              </span>{' '}
              ·{' '}
              <span className="tabular-nums">
                {snapshot ? `${snapshot.relatedDocuments.length} indexed files` : ''}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5">
              <Cloud
                className={`h-3.5 w-3.5 ${
                  cloudUser && cloudConnected ? 'text-[#76B900]' : 'text-slate-500'
                }`}
              />
              {cloudUser ? (
                <span className="text-slate-300">
                  Cloud DB: <span className="text-[#76B900]">Firestore Connected</span> ({cloudUser.email})
                </span>
              ) : (
                <span className="text-slate-400">
                  Server Disk Active · Sign in for Cloud Firestore Sync
                </span>
              )}
            </div>
            {!cloudUser && (
              <button
                type="button"
                onClick={() => void onSignInGoogle()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3 py-1.5 text-xs font-semibold text-[#081004] hover:bg-[#84CC00]"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in with Google
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-[#0B0F17] p-1">
          {(
            [
              ['add', 'Add Knowledge'],
              ['upload', 'Upload Files'],
              ['explorer', `Browse & Search All (${snapshot?.memories.length ?? 0})`],
              ['methodologies', 'Methodologies'],
              ['scripts_commands', 'Scripts & Commands'],
              ['notes_labs', 'Notes & Lab Experiences'],
              ['formats', 'Storage & Formats'],
            ] as Array<[MemoryCentreTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[#172133] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-[#111723] p-4 text-xs text-red-300">
          {error}
        </div>
      )}

      {cloudNotice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
          {cloudNotice}
        </div>
      )}

      {loading && !snapshot ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-6">
          <div className="h-5 w-48 animate-pulse rounded bg-slate-800" />
          <div className="mt-3 h-4 w-full animate-pulse rounded bg-slate-800/70" />
        </div>
      ) : (
        snapshot && (
          <>
            {(tab === 'add' || tab === 'upload') && (
              <AddKnowledgePanel
                key={tab}
                initialMode={tab === 'upload' ? 'upload_files' : 'paste_text'}
                relatedDocuments={snapshot.relatedDocuments}
                relatedProjects={snapshot.relatedProjects}
                cloudUser={cloudUser}
                onSaved={loadMemoryData}
              />
            )}

            {(tab === 'explorer' ||
              tab === 'methodologies' ||
              tab === 'scripts_commands' ||
              tab === 'notes_labs') && (
              <MemoryExplorerPanel
                key={tab}
                memories={snapshot.memories}
                folderSummaries={snapshot.folderSummaries}
                cloudUser={cloudUser}
                initialFilter={explorerInitialFilter}
                onRefresh={loadMemoryData}
              />
            )}

            {tab === 'formats' && (
              <section className="space-y-4 rounded-xl border border-slate-800/80 bg-[#111723]">
                <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 px-6 py-4">
                  <div className="flex items-center gap-2.5">
                    <Database className="h-4 w-4 text-[#76B900]" />
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-100">
                        Permanent Storage Architecture & Ingestion Formats
                      </h2>
                      <p className="text-xs text-slate-400">
                        Firestore Project <code className="font-mono text-slate-300">{firebaseProjectId}</code> · Storage Bucket{' '}
                        <code className="font-mono text-slate-300">{firebaseStorageBucket}</code> · Server Archive Active
                      </p>
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                        <th className="px-6 py-3 font-medium">Format</th>
                        <th className="px-4 py-3 font-medium">Extensions</th>
                        <th className="px-6 py-3 font-medium">Extraction & Persistence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {SUPPORTED_FORMATS.map((item) => {
                        const Icon = item.icon;
                        return (
                          <tr key={item.format} className="hover:bg-[#161E2E]/50">
                            <td className="px-6 py-3.5 font-medium text-slate-100 whitespace-nowrap">
                              <span className="inline-flex items-center gap-2.5">
                                <Icon className="h-4 w-4 text-slate-400" />
                                {item.format}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-300 whitespace-nowrap">
                              {item.extensions}
                            </td>
                            <td className="px-6 py-3.5 text-xs text-slate-400">
                              {item.extraction}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )
      )}
    </div>
  );
}
