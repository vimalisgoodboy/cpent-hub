import type { User } from 'firebase/auth';
import { BookMarked, Eye, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  extractTechnicalCategoriesFromTags,
  matchesTechnicalCategoryFilter,
  TECHNICAL_CATEGORIES,
} from '../../constants/technicalCategories';
import { fetchEcCouncilWorkspace } from '../../services/eccouncilApi';
import { loadCloudKnowledgeRecords } from '../../services/firestoreKnowledge';
import { fetchMemoryWorkspace, searchMemoriesApi } from '../../services/memoryApi';
import type { EcCouncilResource } from '../../types/eccouncil';
import type {
  HybridKnowledgeSearchHit,
  KnowledgeMemoryRecord,
  MemoryCategoryFolder,
} from '../../types/memory';
import type { WorkspaceView } from '../../types/workspace';
import { ResourceDetailModal, type InspectTarget } from '../eccouncil/ResourceDetailModal';

interface TechnicalReferencesViewProps {
  cloudUser: User | null;
  onNavigate: (view: WorkspaceView) => void;
}

const REFERENCE_FOLDERS: Array<{ id: MemoryCategoryFolder | 'all'; label: string }> = [
  { id: 'all', label: 'All Reference Folders' },
  { id: 'official-information', label: 'Official Documentation' },
  { id: 'exam-instructions', label: 'Scope & Rules' },
  { id: 'important-observations', label: 'Important Observations' },
  { id: 'exam-tips', label: 'Operational Tips' },
  { id: 'personal-notes', label: 'Personal Notes' },
];

export function TechnicalReferencesView({
  cloudUser,
  onNavigate,
}: TechnicalReferencesViewProps) {
  const [memories, setMemories] = useState<KnowledgeMemoryRecord[]>([]);
  const [resources, setResources] = useState<EcCouncilResource[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState<MemoryCategoryFolder | 'all'>('all');
  const [techFilter, setTechFilter] = useState('all');
  const [searchHits, setSearchHits] = useState<HybridKnowledgeSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedMemory, setSelectedMemory] = useState<KnowledgeMemoryRecord | null>(null);
  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null);

  const loadData = useCallback(async () => {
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
          // Keep server records
        }
      }

      setMemories(mergedMemories);
      setResources(ecSnap.resources);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load technical references.',
      );
    } finally {
      setLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleHybridSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const res = await searchMemoriesApi({
        q,
        category: folderFilter === 'all' ? 'all' : folderFilter,
      });
      setSearchHits(
        res.hits ||
          res.results.map((r) => ({
            recordId: r.id,
            title: r.title,
            sourceType: 'memory_record',
            category: r.category,
            verificationLabel: r.verificationLabel,
            filename: r.filename || r.originalFilename || r.title,
            pageNumber: r.pageNumber ?? null,
            sectionHeading: r.sectionHeading || r.analysis.mainTopic,
            excerpt: r.excerpt || r.analysis.shortSummary || r.originalText.slice(0, 240),
            sourceFilePath: r.originalFilePath,
            score: r.score,
            fullTextScore: r.fullTextScore || 0,
            vectorScore: r.vectorScore || 0,
            record: r,
          })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid search failed.');
    } finally {
      setSearching(false);
    }
  };

  const referenceMemories = memories.filter((m) => {
    if (folderFilter !== 'all' && m.category !== folderFilter) return false;
    if (
      !matchesTechnicalCategoryFilter(techFilter, [
        ...m.tags,
        m.description,
        m.sourceInfo,
        m.title,
      ])
    ) {
      return false;
    }
    return true;
  });

  const handleInspectHit = (hit: HybridKnowledgeSearchHit) => {
    const resMatch = resources.find(
      (r) => r.id === hit.recordId || r.filename.toLowerCase() === hit.filename.toLowerCase(),
    );
    if (resMatch) {
      setInspectTarget({
        kind: 'resource',
        item: resMatch,
        highlightPage: hit.pageNumber || 1,
      });
      return;
    }
    const memMatch = hit.record || memories.find((m) => m.id === hit.recordId);
    if (memMatch) {
      setSelectedMemory(memMatch);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Technical References
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Hybrid full-text and semantic index across uploaded guides, scope notes, observations, and page-level references ·{' '}
            <span className="tabular-nums">
              {resources.length} documents · {memories.length} records
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('knowledge')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-3.5 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Reference
        </button>
      </div>

      {/* Hybrid Search Bar */}
      <form
        onSubmit={handleHybridSearch}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-[#111723] px-5 py-3.5"
      >
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) setSearchHits(null);
            }}
            placeholder="Run hybrid search across indexed document pages and references..."
            className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
          />
        </div>

        <select
          value={folderFilter}
          onChange={(e) =>
            setFolderFilter(e.target.value as MemoryCategoryFolder | 'all')
          }
          className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-200 focus:border-[#76B900] focus:outline-none"
        >
          {REFERENCE_FOLDERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>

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

        <button
          type="submit"
          disabled={searching}
          className="rounded-lg bg-[#172133] px-4 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
        >
          {searching ? 'Searching...' : 'Search Index'}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-[#111723] p-4 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Hybrid Search Results */}
      {searchHits && (
        <section className="space-y-3 rounded-xl border border-[#76B900]/30 bg-[#111723] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Indexed Search Hits ({searchHits.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setSearchHits(null);
                setSearchQuery('');
              }}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Clear Search
            </button>
          </div>
          {searchHits.length === 0 ? (
            <p className="text-xs text-slate-400">
              No matching pages or reference records found for "{searchQuery}".
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {searchHits.map((hit, idx) => (
                <button
                  key={`${hit.recordId}-${idx}`}
                  type="button"
                  onClick={() => handleInspectHit(hit)}
                  className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3.5 text-left hover:border-slate-700"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="truncate font-semibold text-slate-100">
                      {hit.filename}
                      {hit.pageNumber ? ` · p.${hit.pageNumber}` : ''}
                    </span>
                    <span className="text-[#A6E22E] shrink-0">
                      {hit.verificationLabel}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs font-medium text-slate-200">
                    {hit.sectionHeading}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                    {hit.excerpt}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Main Split: References + Indexed Page Preview */}
      {loading ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs text-slate-400">
          Loading technical references...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-4">
              <h2 className="mb-3 font-display text-sm font-semibold text-slate-100">
                Indexed Reference Documents ({resources.length})
              </h2>
              {resources.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No documents indexed yet.
                </p>
              ) : (
                <div className="max-h-64 space-y-1.5 overflow-y-auto">
                  {resources.map((res) => (
                    <div
                      key={res.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono font-medium text-slate-100">
                          {res.filename}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {res.pages.length} {res.pages.length === 1 ? 'page' : 'pages'} ·{' '}
                          {res.toolsCovered.slice(0, 4).join(', ') || res.fileType}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectTarget({ kind: 'resource', item: res })}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#161E2E] px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800 shrink-0"
                      >
                        <Eye className="h-3 w-3" />
                        Pages
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-4">
              <h2 className="mb-3 font-display text-sm font-semibold text-slate-100">
                Knowledge Records ({referenceMemories.length})
              </h2>
              {referenceMemories.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  <BookMarked className="mx-auto mb-2 h-6 w-6 text-slate-600" />
                  No matching reference records.
                </div>
              ) : (
                <div className="max-h-80 space-y-1.5 overflow-y-auto">
                  {referenceMemories.map((mem) => {
                    const techCats = extractTechnicalCategoriesFromTags(mem.tags);
                    return (
                      <button
                        key={mem.id}
                        type="button"
                        onClick={() => setSelectedMemory(mem)}
                        className={`block w-full rounded-lg border p-2.5 text-left text-xs ${
                          selectedMemory?.id === mem.id
                            ? 'border-[#76B900]/70 bg-[#172133]'
                            : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-slate-100">
                            {mem.title}
                          </span>
                          <span className="font-mono text-[10px] text-[#A6E22E] shrink-0">
                            {mem.verificationLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          {techCats.length > 0 ? `${techCats.join(', ')} · ` : ''}
                          {mem.sourceInfo || mem.category}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-6 text-xs lg:col-span-7">
            {!selectedMemory ? (
              <div className="py-16 text-center text-slate-400">
                Select any knowledge record on the left or run a hybrid search to inspect original preserved text, extracted facts, warnings, and linked sources.
              </div>
            ) : (
              <div className="space-y-5">
                <div className="border-b border-slate-800/80 pb-4">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#A6E22E]">
                    <span>{selectedMemory.verificationLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-400">{selectedMemory.category}</span>
                    {selectedMemory.sourceInfo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-400">{selectedMemory.sourceInfo}</span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 font-display text-base font-semibold text-slate-100">
                    {selectedMemory.title}
                  </h2>
                  {selectedMemory.description && (
                    <p className="mt-1 text-slate-400">{selectedMemory.description}</p>
                  )}
                </div>

                {selectedMemory.analysis.aiSummary && (
                  <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                    <div className="mb-1 font-mono text-[11px] font-semibold text-[#76B900]">
                      [AI ANALYSIS] Structured Summary
                    </div>
                    <p className="leading-relaxed text-slate-200">
                      {selectedMemory.analysis.aiSummary}
                    </p>
                  </div>
                )}

                {selectedMemory.analysis.importantFacts.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-200">Extracted Facts</h3>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                      {selectedMemory.analysis.importantFacts.map((f, idx) => (
                        <li key={idx}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedMemory.analysis.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3.5 text-amber-200">
                    <div className="font-semibold">Warnings & Scope Notes</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {selectedMemory.analysis.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300">
                    {selectedMemory.recordType === 'uploaded_file'
                      ? '[ORIGINAL UPLOADED FILE] Extracted Text'
                      : '[ORIGINAL INPUT] Preserved Verbatim'}
                  </div>
                  <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                    {selectedMemory.originalText}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <ResourceDetailModal
        target={inspectTarget}
        onClose={() => setInspectTarget(null)}
      />
    </div>
  );
}
