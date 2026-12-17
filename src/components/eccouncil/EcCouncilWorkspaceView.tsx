import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCopy,
  Database,
  Download,
  FileText,
  Paperclip,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  analyzePracticalTaskApi,
  completeTaskAndSaveNoteApi,
  deleteEcCouncilResourceApi,
  deletePracticalTaskApi,
  fetchEcCouncilWorkspace,
  submitTaskResultApi,
  switchTaskModeApi,
} from '../../services/eccouncilApi';
import type {
  EcCouncilWorkingMode,
  EcCouncilWorkspaceSnapshot,
  PracticalTaskRecord,
  SubmittedLabResult,
} from '../../types/eccouncil';
import type { WorkspaceView } from '../../types/workspace';
import { ResourceDetailModal, type InspectTarget } from './ResourceDetailModal';
import { ResourceUploadModal } from './ResourceUploadModal';

type LeftTab = 'docs' | 'methods' | 'scripts' | 'cmds' | 'tasks' | 'notes';

const MODE_LABELS: Array<{ id: EcCouncilWorkingMode; label: string; hint: string }> = [
  {
    id: 'learning',
    label: 'Learning Mode',
    hint: 'Concepts, methodologies, tools, and uploaded script walkthroughs.',
  },
  {
    id: 'guided_lab',
    label: 'Guided Lab Mode',
    hint: 'One step at a time; waits for your submitted output before advancing.',
  },
  {
    id: 'complete_procedure',
    label: 'Complete Procedure',
    hint: 'Full 6-step procedure, commands, verification, and troubleshooting.',
  },
];

interface EcCouncilWorkspaceViewProps {
  onNavigate?: (view: WorkspaceView) => void;
}

export function EcCouncilWorkspaceView({ onNavigate }: EcCouncilWorkspaceViewProps) {
  const [snapshot, setSnapshot] = useState<EcCouncilWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Left Panel State
  const [leftTab, setLeftTab] = useState<LeftTab>('docs');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadModalMode, setUploadModalMode] = useState<'files' | 'text' | null>(null);
  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null);

  // Center Panel State
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [mode, setMode] = useState<EcCouncilWorkingMode>('complete_procedure');
  const [taskDescription, setTaskDescription] = useState('');
  const [targetDescription, setTargetDescription] = useState('');
  const [taskAttachment, setTaskAttachment] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  // Result Submission / Troubleshooting State
  const [resultOutput, setResultOutput] = useState('');
  const [resultType, setResultType] =
    useState<SubmittedLabResult['outputType']>('terminal_output');
  const [resultAttachment, setResultAttachment] = useState<File | null>(null);
  const [submittingResult, setSubmittingResult] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);

  // Notes & Completion
  const [lessonsInput, setLessonsInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteBanner, setNoteBanner] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchEcCouncilWorkspace();
      setSnapshot(data);
      setSelectedTaskId((prev) =>
        prev && data.tasks.some((t) => t.id === prev)
          ? prev
          : data.tasks[0]?.id || '',
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load Lab History workbench.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const activeTask: PracticalTaskRecord | null =
    snapshot?.tasks.find((t) => t.id === selectedTaskId) || null;

  useEffect(() => {
    if (activeTask) {
      setMode(activeTask.mode);
    }
  }, [activeTask?.id, activeTask?.mode]);

  const handleAnalyzeTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskDescription.trim() || analyzing) {
      return;
    }
    setAnalyzing(true);
    setAnalyzeError(null);
    try {
      const { task } = await analyzePracticalTaskApi({
        taskDescription: taskDescription.trim(),
        targetDescription: targetDescription.trim(),
        mode,
        attachment: taskAttachment,
      });
      await loadSnapshot();
      setSelectedTaskId(task.id);
      setTaskDescription('');
      setTargetDescription('');
      setTaskAttachment(null);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleModeSwitch = async (nextMode: EcCouncilWorkingMode) => {
    setMode(nextMode);
    if (activeTask) {
      try {
        await switchTaskModeApi(activeTask.id, nextMode);
        await loadSnapshot();
      } catch {
        // Keep local mode selection even if task update fails
      }
    }
  };

  const handleSubmitResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || (!resultOutput.trim() && !resultAttachment) || submittingResult) {
      return;
    }
    setSubmittingResult(true);
    setResultError(null);
    try {
      await submitTaskResultApi({
        taskId: activeTask.id,
        rawOutput: resultOutput,
        outputType: resultType,
        attachment: resultAttachment,
      });
      setResultOutput('');
      setResultAttachment(null);
      await loadSnapshot();
    } catch (err) {
      setResultError(
        err instanceof Error ? err.message : 'Failed to analyze submitted output.',
      );
    } finally {
      setSubmittingResult(false);
    }
  };

  const handleSaveTaskNote = async () => {
    if (!activeTask || savingNote) {
      return;
    }
    setSavingNote(true);
    setNoteBanner(null);
    try {
      await completeTaskAndSaveNoteApi({
        taskId: activeTask.id,
        finalOutcome: activeTask.submittedResults.some((r) => r.objectiveAchieved)
          ? 'Objective verified from submitted lab output'
          : 'Documented for ongoing technical lab review',
        lessonsLearned: lessonsInput,
      });
      await loadSnapshot();
      setNoteBanner('Structured lab note saved to Notes library.');
    } catch (err) {
      setNoteBanner(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!activeTask || !snapshot) {
      return;
    }
    const existingNote = snapshot.notes.find((n) => n.taskId === activeTask.id);
    const md =
      existingNote?.markdownContent ||
      [
        `# Technical Lab Task: ${activeTask.title}`,
        '',
        `## Objective`,
        activeTask.analysis.taskUnderstanding.mainObjective,
        '',
        `## Methodology`,
        activeTask.analysis.approach.recommendedMethodologyName,
        '',
        `## Ordered Steps`,
        ...activeTask.analysis.steps.map(
          (s) => `${s.stepNumber}. **${s.objective}** — \`${s.toolOrCommand}\``,
        ),
        '',
        `## Submitted Results`,
        ...(activeTask.submittedResults.length > 0
          ? activeTask.submittedResults.map((r) => `- ${r.analysisSummary}`)
          : ['- None submitted yet']),
      ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeTask.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'lab-note'}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="mx-auto max-w-6xl rounded-xl border border-slate-800/80 bg-[#111723] p-6">
        <div className="h-5 w-64 animate-pulse rounded bg-slate-800" />
        <div className="mt-4 h-4 w-full animate-pulse rounded bg-slate-800/70" />
      </div>
    );
  }

  if (loadError || !snapshot) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-red-500/30 bg-[#111723] p-6">
        <h2 className="font-display text-base font-semibold text-slate-100">
          Lab History Workbench Error
        </h2>
        <p className="mt-2 text-xs text-slate-400">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadSnapshot()}
          className="mt-4 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004]"
        >
          Retry
        </button>
      </div>
    );
  }

  const q = searchQuery.trim().toLowerCase();
  const filteredResources = snapshot.resources.filter(
    (r) =>
      !q ||
      r.filename.toLowerCase().includes(q) ||
      r.toolsCovered.some((t) => t.toLowerCase().includes(q)) ||
      r.categories.some((c) => c.toLowerCase().includes(q)),
  );
  const filteredMethodologies = snapshot.methodologies.filter(
    (m) =>
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.sourceFilename.toLowerCase().includes(q),
  );
  const filteredScripts = snapshot.scripts.filter(
    (s) =>
      !q ||
      s.filename.toLowerCase().includes(q) ||
      s.language.toLowerCase().includes(q) ||
      s.purpose.toLowerCase().includes(q),
  );
  const filteredCommands = snapshot.commands.filter(
    (c) =>
      !q ||
      c.command.toLowerCase().includes(q) ||
      c.tool.toLowerCase().includes(q) ||
      c.filename.toLowerCase().includes(q),
  );
  const filteredTasks = snapshot.tasks.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.taskDescription.toLowerCase().includes(q),
  );
  const filteredNotes = snapshot.notes.filter(
    (n) =>
      !q ||
      n.title.toLowerCase().includes(q) ||
      n.methodology.toLowerCase().includes(q),
  );

  const visibleSteps = activeTask
    ? activeTask.mode === 'guided_lab'
      ? activeTask.analysis.steps.slice(
          activeTask.guidedStepIndex,
          activeTask.guidedStepIndex + 1,
        )
      : activeTask.analysis.steps
    : [];

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      {/* Module Header Bar */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-5 py-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Lab History & Task Troubleshooting
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Indexed Technical Library · {snapshot.resources.length} files ·{' '}
            {snapshot.chunkCount} indexed chunks · {snapshot.methodologies.length}{' '}
            methodologies · {snapshot.scripts.length} scripts · Authorized lab environments only
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setUploadModalMode('files')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3.5 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Technical Files
          </button>
          <button
            type="button"
            onClick={() => setUploadModalMode('text')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Paste Note / Script
          </button>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('knowledge')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#76B900]/40 bg-[#76B900]/10 px-3.5 py-2 text-xs font-medium text-[#A6E22E] hover:bg-[#76B900]/20 whitespace-nowrap"
            >
              <Database className="h-3.5 w-3.5" />
              Add Knowledge
            </button>
          )}
        </div>
      </div>

      {/* Three-Panel Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT PANEL — RESOURCE LIBRARY */}
        <aside className="flex max-h-[78vh] flex-col rounded-xl border border-slate-800/80 bg-[#111723] lg:col-span-3">
          <div className="space-y-3 border-b border-slate-800/80 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search library, scripts, commands..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0B0F17] p-1 text-[11px]">
              {(
                [
                  ['docs', `Docs (${snapshot.resources.length})`],
                  ['methods', `Methods (${snapshot.methodologies.length})`],
                  ['scripts', `Scripts (${snapshot.scripts.length})`],
                  ['cmds', `Cmds (${snapshot.commands.length})`],
                  ['tasks', `Tasks (${snapshot.tasks.length})`],
                  ['notes', `Notes (${snapshot.notes.length})`],
                ] as Array<[LeftTab, string]>
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setLeftTab(tabId)}
                  className={`rounded px-1.5 py-1 font-medium transition-colors truncate ${
                    leftTab === tabId
                      ? 'bg-[#172133] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5 text-xs">
            {leftTab === 'docs' &&
              (filteredResources.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No technical documents uploaded yet. Upload PDF guides, DOCX manuals, scripts, or screenshots.
                </div>
              ) : (
                filteredResources.map((res) => (
                  <div
                    key={res.id}
                    className="group rounded-lg border border-slate-800/70 bg-[#0B0F17] p-2.5 hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectTarget({ kind: 'resource', item: res })}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-mono font-medium text-slate-100">
                          {res.filename}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span>{res.fileType}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              res.processingStatus === 'processed'
                                ? 'text-[#76B900]'
                                : 'text-red-400'
                            }
                          >
                            {res.processingStatus === 'processed' ? 'Indexed' : 'Failed'}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteEcCouncilResourceApi(res.id);
                          await loadSnapshot();
                        }}
                        className="rounded p-1 text-slate-500 opacity-0 hover:bg-slate-800 hover:text-red-400 group-hover:opacity-100"
                        aria-label={`Delete ${res.filename}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              ))}

            {leftTab === 'methods' &&
              (filteredMethodologies.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No methodologies extracted yet. Upload technical lab manuals or methodology notes.
                </div>
              ) : (
                filteredMethodologies.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setInspectTarget({ kind: 'methodology', item: m })}
                    className="block w-full rounded-lg border border-slate-800/70 bg-[#0B0F17] p-2.5 text-left hover:border-slate-700"
                  >
                    <div className="truncate font-medium text-slate-100">{m.name}</div>
                    <div className="mt-1 truncate text-[11px] text-slate-400">
                      {m.category} · {m.sourceFilename} ({m.pageReference})
                    </div>
                  </button>
                ))
              ))}

            {leftTab === 'scripts' &&
              (filteredScripts.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No scripts uploaded yet. Upload Python, Bash, PowerShell, or JS lab scripts.
                </div>
              ) : (
                filteredScripts.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setInspectTarget({ kind: 'script', item: s })}
                    className="block w-full rounded-lg border border-slate-800/70 bg-[#0B0F17] p-2.5 text-left hover:border-slate-700"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono font-medium text-slate-100">
                        {s.filename}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0">{s.language}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                      {s.purpose}
                    </div>
                  </button>
                ))
              ))}

            {leftTab === 'cmds' &&
              (filteredCommands.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No documented commands extracted yet.
                </div>
              ) : (
                filteredCommands.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-800/70 bg-[#0B0F17] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-medium text-slate-300">{c.tool}</span>
                      <span className="truncate">
                        {c.filename} p.{c.pageNumber}
                      </span>
                    </div>
                    <code className="mt-1 block truncate font-mono text-[11px] text-[#76B900]">
                      {c.command}
                    </code>
                  </div>
                ))
              ))}

            {leftTab === 'tasks' &&
              (filteredTasks.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No previous practical tasks recorded yet.
                </div>
              ) : (
                filteredTasks.map((t) => (
                  <div
                    key={t.id}
                    className={`group flex items-center justify-between gap-2 rounded-lg border p-2.5 ${
                      selectedTaskId === t.id
                        ? 'border-[#76B900]/70 bg-[#172133]'
                        : 'border-slate-800/70 bg-[#0B0F17] hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId(t.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-medium text-slate-100">{t.title}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {t.status} · {t.submittedResults.length} outputs
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deletePracticalTaskApi(t.id);
                        await loadSnapshot();
                      }}
                      className="rounded p-1 text-slate-500 opacity-0 hover:bg-slate-800 hover:text-red-400 group-hover:opacity-100"
                      aria-label="Delete practical task"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              ))}

            {leftTab === 'notes' &&
              (filteredNotes.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No saved lab notes yet. Save a completed task to generate structured technical notes.
                </div>
              ) : (
                filteredNotes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setSelectedTaskId(n.taskId)}
                    className="block w-full rounded-lg border border-slate-800/70 bg-[#0B0F17] p-2.5 text-left hover:border-slate-700"
                  >
                    <div className="truncate font-medium text-slate-100">{n.title}</div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-400">
                      {n.methodology}
                    </div>
                  </button>
                ))
              ))}
          </div>
        </aside>

        {/* CENTRAL PANEL — TASK SOLVER */}
        <section className="flex flex-col space-y-4 lg:col-span-6">
          {/* Task Input & Mode Switcher */}
          <form
            onSubmit={handleAnalyzeTask}
            className="space-y-3 rounded-xl border border-slate-800/80 bg-[#111723] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-200">
                Practical Lab Task Solver
              </div>
              <div className="flex gap-1 rounded-lg bg-[#0B0F17] p-1">
                {MODE_LABELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleModeSwitch(m.id)}
                    title={m.hint}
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
            </div>

            <textarea
              rows={3}
              value={taskDescription}
              onChange={(e) => setTaskDescription(e.target.value)}
              placeholder="Paste an authorized lab task, terminal error, configuration snippet, or troubleshooting question..."
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                value={targetDescription}
                onChange={(e) => setTargetDescription(e.target.value)}
                placeholder="Lab context / target scope (e.g., Kali workstation -> <TARGET_IP>)"
                className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-300 hover:border-slate-700 whitespace-nowrap shrink-0">
                <Paperclip className="h-3.5 w-3.5" />
                <span className="max-w-[130px] truncate">
                  {taskAttachment ? taskAttachment.name : 'Attach Screenshot/File'}
                </span>
                <input
                  type="file"
                  onChange={(e) => setTaskAttachment(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
              <button
                type="submit"
                disabled={!taskDescription.trim() || analyzing}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {analyzing ? 'Analyzing...' : 'Analyze Task'}
              </button>
            </div>

            {analyzeError && (
              <p className="text-xs text-red-400" role="alert">
                {analyzeError}
              </p>
            )}
          </form>

          {/* Active Task Analysis View */}
          {!activeTask ? (
            <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-8 text-center">
              <BookOpen className="mx-auto h-7 w-7 text-slate-500" />
              <h2 className="mt-3 font-display text-base font-semibold text-slate-100">
                Lab History & Practical Task Workbench
              </h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400">
                Upload your guides, lab notes, and scripts on the left, then submit a practical task above. Every answer prioritizes your uploaded materials and explicitly distinguishes unverified gaps.
              </p>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-slate-800/80 bg-[#111723] p-5">
              {/* Task Title & Export Bar */}
              <div className="flex flex-col justify-between gap-3 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-start">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    {activeTask.analysis.classificationsUsed.map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-slate-700 bg-[#0B0F17] px-1.5 py-0.5 text-slate-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <h2 className="mt-2 font-display text-base font-semibold text-slate-100">
                    {activeTask.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Stage: {activeTask.analysis.workflowStage.stage} ·{' '}
                    {activeTask.analysis.usedLiveNemotron
                      ? 'Nemotron AI + RAG Synthesis'
                      : 'Local RAG Resource Analysis'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export MD
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#161E2E] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print PDF
                  </button>
                </div>
              </div>

              {activeTask.analysis.aiNotice && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-slate-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{activeTask.analysis.aiNotice}</span>
                </div>
              )}

              {!activeTask.analysis.resourceMatchSummary.hasDirectMatch && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <div className="font-semibold">
                      {activeTask.analysis.resourceMatchSummary.noMatchNotice}
                    </div>
                    <p className="mt-0.5 text-amber-200/80">
                      Upload matching technical guides or scripts to ground this task with exact citations.
                    </p>
                  </div>
                </div>
              )}

              {/* Step 1 & 3 Summary */}
              <div className="grid grid-cols-1 gap-4 border-b border-slate-800/80 pb-4 text-xs sm:grid-cols-2">
                <div>
                  <div className="font-semibold text-slate-200">Task Understanding</div>
                  <p className="mt-1 text-slate-300">
                    {activeTask.analysis.taskUnderstanding.mainObjective}
                  </p>
                  {activeTask.analysis.taskUnderstanding.missingInformation.length > 0 && (
                    <div className="mt-2 text-amber-300">
                      Missing details:{' '}
                      {activeTask.analysis.taskUnderstanding.missingInformation.join(' · ')}
                    </div>
                  )}
                </div>
                <div>
                  <div className="font-semibold text-slate-200">Recommended Approach</div>
                  <p className="mt-1 font-medium text-[#76B900]">
                    {activeTask.analysis.approach.recommendedMethodologyName}
                  </p>
                  <p className="mt-1 text-slate-400">
                    {activeTask.analysis.approach.whyRelevant}
                  </p>
                  {activeTask.analysis.approach.reusableScriptFilename && (
                    <p className="mt-1 font-mono text-slate-200">
                      Reuse script: {activeTask.analysis.approach.reusableScriptFilename}
                    </p>
                  )}
                </div>
              </div>

              {activeTask.analysis.rawAiNarrative && (
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="mb-1.5 font-mono text-[11px] font-semibold text-[#76B900]">
                    [AI ANALYSIS] Nemotron Grounded Synthesis
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200">
                    {activeTask.analysis.rawAiNarrative}
                  </pre>
                </div>
              )}

              {/* Step 4: Ordered Practical Steps */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    {activeTask.mode === 'guided_lab'
                      ? `Guided Lab — Step ${activeTask.guidedStepIndex + 1} of ${activeTask.analysis.steps.length}`
                      : 'Ordered Practical Procedure'}
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Commands require manual lab execution
                  </span>
                </div>

                {visibleSteps.map((step) => (
                  <div
                    key={step.stepNumber}
                    className="space-y-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">
                        Step {step.stepNumber}: {step.objective}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {step.classification}
                        {step.sourceReference ? ` · ${step.sourceReference}` : ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-[#111723] px-3 py-2">
                      <code className="overflow-x-auto font-mono text-[11px] text-[#76B900]">
                        {step.toolOrCommand}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCommand(step.toolOrCommand)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                        aria-label="Copy command"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {copiedCmd === step.toolOrCommand && (
                      <div className="text-[11px] text-[#76B900]">Copied to clipboard</div>
                    )}

                    <div className="grid grid-cols-1 gap-2 pt-1 text-slate-400 sm:grid-cols-2">
                      <div>
                        <span className="text-slate-300">Why needed:</span> {step.whyNeeded}
                      </div>
                      <div>
                        <span className="text-slate-300">Expected output:</span>{' '}
                        {step.expectedOutput}
                      </div>
                      <div>
                        <span className="text-slate-300">Interpretation:</span>{' '}
                        {step.interpretation}
                      </div>
                      <div>
                        <span className="text-slate-300">If it fails:</span> {step.ifItFails}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Step 5: Submit Terminal Output / Error / Screenshot */}
              <form
                onSubmit={handleSubmitResult}
                className="space-y-3 border-t border-slate-800/80 pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Submit Lab Output, Error, or Screenshot for Analysis
                  </div>
                  <select
                    value={resultType}
                    onChange={(e) =>
                      setResultType(e.target.value as SubmittedLabResult['outputType'])
                    }
                    className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
                  >
                    <option value="terminal_output">Terminal Output</option>
                    <option value="error_message">Error Message</option>
                    <option value="screenshot_ocr">Screenshot (OCR)</option>
                  </select>
                </div>

                <textarea
                  rows={3}
                  value={resultOutput}
                  onChange={(e) => setResultOutput(e.target.value)}
                  placeholder="Paste actual command stdout, stderr, or error message from your authorized lab..."
                  className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>
                      {resultAttachment ? resultAttachment.name : 'Attach Output Screenshot'}
                    </span>
                    <input
                      type="file"
                      onChange={(e) => setResultAttachment(e.target.files?.[0] || null)}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={submittingResult || (!resultOutput.trim() && !resultAttachment)}
                    className="rounded-lg bg-[#172133] px-4 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40"
                  >
                    {submittingResult ? 'Analyzing Output...' : 'Analyze Output & Next Step'}
                  </button>
                </div>

                {resultError && (
                  <p className="text-xs text-red-400" role="alert">
                    {resultError}
                  </p>
                )}
              </form>

              {/* Submitted Results & Troubleshooting History */}
              {activeTask.submittedResults.length > 0 && (
                <div className="space-y-3 border-t border-slate-800/80 pt-4">
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    Submitted Lab Evidence & Troubleshooting ({activeTask.submittedResults.length})
                  </h3>
                  {activeTask.submittedResults.map((res) => (
                    <div
                      key={res.id}
                      className="space-y-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                          {res.objectiveAchieved ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#76B900]" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                          )}
                          {res.outputType.replace('_', ' ')}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(res.submittedAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-slate-300">{res.analysisSummary}</p>
                      {res.troubleshootingFix && (
                        <div className="rounded border border-amber-500/20 bg-amber-950/15 p-3 text-amber-100">
                          <div className="font-semibold">
                            Troubleshooting Fix ({res.troubleshootingFix.sourceReference || 'Resource Guidance'})
                          </div>
                          <p className="mt-1">{res.troubleshootingFix.recommendedFix}</p>
                          <p className="mt-1 text-[11px] text-amber-200/80">
                            Verification: {res.troubleshootingFix.verificationProcedure}
                          </p>
                        </div>
                      )}
                      <div className="text-slate-400">
                        Next step: <span className="text-slate-200">{res.nextRecommendedStep}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Save Structured Note */}
              <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-4 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={lessonsInput}
                  onChange={(e) => setLessonsInput(e.target.value)}
                  placeholder="Lessons learned or operational reminder before saving note..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={() => void handleSaveTaskNote()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {savingNote ? 'Saving...' : 'Save Structured Note'}
                </button>
              </div>
              {noteBanner && (
                <p className="text-xs text-[#76B900]" role="status">
                  {noteBanner}
                </p>
              )}
            </div>
          )}
        </section>

        {/* RIGHT PANEL — CONTEXT & EVIDENCE */}
        <aside className="flex flex-col divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#111723] text-xs lg:col-span-3">
          <div className="p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <ShieldCheck className="h-4 w-4 text-[#76B900]" />
              <span>Execution Safety Gate</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-400">
              Commands and scripts are never automatically executed. Review parameters and run manually inside your authorized lab.
            </p>
          </div>

          {activeTask ? (
            <>
              <div className="p-4 space-y-2">
                <div className="font-semibold text-slate-200">
                  Relevant Sources & Pages ({activeTask.analysis.resourceMatchSummary.matchedResourceFiles.length})
                </div>
                {activeTask.analysis.resourceMatchSummary.matchedResourceFiles.length === 0 ? (
                  <p className="text-slate-500">No directly matching uploaded pages.</p>
                ) : (
                  activeTask.analysis.resourceMatchSummary.matchedResourceFiles.map((ref, idx) => {
                    const resObj = snapshot.resources.find((r) => r.id === ref.resourceId);
                    const pageNum = Number(ref.pageReference.replace(/\D+/g, '')) || 1;
                    return (
                      <button
                        key={`${ref.resourceId}-${idx}`}
                        type="button"
                        onClick={() =>
                          resObj &&
                          setInspectTarget({
                            kind: 'resource',
                            item: resObj,
                            highlightPage: pageNum,
                          })
                        }
                        className="block w-full rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5 text-left hover:border-slate-700"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-100">
                          <span className="truncate">{ref.filename}</span>
                          <span className="text-[#76B900] shrink-0">{ref.pageReference}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          {ref.sectionHeading}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="p-4 space-y-2">
                <div className="font-semibold text-slate-200">
                  Matched Scripts ({activeTask.analysis.resourceMatchSummary.matchedScripts.length})
                </div>
                {activeTask.analysis.resourceMatchSummary.matchedScripts.length === 0 ? (
                  <p className="text-slate-500">No matching uploaded scripts found.</p>
                ) : (
                  activeTask.analysis.resourceMatchSummary.matchedScripts.map((ms) => {
                    const fullScript = snapshot.scripts.find((s) => s.id === ms.id);
                    return (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() =>
                          fullScript &&
                          setInspectTarget({ kind: 'script', item: fullScript })
                        }
                        className="block w-full rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5 text-left hover:border-slate-700"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-100">
                          <span className="truncate">{ms.filename}</span>
                          <span className="text-slate-400">{ms.language}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Params: {ms.requiredParameters.join(', ')}
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                          <ShieldAlert className="h-3 w-3 shrink-0" />
                          <span>Click for risk & source review</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="p-4 space-y-2">
                <div className="font-semibold text-slate-200">Required Tools</div>
                <p className="text-slate-400">
                  {activeTask.analysis.approach.documentedTools.join(', ') || 'None specified'}
                </p>

                <div className="flex items-center justify-between pt-2">
                  <span className="font-semibold text-slate-200">
                    Permanent Memory Matches
                  </span>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('knowledge')}
                      className="text-[11px] font-medium text-[#A6E22E] hover:underline"
                    >
                      Open Memory Centre
                    </button>
                  )}
                </div>
                {!activeTask.analysis.resourceMatchSummary.matchedMemories ||
                activeTask.analysis.resourceMatchSummary.matchedMemories.length === 0 ? (
                  <p className="text-slate-500">No matching permanent memory records.</p>
                ) : (
                  activeTask.analysis.resourceMatchSummary.matchedMemories.map((mem) => (
                    <div
                      key={mem.id}
                      className="rounded border border-slate-800 bg-[#0B0F17] p-2 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-200">{mem.title}</span>
                        <span className="shrink-0 font-mono text-[10px] text-[#A6E22E]">
                          {mem.verificationLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                        {mem.sourceFilePath}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                        {mem.excerpt}
                      </p>
                    </div>
                  ))
                )}

                <div className="pt-2 font-semibold text-slate-200">Similar Previous Tasks</div>
                {activeTask.analysis.resourceMatchSummary.matchedPreviousTasks.length === 0 ? (
                  <p className="text-slate-500">No matching prior tasks.</p>
                ) : (
                  activeTask.analysis.resourceMatchSummary.matchedPreviousTasks.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setSelectedTaskId(pt.id)}
                      className="block w-full rounded border border-slate-800 bg-[#0B0F17] p-2 text-left hover:border-slate-700"
                    >
                      <div className="truncate font-medium text-slate-200">{pt.title}</div>
                      <div className="text-[11px] text-slate-400">{pt.outcome}</div>
                    </button>
                  ))
                )}
              </div>

              <div className="p-4 space-y-1.5">
                <div className="font-semibold text-slate-200">Verification Checklist</div>
                <ul className="list-disc space-y-1 pl-4 text-slate-400">
                  {activeTask.analysis.verificationChecklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <div className="p-4 text-slate-500">
              Submit or select a practical task to inspect matched source pages, scripts, tools, and verification evidence.
            </div>
          )}
        </aside>
      </div>

      <ResourceUploadModal
        isOpen={uploadModalMode !== null}
        initialMode={uploadModalMode || 'files'}
        onClose={() => setUploadModalMode(null)}
        onUploaded={loadSnapshot}
      />

      <ResourceDetailModal
        target={inspectTarget}
        onClose={() => setInspectTarget(null)}
      />
    </div>
  );
}
