import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an unhandled render error:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleHome = () => {
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-section-bg flex items-center justify-center p-6">
          <div className="bg-surface rounded-3xl border border-border/80 shadow-xl p-8 max-w-lg w-full text-center">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto mb-6 border border-red-100">
              <AlertTriangle size={32} />
            </div>
            <h1 className="text-2xl font-black text-text-primary mb-2">Something went wrong</h1>
            <p className="text-sm text-text-secondary font-medium mb-4">
              An unexpected error occurred while rendering this view.
            </p>
            {this.state.error?.message && (
              <div className="mb-6 p-3 bg-red-50/50 rounded-xl border border-red-100/50 text-xs font-mono text-red-700 text-left overflow-x-auto">
                {this.state.error.message}
              </div>
            )}
            <div className="flex gap-3 justify-center">
              <button
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold uppercase tracking-wider hover:bg-primary/90 transition-colors cursor-pointer"
              >
                <RefreshCw size={14} /> Reload Page
              </button>
              <button
                onClick={this.handleHome}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-section-bg border border-border text-text-secondary text-xs font-bold uppercase tracking-wider hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <Home size={14} /> Go Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
