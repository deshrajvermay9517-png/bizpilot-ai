'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ArrowUpRight,
  Calendar,
  FileText,
  LayoutDashboard,
  Search as SearchIcon,
  Users,
  X,
} from 'lucide-react';
import { fetchAppointments } from '@/lib/appointments-db';
import { fetchInvoices } from '@/lib/invoices-db';
import { fetchLeads } from '@/lib/leads-db';
import {
  formatSearchStatusMessage,
  type HeaderSearchCategory,
  type HeaderSearchResult,
  searchHeaderItems,
} from '@/lib/header-search';
import { type Appointment, type Invoice, type Lead } from '@/lib/types';

const CACHE_TTL_MS = 15_000;

function CategoryIcon({ category }: { category: HeaderSearchCategory }) {
  switch (category) {
    case 'lead':
      return <Users className="h-4 w-4 text-indigo-600 shrink-0" aria-hidden="true" />;
    case 'invoice':
      return <FileText className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />;
    case 'appointment':
      return <Calendar className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />;
    case 'page':
      return <LayoutDashboard className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />;
  }
}

export default function HeaderSearch() {
  const [query, setQuery] = useState('');
  const [isResultsOpen, setIsResultsOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const lastFetchedAtRef = useRef<number>(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadSearchData = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && lastFetchedAtRef.current > 0 && now - lastFetchedAtRef.current < CACHE_TTL_MS) {
      return;
    }

    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    setIsLoadingRecords(true);
    const request = (async () => {
      try {
        const [leadsRes, invoicesRes, appointmentsRes] = await Promise.allSettled([
          fetchLeads(),
          fetchInvoices(),
          fetchAppointments(),
        ]);

        if (!isMountedRef.current) return;

        if (leadsRes.status === 'fulfilled') setLeads(leadsRes.value);
        if (invoicesRes.status === 'fulfilled') setInvoices(invoicesRes.value);
        if (appointmentsRes.status === 'fulfilled') setAppointments(appointmentsRes.value);

        lastFetchedAtRef.current = Date.now();
      } catch (err) {
        console.error('Header search failed to load records:', err);
      } finally {
        if (isMountedRef.current) {
          setIsLoadingRecords(false);
        }
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = request;
    return request;
  }, []);

  const results: HeaderSearchResult[] = useMemo(
    () =>
      searchHeaderItems({
        query,
        leads,
        invoices,
        appointments,
      }),
    [query, leads, invoices, appointments]
  );

  const statusMessage = useMemo(
    () =>
      formatSearchStatusMessage({
        query,
        resultCount: results.length,
        isLoading: isLoadingRecords,
        hasSubmitted,
      }),
    [query, results.length, isLoadingRecords, hasSubmitted]
  );

  const restoreTriggerFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const toggle = mobileToggleRef.current;
      if (toggle && toggle.offsetParent !== null) {
        toggle.focus();
      } else {
        inputRef.current?.focus();
      }
    });
  }, []);

  const closeAllSearch = useCallback((restoreFocus: boolean) => {
    const wasMobileOpen = mobileSearchOpen;
    setIsResultsOpen(false);
    setHasSubmitted(false);
    setMobileSearchOpen(false);

    if (!restoreFocus) return;

    if (wasMobileOpen) {
      restoreTriggerFocus();
    } else {
      inputRef.current?.focus();
    }
  }, [mobileSearchOpen, restoreTriggerFocus]);

  // Close open search results / mobile overlay on outside pointer click
  useEffect(() => {
    if (!isResultsOpen && !mobileSearchOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsResultsOpen(false);
        setHasSubmitted(false);
        setMobileSearchOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isResultsOpen, mobileSearchOpen]);

  const handleOpenMobileSearch = () => {
    setMobileSearchOpen(true);
    void loadSearchData();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleCloseMobileSearch = () => {
    closeAllSearch(true);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = e.target.value;
    setQuery(nextValue);
    setHasSubmitted(false);

    if (nextValue.trim()) {
      setIsResultsOpen(true);
      void loadSearchData();
    } else {
      setIsResultsOpen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setHasSubmitted(true);
    setIsResultsOpen(true);
    void loadSearchData(true);
  };

  const handleClear = () => {
    setQuery('');
    setHasSubmitted(false);
    setIsResultsOpen(false);
    inputRef.current?.focus();
  };

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;

    if (isResultsOpen || mobileSearchOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeAllSearch(true);
      return;
    }

    if (query) {
      e.preventDefault();
      setQuery('');
      setHasSubmitted(false);
    }
  };

  const handleContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (
      e.relatedTarget instanceof Node &&
      containerRef.current &&
      !containerRef.current.contains(e.relatedTarget)
    ) {
      setIsResultsOpen(false);
      setHasSubmitted(false);
      setMobileSearchOpen(false);
    }
  };

  const handleResultClick = () => {
    setIsResultsOpen(false);
    setHasSubmitted(false);
    setMobileSearchOpen(false);
  };

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      onBlur={handleContainerBlur}
      className="relative flex items-center"
    >
      {/* Mobile search trigger */}
      <button
        ref={mobileToggleRef}
        type="button"
        onClick={handleOpenMobileSearch}
        aria-label="Open search"
        aria-expanded={mobileSearchOpen}
        aria-controls="header-search-panel"
        className="md:hidden p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <SearchIcon className="h-5 w-5" aria-hidden="true" />
      </button>

      {/* Mobile backdrop */}
      {mobileSearchOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px] md:hidden"
          aria-hidden="true"
          onClick={handleCloseMobileSearch}
        />
      )}

      {/* Search panel (inline on md+, top overlay on mobile when open) */}
      <div
        id="header-search-panel"
        className={clsx(
          mobileSearchOpen
            ? 'fixed inset-x-0 top-0 z-50 bg-white border-b border-slate-200 px-4 py-3 shadow-lg md:static md:inset-auto md:z-auto md:bg-transparent md:border-0 md:p-0 md:shadow-none'
            : 'hidden md:block'
        )}
      >
        <div className="relative flex items-center gap-2">
          <form
            role="search"
            aria-label="Dashboard search"
            onSubmit={handleSubmit}
            className="relative flex-1 md:w-64 lg:w-72"
          >
            <label htmlFor="header-search" className="sr-only">
              Search
            </label>
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
            />
            <input
              id="header-search"
              ref={inputRef}
              type="search"
              value={query}
              onChange={handleInputChange}
              onFocus={() => {
                void loadSearchData();
              }}
              placeholder="Search leads, invoices..."
              autoComplete="off"
              aria-controls="header-search-results"
              className="w-full pl-9 pr-9 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg
                         placeholder:text-slate-400 text-slate-700
                         focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500
                         transition-colors"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </form>

          {mobileSearchOpen && (
            <button
              type="button"
              onClick={handleCloseMobileSearch}
              aria-label="Close search"
              className="md:hidden p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Programmatically associated live results region */}
        <div
          id="header-search-results"
          role="region"
          aria-label="Search results"
          aria-live="polite"
          hidden={!isResultsOpen}
          className={clsx(
            'bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-50',
            mobileSearchOpen
              ? 'mt-2 max-h-[70vh] overflow-y-auto md:absolute md:right-0 md:top-full md:mt-2 md:w-96'
              : 'absolute right-0 top-full mt-2 w-96 max-h-[70vh] overflow-y-auto'
          )}
        >
          {isResultsOpen && (
            <>
              <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                <p className="text-xs font-medium text-slate-600">{statusMessage}</p>
                {isLoadingRecords && (
                  <span className="text-[11px] text-indigo-600 font-medium shrink-0">
                    Syncing...
                  </span>
                )}
              </div>

              {results.length > 0 ? (
                <ul className="divide-y divide-slate-100 py-1">
                  {results.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={handleResultClick}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50 focus-visible:bg-indigo-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CategoryIcon category={item.category} />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.badge && (
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {item.badge}
                            </span>
                          )}
                          <ArrowUpRight
                            className="h-3.5 w-3.5 text-slate-400"
                            aria-hidden="true"
                          />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-4 py-5 text-center">
                  <p className="text-xs text-slate-500">
                    Search across leads, invoices, appointments, and dashboard pages.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
