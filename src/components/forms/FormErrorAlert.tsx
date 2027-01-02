'use client';

import { AlertCircle, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';

interface FormErrorAlertProps {
  message: string;
  onRetry?: () => void;
  retryDisabled?: boolean;
  retryLabel?: string;
}

export default function FormErrorAlert({
  message,
  onRetry,
  retryDisabled = false,
  retryLabel = 'Retry',
}: FormErrorAlertProps) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-start justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs font-medium text-rose-800 leading-relaxed">{message}</p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRetry}
          disabled={retryDisabled}
          className="shrink-0 text-rose-700 hover:bg-rose-100 hover:text-rose-900 px-2 py-1 text-xs"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
