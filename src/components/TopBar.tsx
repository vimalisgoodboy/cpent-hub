import { Menu, Plus } from 'lucide-react';
import type { WorkspaceView } from '../types/workspace';

interface TopBarProps {
  activeProjectName: string;
  activeView: WorkspaceView;
  onOpenMobileMenu: () => void;
  onOpenNewProject: () => void;
}

const VIEW_LABELS: Record<WorkspaceView, string> = {
  workspace: 'AI Workspace',
  knowledge: 'Knowledge Base',
  files: 'Files',
  methodologies: 'Methodologies',
  scripts: 'Scripts & Commands',
  references: 'Technical References',
  labs: 'Lab History',
  projects: 'Projects',
  reports: 'Reports',
  settings: 'Settings',
};

export function TopBar({
  activeProjectName,
  activeView,
  onOpenMobileMenu,
  onOpenNewProject,
}: TopBarProps) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-8 border-b border-slate-800/80 bg-[#0B0F17] px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-slate-800/70 lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-500 sm:inline whitespace-nowrap shrink-0">
            Workbench
          </span>
          <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
            /
          </span>
          <span className="max-w-[200px] truncate text-slate-300 sm:max-w-[260px]">
            {activeProjectName || 'No Project Selected'}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            /
          </span>
          <span className="font-medium text-slate-100 whitespace-nowrap shrink-0">
            {VIEW_LABELS[activeView]}
          </span>
        </div>
      </div>

      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenNewProject}
          className="inline-flex items-center gap-2 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] transition-colors hover:bg-[#84CC00] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#76B900]"
        >
          <Plus className="h-3.5 w-3.5" />
          New Project
        </button>
      </div>
    </header>
  );
}
