import type { User } from 'firebase/auth';
import {
  BookOpen,
  Cloud,
  Database,
  FileArchive,
  FileText,
  FlaskConical,
  FolderKanban,
  GitBranch,
  LogIn,
  LogOut,
  MessageSquareCode,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import type { ResearchProject, WorkspaceView } from '../types/workspace';

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  projects: ResearchProject[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  nvidiaConfigured: boolean;
  cloudUser: User | null;
  cloudConnected: boolean;
  authBusy: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: WorkspaceView;
  label: string;
  icon: typeof MessageSquareCode;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'workspace', label: 'AI Workspace', icon: MessageSquareCode },
  { id: 'knowledge', label: 'Knowledge Base', icon: Database },
  { id: 'files', label: 'Files', icon: FileArchive },
  { id: 'methodologies', label: 'Methodologies', icon: GitBranch },
  { id: 'scripts', label: 'Scripts & Commands', icon: Terminal },
  { id: 'references', label: 'Technical References', icon: BookOpen },
  { id: 'labs', label: 'Lab History', icon: FlaskConical },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeView,
  onSelectView,
  projects,
  activeProjectId,
  onSelectProject,
  nvidiaConfigured,
  cloudUser,
  cloudConnected,
  authBusy,
  onSignInGoogle,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleNavClick = (view: WorkspaceView) => {
    onSelectView(view);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0D121C] transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Primary Workspace Navigation"
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-5">
          <a
            href="#workspace"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('workspace');
            }}
            className="font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#76B900]"
          >
            Nemotron AI Workspace
          </a>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-md p-2 text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-800/80 px-4 py-4">
          <label
            htmlFor="sidebar-project-select"
            className="mb-1.5 block text-xs font-medium text-slate-400"
          >
            Active Project
          </label>
          <select
            id="sidebar-project-select"
            value={activeProjectId}
            onChange={(e) => onSelectProject(e.target.value)}
            className="w-full rounded-lg border border-slate-800 bg-[#131A27] px-3 py-2 text-sm text-slate-100 transition-colors hover:border-slate-700 focus-visible:border-[#76B900] focus-visible:outline-none"
          >
            {projects.length === 0 ? (
              <option value="">No projects created</option>
            ) : (
              projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))
            )}
          </select>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#76B900] ${
                  isActive
                    ? 'bg-[#172133] text-white'
                    : 'text-slate-400 hover:bg-[#131B29] hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#76B900]' : 'text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-slate-800/80 px-5 py-4 text-xs text-slate-400">
          <div>
            <div className="flex items-center gap-1.5 font-medium text-slate-300">
              <Cloud
                className={`h-3.5 w-3.5 ${
                  cloudUser && cloudConnected ? 'text-[#76B900]' : 'text-slate-500'
                }`}
              />
              <span>Cloud Database</span>
            </div>
            {cloudUser ? (
              <div className="mt-1 space-y-1.5">
                <div className="truncate text-slate-400" title={cloudUser.email || ''}>
                  {cloudUser.email || cloudUser.uid}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#76B900]">
                    {cloudConnected ? 'Firestore synced' : 'Cloud DB offline'}
                  </span>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void onSignOut()}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100"
                  >
                    <LogOut className="h-3 w-3" />
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-1.5">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignInGoogle()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#131A27] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#76B900]/60 hover:bg-[#172133] disabled:opacity-50"
                >
                  <LogIn className="h-3.5 w-3.5 text-[#76B900]" />
                  {authBusy ? 'Connecting...' : 'Sign in for Cloud Sync'}
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-slate-800/70 pt-3">
            <div className="font-medium text-slate-300">NVIDIA Build API</div>
            <div className="mt-0.5 text-slate-500">
              {nvidiaConfigured
                ? 'Server key configured'
                : 'Server key not configured'}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
