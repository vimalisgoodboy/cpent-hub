import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { CreateProjectModal } from './components/CreateProjectModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { EcCouncilWorkspaceView } from './components/eccouncil/EcCouncilWorkspaceView';
import { FilesView } from './components/views/FilesView';
import { KnowledgeBaseView } from './components/views/KnowledgeBaseView';
import { MethodologiesView } from './components/views/MethodologiesView';
import { ProjectsHistoryView } from './components/views/ProjectsHistoryView';
import { ReportsView } from './components/views/ReportsView';
import { ResearchChatView } from './components/views/ResearchChatView';
import { ScriptsCommandsView } from './components/views/ScriptsCommandsView';
import { SettingsView } from './components/views/SettingsView';
import { TechnicalReferencesView } from './components/views/TechnicalReferencesView';
import {
  auth,
  logOut,
  signInWithGoogle,
  testFirestoreConnection,
} from './firebase';
import {
  deleteCloudProject,
  deleteCloudThread,
  ensureUserProfile,
  loadCloudWorkspaceData,
  saveCloudMessages,
  saveCloudProject,
  saveCloudThread,
  saveRecordAndChunksToFirestore,
  setActiveCloudUid,
} from './services/firestoreKnowledge';
import {
  createProjectApi,
  createThreadApi,
  deleteProjectApi,
  deleteThreadApi,
  fetchWorkspace,
  sendChatCompletionApi,
  updateSettingsApi,
  verifyNvidiaApi,
} from './services/workspaceApi';
import type {
  ResearchProject,
  ResearchThread,
  WorkingMode,
  WorkspaceSettings,
  WorkspaceSnapshot,
  WorkspaceView,
} from './types/workspace';

function mergeById<T extends { id: string; updatedAt: string }>(
  primary: T[],
  secondary: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    map.set(item.id, item);
  }
  for (const item of primary) {
    const existing = map.get(item.id);
    if (!existing || item.updatedAt >= existing.updatedAt) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('workspace');
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);

  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const loadWorkspace = useCallback(async (userOverride?: User | null) => {
    setLoading(true);
    setLoadError(null);
    try {
      const serverData = await fetchWorkspace();
      const targetUser = userOverride !== undefined ? userOverride : auth.currentUser;

      let mergedProjects = serverData.projects;
      let mergedThreads = serverData.threads;

      if (targetUser && targetUser.emailVerified) {
        try {
          const cloudData = await loadCloudWorkspaceData(targetUser.uid);
          mergedProjects = mergeById(cloudData.projects, serverData.projects);
          mergedThreads = mergeById(cloudData.threads, serverData.threads);
        } catch {
          // Keep server state if cloud read reports transient error
        }
      }

      const nextSnapshot: WorkspaceSnapshot = {
        ...serverData,
        projects: mergedProjects,
        threads: mergedThreads,
      };
      setWorkspace(nextSnapshot);
      setActiveProjectId((prev) =>
        prev && mergedProjects.some((p) => p.id === prev)
          ? prev
          : mergedProjects[0]?.id || '',
      );
      setActiveThreadId((prev) =>
        prev && mergedThreads.some((t) => t.id === prev)
          ? prev
          : mergedThreads[0]?.id || '',
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load workspace state.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection().then((res) => setCloudConnected(res.connected));

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCloudUser(user);
      setActiveCloudUid(user?.uid || '');
      if (user && user.emailVerified) {
        try {
          await ensureUserProfile(user);
          setCloudConnected(true);
        } catch {
          // Non-blocking profile upsert
        }
      }
      await loadWorkspace(user);
    });

    return () => unsubscribe();
  }, [loadWorkspace]);

  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      setActiveCloudUid(user.uid);
      if (user.emailVerified) {
        await ensureUserProfile(user, workspace?.settings.selectedModel);
        setCloudConnected(true);
      }
      await loadWorkspace(user);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await logOut();
      setActiveCloudUid('');
      await loadWorkspace(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const activeProject =
    workspace?.projects.find((p) => p.id === activeProjectId) ||
    workspace?.projects[0] ||
    null;

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    const firstThread = workspace?.threads.find((t) => t.projectId === projectId);
    setActiveThreadId(firstThread?.id || '');
  };

  const handleCreateProject = async (input: {
    name: string;
    domain: string;
    description: string;
  }) => {
    const created = await createProjectApi(input);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            projects: [created.project, ...prev.projects],
            threads: [created.initialThread, ...prev.threads],
          }
        : prev,
    );
    setActiveProjectId(created.project.id);
    setActiveThreadId(created.initialThread.id);

    if (cloudUser && cloudUser.emailVerified) {
      await saveCloudProject(cloudUser.uid, created.project);
      await saveCloudThread(cloudUser.uid, created.initialThread, created.project);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await deleteProjectApi(projectId);
    } catch {
      // May exist only in Firestore after restart
    }
    if (cloudUser && cloudUser.emailVerified) {
      await deleteCloudProject(cloudUser.uid, projectId);
    }
    setWorkspace((prev) => {
      if (!prev) {
        return prev;
      }
      const nextProjects = prev.projects.filter((p) => p.id !== projectId);
      const nextThreads = prev.threads.filter((t) => t.projectId !== projectId);
      if (activeProjectId === projectId) {
        const nextProjectId = nextProjects[0]?.id || '';
        setActiveProjectId(nextProjectId);
        const nextThread = nextThreads.find((t) => t.projectId === nextProjectId);
        setActiveThreadId(nextThread?.id || '');
      }
      return {
        ...prev,
        projects: nextProjects,
        threads: nextThreads,
      };
    });
  };

  const handleCreateThread = async (projectId: string, title: string) => {
    const parentProj = workspace?.projects.find((p) => p.id === projectId);
    let createdThread: ResearchThread;
    try {
      const { thread } = await createThreadApi(projectId, title);
      createdThread = thread;
    } catch {
      const now = new Date().toISOString();
      createdThread = {
        id: `thr-${crypto.randomUUID().slice(0, 8)}`,
        projectId,
        title: title.trim() || 'New Research Session',
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
    }

    setWorkspace((prev) =>
      prev ? { ...prev, threads: [createdThread, ...prev.threads] } : prev,
    );
    setActiveThreadId(createdThread.id);

    if (cloudUser && cloudUser.emailVerified) {
      await saveCloudThread(cloudUser.uid, createdThread, parentProj);
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteThreadApi(threadId);
    } catch {
      // May exist only in Firestore after restart
    }
    if (cloudUser && cloudUser.emailVerified) {
      await deleteCloudThread(cloudUser.uid, threadId);
    }
    setWorkspace((prev) => {
      if (!prev) {
        return prev;
      }
      const nextThreads = prev.threads.filter((t) => t.id !== threadId);
      if (activeThreadId === threadId) {
        const fallback = nextThreads.find((t) => t.projectId === activeProjectId);
        setActiveThreadId(fallback?.id || '');
      }
      return { ...prev, threads: nextThreads };
    });
  };

  const handleSendMessage = async (params: {
    threadId: string;
    prompt: string;
    model: string;
    mode: WorkingMode;
    terminalOutput?: string;
    attachmentContext?: string;
    technicalCategory?: string;
    autoCapture?: boolean;
  }) => {
    const existingThread = workspace?.threads.find((t) => t.id === params.threadId);
    const history = existingThread
      ? existingThread.messages
          .filter((m): m is typeof m & { role: 'user' | 'assistant' } =>
            m.role === 'user' || m.role === 'assistant',
          )
          .slice(-16)
          .map((m) => ({ role: m.role, content: m.content }))
      : [];

    const response = await sendChatCompletionApi({
      ...params,
      history,
    });

    let updatedThread: ResearchThread | null = response.thread;
    if (!updatedThread && existingThread) {
      updatedThread = {
        ...existingThread,
        updatedAt: response.assistantMessage.createdAt,
        messages: [
          ...existingThread.messages,
          response.userMessage,
          response.assistantMessage,
        ],
      };
    }

    if (updatedThread) {
      const finalThread = updatedThread;
      setWorkspace((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          threads: prev.threads.map((t) =>
            t.id === finalThread.id ? finalThread : t,
          ),
        };
      });

      if (cloudUser && cloudUser.emailVerified) {
        const parentProj = workspace?.projects.find(
          (p) => p.id === finalThread.projectId,
        );
        void saveCloudMessages(
          cloudUser.uid,
          finalThread,
          [response.userMessage, response.assistantMessage],
          parentProj,
        );

        if (response.capturedMemory) {
          void saveRecordAndChunksToFirestore({
            uid: cloudUser.uid,
            record: response.capturedMemory,
            chunks: [],
          });
        }
      }
    }
  };

  const handleSaveSettings = async (updates: Partial<WorkspaceSettings>) => {
    const { settings } = await updateSettingsApi(updates);
    setWorkspace((prev) => (prev ? { ...prev, settings } : prev));
    if (cloudUser && cloudUser.emailVerified && updates.selectedModel) {
      void ensureUserProfile(cloudUser, updates.selectedModel);
    }
  };

  const handleVerifyConnection = async () => {
    return verifyNvidiaApi(workspace?.settings.selectedModel);
  };

  const handleOpenThreadInChat = (projectId: string, threadId: string) => {
    setActiveProjectId(projectId);
    setActiveThreadId(threadId);
    setActiveView('workspace');
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F17] p-6">
        <div className="w-full max-w-md space-y-3 rounded-xl border border-slate-800/80 bg-[#111723] p-6">
          <div className="h-5 w-48 animate-pulse rounded bg-slate-800" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-800/70" />
          <div className="h-4 w-3/4 animate-pulse rounded bg-slate-800/70" />
        </div>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F17] p-6">
        <div className="w-full max-w-md rounded-xl border border-red-500/30 bg-[#111723] p-6">
          <h1 className="font-display text-lg font-semibold text-slate-100">
            Workspace Backend Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {loadError || 'Unable to connect to the Nemotron AI Workspace backend.'}
          </p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="mt-4 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00]"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0B0F17] text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        projects={workspace.projects}
        activeProjectId={activeProject?.id || ''}
        onSelectProject={handleSelectProject}
        nvidiaConfigured={workspace.nvidiaConfigured}
        cloudUser={cloudUser}
        cloudConnected={cloudConnected}
        authBusy={authBusy}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeProjectName={activeProject?.name || 'Workspace'}
          activeView={activeView}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenNewProject={() => setNewProjectModalOpen(true)}
        />

        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
          {activeView === 'workspace' && (
            <ResearchChatView
              activeProject={activeProject}
              threads={workspace.threads}
              activeThreadId={activeThreadId}
              onSelectThread={setActiveThreadId}
              onCreateThread={handleCreateThread}
              onDeleteThread={handleDeleteThread}
              onSendMessage={handleSendMessage}
              models={workspace.models}
              settings={workspace.settings}
              nvidiaConfigured={workspace.nvidiaConfigured}
              cloudUser={cloudUser}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'knowledge' && (
            <KnowledgeBaseView
              activeProject={activeProject}
              cloudUser={cloudUser}
              cloudConnected={cloudConnected}
              onSignInGoogle={handleSignInGoogle}
            />
          )}

          {activeView === 'files' && (
            <FilesView
              activeProject={activeProject}
              cloudUser={cloudUser}
              cloudConnected={cloudConnected}
              onSignInGoogle={handleSignInGoogle}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'methodologies' && (
            <MethodologiesView
              cloudUser={cloudUser}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'scripts' && (
            <ScriptsCommandsView
              cloudUser={cloudUser}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'references' && (
            <TechnicalReferencesView
              cloudUser={cloudUser}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'labs' && (
            <EcCouncilWorkspaceView onNavigate={setActiveView} />
          )}

          {activeView === 'projects' && (
            <ProjectsHistoryView
              projects={workspace.projects}
              threads={workspace.threads}
              activeProjectId={activeProject?.id || ''}
              onSelectProject={handleSelectProject}
              onOpenThreadInChat={handleOpenThreadInChat}
              onDeleteProject={handleDeleteProject}
              onOpenNewProject={() => setNewProjectModalOpen(true)}
            />
          )}

          {activeView === 'reports' && (
            <ReportsView
              activeProject={activeProject}
              cloudUser={cloudUser}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={workspace.settings}
              models={workspace.models}
              nvidiaConfigured={workspace.nvidiaConfigured}
              nvidiaEndpoint={workspace.nvidiaEndpoint}
              onSaveSettings={handleSaveSettings}
              onVerifyConnection={handleVerifyConnection}
            />
          )}
        </main>
      </div>

      <CreateProjectModal
        isOpen={newProjectModalOpen}
        onClose={() => setNewProjectModalOpen(false)}
        onCreate={handleCreateProject}
      />
    </div>
  );
}
