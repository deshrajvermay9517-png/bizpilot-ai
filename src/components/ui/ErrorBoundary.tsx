'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';

export interface ErrorBoundaryProps {
  children?: React.ReactNode;
  title?: string;
  description?: string;
  resetLabel?: string;
  closeLabel?: string;
  onReset?: () => void;
  onClose?: () => void;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * React Error Boundary that isolates render and lifecycle failures inside
 * forms or panels and offers a recoverable fallback UI.
 */
export default class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const {
      title = 'Something went wrong',
      description = 'An unexpected error occurred while rendering this form. Please try again.',
      resetLabel = 'Try Again',
      closeLabel = 'Close',
      onClose,
    } = this.props;

    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-center space-y-4"
      >
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-rose-600">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-rose-900">{title}</h3>
          <p className="text-xs text-rose-700 leading-relaxed">{description}</p>
        </div>
        <div className="flex items-center justify-center gap-2 pt-1">
          {onClose && (
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {closeLabel}
            </Button>
          )}
          <Button type="button" variant="primary" size="sm" onClick={this.handleReset}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {resetLabel}
          </Button>
        </div>
      </div>
    );
  }
}
