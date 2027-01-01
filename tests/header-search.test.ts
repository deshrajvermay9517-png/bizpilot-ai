import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createHeaderSearchCache,
  formatSearchStatusMessage,
  getCategoriesToFetch,
  HEADER_SEARCH_PAGES,
  searchHeaderItems,
} from '../src/lib/header-search';
import { type Appointment, type Invoice, type Lead } from '../src/lib/types';

const sampleLeads: Lead[] = [
  {
    id: 'lead-1',
    name: 'Priya Mehta',
    phone: '+91 99876 54321',
    email: 'priya@example.com',
    status: 'hot',
    source: 'whatsapp',
    score: 92,
    notes: 'Interested in JEE Coaching batch',
    serviceInterested: 'JEE Coaching',
    activities: [],
    createdAt: '2026-05-18T09:00:00Z',
    updatedAt: '2026-05-20T14:30:00Z',
  },
  {
    id: 'lead-2',
    name: 'Rohan Sharma',
    phone: '+91 98111 22334',
    status: 'new',
    source: 'website',
    score: 70,
    notes: 'Asked about dental consultation',
    serviceInterested: 'Dental Checkup',
    activities: [],
    createdAt: '2026-05-19T09:00:00Z',
    updatedAt: '2026-05-19T09:00:00Z',
  },
];

const sampleInvoices: Invoice[] = [
  {
    id: 'inv-1',
    invoiceNumber: 'INV-2026-004',
    leadId: 'lead-1',
    leadName: 'Priya Mehta',
    leadPhone: '+91 99876 54321',
    service: 'JEE Coaching',
    amount: 15000,
    status: 'unpaid',
    dueDate: '2026-05-30',
    createdAt: '2026-05-20T10:00:00Z',
  },
];

const sampleAppointments: Appointment[] = [
  {
    id: 'apt-1',
    leadId: 'lead-2',
    leadName: 'Rohan Sharma',
    leadPhone: '+91 98111 22334',
    service: 'Dental Checkup',
    date: '2026-05-22',
    time: '11:00',
    duration: 30,
    status: 'confirmed',
    reminderSent: false,
    createdAt: '2026-05-20T12:00:00Z',
  },
];

test('searchHeaderItems returns empty array for empty or whitespace queries', () => {
  assert.deepEqual(
    searchHeaderItems({ query: '   ', leads: sampleLeads, invoices: sampleInvoices }),
    []
  );
});

test('searchHeaderItems finds matching leads, invoices, appointments, and pages', () => {
  const priyaResults = searchHeaderItems({
    query: 'priya',
    leads: sampleLeads,
    invoices: sampleInvoices,
    appointments: sampleAppointments,
  });

  assert.equal(priyaResults[0]?.id, 'lead-lead-1');
  assert.equal(priyaResults[0]?.href, '/dashboard/leads/lead-1');
  assert.ok(priyaResults.some((item) => item.id === 'invoice-inv-1' && item.href === '/dashboard/invoices'));

  const invoiceNumberResults = searchHeaderItems({
    query: 'INV-2026-004',
    invoices: sampleInvoices,
  });
  assert.equal(invoiceNumberResults.length, 1);
  assert.equal(invoiceNumberResults[0]?.category, 'invoice');

  const appointmentResults = searchHeaderItems({
    query: 'Dental',
    leads: sampleLeads,
    appointments: sampleAppointments,
  });
  assert.ok(
    appointmentResults.some(
      (item) => item.category === 'appointment' && item.href === '/dashboard/appointments'
    )
  );
});

test('searchHeaderItems matches dashboard pages by title and keywords and respects maxResults', () => {
  const pageResults = searchHeaderItems({ query: 'invoice' });
  assert.ok(pageResults.some((item) => item.href === '/dashboard/invoices'));

  const limited = searchHeaderItems({
    query: 'a',
    leads: sampleLeads,
    invoices: sampleInvoices,
    appointments: sampleAppointments,
    maxResults: 3,
  });
  assert.equal(limited.length, 3);
});

test('HEADER_SEARCH_PAGES only includes active dashboard routes', () => {
  assert.ok(HEADER_SEARCH_PAGES.some((page) => page.href === '/dashboard/leads'));
  assert.ok(HEADER_SEARCH_PAGES.some((page) => page.href === '/dashboard/invoices'));
  assert.equal(
    HEADER_SEARCH_PAGES.some((page) => page.href === '/dashboard/follow-ups'),
    false
  );
});

test('formatSearchStatusMessage formats accessible announcements for all states', () => {
  assert.equal(
    formatSearchStatusMessage({ query: '', resultCount: 0, isLoading: false, hasSubmitted: false }),
    ''
  );
  assert.equal(
    formatSearchStatusMessage({ query: '  ', resultCount: 0, isLoading: false, hasSubmitted: true }),
    'Enter a keyword to search leads, invoices, appointments, or pages.'
  );
  assert.equal(
    formatSearchStatusMessage({ query: 'priya', resultCount: 0, isLoading: true, hasSubmitted: false }),
    'Searching for "priya"...'
  );
  assert.equal(
    formatSearchStatusMessage({ query: 'priya', resultCount: 1, isLoading: false, hasSubmitted: false }),
    '1 result found for "priya".'
  );
  assert.equal(
    formatSearchStatusMessage({ query: 'priya', resultCount: 3, isLoading: false, hasSubmitted: true }),
    '3 results found for "priya".'
  );
  assert.equal(
    formatSearchStatusMessage({ query: 'xyz', resultCount: 0, isLoading: false, hasSubmitted: true }),
    'No results found for "xyz".'
  );
});

test('formatSearchStatusMessage announces failed categories separately instead of No results found', () => {
  const singleFailureZero = formatSearchStatusMessage({
    query: 'priya',
    resultCount: 0,
    isLoading: false,
    hasSubmitted: false,
    failedCategories: ['leads'],
  });
  assert.equal(singleFailureZero.includes('No results found'), false);
  assert.equal(
    singleFailureZero,
    'Could not load leads. No matches in loaded categories for "priya".'
  );

  const twoFailuresZero = formatSearchStatusMessage({
    query: 'priya',
    resultCount: 0,
    isLoading: false,
    hasSubmitted: true,
    failedCategories: ['leads', 'invoices'],
  });
  assert.equal(
    twoFailuresZero,
    'Could not load leads and invoices. No matches in loaded categories for "priya".'
  );

  const allFailuresWithMatch = formatSearchStatusMessage({
    query: 'settings',
    resultCount: 1,
    isLoading: false,
    hasSubmitted: false,
    failedCategories: ['leads', 'invoices', 'appointments'],
  });
  assert.equal(
    allFailuresWithMatch,
    '1 result found for "settings". Could not load leads, invoices, and appointments.'
  );

  assert.equal(
    formatSearchStatusMessage({
      query: 'priya',
      resultCount: 0,
      isLoading: true,
      hasSubmitted: false,
      failedCategories: ['leads'],
    }),
    'Searching for "priya"...'
  );
});

test('getCategoriesToFetch skips fresh categories and selects missing or expired ones', () => {
  assert.deepEqual(
    getCategoriesToFetch({ leads: 0, invoices: 10_000, appointments: 10_000 }, 12_000, 15_000),
    ['leads']
  );
  assert.deepEqual(
    getCategoriesToFetch({ leads: 1_000, invoices: 12_000, appointments: 12_000 }, 16_000, 15_000),
    ['leads']
  );
  assert.deepEqual(
    getCategoriesToFetch({ leads: 12_000, invoices: 12_000, appointments: 12_000 }, 13_000, 15_000, true),
    ['leads', 'invoices', 'appointments']
  );
});

test('createHeaderSearchCache preserves fulfilled categories and retries only rejected ones within TTL', async () => {
  let currentTime = 1_000;
  let leadsCalls = 0;
  let invoicesCalls = 0;
  let appointmentsCalls = 0;
  let shouldFailLeads = true;
  const loadingTransitions: boolean[] = [];

  const cache = createHeaderSearchCache({
    cacheTtlMs: 15_000,
    now: () => currentTime,
    onStateChange: (_state, isLoading) => {
      loadingTransitions.push(isLoading);
    },
    loaders: {
      fetchLeads: async () => {
        leadsCalls += 1;
        if (shouldFailLeads) {
          throw new Error('leads network error');
        }
        return sampleLeads;
      },
      fetchInvoices: async () => {
        invoicesCalls += 1;
        return sampleInvoices;
      },
      fetchAppointments: async () => {
        appointmentsCalls += 1;
        return sampleAppointments;
      },
    },
  });

  const firstState = await cache.load();
  assert.equal(leadsCalls, 1);
  assert.equal(invoicesCalls, 1);
  assert.equal(appointmentsCalls, 1);
  assert.deepEqual(firstState.data.leads, []);
  assert.deepEqual(firstState.data.invoices, sampleInvoices);
  assert.deepEqual(firstState.data.appointments, sampleAppointments);
  assert.deepEqual(firstState.failedCategories, ['leads']);
  assert.equal(firstState.timestamps.leads, 0);
  assert.equal(firstState.timestamps.invoices, 1_000);
  assert.equal(firstState.timestamps.appointments, 1_000);
  assert.equal(loadingTransitions.at(-1), false);

  // Subsequent typing 2s later: fulfilled categories stay cached, rejected leads retries
  currentTime = 3_000;
  shouldFailLeads = false;
  const retryState = await cache.load();
  assert.equal(leadsCalls, 2);
  assert.equal(invoicesCalls, 1);
  assert.equal(appointmentsCalls, 1);
  assert.deepEqual(retryState.data.leads, sampleLeads);
  assert.deepEqual(retryState.failedCategories, []);
  assert.equal(retryState.timestamps.leads, 3_000);

  // Typing again within TTL skips all categories
  currentTime = 5_000;
  await cache.load();
  assert.equal(leadsCalls, 2);
  assert.equal(invoicesCalls, 1);
  assert.equal(appointmentsCalls, 1);

  // If a subsequent forced refresh fails on leads, previously loaded leads stay preserved and timestamp resets
  currentTime = 6_000;
  shouldFailLeads = true;
  const failedRefreshState = await cache.load(true);
  assert.equal(leadsCalls, 3);
  assert.equal(invoicesCalls, 2);
  assert.equal(appointmentsCalls, 2);
  assert.deepEqual(failedRefreshState.data.leads, sampleLeads);
  assert.deepEqual(failedRefreshState.failedCategories, ['leads']);
  assert.equal(failedRefreshState.timestamps.leads, 0);
});

test('createHeaderSearchCache deduplicates concurrent in-flight loads', async () => {
  let leadsCalls = 0;
  let resolveLeads!: (value: Lead[]) => void;

  const cache = createHeaderSearchCache({
    loaders: {
      fetchLeads: () => {
        leadsCalls += 1;
        return new Promise<Lead[]>((resolve) => {
          resolveLeads = resolve;
        });
      },
      fetchInvoices: async () => sampleInvoices,
      fetchAppointments: async () => sampleAppointments,
    },
  });

  const firstLoad = cache.load();
  const secondLoad = cache.load();
  assert.equal(leadsCalls, 1);

  resolveLeads(sampleLeads);
  const [firstState, secondState] = await Promise.all([firstLoad, secondLoad]);
  assert.deepEqual(firstState.data.leads, sampleLeads);
  assert.deepEqual(secondState.data.leads, sampleLeads);
  assert.deepEqual(secondState.failedCategories, []);
});
