import type { User } from 'firebase/auth';
import {
  Check,
  ClipboardCopy,
  Code2,
  Plus,
  Search,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  extractTechnicalCategoriesFromTags,
  matchesTechnicalCategoryFilter,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import {
  explainEcCouncilScriptApi,
  fetchEcCouncilWorkspace,
} from '../../services/eccouncilApi';
import { loadCloudKnowledgeRecords } from '../../services/firestoreKnowledge';
import { fetchMemoryWorkspace } from '../../services/memoryApi';
import type { EcCouncilCommandRecord, EcCouncilScript } from '../../types/eccouncil';
import type { KnowledgeMemoryRecord } from '../../types/memory';
import type { WorkspaceView } from '../../types/workspace';

interface ScriptsCommandsViewProps {
  cloudUser: User | null;
  onNavigate: (view: WorkspaceView) => void;
}

type SubTab = 'scripts' | 'commands';

interface UnifiedScript {
  id: string;
  ecScriptId?: string;
  filename: string;
  language: string;
  purpose: string;
  requiredPermissions: string;
  inputParameters: string[];
  dependencies: string[];
  expectedOutput: string;
  potentialRisks: string[];
  originalContent: string;
  pageReference: string;
  techCategories: string[];
}

interface UnifiedCommand {
  id: string;
  tool: string;
  command: string;
  description: string;
  sourceName: string;
  pageRef: string;
  techCategories: string[];
}

export function ScriptsCommandsView({
  cloudUser,
  onNavigate,
}: ScriptsCommandsViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('scripts');
  const [scripts, setScripts] = useState<UnifiedScript[]>([]);
  const [commands, setCommands] = useState<UnifiedCommand[]>([]);
  const [selectedScriptId, setSelectedScriptId] = useState('');
  const [query, setQuery] = useState('');
  const [techFilter, setTechFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [explaining, setExplaining] = useState(false);
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
          mergedMemories = Array.from(map.values());
        } catch {
          // Keep server list if cloud read is unavailable
        }
      }

      const ecScripts: UnifiedScript[] = ecSnap.scripts.map((s: EcCouncilScript) => ({
        id: `ec-${s.id}`,
        ecScriptId: s.id,
        filename: s.filename,
        language: s.language,
        purpose: s.purpose,
        requiredPermissions: s.requiredPermissions,
        inputParameters: s.inputParameters,
        dependencies: s.dependencies,
        expectedOutput: s.expectedOutput,
        potentialRisks: s.potentialRisks,
        originalContent: s.originalContent,
        pageReference: s.pageReference,
        techCategories: extractTechnicalCategoriesFromTags([s.purpose, s.language]),
      }));

      const ecFilenames = new Set(ecScripts.map((s) => s.filename.toLowerCase()));
      const memScripts: UnifiedScript[] = mergedMemories
        .filter(
          (m) =>
            m.category === 'scripts' &&
            !ecFilenames.has((m.originalFilename || m.title).toLowerCase()),
        )
        .map((m) => ({
          id: `mem-${m.id}`,
          filename: m.originalFilename || m.title,
          language: m.originalFilename?.split('.').pop()?.toUpperCase() || 'SCRIPT',
          purpose: m.analysis.shortSummary || m.description || m.title,
          requiredPermissions: 'Review script privileges before manual execution',
          inputParameters: m.analysis.importantParameters,
          dependencies: m.analysis.dependencies,
          expectedOutput: m.analysis.importantFacts.join(' · ') || 'Verify target response.',
          potentialRisks:
            m.analysis.warnings.length > 0
              ? m.analysis.warnings
              : ['Verify target scope and rate impact manually before running.'],
          originalContent: m.originalText,
          pageReference: m.verificationLabel,
          techCategories: extractTechnicalCategoriesFromTags(m.tags),
        }));

      const combinedScripts = [...ecScripts, ...memScripts];
      setScripts(combinedScripts);
      setSelectedScriptId((prev) =>
        prev && combinedScripts.some((s) => s.id === prev)
          ? prev
          : combinedScripts[0]?.id || '',
      );

      const ecCmds: UnifiedCommand[] = ecSnap.commands.map(
        (c: EcCouncilCommandRecord) => ({
          id: `ecc-${c.id}`,
          tool: c.tool,
          command: c.command,
          description: c.description,
          sourceName: c.filename,
          pageRef: `p.${c.pageNumber}`,
          techCategories: extractTechnicalCategoriesFromTags([c.tool, c.description]),
        }),
      );

      const memCmds: UnifiedCommand[] = [];
      for (const m of mergedMemories) {
        const cats = extractTechnicalCategoriesFromTags(m.tags);
        for (let idx = 0; idx < m.analysis.commandsIdentified.length; idx++) {
          const cmd = m.analysis.commandsIdentified[idx];
          memCmds.push({
            id: `memc-${m.id}-${idx}`,
            tool: m.analysis.toolsIdentified[0] || 'CLI',
            command: cmd,
            description: m.title,
            sourceName: m.originalFilename || m.title,
            pageRef: m.verificationLabel,
            techCategories: cats,
          });
        }
      }

      setCommands([...ecCmds, ...memCmds]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scripts & commands.');
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const handleExplain = async (script: UnifiedScript) => {
    if (!script.ecScriptId || explaining) return;
    setExplaining(true);
    try {
      const res = await explainEcCouncilScriptApi(script.ecScriptId);
      setExplanations((prev) => ({ ...prev, [script.id]: res.explanation }));
    } catch (err) {
      setExplanations((prev) => ({
        ...prev,
        [script.id]: err instanceof Error ? err.message : 'Unable to explain script.',
      }));
    } finally {
      setExplaining(false);
    }
  };

  const q = query.trim().toLowerCase();

  const filteredScripts = scripts.filter((s) => {
    if (
      !matchesTechnicalCategoryFilter(techFilter, [
        ...s.techCategories,
        s.purpose,
        s.language,
      ])
    ) {
      return false;
    }
    if (!q) return true;
    return (
      s.filename.toLowerCase().includes(q) ||
      s.language.toLowerCase().includes(q) ||
      s.purpose.toLowerCase().includes(q) ||
      s.originalContent.toLowerCase().includes(q)
    );
  });

  const activeScript =
    filteredScripts.find((s) => s.id === selectedScriptId) ||
    filteredScripts[0] ||
    null;

  const filteredCommands = commands.filter((c) => {
    if (
      !matchesTechnicalCategoryFilter(techFilter, [
        ...c.techCategories,
        c.tool,
        c.description,
      ])
    ) {
      return false;
    }
    if (!q) return true;
    return (
      c.command.toLowerCase().includes(q) ||
      c.tool.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.sourceName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Scripts & Commands
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Read-only script review with explicit human approval guardrails and searchable command library ·{' '}
            <span className="tabular-nums">
              {scripts.length} scripts · {commands.length} commands
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-[#0B0F17] p-1">
            <button
              type="button"
              onClick={() => setSubTab('scripts')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                subTab === 'scripts'
                  ? 'bg-[#172133] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Scripts ({scripts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('commands')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                subTab === 'commands'
                  ? 'bg-[#172133] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Commands ({commands.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('knowledge')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3.5 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Script / Command
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-5 py-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              subTab === 'scripts'
                ? 'Search script filenames, languages, or code...'
                : 'Search commands, tools, flags, or source documents...'
            }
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
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-[#111723] p-4 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs text-slate-400">
          Loading scripts and commands...
        </div>
      ) : subTab === 'scripts' ? (
        filteredScripts.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-10 text-center">
            <Code2 className="mx-auto h-7 w-7 text-slate-500" />
            <h2 className="mt-3 font-display text-sm font-semibold text-slate-200">
              No matching scripts stored
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Upload `.py`, `.sh`, `.ps1`, `.js`, or `.ts` scripts or save code in Knowledge Base for read-only review.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <aside className="max-h-[70vh] space-y-1.5 overflow-y-auto rounded-xl border border-slate-800/80 bg-[#111723] p-3 lg:col-span-4">
              {filteredScripts.map((script) => (
                <button
                  key={script.id}
                  type="button"
                  onClick={() => setSelectedScriptId(script.id)}
                  className={`block w-full rounded-lg border p-3 text-left transition-colors ${
                    activeScript?.id === script.id
                      ? 'border-[#76B900]/70 bg-[#172133]'
                      : 'border-slate-800/70 bg-[#0B0F17] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-slate-100">
                      {script.filename}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {script.language}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                    {script.purpose}
                  </div>
                </button>
              ))}
            </aside>

            {activeScript && (
              <section className="space-y-4 rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs lg:col-span-8">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-slate-400">
                      {activeScript.language} · {activeScript.pageReference}
                    </div>
                    <h2 className="mt-1 font-mono text-base font-semibold text-slate-100">
                      {activeScript.filename}
                    </h2>
                    <p className="mt-1 text-slate-300">{activeScript.purpose}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeScript.ecScriptId && (
                      <button
                        type="button"
                        disabled={explaining}
                        onClick={() => void handleExplain(activeScript)}
                        className="rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {explaining ? 'Analyzing...' : 'Explain Script'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(activeScript.id, activeScript.originalContent)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      {copiedId === activeScript.id ? (
                        <Check className="h-3.5 w-3.5 text-[#76B900]" />
                      ) : (
                        <ClipboardCopy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === activeScript.id ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>
                </div>

                {/* Human Approval Gate */}
                <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-slate-300">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#76B900]" />
                  <span>
                    Read-only inspection. Scripts are never executed automatically—verify target scope, parameters, and permissions before running manually in an authorized lab.
                  </span>
                </div>

                {explanations[activeScript.id] && (
                  <div className="rounded-lg border border-[#76B900]/30 bg-[#0B0F17] p-4">
                    <div className="mb-1.5 font-semibold text-[#76B900]">
                      Nemotron Read-Only Code Breakdown
                    </div>
                    <pre className="whitespace-pre-wrap font-sans leading-relaxed text-slate-200">
                      {explanations[activeScript.id]}
                    </pre>
                  </div>
                )}

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">Required Permissions</dt>
                    <dd className="mt-0.5 text-slate-200">
                      {activeScript.requiredPermissions}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Input Parameters</dt>
                    <dd className="mt-0.5 font-mono text-slate-200">
                      {activeScript.inputParameters.join(', ') || 'Inspect script arguments'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Dependencies</dt>
                    <dd className="mt-0.5 font-mono text-slate-200">
                      {activeScript.dependencies.join(', ') || 'Standard runtime'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Potential Risks</dt>
                    <dd className="mt-0.5 text-amber-300">
                      {activeScript.potentialRisks.join(' · ')}
                    </dd>
                  </div>
                </dl>

                <div>
                  <div className="mb-1.5 font-semibold text-slate-200">
                    Preserved Script Source
                  </div>
                  <pre className="max-h-96 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                    {activeScript.originalContent}
                  </pre>
                </div>
              </section>
            )}
          </div>
        )
      ) : filteredCommands.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-10 text-center">
          <Terminal className="mx-auto h-7 w-7 text-slate-500" />
          <h2 className="mt-3 font-display text-sm font-semibold text-slate-200">
            No matching commands found
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Commands are automatically indexed whenever you upload manuals or paste notes into Knowledge Base.
          </p>
        </div>
      ) : (
        <section className="rounded-xl border border-slate-800/80 bg-[#111723]">
          <div className="divide-y divide-slate-800/60">
            {filteredCommands.map((cmd) => (
              <div
                key={cmd.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 hover:bg-[#161E2E]/60 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-200">{cmd.tool}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{cmd.description}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">
                      {cmd.sourceName} ({cmd.pageRef})
                    </span>
                  </div>
                  <pre className="overflow-x-auto rounded border border-slate-800 bg-[#0B0F17] px-3 py-1.5 font-mono text-[11px] text-[#76B900]">
                    {cmd.command}
                  </pre>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy(cmd.id, cmd.command)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {copiedId === cmd.id ? (
                    <Check className="h-3.5 w-3.5 text-[#76B900]" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === cmd.id ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
