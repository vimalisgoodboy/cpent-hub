import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  EcCouncilCommandRecord,
  EcCouncilMethodology,
  EcCouncilNote,
  EcCouncilRagChunk,
  EcCouncilResource,
  EcCouncilScript,
  PracticalTaskRecord,
} from '../../src/types/eccouncil.ts';

export interface EcCouncilPersistedData {
  resources: EcCouncilResource[];
  chunks: EcCouncilRagChunk[];
  methodologies: EcCouncilMethodology[];
  scripts: EcCouncilScript[];
  commands: EcCouncilCommandRecord[];
  tasks: PracticalTaskRecord[];
  notes: EcCouncilNote[];
}

const DATA_DIR = path.resolve(process.cwd(), '.workspace-data');
const ECCOUNCIL_FILE = path.resolve(DATA_DIR, 'eccouncil-cppta.json');

function isInsideDataDir(targetPath: string): boolean {
  return targetPath.startsWith(DATA_DIR + path.sep);
}

function createEmptyStore(): EcCouncilPersistedData {
  return {
    resources: [],
    chunks: [],
    methodologies: [],
    scripts: [],
    commands: [],
    tasks: [],
    notes: [],
  };
}

let memoryStore: EcCouncilPersistedData | null = null;
let loadPromise: Promise<EcCouncilPersistedData> | null = null;

async function readFromDisk(): Promise<EcCouncilPersistedData> {
  if (!isInsideDataDir(ECCOUNCIL_FILE)) {
    throw new Error('Invalid EC-Council store path.');
  }
  try {
    const raw = await fs.readFile(ECCOUNCIL_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<EcCouncilPersistedData>;
    return {
      resources: Array.isArray(parsed.resources) ? parsed.resources : [],
      chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
      methodologies: Array.isArray(parsed.methodologies) ? parsed.methodologies : [],
      scripts: Array.isArray(parsed.scripts) ? parsed.scripts : [],
      commands: Array.isArray(parsed.commands) ? parsed.commands : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    };
  } catch {
    const empty = createEmptyStore();
    await writeToDisk(empty);
    return empty;
  }
}

async function writeToDisk(data: EcCouncilPersistedData): Promise<void> {
  if (!isInsideDataDir(ECCOUNCIL_FILE)) {
    return;
  }
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(ECCOUNCIL_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Graceful memory fallback on read-only filesystems
  }
}

async function ensureStore(): Promise<EcCouncilPersistedData> {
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

export async function getEcCouncilData(): Promise<EcCouncilPersistedData> {
  const store = await ensureStore();
  return {
    resources: [...store.resources],
    chunks: [...store.chunks],
    methodologies: [...store.methodologies],
    scripts: [...store.scripts],
    commands: [...store.commands],
    tasks: [...store.tasks],
    notes: [...store.notes],
  };
}

export async function saveIngestedResource(bundle: {
  resource: EcCouncilResource;
  chunks: EcCouncilRagChunk[];
  methodologies: EcCouncilMethodology[];
  scripts: EcCouncilScript[];
  commands: EcCouncilCommandRecord[];
}): Promise<void> {
  const store = await ensureStore();
  store.resources.unshift(bundle.resource);
  store.chunks.push(...bundle.chunks);
  store.methodologies.unshift(...bundle.methodologies);
  store.scripts.unshift(...bundle.scripts);
  store.commands.unshift(...bundle.commands);
  await writeToDisk(store);
}

export async function deleteEcCouncilResource(resourceId: string): Promise<boolean> {
  const store = await ensureStore();
  const prevLen = store.resources.length;
  store.resources = store.resources.filter((r) => r.id !== resourceId);
  if (store.resources.length === prevLen) {
    return false;
  }
  store.chunks = store.chunks.filter((c) => c.resourceId !== resourceId);
  store.methodologies = store.methodologies.filter((m) => m.sourceResourceId !== resourceId);
  store.scripts = store.scripts.filter((s) => s.sourceResourceId !== resourceId);
  store.commands = store.commands.filter((c) => c.resourceId !== resourceId);
  await writeToDisk(store);
  return true;
}

export async function savePracticalTask(task: PracticalTaskRecord): Promise<void> {
  const store = await ensureStore();
  store.tasks.unshift(task);
  await writeToDisk(store);
}

export async function updatePracticalTask(
  taskId: string,
  updater: (task: PracticalTaskRecord) => PracticalTaskRecord,
): Promise<PracticalTaskRecord | null> {
  const store = await ensureStore();
  const idx = store.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) {
    return null;
  }
  const updated = updater(store.tasks[idx]);
  store.tasks[idx] = updated;
  await writeToDisk(store);
  return updated;
}

export async function deletePracticalTask(taskId: string): Promise<boolean> {
  const store = await ensureStore();
  const prevLen = store.tasks.length;
  store.tasks = store.tasks.filter((t) => t.id !== taskId);
  if (store.tasks.length === prevLen) {
    return false;
  }
  store.notes = store.notes.filter((n) => n.taskId !== taskId);
  await writeToDisk(store);
  return true;
}

export async function saveEcCouncilNote(note: EcCouncilNote): Promise<void> {
  const store = await ensureStore();
  const existingIdx = store.notes.findIndex((n) => n.taskId === note.taskId);
  if (existingIdx !== -1) {
    store.notes[existingIdx] = note;
  } else {
    store.notes.unshift(note);
  }
  await writeToDisk(store);
}
