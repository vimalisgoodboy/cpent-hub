import { getFirebaseIdToken } from '../firebase';
import type {
  ChatMessage,
  NvidiaVerificationResult,
  ResearchProject,
  ResearchThread,
  ServerHealthStatus,
  WorkspaceSettings,
  WorkspaceSnapshot,
} from '../types/workspace';

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getFirebaseIdToken();
  return {
    ...(extra || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON response from server (HTTP ${response.status}).`);
    }
  }

  if (!response.ok) {
    const errorObj = data as { error?: string; message?: string } | null;
    const message =
      errorObj?.error || errorObj?.message || `Request failed with HTTP ${response.status}.`;
    throw new Error(message);
  }

  return data as T;
}

export async function fetchHealth(): Promise<ServerHealthStatus> {
  const res = await fetch('/api/health');
  return parseJsonResponse<ServerHealthStatus>(res);
}

export async function fetchWorkspace(): Promise<WorkspaceSnapshot> {
  const headers = await authHeaders();
  const res = await fetch('/api/workspace', { headers });
  return parseJsonResponse<WorkspaceSnapshot>(res);
}

export async function createProjectApi(input: {
  name: string;
  domain: string;
  description: string;
}): Promise<{ project: ResearchProject; initialThread: ResearchThread }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  return parseJsonResponse<{ project: ResearchProject; initialThread: ResearchThread }>(res);
}

export async function deleteProjectApi(projectId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseJsonResponse<{ deleted: boolean }>(res);
}

export async function createThreadApi(
  projectId: string,
  title: string,
): Promise<{ thread: ResearchThread }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/threads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title }),
  });
  return parseJsonResponse<{ thread: ResearchThread }>(res);
}

export async function deleteThreadApi(threadId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`/api/threads/${encodeURIComponent(threadId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseJsonResponse<{ deleted: boolean }>(res);
}

export async function updateSettingsApi(
  updates: Partial<WorkspaceSettings>,
): Promise<{ settings: WorkspaceSettings }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers,
    body: JSON.stringify(updates),
  });
  return parseJsonResponse<{ settings: WorkspaceSettings }>(res);
}

export async function verifyNvidiaApi(model?: string): Promise<NvidiaVerificationResult> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/nvidia/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({ model }),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as NvidiaVerificationResult;
  } catch {
    throw new Error(`Failed to verify NVIDIA Build API connection (HTTP ${res.status}).`);
  }
}

export async function sendChatCompletionApi(params: {
  threadId: string;
  prompt: string;
  model?: string;
  mode?: 'learning' | 'guided_lab' | 'complete_procedure';
  terminalOutput?: string;
  attachmentContext?: string;
  technicalCategory?: string;
  autoCapture?: boolean;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  thread: ResearchThread | null;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  capturedMemory?: import('../types/memory').KnowledgeMemoryRecord | null;
}> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<{
    thread: ResearchThread | null;
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    capturedMemory?: import('../types/memory').KnowledgeMemoryRecord | null;
  }>(res);
}
