import type { FeatureRoadmapItem, NemotronModelOption, WorkspaceSettings } from '../src/types/workspace.ts';

export const NVIDIA_CHAT_COMPLETIONS_URL =
  'https://integrate.api.nvidia.com/v1/chat/completions';

export const NVIDIA_MODELS_URL =
  'https://integrate.api.nvidia.com/v1/models';

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

export const RETIRED_NVIDIA_MODELS = new Set<string>([
  'nvidia/llama-3.3-nemotron-super-49b-v1',
]);

export function getConfiguredDefaultModel(): string {
  const envModel = (process.env.NVIDIA_MODEL || '').trim();
  if (envModel && !RETIRED_NVIDIA_MODELS.has(envModel)) {
    return envModel;
  }
  return DEFAULT_NVIDIA_MODEL;
}

export const NEMOTRON_MODELS: NemotronModelOption[] = [
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    label: 'Nemotron 3.5 Super VL 120B A12B',
    contextWindow: '128K',
    notes: 'Primary default multimodal & reasoning Nemotron model for practical penetration-testing research and resource synthesis.',
  },
  {
    id: 'nvidia/llama-3.1-nemotron-70b-instruct',
    label: 'Llama 3.1 Nemotron 70B Instruct',
    contextWindow: '128K',
    notes: 'Instruction-tuned Nemotron model for enumeration planning, vulnerability analysis, and reporting.',
  },
  {
    id: 'nvidia/nemotron-4-340b-instruct',
    label: 'Nemotron-4 340B Instruct',
    contextWindow: '4K',
    notes: 'Large-scale technical synthesis model for complex multi-step workflows.',
  },
  {
    id: 'nvidia/llama-3.1-nemotron-51b-instruct',
    label: 'Llama 3.1 Nemotron 51B Instruct',
    contextWindow: '128K',
    notes: 'Low-latency Nemotron model for rapid terminal output triage and iteration.',
  },
];

export function getAvailableModels(): NemotronModelOption[] {
  const configured = getConfiguredDefaultModel();
  if (NEMOTRON_MODELS.some((m) => m.id === configured)) {
    return NEMOTRON_MODELS;
  }
  return [
    {
      id: configured,
      label: configured,
      contextWindow: 'Configured',
      notes: 'Configured via backend NVIDIA_MODEL environment variable.',
    },
    ...NEMOTRON_MODELS,
  ];
}

export const DEFAULT_SYSTEM_PROMPT =
  'You are Nemotron AI Workspace, a practical penetration-testing technical assistant for authorized security engagements and lab environments. Prioritize uploaded files, saved methodologies, reusable scripts, and previous solutions from the workspace knowledge base. Always cite exact filenames and page numbers when retrieved knowledge is present, distinguish verified references from unverified assumptions, never fabricate terminal outputs, and never execute scripts automatically without explicit user approval.';

export function getDefaultSettings(): WorkspaceSettings {
  return {
    selectedModel: getConfiguredDefaultModel(),
    temperature: 0.2,
    maxTokens: 1400,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    requireExplicitScriptApproval: true,
    includePageCitationsInPrompt: true,
  };
}

export const DEFAULT_SETTINGS: WorkspaceSettings = getDefaultSettings();

export const WORKSPACE_ROADMAP: FeatureRoadmapItem[] = [
  {
    id: 'ai-workspace',
    name: 'AI Workspace',
    category: 'Core Workbench',
    stage: 'implemented',
    summary: 'Unified Nemotron workbench with Learn, Guided, and Complete Procedure modes, file attachments, terminal triage, and live RAG citations.',
    viewTarget: 'workspace',
  },
  {
    id: 'knowledge-base',
    name: 'Knowledge Base',
    category: 'Memory & Storage',
    stage: 'implemented',
    summary: 'Permanent Markdown & Firestore memory storage with verbatim original preservation, AI extraction, version history, and linking.',
    viewTarget: 'knowledge',
  },
  {
    id: 'files-vault',
    name: 'Files',
    category: 'Documents',
    stage: 'implemented',
    summary: 'Original binary preservation, page-by-page document extraction, OCR, and hybrid full-text + vector indexing.',
    viewTarget: 'files',
  },
  {
    id: 'methodologies-library',
    name: 'Methodologies',
    category: 'Procedures',
    stage: 'implemented',
    summary: 'Step-by-step penetration-testing playbooks extracted from uploaded materials and saved notes.',
    viewTarget: 'methodologies',
  },
  {
    id: 'scripts-commands',
    name: 'Scripts & Commands',
    category: 'Tooling',
    stage: 'implemented',
    summary: 'Reusable uploaded scripts with read-only AI inspection and copyable command reference library.',
    viewTarget: 'scripts',
  },
  {
    id: 'lab-history',
    name: 'Lab History',
    category: 'Execution & Triage',
    stage: 'implemented',
    summary: 'Practical task solver, terminal output analysis, troubleshooting fixes, and reusable lab solutions.',
    viewTarget: 'labs',
  },
];

export function getNvidiaApiKey(): string {
  return (process.env.NVIDIA_API_KEY || '').trim();
}
