import { type Lead, type LeadActivity, type LeadStatus } from './types';
import { formatDate } from './utils';

export const PENDING_FOLLOW_UP_STATUSES: readonly LeadStatus[] = [
  'new',
  'contacted',
  'hot',
];

export interface FollowUpScheduleBadge {
  label: string;
  tone: 'overdue' | 'due' | 'scheduled';
}

function parseValidTimestamp(value?: string | null): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

/**
 * Determine whether a lead qualifies for follow-up based on its current CRM status.
 */
export function isLeadPendingFollowUp(lead: Lead): boolean {
  return PENDING_FOLLOW_UP_STATUSES.includes(lead.status);
}

/**
 * Derive a display badge for a lead's scheduled follow-up timestamp (`nextFollowUpAt`).
 */
export function getFollowUpScheduleBadge(
  lead: Lead,
  now: Date = new Date()
): FollowUpScheduleBadge | null {
  const scheduledMs = parseValidTimestamp(lead.nextFollowUpAt);
  if (scheduledMs === null || !lead.nextFollowUpAt) {
    return null;
  }

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  ).getTime();

  if (scheduledMs < startOfToday) {
    return { label: 'Follow-up overdue', tone: 'overdue' };
  }

  if (scheduledMs <= endOfToday) {
    return { label: 'Due today', tone: 'due' };
  }

  return {
    label: `Scheduled ${formatDate(lead.nextFollowUpAt)}`,
    tone: 'scheduled',
  };
}

function getLeadFollowUpPriority(
  lead: Lead,
  nowMs: number
): { bucket: number; sortValue: number } {
  const nextMs = parseValidTimestamp(lead.nextFollowUpAt);
  const lastContactMs = parseValidTimestamp(lead.lastContactedAt);

  // 0: Explicitly scheduled follow-up that is already due or overdue
  if (nextMs !== null && nextMs <= nowMs) {
    return { bucket: 0, sortValue: nextMs };
  }

  // 1: Never contacted and not snoozed into the future
  if (nextMs === null && lastContactMs === null) {
    return { bucket: 1, sortValue: -lead.score };
  }

  // 2: Contacted previously, no future schedule set (oldest contact first)
  if (nextMs === null && lastContactMs !== null) {
    return { bucket: 2, sortValue: lastContactMs };
  }

  // 3: Explicitly scheduled for a future time (soonest first)
  return { bucket: 3, sortValue: nextMs ?? Number.MAX_SAFE_INTEGER };
}

/**
 * Filter authenticated leads to pending follow-up statuses and order them
 * by follow-up urgency (`nextFollowUpAt`, `lastContactedAt`, and `score`).
 */
export function getPendingFollowUpLeads(
  leads: Lead[],
  now: Date = new Date()
): Lead[] {
  const nowMs = now.getTime();
  return leads
    .filter(isLeadPendingFollowUp)
    .sort((a, b) => {
      const priorityA = getLeadFollowUpPriority(a, nowMs);
      const priorityB = getLeadFollowUpPriority(b, nowMs);

      if (priorityA.bucket !== priorityB.bucket) {
        return priorityA.bucket - priorityB.bucket;
      }

      if (priorityA.sortValue !== priorityB.sortValue) {
        return priorityA.sortValue - priorityB.sortValue;
      }

      return b.score - a.score;
    });
}

/**
 * Extract a user-facing error message from Error instances or Supabase/PostgREST error objects.
 */
export function extractFollowUpErrorMessage(
  err: unknown,
  fallback = 'Failed to load leads from database.'
): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }

  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'message' in err &&
    typeof (err as { message: unknown }).message === 'string'
  ) {
    const msg = (err as { message: string }).message.trim();
    if (msg) return msg;
  }

  return fallback;
}

/**
 * Build the database update payload when a lead is marked as followed up.
 */
export function buildFollowUpUpdate(
  lead: Lead,
  nowIso: string,
  activityId: string
): Partial<Lead> {
  const scheduledAt = parseValidTimestamp(lead.nextFollowUpAt);
  const completedAt = parseValidTimestamp(nowIso);
  const activity: LeadActivity = {
    id: activityId,
    leadId: lead.id,
    type: 'contacted',
    description: 'Followed up from AI Follow-Up Agent',
    createdAt: nowIso,
  };

  return {
    lastContactedAt: nowIso,
    status: lead.status === 'new' ? 'contacted' : lead.status,
    nextFollowUpAt:
      scheduledAt !== null && completedAt !== null && scheduledAt <= completedAt
        ? null
        : lead.nextFollowUpAt,
    activities: [activity, ...(lead.activities ?? [])],
  };
}
