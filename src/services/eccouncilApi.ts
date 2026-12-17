import { getFirebaseIdToken } from '../firebase';
import type {
  EcCouncilNote,
  EcCouncilResource,
  EcCouncilScript,
  EcCouncilWorkingMode,
  EcCouncilWorkspaceSnapshot,
  PracticalTaskRecord,
  SubmittedLabResult,
} from '../types/eccouncil';

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getFirebaseIdToken();
  return {
    ...(extra || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Invalid server response (HTTP ${response.status}).`);
    }
  }
  if (!response.ok) {
    const errObj = data as { error?: string } | null;
    throw new Error(errObj?.error || `Request failed (HTTP ${response.status}).`);
  }
  return data as T;
}

export async function fetchEcCouncilWorkspace(): Promise<EcCouncilWorkspaceSnapshot> {
  const headers = await authHeaders();
  const res = await fetch('/api/eccouncil/workspace', { headers });
  return parseJson<EcCouncilWorkspaceSnapshot>(res);
}

export interface UploadResourceResponseItem {
  resource: EcCouncilResource;
  chunksIndexed: number;
  methodologiesExtracted: number;
  scriptsExtracted: number;
  commandsExtracted: number;
}

export async function uploadEcCouncilFiles(params: {
  files: File[];
  description?: string;
}): Promise<{ results: UploadResourceResponseItem[] }> {
  const formData = new FormData();
  for (const file of params.files) {
    formData.append('files', file);
  }
  if (params.description) {
    formData.append('description', params.description);
  }
  const headers = await authHeaders();
  const res = await fetch('/api/eccouncil/resources/upload', {
    method: 'POST',
    headers,
    body: formData,
  });
  return parseJson<{ results: UploadResourceResponseItem[] }>(res);
}

export async function createEcCouncilTextResource(params: {
  filename: string;
  content: string;
  description?: string;
}): Promise<UploadResourceResponseItem> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/eccouncil/resources/text', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJson<UploadResourceResponseItem>(res);
}

export async function deleteEcCouncilResourceApi(resourceId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`/api/eccouncil/resources/${encodeURIComponent(resourceId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseJson<{ deleted: boolean }>(res);
}

export async function explainEcCouncilScriptApi(scriptId: string): Promise<{
  script: EcCouncilScript;
  usedLiveNemotron: boolean;
  explanation: string;
}> {
  const headers = await authHeaders();
  const res = await fetch(`/api/eccouncil/scripts/${encodeURIComponent(scriptId)}/explain`, {
    method: 'POST',
    headers,
  });
  return parseJson<{
    script: EcCouncilScript;
    usedLiveNemotron: boolean;
    explanation: string;
  }>(res);
}

export async function analyzePracticalTaskApi(params: {
  taskDescription: string;
  targetDescription: string;
  mode: EcCouncilWorkingMode;
  attachment?: File | null;
}): Promise<{ task: PracticalTaskRecord }> {
  const formData = new FormData();
  formData.append('taskDescription', params.taskDescription);
  formData.append('targetDescription', params.targetDescription);
  formData.append('mode', params.mode);
  if (params.attachment) {
    formData.append('attachment', params.attachment);
  }

  const headers = await authHeaders();
  const res = await fetch('/api/eccouncil/tasks/analyze', {
    method: 'POST',
    headers,
    body: formData,
  });
  return parseJson<{ task: PracticalTaskRecord }>(res);
}

export async function switchTaskModeApi(
  taskId: string,
  mode: EcCouncilWorkingMode,
): Promise<{ task: PracticalTaskRecord }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/eccouncil/tasks/${encodeURIComponent(taskId)}/mode`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ mode }),
  });
  return parseJson<{ task: PracticalTaskRecord }>(res);
}

export async function submitTaskResultApi(params: {
  taskId: string;
  rawOutput: string;
  outputType: SubmittedLabResult['outputType'];
  attachment?: File | null;
}): Promise<{ task: PracticalTaskRecord; result: SubmittedLabResult }> {
  const formData = new FormData();
  formData.append('rawOutput', params.rawOutput);
  formData.append('outputType', params.outputType);
  if (params.attachment) {
    formData.append('attachment', params.attachment);
  }

  const headers = await authHeaders();
  const res = await fetch(
    `/api/eccouncil/tasks/${encodeURIComponent(params.taskId)}/submit-result`,
    {
      method: 'POST',
      headers,
      body: formData,
    },
  );
  return parseJson<{ task: PracticalTaskRecord; result: SubmittedLabResult }>(res);
}

export async function completeTaskAndSaveNoteApi(params: {
  taskId: string;
  finalOutcome: string;
  lessonsLearned: string;
}): Promise<{ task: PracticalTaskRecord; note: EcCouncilNote }> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(
    `/api/eccouncil/tasks/${encodeURIComponent(params.taskId)}/complete`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        finalOutcome: params.finalOutcome,
        lessonsLearned: params.lessonsLearned,
      }),
    },
  );
  return parseJson<{ task: PracticalTaskRecord; note: EcCouncilNote }>(res);
}

export async function deletePracticalTaskApi(taskId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`/api/eccouncil/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseJson<{ deleted: boolean }>(res);
}
