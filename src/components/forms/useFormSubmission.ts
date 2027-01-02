'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type ToastType } from '@/contexts/ToastContext';
import { executeFormSubmit, type FormEntityLabel } from '@/lib/form-errors';

type ShowToastFn = (message: string, type?: ToastType) => void;

export function useFormSubmission(entity: FormEntityLabel, showToast: ShowToastFn) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearError = useCallback(() => {
    setIsError(false);
    setErrorMessage(null);
  }, []);

  const runSubmit = useCallback(
    async (action: () => void | Promise<void>): Promise<boolean> => {
      if (isSubmittingRef.current) {
        return false;
      }

      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setIsError(false);
      setErrorMessage(null);

      try {
        const result = await executeFormSubmit(action, entity);
        if (!result.ok && result.error) {
          if (isMountedRef.current) {
            setIsError(true);
            setErrorMessage(result.error.message);
          }
          showToast(result.error.message, 'error');
          return false;
        }
        return true;
      } finally {
        isSubmittingRef.current = false;
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }
    },
    [entity, showToast]
  );

  return {
    isSubmitting,
    isError,
    errorMessage,
    clearError,
    runSubmit,
  };
}
