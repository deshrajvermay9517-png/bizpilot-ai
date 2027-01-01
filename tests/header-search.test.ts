import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSearchStatusMessage,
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
