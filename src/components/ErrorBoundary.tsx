import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendlyMessage = 'Something went wrong while loading this section.';
    if (error.message.includes('permission') || error.message.includes('PERMISSION_DENIED')) {
      friendlyMessage = 'You do not have permission for that action. Please sign in and try again.';
    } else if (error.message.includes('Quota exceeded')) {
      friendlyMessage = 'Daily database quota has been reached. Quota resets tomorrow.';
    }
    return { hasError: true, message: friendlyMessage };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-xl mx-auto my-12 p-6 bg-white border border-slate-200 rounded-2xl shadow-xs text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">Temporary display issue</h2>
            <p className="text-sm text-slate-600">{this.state.message}</p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Try again</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
