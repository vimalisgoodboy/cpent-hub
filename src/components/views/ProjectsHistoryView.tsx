import { ArrowUpRight, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ResearchProject, ResearchThread } from '../../types/workspace';

interface ProjectsHistoryViewProps {
  projects: ResearchProject[];
  threads: ResearchThread[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onOpenThreadInChat: (projectId: string, threadId: string) => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenNewProject: () => void;
}

export function ProjectsHistoryView({
  projects,
  threads,
  activeProjectId,
  onSelectProject,
  onOpenThreadInChat,
  onDeleteProject,
  onOpenNewProject,
}: ProjectsHistoryViewProps) {
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredProjects = projects.filter((project) => {
    if (!normalizedQuery) {
      return true;
    }
    return (
      project.name.toLowerCase().includes(normalizedQuery) ||
      project.domain.toLowerCase().includes(normalizedQuery) ||
      project.description.toLowerCase().includes(normalizedQuery)
    );
  });

  const filteredThreads = threads.filter((thread) => {
    if (!normalizedQuery) {
      return true;
    }
    const projectName =
      projects.find((p) => p.id === thread.projectId)?.name.toLowerCase() || '';
    return (
      thread.title.toLowerCase().includes(normalizedQuery) ||
      projectName.includes(normalizedQuery)
    );
  });

  const handleConfirmDelete = async (projectId: string) => {
    setDeleting(true);
    try {
      await onDeleteProject(projectId);
      setConfirmDeleteId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-100">
            Projects & Research History
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize cybersecurity investigations by scope and reopen saved Nemotron threads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter projects or threads..."
              className="w-64 rounded-lg border border-slate-800 bg-[#111723] py-2 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onOpenNewProject}
            className="inline-flex items-center gap-2 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        </div>
      </div>

      {/* Projects Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#111723]">
        <div className="border-b border-slate-800/80 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Research Projects
          </h2>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No matching projects found. Create a new project to start organizing research.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="px-6 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">Domain</th>
                  <th className="px-4 py-3 text-right font-medium">Threads</th>
                  <th className="px-4 py-3 font-medium">Updated</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredProjects.map((project) => {
                  const isActive = project.id === activeProjectId;
                  const threadCount = threads.filter(
                    (t) => t.projectId === project.id,
                  ).length;

                  return (
                    <tr
                      key={project.id}
                      className="transition-colors hover:bg-[#161E2E]/70"
                    >
                      <td className="px-6 py-3.5">
                        <div className="font-medium text-slate-100">
                          {project.name}
                          {isActive && (
                            <span className="ml-2 text-xs font-normal text-[#76B900]">
                              Active
                            </span>
                          )}
                        </div>
                        {project.description && (
                          <div className="mt-0.5 max-w-md truncate text-xs text-slate-400">
                            {project.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-400 whitespace-nowrap">
                        {project.domain}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-300 tabular-nums">
                        {threadCount}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(project.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        {confirmDeleteId === project.id ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => handleConfirmDelete(project.id)}
                              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => onSelectProject(project.id)}
                                className="text-xs font-medium text-[#76B900] hover:underline"
                              >
                                Set Active
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(project.id)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                              aria-label={`Delete project ${project.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Saved Research Threads */}
      <section className="rounded-xl border border-slate-800/80 bg-[#111723]">
        <div className="border-b border-slate-800/80 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Conversation History
          </h2>
        </div>

        {filteredThreads.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No saved research threads match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {filteredThreads.map((thread) => {
              const parentProject = projects.find((p) => p.id === thread.projectId);
              return (
                <div
                  key={thread.id}
                  className="flex flex-col justify-between gap-3 px-6 py-4 transition-colors hover:bg-[#161E2E]/70 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-100">
                      {thread.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>{parentProject?.name || 'Unknown Project'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {thread.messages.length}{' '}
                        {thread.messages.length === 1 ? 'message' : 'messages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Updated {new Date(thread.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenThreadInChat(thread.projectId, thread.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Open in AI Workspace
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
