import { NAV_ITEMS } from './constants';
import { type Appointment, type Invoice, type Lead } from './types';
import { formatCurrency } from './utils';

export type HeaderSearchCategory = 'page' | 'lead' | 'invoice' | 'appointment';
export type SearchRecordCategory = 'leads' | 'invoices' | 'appointments';

export const SEARCH_RECORD_CATEGORIES: readonly SearchRecordCategory[] = [
  'leads',
  'invoices',
  'appointments',
];

export interface SearchRecordDatasets {
  leads: Lead[];
  invoices: Invoice[];
  appointments: Appointment[];
}

export type CategoryFetchTimestamps = Record<SearchRecordCategory, number>;

export interface SearchCategoryLoaders {
  fetchLeads: () => Promise<Lead[]>;
  fetchInvoices: () => Promise<Invoice[]>;
  fetchAppointments: () => Promise<Appointment[]>;
}

export interface HeaderSearchCacheState {
  data: SearchRecordDatasets;
  timestamps: CategoryFetchTimestamps;
  failedCategories: SearchRecordCategory[];
}

export interface HeaderSearchCacheOptions {
  loaders: SearchCategoryLoaders;
  cacheTtlMs?: number;
  now?: () => number;
  onStateChange?: (state: HeaderSearchCacheState, isLoading: boolean) => void;
  onError?: (category: SearchRecordCategory, error: unknown) => void;
}

export interface HeaderSearchResult {
  id: string;
  category: HeaderSearchCategory;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
}

interface SearchPageEntry {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  keywords: string;
}

const PAGE_METADATA: Record<string, { subtitle: string; keywords: string }> = {
  '/dashboard': {
    subtitle: 'Business overview, stats, and recent activity',
    keywords: 'overview home stats metrics revenue summary',
  },
  '/dashboard/leads': {
    subtitle: 'Manage and track leads, contacts, and inquiries',
    keywords: 'crm prospects contacts inquiries customers',
  },
  '/dashboard/appointments': {
    subtitle: 'Calendar, bookings, and daily schedule',
    keywords: 'bookings calendar schedule meetings slots',
  },
  '/dashboard/invoices': {
    subtitle: 'Track invoices, payments, and overdue bills',
    keywords: 'billing payments receipts unpaid overdue upi',
  },
  '/dashboard/reviews': {
    subtitle: 'Customer ratings, feedback, and testimonials',
    keywords: 'ratings feedback testimonials stars',
  },
  '/dashboard/reports': {
    subtitle: 'AI daily business reports and conversion insights',
    keywords: 'analytics summary conversion missed revenue insights',
  },
  '/dashboard/settings': {
    subtitle: 'Business profile, services, and working hours',
    keywords: 'profile preferences hours whatsapp payment',
  },
  '/dashboard/ask': {
    subtitle: 'Ask BizPilot AI using your business documents and data',
    keywords: 'ai assistant rag documents chat knowledge base',
  },
};

export const HEADER_SEARCH_PAGES: SearchPageEntry[] = [
  ...NAV_ITEMS.map((item) => {
    const meta = PAGE_METADATA[item.href];
    return {
      id: `page-${item.href}`,
      title: item.label,
      subtitle: meta?.subtitle ?? `Open ${item.label}`,
      href: item.href,
      keywords: meta?.keywords ?? item.label.toLowerCase(),
    };
  }),
  {
    id: 'page-/dashboard/billing',
    title: 'Billing & Plans',
    subtitle: 'Subscription plans, usage, and payment history',
    href: '/dashboard/billing',
    keywords: 'subscription upgrade plan pricing razorpay',
  },
];

export interface SearchHeaderItemsParams {
  query: string;
  leads?: Lead[];
  invoices?: Invoice[];
  appointments?: Appointment[];
  maxResults?: number;
}

function scoreMatch(query: string, primaryText: string, secondaryFields: Array<string | undefined>): number {
  const primary = primaryText.toLowerCase();
  if (primary === query) return 100;
  if (primary.startsWith(query)) return 80;
  if (primary.includes(query)) return 60;

  for (const field of secondaryFields) {
    if (!field) continue;
    const normalized = field.toLowerCase();
    if (normalized === query) return 50;
    if (normalized.startsWith(query)) return 40;
    if (normalized.includes(query)) return 25;
  }

  return 0;
}

/**
 * Filter and rank matching leads, invoices, appointments, and dashboard pages
 * for the header search results region.
 */
export function searchHeaderItems({
  query,
  leads = [],
  invoices = [],
  appointments = [],
  maxResults = 8,
}: SearchHeaderItemsParams): HeaderSearchResult[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery || maxResults <= 0) {
    return [];
  }

  const scoredResults: Array<{ score: number; result: HeaderSearchResult }> = [];

  for (const lead of leads) {
    const score = scoreMatch(normalizedQuery, lead.name, [
      lead.phone,
      lead.email,
      lead.serviceInterested,
      lead.status,
      lead.notes,
    ]);
    if (score > 0) {
      scoredResults.push({
        score: score + 4,
        result: {
          id: `lead-${lead.id}`,
          category: 'lead',
          title: lead.name,
          subtitle: [lead.serviceInterested || 'Lead', lead.phone].filter(Boolean).join(' • '),
          href: `/dashboard/leads/${lead.id}`,
          badge: lead.status,
        },
      });
    }
  }

  for (const invoice of invoices) {
    const score = scoreMatch(normalizedQuery, invoice.invoiceNumber, [
      invoice.leadName,
      invoice.leadPhone,
      invoice.service,
      invoice.status,
    ]);
    if (score > 0) {
      scoredResults.push({
        score: score + 3,
        result: {
          id: `invoice-${invoice.id}`,
          category: 'invoice',
          title: `${invoice.invoiceNumber} — ${invoice.leadName}`,
          subtitle: `${invoice.service} • ${formatCurrency(invoice.amount)}`,
          href: '/dashboard/invoices',
          badge: invoice.status,
        },
      });
    }
  }

  for (const apt of appointments) {
    const score = scoreMatch(normalizedQuery, apt.leadName, [
      apt.service,
      apt.leadPhone,
      apt.date,
      apt.status,
    ]);
    if (score > 0) {
      scoredResults.push({
        score: score + 2,
        result: {
          id: `appointment-${apt.id}`,
          category: 'appointment',
          title: `${apt.leadName} — ${apt.service}`,
          subtitle: `${apt.date} at ${apt.time}`,
          href: '/dashboard/appointments',
          badge: apt.status,
        },
      });
    }
  }

  for (const page of HEADER_SEARCH_PAGES) {
    const score = scoreMatch(normalizedQuery, page.title, [page.subtitle, page.keywords]);
    if (score > 0) {
      scoredResults.push({
        score,
        result: {
          id: page.id,
          category: 'page',
          title: page.title,
          subtitle: page.subtitle,
          href: page.href,
          badge: 'page',
        },
      });
    }
  }

  scoredResults.sort((a, b) => b.score - a.score);
  return scoredResults.slice(0, maxResults).map((entry) => entry.result);
}

export interface SearchStatusParams {
  query: string;
  resultCount: number;
  isLoading: boolean;
  hasSubmitted: boolean;
  failedCategories?: SearchRecordCategory[];
}

function formatCategoryList(categories: SearchRecordCategory[]): string {
  if (categories.length === 0) return '';
  if (categories.length === 1) return categories[0];
  if (categories.length === 2) return `${categories[0]} and ${categories[1]}`;
  return `${categories.slice(0, -1).join(', ')}, and ${categories[categories.length - 1]}`;
}

/**
 * Return the list of record categories whose cached data is missing, expired, or forced.
 */
export function getCategoriesToFetch(
  timestamps: CategoryFetchTimestamps,
  now: number,
  cacheTtlMs: number,
  force = false
): SearchRecordCategory[] {
  if (force) {
    return [...SEARCH_RECORD_CATEGORIES];
  }

  return SEARCH_RECORD_CATEGORIES.filter((category) => {
    const lastFetched = timestamps[category];
    return lastFetched <= 0 || now - lastFetched >= cacheTtlMs;
  });
}

async function fetchCategoryRecords(
  category: SearchRecordCategory,
  loaders: SearchCategoryLoaders
): Promise<Lead[] | Invoice[] | Appointment[]> {
  switch (category) {
    case 'leads':
      return loaders.fetchLeads();
    case 'invoices':
      return loaders.fetchInvoices();
    case 'appointments':
      return loaders.fetchAppointments();
  }
}

/**
 * Manage per-category header search record caching, in-flight deduplication,
 * and partial failure tracking so rejected categories are retried instead of cached.
 */
export function createHeaderSearchCache({
  loaders,
  cacheTtlMs = 15_000,
  now = () => Date.now(),
  onStateChange,
  onError,
}: HeaderSearchCacheOptions) {
  let data: SearchRecordDatasets = {
    leads: [],
    invoices: [],
    appointments: [],
  };
  let timestamps: CategoryFetchTimestamps = {
    leads: 0,
    invoices: 0,
    appointments: 0,
  };
  let failedCategories: SearchRecordCategory[] = [];
  const inFlight: Partial<Record<SearchRecordCategory, Promise<void>>> = {};

  const snapshot = (): HeaderSearchCacheState => ({
    data: { ...data },
    timestamps: { ...timestamps },
    failedCategories: [...failedCategories],
  });

  const load = async (force = false): Promise<HeaderSearchCacheState> => {
    const needed = getCategoriesToFetch(timestamps, now(), cacheTtlMs, force);
    if (needed.length === 0) {
      return snapshot();
    }

    const promises: Promise<void>[] = [];
    let starting = true;

    for (const category of needed) {
      const existing = inFlight[category];
      if (existing) {
        promises.push(existing);
        continue;
      }

      const promise = (async () => {
        try {
          const records = await fetchCategoryRecords(category, loaders);
          if (category === 'leads') {
            data = { ...data, leads: records as Lead[] };
          } else if (category === 'invoices') {
            data = { ...data, invoices: records as Invoice[] };
          } else {
            data = { ...data, appointments: records as Appointment[] };
          }
          timestamps = { ...timestamps, [category]: now() };
          failedCategories = failedCategories.filter((item) => item !== category);
        } catch (err) {
          onError?.(category, err);
          timestamps = { ...timestamps, [category]: 0 };
          if (!failedCategories.includes(category)) {
            failedCategories = [...failedCategories, category];
          }
        } finally {
          delete inFlight[category];
          if (!starting) {
            onStateChange?.(snapshot(), Object.keys(inFlight).length > 0);
          }
        }
      })();

      inFlight[category] = promise;
      promises.push(promise);
    }

    starting = false;
    onStateChange?.(snapshot(), Object.keys(inFlight).length > 0);

    await Promise.all(promises);
    return snapshot();
  };

  return {
    load,
    getState: snapshot,
  };
}

/**
 * Produce concise, screen-reader-friendly status text inside the live results region.
 */
export function formatSearchStatusMessage({
  query,
  resultCount,
  isLoading,
  hasSubmitted,
  failedCategories = [],
}: SearchStatusParams): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return hasSubmitted
      ? 'Enter a keyword to search leads, invoices, appointments, or pages.'
      : '';
  }

  if (isLoading && resultCount === 0) {
    return `Searching for "${trimmed}"...`;
  }

  if (failedCategories.length > 0) {
    const failedLabel = formatCategoryList(failedCategories);
    if (resultCount === 0) {
      return `Could not load ${failedLabel}. No matches in loaded categories for "${trimmed}".`;
    }
    return `${resultCount} ${resultCount === 1 ? 'result' : 'results'} found for "${trimmed}". Could not load ${failedLabel}.`;
  }

  if (resultCount === 0) {
    return `No results found for "${trimmed}".`;
  }

  return `${resultCount} ${resultCount === 1 ? 'result' : 'results'} found for "${trimmed}".`;
}
