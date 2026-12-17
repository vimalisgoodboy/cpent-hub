import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ChatMessage,
  ResearchProject,
  ResearchThread,
  WorkspaceSettings,
} from '../src/types/workspace.ts';
import {
  RETIRED_NVIDIA_MODELS,
  getAvailableModels,
  getConfiguredDefaultModel,
  getDefaultSettings,
} from './config.ts';

interface PersistedWorkspaceData {
  projects: ResearchProject[];
  threads: ResearchThread[];
  settings: WorkspaceSettings;
}

const DATA_DIR = path.resolve(process.cwd(), '.workspace-data');
const DATA_FILE = path.resolve(DATA_DIR, 'state.json');

function createSeedData(): PersistedWorkspaceData {
  const now = new Date().toISOString();
  const projectOneId = 'proj-ad-lateral-lab';
  const projectTwoId = 'proj-web-api-assessment';

  return {
    projects: [
      {
        id: projectOneId,
        name: 'Internal AD & Pivoting Lab',
        domain: 'Active Directory',
        description:
          'Active Directory enumeration, Kerberoasting, SMB relay paths, and multi-subnet pivoting workflows.',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: projectTwoId,
        name: 'Web & API Token Assessment',
        domain: 'APIs and JWT',
        description:
          'Evaluate authentication flows, JWT signing weaknesses, SSRF boundaries, and authorization checks.',
        createdAt: now,
        updatedAt: now,
      },
    ],
    threads: [
      {
        id: 'thread-ad-enum-baseline',
        projectId: projectOneId,
        title: 'SMB & Kerberos Enumeration Workflow',
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
      {
        id: 'thread-api-jwt-review',
        projectId: projectTwoId,
        title: 'JWT Claim & Endpoint Fuzzing Notes',
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
    ],
    settings: getDefaultSettings(),
  };
}

let memoryStore: PersistedWorkspaceData | null = null;
let loadPromise: Promise<PersistedWorkspaceData> | null = null;

function isInsideDataDir(targetPath: string): boolean {
  return targetPath.startsWith(DATA_DIR + path.sep);
}

async function readFromDisk(): Promise<PersistedWorkspaceData> {
  if (!isInsideDataDir(DATA_FILE)) {
    throw new Error('Invalid workspace storage path');
  }

  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceData>;
    if (
      Array.isArray(parsed.projects) &&
      Array.isArray(parsed.threads) &&
      parsed.settings &&
      typeof parsed.settings === 'object'
    ) {
      const defaults = getDefaultSettings();
      const mergedSettings: WorkspaceSettings = { ...defaults, ...parsed.settings };
      let migrated = false;
      if (RETIRED_NVIDIA_MODELS.has(mergedSettings.selectedModel)) {
        mergedSettings.selectedModel = getConfiguredDefaultModel();
        migrated = true;
      }
      const loaded: PersistedWorkspaceData = {
        projects: parsed.projects,
        threads: parsed.threads,
        settings: mergedSettings,
      };
      if (migrated) {
        await writeToDisk(loaded);
      }
      return loaded;
    }
  } catch {
    // Missing or unreadable file falls back to clean seed data.
  }

  const seeded = createSeedData();
  await writeToDisk(seeded);
  return seeded;
}

async function writeToDisk(data: PersistedWorkspaceData): Promise<void> {
  if (!isInsideDataDir(DATA_FILE)) {
    return;
  }
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Graceful fallback in read-only serverless filesystems; memoryStore remains authoritative.
  }
}

async function ensureStore(): Promise<PersistedWorkspaceData> {
  if (memoryStore) {
    return memoryStore;
  }
  if (!loadPromise) {
    loadPromise = readFromDisk().then((data) => {
      memoryStore = data;
      return data;
    });
  }
  return loadPromise;
}

export async function getWorkspaceData(): Promise<PersistedWorkspaceData> {
  const store = await ensureStore();
  return {
    projects: store.projects.map((p) => ({ ...p })),
    threads: store.threads.map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({ ...m })),
    })),
    settings: { ...store.settings },
  };
}

export async function createProject(input: {
  name: string;
  domain: string;
  description: string;
}): Promise<{ project: ResearchProject; initialThread: ResearchThread }> {
  const store = await ensureStore();
  const now = new Date().toISOString();
  const projectId = `proj-${crypto.randomUUID().slice(0, 8)}`;
  const threadId = `thread-${crypto.randomUUID().slice(0, 8)}`;

  const project: ResearchProject = {
    id: projectId,
    name: input.name.trim(),
    domain: input.domain.trim() || 'General Security Research',
    description: input.description.trim(),
    createdAt: now,
    updatedAt: now,
  };

  const initialThread: ResearchThread = {
    id: threadId,
    projectId,
    title: 'Initial Research Session',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };

  store.projects.unshift(project);
  store.threads.unshift(initialThread);
  await writeToDisk(store);

  return { project, initialThread };
}

export async function updateProject(
  projectId: string,
  updates: Partial<Pick<ResearchProject, 'name' | 'domain' | 'description'>>,
): Promise<ResearchProject | null> {
  const store = await ensureStore();
  const target = store.projects.find((p) => p.id === projectId);
  if (!target) {
    return null;
  }
  if (typeof updates.name === 'string' && updates.name.trim()) {
    target.name = updates.name.trim();
  }
  if (typeof updates.domain === 'string' && updates.domain.trim()) {
    target.domain = updates.domain.trim();
  }
  if (typeof updates.description === 'string') {
    target.description = updates.description.trim();
  }
  target.updatedAt = new Date().toISOString();
  await writeToDisk(store);
  return { ...target };
}

export async function deleteProject(projectId: string): Promise<boolean> {
  const store = await ensureStore();
  const initialCount = store.projects.length;
  store.projects = store.projects.filter((p) => p.id !== projectId);
  if (store.projects.length === initialCount) {
    return false;
  }
  store.threads = store.threads.filter((t) => t.projectId !== projectId);
  await writeToDisk(store);
  return true;
}

export async function createThread(
  projectId: string,
  title: string,
): Promise<ResearchThread | null> {
  const store = await ensureStore();
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) {
    return null;
  }
  const now = new Date().toISOString();
  const thread: ResearchThread = {
    id: `thread-${crypto.randomUUID().slice(0, 8)}`,
    projectId,
    title: title.trim() || 'Untitled Research Session',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  store.threads.unshift(thread);
  project.updatedAt = now;
  await writeToDisk(store);
  return { ...thread, messages: [] };
}

export async function deleteThread(threadId: string): Promise<boolean> {
  const store = await ensureStore();
  const initialCount = store.threads.length;
  store.threads = store.threads.filter((t) => t.id !== threadId);
  if (store.threads.length === initialCount) {
    return false;
  }
  await writeToDisk(store);
  return true;
}

export async function appendMessagesToThread(
  threadId: string,
  newMessages: ChatMessage[],
): Promise<ResearchThread | null> {
  const store = await ensureStore();
  const thread = store.threads.find((t) => t.id === threadId);
  if (!thread) {
    return null;
  }
  const now = new Date().toISOString();
  thread.messages.push(...newMessages);
  thread.updatedAt = now;

  const project = store.projects.find((p) => p.id === thread.projectId);
  if (project) {
    project.updatedAt = now;
  }
  await writeToDisk(store);
  return { ...thread, messages: [...thread.messages] };
}

export async function updateSettings(
  updates: Partial<WorkspaceSettings>,
): Promise<WorkspaceSettings> {
  const store = await ensureStore();
  const allowedModels = new Set(getAvailableModels().map((m) => m.id));

  if (
    typeof updates.selectedModel === 'string' &&
    allowedModels.has(updates.selectedModel) &&
    !RETIRED_NVIDIA_MODELS.has(updates.selectedModel)
  ) {
    store.settings.selectedModel = updates.selectedModel;
  }
  if (typeof updates.temperature === 'number' && Number.isFinite(updates.temperature)) {
    store.settings.temperature = Math.min(1, Math.max(0, Number(updates.temperature.toFixed(2))));
  }
  if (typeof updates.maxTokens === 'number' && Number.isFinite(updates.maxTokens)) {
    store.settings.maxTokens = Math.min(4096, Math.max(128, Math.round(updates.maxTokens)));
  }
  if (typeof updates.systemPrompt === 'string') {
    store.settings.systemPrompt = updates.systemPrompt.slice(0, 4000);
  }
  if (typeof updates.requireExplicitScriptApproval === 'boolean') {
    store.settings.requireExplicitScriptApproval = updates.requireExplicitScriptApproval;
  }
  if (typeof updates.includePageCitationsInPrompt === 'boolean') {
    store.settings.includePageCitationsInPrompt = updates.includePageCitationsInPrompt;
  }

  await writeToDisk(store);
  return { ...store.settings };
}
