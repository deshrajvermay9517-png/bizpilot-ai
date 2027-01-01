'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  createHeaderSearchCache,
  formatSearchStatusMessage,
  type HeaderSearchCategory,
  type HeaderSearchResult,
  type SearchRecordCategory,
  type SearchRecordDatasets,
  searchHeaderItems,
} from '@/lib/header-search';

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

  const [datasets, setDatasets] = useState<SearchRecordDatasets>({
    leads: [],
    invoices: [],
    appointments: [],
  });
  const [failedCategories, setFailedCategories] = useState<SearchRecordCategory[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const mobileOverlayRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const searchCacheRef = useRef<ReturnType<typeof createHeaderSearchCache> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadSearchData = useCallback(async (force = false) => {
    if (!searchCacheRef.current) {
      searchCacheRef.current = createHeaderSearchCache({
        loaders: {
          fetchLeads,
          fetchInvoices,
          fetchAppointments,
        },
        cacheTtlMs: CACHE_TTL_MS,
        onStateChange: (nextState, loading) => {
          if (!isMountedRef.current) return;
          setDatasets(nextState.data);
          setFailedCategories(nextState.failedCategories);
          setIsLoadingRecords(loading);
        },
        onError: (category, err) => {
          console.error(`Header search failed to load ${category}:`, err);
        },
      });
    }

    return searchCacheRef.current.load(force);
  }, []);

  const results: HeaderSearchResult[] = useMemo(
    () =>
      searchHeaderItems({
        query,
        leads: datasets.leads,
        invoices: datasets.invoices,
        appointments: datasets.appointments,
      }),
    [query, datasets]
  );

  const statusMessage = useMemo(
    () =>
      formatSearchStatusMessage({
        query,
        resultCount: results.length,
        isLoading: isLoadingRecords,
        hasSubmitted,
        failedCategories,
      }),
    [query, results.length, isLoadingRecords, hasSubmitted, failedCategories]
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

  // Focus input once the mobile search overlay mounts in its portal
  useEffect(() => {
    if (!mobileSearchOpen) return;
    inputRef.current?.focus();
  }, [mobileSearchOpen]);

  // Close mobile search overlay automatically if viewport widens to md+
  useEffect(() => {
    if (!mobileSearchOpen || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia('(min-width: 768px)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMobileSearchOpen(false);
      }
    };

    mediaQuery.addEventListener('change', handleMediaChange);
    return () => {
      mediaQuery.removeEventListener('change', handleMediaChange);
    };
  }, [mobileSearchOpen]);

  // Close open search results / mobile overlay on outside pointer click
  useEffect(() => {
    if (!isResultsOpen && !mobileSearchOpen) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const inContainer = containerRef.current?.contains(target) ?? false;
      const inOverlay = mobileOverlayRef.current?.contains(target) ?? false;
      if (!inContainer && !inOverlay) {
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

  // Fallback Escape handler in case focus moves onto the mobile overlay backdrop/body
  useEffect(() => {
    if (!mobileSearchOpen) return;

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAllSearch(true);
      }
    }

    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, [mobileSearchOpen, closeAllSearch]);

  const handleOpenMobileSearch = () => {
    setMobileSearchOpen(true);
    void loadSearchData();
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
    const target = e.relatedTarget;
    if (
      target instanceof Node &&
      !(containerRef.current?.contains(target) ?? false) &&
      !(mobileOverlayRef.current?.contains(target) ?? false)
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

  const searchPanelNode = (
    <div
      id="header-search-panel"
      className={clsx(
        mobileSearchOpen
          ? 'fixed inset-x-0 top-0 z-50 bg-white border-b border-slate-200 px-4 py-3 shadow-lg'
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

      {/* Programmatically associated results region */}
      <div
        id="header-search-results"
        role="region"
        aria-label="Search results"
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
              <p
                className={clsx(
                  'text-xs font-medium',
                  failedCategories.length > 0 ? 'text-amber-700' : 'text-slate-600'
                )}
              >
                {statusMessage}
              </p>
              {isLoadingRecords ? (
                <span className="text-[11px] text-indigo-600 font-medium shrink-0">
                  Syncing...
                </span>
              ) : failedCategories.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    void loadSearchData(true);
                    inputRef.current?.focus();
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              ) : null}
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
                  {failedCategories.length > 0 && !isLoadingRecords
                    ? 'Some categories could not be loaded. Retry or keep typing to try again.'
                    : 'Search across leads, invoices, appointments, and dashboard pages.'}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      onBlur={handleContainerBlur}
      className="relative flex items-center"
    >
      {/* Always-mounted live region so first-query and subsequent announcements are never missed */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {isResultsOpen ? statusMessage : ''}
      </div>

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

      {mobileSearchOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={mobileOverlayRef}
              onKeyDown={handleContainerKeyDown}
              onBlur={handleContainerBlur}
              className="md:hidden"
            >
              <div
                className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px]"
                aria-hidden="true"
                onClick={handleCloseMobileSearch}
              />
              {searchPanelNode}
            </div>,
            document.body
          )
        : searchPanelNode}
    </div>
  );
}
