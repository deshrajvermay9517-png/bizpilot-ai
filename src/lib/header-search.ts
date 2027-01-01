import { NAV_ITEMS } from './constants';
import { type Appointment, type Invoice, type Lead } from './types';
import { formatCurrency } from './utils';

export type HeaderSearchCategory = 'page' | 'lead' | 'invoice' | 'appointment';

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
}

/**
 * Produce concise, screen-reader-friendly status text inside the live results region.
 */
export function formatSearchStatusMessage({
  query,
  resultCount,
  isLoading,
  hasSubmitted,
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

  if (resultCount === 0) {
    return `No results found for "${trimmed}".`;
  }

  return `${resultCount} ${resultCount === 1 ? 'result' : 'results'} found for "${trimmed}".`;
}
