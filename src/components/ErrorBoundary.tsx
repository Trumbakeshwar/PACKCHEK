import React from 'react';
import { AlertTriangle, RotateCcw, ShieldAlert } from 'lucide-react';
import { clearAllDemoStorage } from '../utils/appPersistence';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onResetTerminal?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected runtime fault in inspection terminal.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    if (typeof console !== 'undefined' && console.error) {
      console.error('LM-PCC Terminal ErrorBoundary caught:', error, info.componentStack);
    }
  }

  handleResetTerminal = (): void => {
    clearAllDemoStorage();
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onResetTerminal) {
      this.props.onResetTerminal();
    } else if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // Ignore sandboxed history errors
      }
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-screen bg-[#0B1120] text-slate-100 hud-blueprint-grid flex items-center justify-center p-6"
      >
        <div className="relative max-w-lg w-full bg-[#11192C] border border-rose-500/50 rounded-xl p-6 sm:p-8 space-y-5 shadow-xl">
          <span
            aria-hidden="true"
            className="absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#EF4444]"
          />
          <span
            aria-hidden="true"
            className="absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#EF4444]"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#EF4444]"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#EF4444]"
          />

          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[#EF4444] shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-mono font-bold text-[#EF4444]">
                TERMINAL RECOVERY GUARD
              </div>
              <h1 className="text-lg font-bold text-slate-50">
                Inspection View Encountered an Unexpected Fault
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                Your session and hardware cameras have been safely isolated. Reset the terminal to restore default synthetic datasets and resume live operations.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#0B1120] border border-slate-800 text-xs font-mono text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
            <span className="break-words">{this.state.errorMessage}</span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleResetTerminal}
              className="px-4 py-2.5 rounded-lg bg-[#10B981] hover:bg-emerald-400 text-[#0B1120] text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Inspection Terminal
            </button>
          </div>
        </div>
      </div>
    );
  }
}
