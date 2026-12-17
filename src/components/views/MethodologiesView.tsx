import type { User } from 'firebase/auth';
import { BookOpen, Check, ClipboardCopy, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  extractTechnicalCategoriesFromTags,
  matchesTechnicalCategoryFilter,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import { fetchEcCouncilWorkspace } from '../../services/eccouncilApi';
import { loadCloudKnowledgeRecords } from '../../services/firestoreKnowledge';
import { fetchMemoryWorkspace } from '../../services/memoryApi';
import type { EcCouncilMethodology } from '../../types/eccouncil';
import type { KnowledgeMemoryRecord } from '../../types/memory';
import type { WorkspaceView } from '../../types/workspace';

interface MethodologiesViewProps {
  cloudUser: User | null;
  onNavigate: (view: WorkspaceView) => void;
}

interface UnifiedMethodology {
  id: string;
  name: string;
  category: string;
  techCategories: string[];
  sourceFilename: string;
  pageReference: string;
  purpose: string;
  prerequisites: string[];
  steps: string[];
  commands: string[];
  expectedOutput: string;
  interpretation: string;
  troubleshooting: string[];
  sourceKind: 'extracted' | 'memory';
}

function toUnifiedFromExtracted(m: EcCouncilMethodology): UnifiedMethodology {
  return {
    id: `ec-${m.id}`,
    name: m.name,
    category: m.category,
    techCategories: extractTechnicalCategoriesFromTags([m.category]),
    sourceFilename: m.sourceFilename,
    pageReference: m.pageReference,
    purpose: m.purpose,
    prerequisites: m.prerequisites,
    steps: m.steps,
    commands: [],
    expectedOutput: m.expectedOutput,
    interpretation: m.interpretation,
    troubleshooting: m.troubleshooting,
    sourceKind: 'extracted',
  };
}

function toUnifiedFromMemory(mem: KnowledgeMemoryRecord): UnifiedMethodology {
  return {
    id: `mem-${mem.id}`,
    name: mem.title,
    category: mem.category,
    techCategories: extractTechnicalCategoriesFromTags(mem.tags),
    sourceFilename: mem.originalFilename || mem.sourceInfo || 'Knowledge Base Entry',
    pageReference: mem.verificationLabel,
    purpose: mem.analysis.shortSummary || mem.description || mem.analysis.mainTopic,
    prerequisites: mem.analysis.prerequisites,
    steps:
      mem.analysis.procedures.length > 0
        ? mem.analysis.procedures
        : mem.originalText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 15),
    commands: mem.analysis.commandsIdentified,
    expectedOutput: mem.analysis.importantFacts.join(' · ') || 'Verify target response against expected lab behavior.',
    interpretation: mem.analysis.aiSummary || 'Review output parameters and validate scope.',
    troubleshooting: mem.analysis.warnings,
    sourceKind: 'memory',
  };
}

export function MethodologiesView({ cloudUser, onNavigate }: MethodologiesViewProps) {
  const [items, setItems] = useState<UnifiedMethodology[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [techFilter, setTechFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const loadMethodologies = useCallback(async () => {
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
          // Keep server list if cloud read fails
        }
      }

      const memoryMethodologies = mergedMemories
        .filter(
          (m) =>
            m.category === 'methodologies' ||
            m.analysis.methodologiesIdentified.length > 0,
        )
        .map(toUnifiedFromMemory);

      const extractedMethodologies = ecSnap.methodologies.map(toUnifiedFromExtracted);

      const combined = [...extractedMethodologies, ...memoryMethodologies];
      setItems(combined);
      setSelectedId((prev) =>
        prev && combined.some((i) => i.id === prev) ? prev : combined[0]?.id || '',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load methodologies.');
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadMethodologies();
  }, [loadMethodologies]);

  const q = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (
      !matchesTechnicalCategoryFilter(techFilter, [
        item.category,
        ...item.techCategories,
        item.name,
      ])
    ) {
      return false;
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.purpose.toLowerCase().includes(q) ||
      item.sourceFilename.toLowerCase().includes(q) ||
      item.steps.some((s) => s.toLowerCase().includes(q))
    );
  });

  const active = filtered.find((i) => i.id === selectedId) || filtered[0] || null;

  const handleCopy = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Methodologies
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Step-by-step penetration testing procedures extracted from uploaded files and saved technical notes ·{' '}
            <span className="tabular-nums">{items.length} methodologies</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('knowledge')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3.5 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Methodology
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-5 py-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search methodologies, steps, or source files..."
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
          Loading methodologies...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-10 text-center">
          <BookOpen className="mx-auto h-7 w-7 text-slate-500" />
          <h2 className="mt-3 font-display text-sm font-semibold text-slate-200">
            No matching methodologies found
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Upload technical playbooks or paste structured methodologies in Knowledge Base to populate this library.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <aside className="max-h-[70vh] space-y-1.5 overflow-y-auto rounded-xl border border-slate-800/80 bg-[#111723] p-3 lg:col-span-4">
            {filtered.map((item) => {
              const isSelected = active?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`block w-full rounded-lg border p-3 text-left transition-colors ${
                    isSelected
                      ? 'border-[#76B900]/70 bg-[#172133]'
                      : 'border-slate-800/70 bg-[#0B0F17] hover:border-slate-700'
                  }`}
                >
                  <div className="truncate text-xs font-semibold text-slate-100">
                    {item.name}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-slate-400">
                    {item.techCategories.length > 0
                      ? item.techCategories.join(', ')
                      : item.category}{' '}
                    · {item.sourceFilename}
                  </div>
                </button>
              );
            })}
          </aside>

          {active && (
            <section className="space-y-5 rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs lg:col-span-8">
              <div className="border-b border-slate-800/80 pb-4">
                <div className="font-mono text-[11px] text-[#A6E22E]">
                  {active.sourceFilename} · {active.pageReference}
                </div>
                <h2 className="mt-1 font-display text-base font-semibold text-slate-100">
                  {active.name}
                </h2>
                <p className="mt-1.5 leading-relaxed text-slate-300">{active.purpose}</p>
              </div>

              {active.prerequisites.length > 0 && (
                <div>
                  <h3 className="font-semibold text-slate-200">Prerequisites</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                    {active.prerequisites.map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="font-semibold text-slate-200">Ordered Procedure</h3>
                <ol className="mt-2 space-y-2">
                  {active.steps.map((step, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-slate-200"
                    >
                      <span className="mr-2 font-mono font-semibold text-[#76B900] tabular-nums">
                        {idx + 1}.
                      </span>
                      {step}
                    </li>
                  ))}
                </ol>
              </div>

              {active.commands.length > 0 && (
                <div>
                  <h3 className="font-semibold text-slate-200">Associated Commands</h3>
                  <div className="mt-2 space-y-1.5">
                    {active.commands.map((cmd, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2"
                      >
                        <code className="overflow-x-auto font-mono text-[11px] text-[#76B900]">
                          {cmd}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopy(cmd)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                          aria-label="Copy command"
                        >
                          {copiedCmd === cmd ? (
                            <Check className="h-3.5 w-3.5 text-[#76B900]" />
                          ) : (
                            <ClipboardCopy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-4 sm:grid-cols-2">
                <div>
                  <h3 className="font-semibold text-slate-200">Expected Output</h3>
                  <p className="mt-1 text-slate-300">{active.expectedOutput}</p>
                  <p className="mt-1 text-slate-400">{active.interpretation}</p>
                </div>
                <div>
                  <h3 className="font-semibold text-slate-200">Troubleshooting & Warnings</h3>
                  {active.troubleshooting.length === 0 ? (
                    <p className="mt-1 text-slate-500">No troubleshooting notes recorded.</p>
                  ) : (
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                      {active.troubleshooting.map((t, idx) => (
                        <li key={idx}>{t}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
