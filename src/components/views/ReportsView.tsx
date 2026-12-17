import type { User } from 'firebase/auth';
import {
  Download,
  FileSpreadsheet,
  Printer,
  Save,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchEcCouncilWorkspace } from '../../services/eccouncilApi';
import {
  loadCloudKnowledgeRecords,
  saveRecordAndChunksToFirestore,
} from '../../services/firestoreKnowledge';
import {
  createMemoryApi,
  exportMemoryBackupApi,
  fetchMemoryWorkspace,
} from '../../services/memoryApi';
import type { EcCouncilNote, PracticalTaskRecord } from '../../types/eccouncil';
import type { KnowledgeMemoryRecord } from '../../types/memory';
import type { ResearchProject, WorkspaceView } from '../../types/workspace';

interface ReportsViewProps {
  activeProject: ResearchProject | null;
  cloudUser: User | null;
  onNavigate: (view: WorkspaceView) => void;
}

export function ReportsView({
  activeProject,
  cloudUser,
  onNavigate,
}: ReportsViewProps) {
  const [tasks, setTasks] = useState<PracticalTaskRecord[]>([]);
  const [notes, setNotes] = useState<EcCouncilNote[]>([]);
  const [memories, setMemories] = useState<KnowledgeMemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [reportTitle, setReportTitle] = useState(
    activeProject
      ? `${activeProject.name} — Technical Assessment Report`
      : 'Penetration Testing Technical Report',
  );
  const [scopeSummary, setScopeSummary] = useState(
    activeProject?.description || 'Authorized penetration testing engagement.',
  );
  const [executiveSummary, setExecutiveSummary] = useState('');
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [savingReport, setSavingReport] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ecSnap, memSnap] = await Promise.all([
        fetchEcCouncilWorkspace(),
        fetchMemoryWorkspace(),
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
          // Keep server records
        }
      }

      setTasks(ecSnap.tasks);
      setNotes(ecSnap.notes);
      setMemories(mergedMemories);
      setSelectedTaskIds(ecSnap.tasks.map((t) => t.id));
      setSelectedMemoryIds(
        mergedMemories
          .filter(
            (m) =>
              m.category === 'saved-solutions' ||
              m.category === 'lab-experiences' ||
              m.tags.some((t) => t.toLowerCase() === 'reporting'),
          )
          .slice(0, 10)
          .map((m) => m.id),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load report sources.');
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleTask = (id: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleMemory = (id: string) => {
    setSelectedMemoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const markdownReport = useMemo(() => {
    const chosenTasks = tasks.filter((t) => selectedTaskIds.includes(t.id));
    const chosenMemories = memories.filter((m) => selectedMemoryIds.includes(m.id));
    const chosenNotes = notes.filter((n) => selectedTaskIds.includes(n.taskId));

    const lines: string[] = [
      `# ${reportTitle.trim() || 'Technical Assessment Report'}`,
      '',
      `- Generated: ${new Date().toISOString()}`,
      `- Project: ${activeProject?.name || 'Workbench'} (${activeProject?.domain || 'General'})`,
      `- Target Scope: ${scopeSummary.trim() || 'Authorized target scope'}`,
      '',
      '## Executive Summary',
      executiveSummary.trim() ||
        `Compiled ${chosenTasks.length} practical lab/engagement task(s), ${chosenNotes.length} lab note(s), and ${chosenMemories.length} Knowledge Base finding(s).`,
      '',
    ];

    if (chosenTasks.length > 0) {
      lines.push('## Practical Findings & Lab Execution Summary', '');
      for (const t of chosenTasks) {
        lines.push(`### ${t.title}`);
        lines.push(`- Status: ${t.status}`);
        lines.push(
          `- Objective: ${t.analysis.taskUnderstanding.mainObjective}`,
        );
        lines.push(
          `- Methodology: ${t.analysis.approach.recommendedMethodologyName}`,
        );
        if (t.analysis.steps.length > 0) {
          lines.push('- Key Commands:');
          for (const s of t.analysis.steps.slice(0, 6)) {
            lines.push(`  - Step ${s.stepNumber}: \`${s.toolOrCommand}\` (${s.objective})`);
          }
        }
        if (t.submittedResults.length > 0) {
          lines.push('- Observed Evidence:');
          for (const r of t.submittedResults) {
            lines.push(`  - [${r.objectiveAchieved ? 'Verified' : 'Needs Follow-up'}] ${r.analysisSummary}`);
          }
        }
        lines.push('');
      }
    }

    if (chosenMemories.length > 0) {
      lines.push('## Knowledge Base Findings & Technical Notes', '');
      for (const m of chosenMemories) {
        lines.push(`### ${m.title}`);
        lines.push(`- Classification: ${m.verificationLabel} · Category: ${m.category}`);
        if (m.analysis.shortSummary) {
          lines.push(`- Summary: ${m.analysis.shortSummary}`);
        }
        if (m.analysis.commandsIdentified.length > 0) {
          lines.push(
            `- Commands: ${m.analysis.commandsIdentified.slice(0, 6).map((c) => `\`${c}\``).join(', ')}`,
          );
        }
        if (m.analysis.warnings.length > 0) {
          lines.push(`- Remediation / Warnings: ${m.analysis.warnings.join(' | ')}`);
        }
        lines.push('');
      }
    }

    return lines.join('\n');
  }, [
    activeProject,
    executiveSummary,
    memories,
    notes,
    reportTitle,
    scopeSummary,
    selectedMemoryIds,
    selectedTaskIds,
    tasks,
  ]);

  const handleDownloadMarkdown = () => {
    const blob = new Blob([markdownReport], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'technical-report'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveReportToKb = async () => {
    if (savingReport) return;
    setSavingReport(true);
    setStatusMsg(null);
    setError(null);
    try {
      const { memory, chunks } = await createMemoryApi({
        title: reportTitle.trim() || 'Technical Assessment Report',
        originalText: markdownReport,
        description: scopeSummary.trim(),
        category: 'saved-solutions',
        provenance: 'practical_lab_experience',
        recordType: 'manual_note',
        tags: ['Reporting', 'technical-report'],
        sourceInfo: 'Reports Generator',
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

      setStatusMsg('Report archived to Knowledge Base under Reporting.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save report.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const backup = await exportMemoryBackupApi();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nemotron-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON backup export failed.');
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Reports & Evidence Export
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Compile verified lab results, commands, and technical findings into Markdown or printable PDF reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSaveReportToKb()}
            disabled={savingReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingReport ? 'Saving...' : 'Archive to KB'}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3.5 py-1.5 text-xs font-semibold text-[#081004] hover:bg-[#84CC00]"
          >
            <Download className="h-3.5 w-3.5" />
            Download Markdown
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export JSON Backup
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#76B900]/30 bg-[#111723] px-4 py-3 text-xs text-[#76B900]">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-[#111723] px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs text-slate-400">
          Loading engagement tasks and Knowledge Base findings...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Builder Controls */}
          <aside className="space-y-4 rounded-xl border border-slate-800/80 bg-[#111723] p-5 text-xs lg:col-span-5">
            <div>
              <label className="mb-1 block font-medium text-slate-300">
                Report Title
              </label>
              <input
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-slate-100 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-300">
                Target Scope & Authorization Context
              </label>
              <input
                type="text"
                value={scopeSummary}
                onChange={(e) => setScopeSummary(e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-slate-100 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-300">
                Executive Summary (Optional)
              </label>
              <textarea
                rows={3}
                value={executiveSummary}
                onChange={(e) => setExecutiveSummary(e.target.value)}
                placeholder="Summarize key findings, impact, and remediation priorities..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div className="border-t border-slate-800/80 pt-3">
              <div className="mb-2 flex items-center justify-between font-semibold text-slate-200">
                <span>Include Lab History Tasks ({tasks.length})</span>
                <button
                  type="button"
                  onClick={() => onNavigate('labs')}
                  className="text-[11px] font-normal text-[#A6E22E] hover:underline"
                >
                  Open Lab History
                </button>
              </div>
              {tasks.length === 0 ? (
                <p className="text-slate-500">No practical tasks recorded yet.</p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {tasks.map((t) => (
                    <label
                      key={t.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTaskIds.includes(t.id)}
                        onChange={() => toggleTask(t.id)}
                        className="accent-[#76B900]"
                      />
                      <span className="min-w-0 flex-1 truncate text-slate-200">
                        {t.title}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {t.submittedResults.length} evidence
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-slate-800/80 pt-3">
              <div className="mb-2 font-semibold text-slate-200">
                Include Knowledge Base Records ({memories.length})
              </div>
              {memories.length === 0 ? (
                <p className="text-slate-500">No Knowledge Base records saved yet.</p>
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {memories.slice(0, 30).map((m) => (
                    <label
                      key={m.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2"
                    >
                      <input
                        type="checkbox"
                        checked={selectedMemoryIds.includes(m.id)}
                        onChange={() => toggleMemory(m.id)}
                        className="accent-[#76B900]"
                      />
                      <span className="min-w-0 flex-1 truncate text-slate-200">
                        {m.title}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {m.category}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* Live Markdown Report Preview */}
          <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-6 lg:col-span-7">
            <div className="mb-3 flex items-center justify-between border-b border-slate-800/80 pb-3">
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Live Markdown Report Preview
              </h2>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {markdownReport.length.toLocaleString()} chars
              </span>
            </div>
            <pre className="max-h-[72vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-[11px] leading-relaxed text-slate-200">
              {markdownReport}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
