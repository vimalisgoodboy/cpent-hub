import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookmarkPlus,
  BookOpen,
  Check,
  Database,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TECHNICAL_CATEGORIES } from '../../constants/technicalCategories';
import { saveRecordAndChunksToFirestore } from '../../services/firestoreKnowledge';
import {
  createMemoryApi,
  searchMemoriesApi,
  uploadMemoryFilesApi,
} from '../../services/memoryApi';
import type { HybridKnowledgeSearchHit } from '../../types/memory';
import type {
  NemotronModelOption,
  ResearchProject,
  ResearchThread,
  WorkingMode,
  WorkspaceSettings,
  WorkspaceView,
} from '../../types/workspace';

interface ResearchChatViewProps {
  activeProject: ResearchProject | null;
  threads: ResearchThread[];
  activeThreadId: string;
  onSelectThread: (threadId: string) => void;
  onCreateThread: (projectId: string, title: string) => Promise<void>;
  onDeleteThread: (threadId: string) => Promise<void>;
  onSendMessage: (params: {
    threadId: string;
    prompt: string;
    model: string;
    mode: WorkingMode;
    terminalOutput?: string;
    attachmentContext?: string;
    technicalCategory?: string;
    autoCapture?: boolean;
  }) => Promise<void>;
  models: NemotronModelOption[];
  settings: WorkspaceSettings;
  nvidiaConfigured: boolean;
  cloudUser: User | null;
  onNavigate: (view: WorkspaceView) => void;
}

const WORKING_MODES: Array<{ id: WorkingMode; label: string; hint: string }> = [
  {
    id: 'learning',
    label: 'Learn Mode',
    hint: 'Explain concepts, tool flags, and uploaded scripts clearly.',
  },
  {
    id: 'guided_lab',
    label: 'Guided Mode',
    hint: 'Step-by-step progression waiting for your terminal output.',
  },
  {
    id: 'complete_procedure',
    label: 'Complete Procedure Mode',
    hint: 'Full ordered workflow, placeholders, verification, and troubleshooting.',
  },
];

const QUICK_PROMPTS = [
  'Check uploaded files and scripts for SMB enumeration and lateral movement steps on <TARGET_HOST>.',
  'Analyze the attached terminal error and identify missing parameters or protocol misconfigurations.',
  'Outline a pivoting workflow using chisel or sshuttle from <PIVOT_HOST> into internal subnet <SUBNET_CIDR>.',
];

export function ResearchChatView({
  activeProject,
  threads,
  activeThreadId,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onSendMessage,
  models,
  settings,
  nvidiaConfigured,
  cloudUser,
  onNavigate,
}: ResearchChatViewProps) {
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState(settings.selectedModel);
  const [mode, setMode] = useState<WorkingMode>('complete_procedure');
  const [technicalCategory, setTechnicalCategory] = useState<string>(
    activeProject?.domain &&
      TECHNICAL_CATEGORIES.includes(
        activeProject.domain as (typeof TECHNICAL_CATEGORIES)[number],
      )
      ? activeProject.domain
      : '',
  );
  const [autoCapture, setAutoCapture] = useState(false);

  // Composer tools: Terminal output & file attachments & inline KB search
  const [showTerminalBox, setShowTerminalBox] = useState(false);
  const [terminalOutput, setTerminalOutput] = useState('');
  const [attachedContext, setAttachedContext] = useState('');
  const [attachedNames, setAttachedNames] = useState<string[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [showKbSearch, setShowKbSearch] = useState(false);
  const [kbQuery, setKbQuery] = useState('');
  const [kbHits, setKbHits] = useState<HybridKnowledgeSearchHit[]>([]);
  const [kbSearching, setKbSearching] = useState(false);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsgIds, setSavedMsgIds] = useState<Record<string, boolean>>({});
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [creatingThread, setCreatingThread] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedModel(settings.selectedModel);
  }, [settings.selectedModel]);

  const projectThreads = activeProject
    ? threads.filter((t) => t.projectId === activeProject.id)
    : [];

  const activeThread =
    projectThreads.find((t) => t.id === activeThreadId) || projectThreads[0] || null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length]);

  useEffect(() => {
    if (!showKbSearch || !kbQuery.trim()) {
      setKbHits([]);
      return;
    }
    let cancelled = false;
    setKbSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchMemoriesApi({ q: kbQuery.trim() });
        if (!cancelled) {
          setKbHits((res.hits || []).slice(0, 6));
        }
      } catch {
        if (!cancelled) setKbHits([]);
      } finally {
        if (!cancelled) setKbSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kbQuery, showKbSearch]);

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setCreatingThread(true);
    try {
      await onCreateThread(
        activeProject.id,
        newThreadTitle.trim() || `Session ${projectThreads.length + 1}`,
      );
      setNewThreadTitle('');
    } finally {
      setCreatingThread(false);
    }
  };

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploadingFiles(true);
    setError(null);
    try {
      const res = await uploadMemoryFilesApi({
        files,
        description: `Uploaded from AI Workspace (${activeProject?.name || 'Workbench'})`,
        tags: technicalCategory || undefined,
        relatedProjectId: activeProject?.id,
      });

      const snippets: string[] = [];
      const names: string[] = [];

      for (let i = 0; i < res.results.length; i += 1) {
        const item = res.results[i];
        const rawFile = files[i] || files.find((f) => f.name === item.memory.originalFilename);
        if (cloudUser && cloudUser.emailVerified) {
          try {
            await saveRecordAndChunksToFirestore({
              uid: cloudUser.uid,
              record: item.memory,
              chunks: item.chunks,
              rawFile,
            });
          } catch {
            // Server disk storage succeeded even if cloud sync hit transient error
          }
        }
        names.push(item.memory.originalFilename || item.memory.title);
        snippets.push(
          `[File: ${item.memory.originalFilename || item.memory.title} | ${item.memory.pageCount || 1} page(s)]\n${item.memory.originalText.slice(0, 2200)}`,
        );
      }

      setAttachedNames((prev) => [...prev, ...names]);
      setAttachedContext((prev) => [prev, ...snippets].filter(Boolean).join('\n\n'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (
      !activeThread ||
      (!prompt.trim() && !terminalOutput.trim() && !attachedContext.trim()) ||
      sending
    ) {
      return;
    }
    setError(null);
    setSending(true);
    try {
      await onSendMessage({
        threadId: activeThread.id,
        prompt: prompt.trim(),
        model: selectedModel,
        mode,
        terminalOutput: terminalOutput.trim() || undefined,
        attachmentContext: attachedContext.trim() || undefined,
        technicalCategory: technicalCategory || undefined,
        autoCapture,
      });
      setPrompt('');
      setTerminalOutput('');
      setAttachedContext('');
      setAttachedNames([]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to reach NVIDIA Nemotron endpoint.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSaveReplyToKnowledge = async (messageId: string, content: string) => {
    if (savingMsgId) return;
    setSavingMsgId(messageId);
    try {
      const title =
        content
          .split('\n')
          .find((l) => l.trim().length > 4)
          ?.replace(/^#+\s*/, '')
          .slice(0, 90) || 'Saved AI Workspace Finding';

      const { memory, chunks } = await createMemoryApi({
        title,
        originalText: content,
        description: `Saved from AI Workspace (${activeProject?.name || 'Workbench'})`,
        category: 'saved-solutions',
        provenance: 'practical_lab_experience',
        recordType: 'lab_record',
        tags: technicalCategory ? [technicalCategory, 'saved-reply'] : ['saved-reply'],
        sourceInfo: 'AI Workspace conversation',
        relatedProjectId: activeProject?.id,
        relatedDocumentIds: [],
        runAiAnalysis: false,
      });

      if (cloudUser && cloudUser.emailVerified) {
        await saveRecordAndChunksToFirestore({
          uid: cloudUser.uid,
          record: memory,
          chunks: chunks || [],
        });
      }

      setSavedMsgIds((prev) => ({ ...prev, [messageId]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry to Knowledge Base.');
    } finally {
      setSavingMsgId(null);
    }
  };

  if (!activeProject) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-800/80 bg-[#111723] p-8 text-center">
        <h2 className="font-display text-lg font-semibold text-slate-100">
          No Active Project
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          Create or select a project scope before starting a Nemotron AI Workspace session.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="mt-5 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00]"
        >
          Go to Projects
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto grid h-[calc(100vh-7.25rem)] max-w-[1440px] grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Rail: Saved Conversation History */}
      <aside className="flex flex-col rounded-xl border border-slate-800/80 bg-[#111723] lg:col-span-3">
        <div className="border-b border-slate-800/80 p-4">
          <div className="text-xs font-medium text-slate-400">Conversation History</div>
          <form onSubmit={handleCreateThread} className="mt-2.5 flex gap-2">
            <input
              type="text"
              value={newThreadTitle}
              onChange={(e) => setNewThreadTitle(e.target.value)}
              placeholder="New session title..."
              className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingThread}
              className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
              aria-label="Create new session"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {projectThreads.length === 0 ? (
            <div className="p-4 text-xs text-slate-500">
              No saved sessions in this project yet. Create one above.
            </div>
          ) : (
            projectThreads.map((thread) => {
              const selected = activeThread?.id === thread.id;
              return (
                <div
                  key={thread.id}
                  className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs transition-colors ${
                    selected
                      ? 'bg-[#172133] text-white'
                      : 'text-slate-400 hover:bg-[#151D2C] hover:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">{thread.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {thread.messages.length}{' '}
                      {thread.messages.length === 1 ? 'msg' : 'msgs'}
                    </div>
                  </button>
                  {projectThreads.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteThread(thread.id)}
                      className="rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-slate-800 hover:text-red-400 group-hover:opacity-100"
                      aria-label={`Delete thread ${thread.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Center: Main AI Workspace Conversation & Controls */}
      <section className="flex min-h-[520px] flex-col rounded-xl border border-slate-800/80 bg-[#111723] lg:col-span-6">
        {/* Top Mode & Model Control Bar */}
        <div className="space-y-2.5 border-b border-slate-800/80 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-semibold text-slate-100">
                {activeThread ? activeThread.title : 'AI Workspace'}
              </h1>
              <p className="truncate text-[11px] text-slate-400">
                {activeProject.name} · {activeProject.domain}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Optional Technical Category"
                value={technicalCategory}
                onChange={(e) => setTechnicalCategory(e.target.value)}
                className="max-w-[180px] rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
              >
                <option value="">All Categories</option>
                {TECHNICAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select Nemotron Model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="max-w-[210px] rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
              >
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1 rounded-lg bg-[#0B0F17] p-1">
              {WORKING_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.hint}
                  onClick={() => setMode(m.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    mode === m.id
                      ? 'bg-[#172133] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={autoCapture}
                onChange={(e) => setAutoCapture(e.target.checked)}
                className="accent-[#76B900]"
              />
              <span>Auto-save to Knowledge Base</span>
            </label>
          </div>
        </div>

        {!nvidiaConfigured && (
          <div className="flex items-start gap-2.5 border-b border-amber-500/20 bg-amber-950/20 px-5 py-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <span className="font-medium">NVIDIA_API_KEY is not configured on the backend.</span>{' '}
              Configure the server key to enable live Nemotron responses.
            </div>
          </div>
        )}

        {/* Inline Knowledge Base Search Drawer */}
        {showKbSearch && (
          <div className="border-b border-slate-800/80 bg-[#0D131E] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={kbQuery}
                  onChange={(e) => setKbQuery(e.target.value)}
                  placeholder="Search Knowledge Base & uploaded files (e.g., smb, kerberoast, chisel)..."
                  className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
                  autoFocus
                />
              </div>
              <button
                type="button"
                onClick={() => setShowKbSearch(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                aria-label="Close knowledge search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {kbQuery.trim() && (
              <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto">
                {kbSearching ? (
                  <div className="text-slate-500">Searching hybrid index...</div>
                ) : kbHits.length === 0 ? (
                  <div className="text-slate-500">No matching files or knowledge records found.</div>
                ) : (
                  kbHits.map((h, idx) => (
                    <div
                      key={`${h.recordId}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded border border-slate-800 bg-[#0B0F17] p-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-[11px] font-medium text-slate-200">
                          {h.filename || h.title}{' '}
                          <span className="text-[#76B900]">
                            {h.pageNumber ? `p.${h.pageNumber}` : 'Entry'}
                          </span>
                        </div>
                        <div className="line-clamp-1 text-[11px] text-slate-400">
                          {h.excerpt}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt((prev) =>
                            `${prev ? `${prev}\n` : ''}Reference [${h.filename || h.title}${h.pageNumber ? `, p.${h.pageNumber}` : ''}]: `,
                          );
                          setShowKbSearch(false);
                        }}
                        className="rounded border border-slate-700 bg-[#161E2E] px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        Insert Ref
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Message Stream */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="flex h-full flex-col justify-center space-y-5 py-6">
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Practical Penetration-Testing Workbench
                </h2>
                <p className="max-w-lg text-xs leading-relaxed text-slate-400">
                  Ask technical questions, attach files or scripts directly to your persistent Knowledge Base, paste terminal output for triage, and switch between Learn, Guided, and Complete Procedure modes.
                </p>
              </div>
              <div className="space-y-2">
                {QUICK_PROMPTS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => setPrompt(starter)}
                    className="block w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-4 py-2.5 text-left text-xs text-slate-300 transition-colors hover:border-slate-700 hover:bg-[#141B29]"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeThread.messages.map((message) => (
              <div
                key={message.id}
                className={`space-y-1.5 ${
                  message.role === 'user' ? 'pl-8' : 'pr-4'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-300">
                      {message.role === 'user' ? 'Operator' : 'Nemotron'}
                    </span>
                    {message.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px]">{message.model}</span>
                      </>
                    )}
                    {message.technicalCategory && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[11px] text-slate-400">
                          {message.technicalCategory}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {message.role === 'assistant' && (
                    <button
                      type="button"
                      disabled={savingMsgId === message.id || savedMsgIds[message.id]}
                      onClick={() =>
                        void handleSaveReplyToKnowledge(message.id, message.content)
                      }
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-[#76B900] disabled:opacity-60"
                    >
                      {savedMsgIds[message.id] ? (
                        <>
                          <Check className="h-3 w-3 text-[#76B900]" />
                          <span className="text-[#76B900]">Saved to KB</span>
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="h-3 w-3" />
                          <span>
                            {savingMsgId === message.id ? 'Saving...' : 'Save to KB'}
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div
                  className={`rounded-xl border px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    message.role === 'user'
                      ? 'border-slate-700/70 bg-[#172133] text-slate-100'
                      : 'border-slate-800/80 bg-[#0B0F17] text-slate-200'
                  }`}
                >
                  {message.content}
                  {message.role === 'assistant' &&
                    message.citations &&
                    message.citations.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                        <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-500">
                          Relevant Source References ({message.citations.length})
                        </div>
                        {message.citations.map((c, idx) => (
                          <div
                            key={`${c.documentId}-${idx}`}
                            className="rounded border border-slate-800/70 bg-[#111723] px-2.5 py-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-slate-200">
                              <span className="truncate">{c.documentName}</span>
                              <span className="shrink-0 text-[#76B900] tabular-nums">
                                {c.pageNumber ? `Page ${c.pageNumber}` : 'Full entry'}
                              </span>
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-slate-400">
                              {c.excerpt}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Composer with File Attachment, Terminal Output, and KB Search Controls */}
        <form
          onSubmit={handleSend}
          className="space-y-2.5 border-t border-slate-800/80 p-3.5"
        >
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {attachedNames.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-[11px] text-slate-300">
              <span className="truncate font-mono">
                Attached & stored: {attachedNames.join(', ')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAttachedNames([]);
                  setAttachedContext('');
                }}
                className="text-slate-400 hover:text-slate-100"
              >
                Clear
              </button>
            </div>
          )}

          {showTerminalBox && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-mono text-slate-300">
                  Terminal Output / Error Submission
                </span>
                <button
                  type="button"
                  onClick={() => setShowTerminalBox(false)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  Hide
                </button>
              </div>
              <textarea
                rows={4}
                value={terminalOutput}
                onChange={(e) => setTerminalOutput(e.target.value)}
                placeholder="Paste raw stdout, stderr, stack traces, nmap/enum4linux output, or error messages..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-slate-300 hover:border-slate-700 hover:text-slate-100">
              <Paperclip className="h-3.5 w-3.5 text-[#76B900]" />
              <span>{uploadingFiles ? 'Uploading...' : 'Attach / Upload File'}</span>
              <input
                type="file"
                multiple
                disabled={uploadingFiles}
                onChange={(e) => void handleAttachFiles(e.target.files)}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() => setShowTerminalBox((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
                showTerminalBox || terminalOutput.trim()
                  ? 'border-[#76B900]/60 bg-[#172133] text-slate-100'
                  : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
              }`}
            >
              <Terminal className="h-3.5 w-3.5 text-[#76B900]" />
              <span>Terminal Output / Error</span>
            </button>

            <button
              type="button"
              onClick={() => setShowKbSearch((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
                showKbSearch
                  ? 'border-[#76B900]/60 bg-[#172133] text-slate-100'
                  : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
              }`}
            >
              <Search className="h-3.5 w-3.5 text-[#76B900]" />
              <span>Search Knowledge Base</span>
            </button>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask technical questions, describe the target task, or paste technical notes..."
              className="min-h-[44px] flex-1 resize-none rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
            <button
              type="submit"
              disabled={
                !activeThread ||
                (!prompt.trim() && !terminalOutput.trim() && !attachedContext.trim()) ||
                sending
              }
              className="inline-flex h-[44px] items-center gap-2 rounded-lg bg-[#76B900] px-4 text-xs font-semibold text-[#081004] transition-colors hover:bg-[#84CC00] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Sending...' : 'Send'}
            </button>
          </div>
        </form>
      </section>

      {/* Right Rail: Relevant Source References & Guardrails */}
      <aside className="flex flex-col divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#111723] lg:col-span-3">
        <div className="p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
            <span className="flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5 text-[#76B900]" />
              <span>Relevant Source References</span>
            </span>
          </div>
          {(() => {
            const latestWithCitations = [...(activeThread?.messages || [])]
              .reverse()
              .find((m) => m.citations && m.citations.length > 0);
            const activeCitations = latestWithCitations?.citations || [];

            if (activeCitations.length === 0) {
              return (
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  Hybrid full-text + vector retrieval automatically injects relevant uploaded files, methodologies, scripts, and page citations on every query.
                </p>
              );
            }

            return (
              <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto">
                {activeCitations.map((c, idx) => (
                  <div
                    key={`${c.documentId}-rail-${idx}`}
                    className="rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-slate-200">
                      <span className="truncate font-medium">{c.documentName}</span>
                      <span className="shrink-0 text-[#76B900] tabular-nums">
                        {c.pageNumber ? `p.${c.pageNumber}` : 'Entry'}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 leading-relaxed text-slate-400">
                      {c.excerpt}
                    </p>
                  </div>
                ))}
              </div>
            );
          })()}

          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('knowledge')}
              className="inline-flex items-center gap-1 font-medium text-[#76B900] hover:underline"
            >
              <Database className="h-3 w-3" />
              Knowledge Base
            </button>
            <button
              type="button"
              onClick={() => onNavigate('files')}
              className="font-medium text-slate-300 hover:underline"
            >
              Files
            </button>
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-[#76B900]" />
            <span>Execution Guardrail</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {settings.requireExplicitScriptApproval
              ? 'Manual review required: scripts and commands never auto-execute and uploaded files remain unmodified.'
              : 'Explicit approval warning: re-enable manual script approval in Settings.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('scripts')}
            className="mt-2.5 text-xs font-medium text-[#76B900] hover:underline"
          >
            Open Scripts & Commands
          </button>
        </div>

        <div className="p-4 text-xs text-slate-400">
          <div className="font-medium text-slate-200">Active Inference</div>
          <dl className="mt-2 space-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Mode</dt>
              <dd className="text-slate-300">
                {WORKING_MODES.find((m) => m.id === mode)?.label}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Temperature</dt>
              <dd className="text-slate-300 tabular-nums">{settings.temperature}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Max Tokens</dt>
              <dd className="text-slate-300 tabular-nums">{settings.maxTokens}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Page Citations</dt>
              <dd className="text-slate-300">
                {settings.includePageCitationsInPrompt ? 'Enabled' : 'Disabled'}
              </dd>
            </div>
          </dl>
        </div>
      </aside>
    </div>
  );
}
