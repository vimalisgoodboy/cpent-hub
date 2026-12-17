import React, { Component, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  detail: string | null;
}

function parseFriendlyError(rawMessage: string): { message: string; detail: string | null } {
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      operationType?: string;
      path?: string | null;
    };
    if (parsed && typeof parsed.error === 'string') {
      const op = parsed.operationType ? ` (${parsed.operationType} on ${parsed.path || 'database'})` : '';
      return {
        message: `Database access error${op}: ${parsed.error}`,
        detail: parsed.error.includes('Missing or insufficient permissions')
          ? 'Verify you are signed in with a verified Google account and own the requested records.'
          : null,
      };
    }
  } catch {
    // Plain error string
  }
  return { message: rawMessage || 'Unexpected workspace rendering error.', detail: null };
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    detail: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const parsed = parseFriendlyError(error.message);
    return {
      hasError: true,
      message: parsed.message,
      detail: parsed.detail,
    };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('Workspace ErrorBoundary caught error:', error, errorInfo);
  }

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0F17] p-6 text-slate-100">
        <div className="w-full max-w-lg rounded-xl border border-red-500/30 bg-[#111723] p-6">
          <div className="flex items-center gap-2.5 text-red-300">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-400" />
            <h1 className="font-display text-base font-semibold">
              Workspace Runtime Notice
            </h1>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            {this.state.message}
          </p>
          {this.state.detail && (
            <p className="mt-2 text-xs text-slate-400">{this.state.detail}</p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload Workspace
            </button>
          </div>
        </div>
      </div>
    );
  }
}
