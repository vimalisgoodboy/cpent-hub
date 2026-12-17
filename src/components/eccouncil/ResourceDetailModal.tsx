import { AlertTriangle, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { explainEcCouncilScriptApi } from '../../services/eccouncilApi';
import type {
  EcCouncilMethodology,
  EcCouncilResource,
  EcCouncilScript,
} from '../../types/eccouncil';

export type InspectTarget =
  | { kind: 'resource'; item: EcCouncilResource; highlightPage?: number }
  | { kind: 'methodology'; item: EcCouncilMethodology }
  | { kind: 'script'; item: EcCouncilScript };

interface ResourceDetailModalProps {
  target: InspectTarget | null;
  onClose: () => void;
}

export function ResourceDetailModal({ target, onClose }: ResourceDetailModalProps) {
  const [explaining, setExplaining] = useState(false);
  const [scriptExplanation, setScriptExplanation] = useState<string | null>(null);

  if (!target) {
    return null;
  }

  const handleExplainScript = async (scriptId: string) => {
    setExplaining(true);
    try {
      const res = await explainEcCouncilScriptApi(scriptId);
      setScriptExplanation(res.explanation);
    } catch (err) {
      setScriptExplanation(
        err instanceof Error ? err.message : 'Unable to explain script.',
      );
    } finally {
      setExplaining(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-xl border border-slate-800 bg-[#111723]">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 px-6 py-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-400">
              {target.kind === 'resource'
                ? `${target.item.fileType} · ${target.item.processingStatus}`
                : target.kind === 'methodology'
                  ? `Methodology · ${target.item.category}`
                  : `Script Review · ${target.item.language}`}
            </div>
            <h2 className="truncate font-display text-base font-semibold text-slate-100">
              {target.kind === 'resource'
                ? target.item.filename
                : target.kind === 'methodology'
                  ? target.item.name
                  : target.item.filename}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setScriptExplanation(null);
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
          {target.kind === 'resource' && (
            <>
              {target.item.processingError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-950/30 p-3 text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{target.item.processingError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 border-b border-slate-800/80 pb-4 sm:grid-cols-2">
                <div>
                  <span className="text-slate-500">Tools Covered:</span>{' '}
                  <span className="text-slate-200">
                    {target.item.toolsCovered.join(', ') || 'None detected'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Categories:</span>{' '}
                  <span className="text-slate-200">
                    {target.item.categories.join(', ') || 'Uncategorized'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Methodologies:</span>{' '}
                  <span className="text-slate-200 tabular-nums">
                    {target.item.methodologiesCovered.length}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Indexing Status:</span>{' '}
                  <span className="text-slate-200">{target.item.indexingStatus}</span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="font-semibold text-slate-200">
                  Extracted Pages & Sections ({target.item.pages.length})
                </div>
                {target.item.pages.map((page) => (
                  <div
                    key={page.pageNumber}
                    className={`rounded-lg border p-4 ${
                      target.highlightPage === page.pageNumber
                        ? 'border-[#76B900] bg-[#141E14]'
                        : 'border-slate-800 bg-[#0B0F17]'
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span>{page.sectionHeading}</span>
                      <span className="font-mono tabular-nums">Page {page.pageNumber}</span>
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                      {page.text}
                    </pre>
                  </div>
                ))}
              </div>
            </>
          )}

          {target.kind === 'methodology' && (
            <div className="space-y-4">
              <div className="text-slate-400">
                Source: <span className="font-mono text-slate-200">{target.item.sourceFilename}</span> ·{' '}
                <span>{target.item.pageReference}</span>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Purpose & Objective</div>
                <p className="mt-1 text-slate-300">{target.item.purpose}</p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Prerequisites</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                  {target.item.prerequisites.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Step-by-Step Procedure</div>
                <ol className="mt-1 list-decimal space-y-1 pl-4 text-slate-300">
                  {target.item.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Expected Output & Interpretation</div>
                <p className="mt-1 text-slate-300">{target.item.expectedOutput}</p>
                <p className="mt-1 text-slate-400">{target.item.interpretation}</p>
              </div>
              <div>
                <div className="font-semibold text-slate-200">Troubleshooting & Common Mistakes</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                  {target.item.troubleshooting.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {target.kind === 'script' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-3">
                <div className="flex items-start gap-2 text-slate-300">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#76B900]" />
                  <span>
                    Read-only inspection. Scripts are never executed automatically without explicit user approval in an authorized lab.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={explaining}
                  onClick={() => void handleExplainScript(target.item.id)}
                  className="rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {explaining ? 'Analyzing...' : 'Explain Script'}
                </button>
              </div>

              {scriptExplanation && (
                <div className="rounded-lg border border-slate-700 bg-[#0B0F17] p-4">
                  <div className="mb-1.5 font-semibold text-[#76B900]">
                    Script Intelligence Explanation
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200">
                    {scriptExplanation}
                  </pre>
                </div>
              )}

              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Purpose</dt>
                  <dd className="mt-0.5 text-slate-200">{target.item.purpose}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Required Permissions</dt>
                  <dd className="mt-0.5 text-slate-200">{target.item.requiredPermissions}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Input Parameters</dt>
                  <dd className="mt-0.5 font-mono text-slate-200">
                    {target.item.inputParameters.join(', ')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Dependencies</dt>
                  <dd className="mt-0.5 font-mono text-slate-200">
                    {target.item.dependencies.join(', ') || 'None'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Expected Output</dt>
                  <dd className="mt-0.5 text-slate-200">{target.item.expectedOutput}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Potential Risks</dt>
                  <dd className="mt-0.5 text-amber-300">
                    {target.item.potentialRisks.join(' · ')}
                  </dd>
                </div>
              </dl>

              <div>
                <div className="mb-1.5 font-semibold text-slate-200">
                  Original Script Source ({target.item.pageReference})
                </div>
                <pre className="max-h-72 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                  {target.item.originalContent}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
