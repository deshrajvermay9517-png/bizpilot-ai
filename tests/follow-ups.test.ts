import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFollowUpUpdate,
  extractFollowUpErrorMessage,
  getFollowUpScheduleBadge,
  getPendingFollowUpLeads,
  isLeadPendingFollowUp,
} from '../src/lib/follow-ups';
import { type Lead, type LeadStatus } from '../src/lib/types';

function makeLead(overrides: Partial<Lead> & { id: string; status: LeadStatus }): Lead {
  return {
    name: `Lead ${overrides.id}`,
    phone: '+91 98765 43210',
    source: 'manual',
    score: 50,
    notes: '',
    activities: [],
    createdAt: '2027-01-01T08:00:00Z',
    updatedAt: '2027-01-01T08:00:00Z',
    ...overrides,
  };
}

test('isLeadPendingFollowUp includes only active follow-up statuses', () => {
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '1', status: 'new' })), true);
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '2', status: 'contacted' })), true);
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '3', status: 'hot' })), true);
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '4', status: 'booked' })), false);
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '5', status: 'paid' })), false);
  assert.equal(isLeadPendingFollowUp(makeLead({ id: '6', status: 'lost' })), false);
});

test('getPendingFollowUpLeads filters closed leads and orders by urgency', () => {
  const now = new Date('2027-01-02T12:00:00Z');

  const futureLead = makeLead({
    id: 'future',
    status: 'contacted',
    score: 95,
    nextFollowUpAt: '2027-01-05T10:00:00Z',
    lastContactedAt: '2027-01-01T10:00:00Z',
  });
  const recentContacted = makeLead({
    id: 'recent',
    status: 'contacted',
    score: 90,
    lastContactedAt: '2027-01-02T09:00:00Z',
  });
  const olderContacted = makeLead({
    id: 'older',
    status: 'contacted',
    score: 70,
    lastContactedAt: '2027-01-01T09:00:00Z',
  });
  const neverContactedHot = makeLead({
    id: 'never-hot',
    status: 'hot',
    score: 88,
  });
  const neverContactedNew = makeLead({
    id: 'never-new',
    status: 'new',
    score: 65,
  });
  const overdueLead = makeLead({
    id: 'overdue',
    status: 'hot',
    score: 60,
    nextFollowUpAt: '2027-01-01T18:00:00Z',
  });
  const paidLead = makeLead({ id: 'paid', status: 'paid', score: 99 });
  const lostLead = makeLead({ id: 'lost', status: 'lost', score: 40 });
  const bookedLead = makeLead({ id: 'booked', status: 'booked', score: 85 });

  const input = [
    futureLead,
    recentContacted,
    paidLead,
    olderContacted,
    neverContactedNew,
    lostLead,
    neverContactedHot,
    overdueLead,
    bookedLead,
  ];
  const snapshot = [...input];

  const pending = getPendingFollowUpLeads(input, now);

  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    pending.map((lead) => lead.id),
    ['overdue', 'never-hot', 'never-new', 'older', 'recent', 'future']
  );

  // Updating a lead status to lost/paid removes it; moving a lost lead back to hot restores it
  const afterUpdate = getPendingFollowUpLeads(
    [
      { ...overdueLead, status: 'paid' },
      { ...lostLead, status: 'hot' },
    ],
    now
  );
  assert.deepEqual(
    afterUpdate.map((lead) => lead.id),
    ['lost']
  );
});

test('getFollowUpScheduleBadge classifies overdue, due today, scheduled, and invalid dates', () => {
  const now = new Date(2027, 0, 2, 14, 0, 0);

  assert.equal(getFollowUpScheduleBadge(makeLead({ id: '1', status: 'new' }), now), null);
  assert.equal(
    getFollowUpScheduleBadge(
      makeLead({ id: '2', status: 'new', nextFollowUpAt: 'invalid-date' }),
      now
    ),
    null
  );

  assert.deepEqual(
    getFollowUpScheduleBadge(
      makeLead({
        id: '3',
        status: 'contacted',
        nextFollowUpAt: new Date(2027, 0, 1, 17, 0, 0).toISOString(),
      }),
      now
    ),
    { label: 'Follow-up overdue', tone: 'overdue' }
  );

  assert.deepEqual(
    getFollowUpScheduleBadge(
      makeLead({
        id: '4',
        status: 'contacted',
        nextFollowUpAt: new Date(2027, 0, 2, 16, 0, 0).toISOString(),
      }),
      now
    ),
    { label: 'Due today', tone: 'due' }
  );

  const scheduledBadge = getFollowUpScheduleBadge(
    makeLead({
      id: '5',
      status: 'contacted',
      nextFollowUpAt: new Date(2027, 0, 5, 10, 0, 0).toISOString(),
    }),
    now
  );
  assert.equal(scheduledBadge?.tone, 'scheduled');
  assert.match(scheduledBadge?.label ?? '', /^Scheduled /);
});

test('extractFollowUpErrorMessage handles Error, PostgrestError-like objects, strings, and empty values', () => {
  assert.equal(
    extractFollowUpErrorMessage(new Error('User not authenticated')),
    'User not authenticated'
  );
  assert.equal(
    extractFollowUpErrorMessage({ code: '42501', message: 'permission denied for table leads' }),
    'permission denied for table leads'
  );
  assert.equal(extractFollowUpErrorMessage('Network failure'), 'Network failure');
  assert.equal(
    extractFollowUpErrorMessage(null, 'Custom fallback'),
    'Custom fallback'
  );
});

test('buildFollowUpUpdate advances new leads to contacted and prepends an activity', () => {
  const newLead = makeLead({
    id: 'lead-1',
    status: 'new',
    activities: [
      {
        id: 'act-old',
        leadId: 'lead-1',
        type: 'created',
        description: 'Lead created',
        createdAt: '2027-01-01T08:00:00Z',
      },
    ],
  });

  const updateForNew = buildFollowUpUpdate(newLead, '2027-01-02T13:00:00Z', 'act-new');
  assert.equal(updateForNew.status, 'contacted');
  assert.equal(updateForNew.lastContactedAt, '2027-01-02T13:00:00Z');
  assert.equal(updateForNew.activities?.length, 2);
  assert.equal(updateForNew.activities?.[0]?.id, 'act-new');
  assert.equal(updateForNew.activities?.[0]?.type, 'contacted');
  assert.equal(newLead.activities.length, 1);

  const hotLead = makeLead({ id: 'lead-2', status: 'hot' });
  const updateForHot = buildFollowUpUpdate(hotLead, '2027-01-02T13:00:00Z', 'act-hot');
  assert.equal(updateForHot.status, 'hot');
});

test('buildFollowUpUpdate clears due schedules and preserves future schedules', () => {
  const nowIso = '2027-01-02T13:00:00.000Z';
  const overdueLead = makeLead({
    id: 'lead-overdue',
    status: 'contacted',
    nextFollowUpAt: '2027-01-01T13:00:00.000Z',
  });
  const futureLead = makeLead({
    id: 'lead-future',
    status: 'contacted',
    nextFollowUpAt: '2027-01-03T13:00:00.000Z',
  });

  assert.equal(buildFollowUpUpdate(overdueLead, nowIso, 'act-overdue').nextFollowUpAt, null);
  assert.equal(
    buildFollowUpUpdate(futureLead, nowIso, 'act-future').nextFollowUpAt,
    futureLead.nextFollowUpAt
  );
});
