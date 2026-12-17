import { AlertTriangle, CheckCircle2, RefreshCw, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  NemotronModelOption,
  NvidiaVerificationResult,
  WorkspaceSettings,
} from '../../types/workspace';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  models: NemotronModelOption[];
  nvidiaConfigured: boolean;
  nvidiaEndpoint: string;
  onSaveSettings: (updates: Partial<WorkspaceSettings>) => Promise<void>;
  onVerifyConnection: () => Promise<NvidiaVerificationResult>;
}

export function SettingsView({
  settings,
  models,
  nvidiaConfigured,
  nvidiaEndpoint,
  onSaveSettings,
  onVerifyConnection,
}: SettingsViewProps) {
  const [form, setForm] = useState<WorkspaceSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<NvidiaVerificationResult | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      await onSaveSettings(form);
      setSaveMessage('Workspace settings saved to backend.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const result = await onVerifyConnection();
      setVerification(result);
    } catch (err) {
      setVerification({
        connected: false,
        code: 'VERIFY_FAILED',
        message: err instanceof Error ? err.message : 'Connection verification failed.',
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="font-display text-xl font-semibold text-slate-100">
          Workspace Settings & Environment
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure NVIDIA Nemotron inference defaults, safety guardrails, and inspect server environment readiness.
        </p>
      </div>

      {/* Server-Side Credentials & Cloud Run Status (Read-Only) */}
      <section className="rounded-xl border border-slate-800/80 bg-[#111723] p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Backend NVIDIA Build API Status
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Credentials are stored exclusively on the Node.js backend via environment variables.
            </p>
          </div>
          <button
            type="button"
            onClick={handleVerify}
            disabled={verifying}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#161E2E] px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Testing...' : 'Verify Connection'}
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">API Endpoint</dt>
            <dd className="mt-1 font-mono text-slate-200 break-all">{nvidiaEndpoint}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Server Key (NVIDIA_API_KEY)</dt>
            <dd className="mt-1 flex items-center gap-1.5 font-medium text-slate-200">
              {nvidiaConfigured ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#76B900]" />
                  <span>Configured in server environment</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  <span>Not configured in server environment</span>
                </>
              )}
            </dd>
          </div>
        </dl>

        {verification && (
          <div className="mt-4 border-t border-slate-800/80 pt-4 text-xs">
            <div className="flex items-start gap-2">
              {verification.connected ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#76B900]" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <div>
                <div className="font-medium text-slate-200">{verification.message}</div>
                <div className="mt-0.5 text-slate-500 tabular-nums">
                  Checked at {new Date(verification.checkedAt).toLocaleTimeString()}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Persisted Model & Security Guardrail Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-xl border border-slate-800/80 bg-[#111723] p-6"
      >
        <h2 className="font-display text-base font-semibold text-slate-100">
          Model & Execution Guardrails
        </h2>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="settings-model"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Default Nemotron Model
            </label>
            <select
              id="settings-model"
              value={form.selectedModel}
              onChange={(e) => setForm({ ...form, selectedModel: e.target.value })}
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 font-mono text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
            >
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} ({model.id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-temp"
              className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-300"
            >
              <span>Temperature</span>
              <span className="font-mono tabular-nums text-slate-400">
                {form.temperature.toFixed(2)}
              </span>
            </label>
            <input
              id="settings-temp"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={form.temperature}
              onChange={(e) =>
                setForm({ ...form, temperature: Number(e.target.value) })
              }
              className="w-full accent-[#76B900]"
            />
          </div>

          <div>
            <label
              htmlFor="settings-max-tokens"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Max Output Tokens
            </label>
            <input
              id="settings-max-tokens"
              type="number"
              min={128}
              max={4096}
              step={64}
              value={form.maxTokens}
              onChange={(e) =>
                setForm({ ...form, maxTokens: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-[#76B900] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="settings-system-prompt"
            className="mb-1.5 block text-xs font-medium text-slate-300"
          >
            AI Workbench System Prompt
          </label>
          <textarea
            id="settings-system-prompt"
            rows={4}
            value={form.systemPrompt}
            onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
            className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 focus:border-[#76B900] focus:outline-none"
          />
        </div>

        <div className="space-y-3 border-t border-slate-800/80 pt-4">
          <label className="flex items-start gap-3 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.requireExplicitScriptApproval}
              onChange={(e) =>
                setForm({
                  ...form,
                  requireExplicitScriptApproval: e.target.checked,
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0B0F17] accent-[#76B900]"
            />
            <span>
              <span className="block font-medium text-slate-100">
                Require explicit user approval before any script execution
              </span>
              <span className="text-slate-400">
                Recommended security guardrail ensuring generated scripts never run automatically.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.includePageCitationsInPrompt}
              onChange={(e) =>
                setForm({
                  ...form,
                  includePageCitationsInPrompt: e.target.checked,
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0B0F17] accent-[#76B900]"
            />
            <span>
              <span className="block font-medium text-slate-100">
                Enforce document name and page number citations in RAG answers
              </span>
              <span className="text-slate-400">
                Instructs Nemotron to attach document names and page references when citing Knowledge Base documents and uploaded files.
              </span>
            </span>
          </label>
        </div>

        {error && (
          <p className="text-xs text-red-400" role="alert">
            {error}
          </p>
        )}
        {saveMessage && (
          <p className="text-xs text-[#76B900]" role="status">
            {saveMessage}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
