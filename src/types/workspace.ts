export type WorkspaceView =
  | 'workspace'
  | 'knowledge'
  | 'files'
  | 'methodologies'
  | 'scripts'
  | 'references'
  | 'labs'
  | 'projects'
  | 'reports'
  | 'settings';

export type WorkingMode = 'learning' | 'guided_lab' | 'complete_procedure';

export type ImplementationStage = 'implemented' | 'partial' | 'planned';

export interface NemotronModelOption {
  id: string;
  label: string;
  contextWindow: string;
  notes: string;
}

export interface CitationReference {
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  model?: string;
  mode?: WorkingMode;
  technicalCategory?: string;
  citations?: CitationReference[];
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface ResearchThread {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ResearchProject {
  id: string;
  name: string;
  domain: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSettings {
  selectedModel: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  requireExplicitScriptApproval: boolean;
  includePageCitationsInPrompt: boolean;
}

export interface FeatureRoadmapItem {
  id: string;
  name: string;
  category: string;
  stage: ImplementationStage;
  summary: string;
  viewTarget: WorkspaceView;
}

export interface ServerHealthStatus {
  status: 'ok';
  service: string;
  runtime: string;
  nvidiaConfigured: boolean;
  nvidiaEndpoint: string;
  activeModel: string;
  timestamp: string;
}

export interface WorkspaceSnapshot {
  projects: ResearchProject[];
  threads: ResearchThread[];
  settings: WorkspaceSettings;
  models: NemotronModelOption[];
  roadmap: FeatureRoadmapItem[];
  nvidiaConfigured: boolean;
  nvidiaEndpoint: string;
}

export interface NvidiaVerificationResult {
  connected: boolean;
  code: string;
  message: string;
  model?: string;
  checkedAt: string;
}
