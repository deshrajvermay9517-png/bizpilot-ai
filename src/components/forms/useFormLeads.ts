'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLeads } from '@/lib/leads-db';
import { classifyFormError } from '@/lib/form-errors';
import { type Lead } from '@/lib/types';

export function useFormLeads() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(true);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;

    fetchLeads()
      .then((data) => {
        if (!active) return;
        setLeads(data);
        setLeadsError(null);
      })
      .catch((err) => {
        console.error('Failed to load leads in form:', err);
        if (!active) return;
        setLeadsError(classifyFormError(err, 'lead', { action: 'load' }).message);
      })
      .finally(() => {
        if (active) {
          setIsLoadingLeads(false);
        }
      });

    return () => {
      active = false;
      isMountedRef.current = false;
    };
  }, []);

  const retryLoadLeads = useCallback(async () => {
    setIsLoadingLeads(true);
    setLeadsError(null);
    try {
      const data = await fetchLeads();
      if (isMountedRef.current) {
        setLeads(data);
      }
    } catch (err) {
      console.error('Failed to load leads in form:', err);
      if (isMountedRef.current) {
        setLeadsError(classifyFormError(err, 'lead', { action: 'load' }).message);
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingLeads(false);
      }
    }
  }, []);

  return {
    leads,
    isLoadingLeads,
    leadsError,
    retryLoadLeads,
  };
}
