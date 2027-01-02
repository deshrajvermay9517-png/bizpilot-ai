import { supabase } from './supabase';
import { type Lead, type LeadStatus, type LeadSource, type LeadActivity } from './types';
import { mockLeads } from './mock-data';
import { buildFollowUpUpdate } from './follow-ups';

// Helper to map DB row to Lead interface
export function mapDbLead(row: Record<string, unknown>): Lead {
  return {
    id: row.id as string,
    name: row.name as string,
    phone: row.phone as string,
    email: (row.email as string | null) || undefined,
    status: row.status as LeadStatus,
    source: row.source as LeadSource,
    score: row.score as number,
    notes: (row.notes as string | null) || '',
    serviceInterested: (row.service_interested as string | null) || undefined,
    assignedTo: (row.assigned_to as string | null) || undefined,
    lastContactedAt: (row.last_contacted_at as string | null) || undefined,
    nextFollowUpAt: (row.next_follow_up_at as string | null) || undefined,
    activities: (row.activities || []) as LeadActivity[],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

// Helper to map Lead fields to DB snake_case structure
export function mapLeadToDb(lead: Partial<Lead>) {
  const dbRow: Record<string, unknown> = {};
  if (lead.name !== undefined) dbRow.name = lead.name;
  if (lead.phone !== undefined) dbRow.phone = lead.phone;
  if (lead.email !== undefined) dbRow.email = lead.email;
  if (lead.status !== undefined) dbRow.status = lead.status;
  if (lead.source !== undefined) dbRow.source = lead.source;
  if (lead.score !== undefined) dbRow.score = lead.score;
  if (lead.notes !== undefined) dbRow.notes = lead.notes;
  if (lead.serviceInterested !== undefined) dbRow.service_interested = lead.serviceInterested;
  if (lead.assignedTo !== undefined) dbRow.assigned_to = lead.assignedTo;
  if (lead.lastContactedAt !== undefined) dbRow.last_contacted_at = lead.lastContactedAt;
  if (lead.nextFollowUpAt !== undefined) dbRow.next_follow_up_at = lead.nextFollowUpAt;
  if (lead.activities !== undefined) dbRow.activities = lead.activities;
  return dbRow;
}

// Fetch all leads for the logged-in user
export async function fetchLeads(): Promise<Lead[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    throw new Error('User not authenticated');
  }

  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('user_id', session.user.id)
    .order('score', { ascending: false });

  if (error) {
    console.error('Error fetching leads:', error);
    throw error;
  }

  // If no leads are found, return empty array for honest empty state
  if (!data || data.length === 0) {
    return [];
  }

  return data.map(mapDbLead);
}

// Fetch a single lead by ID
export async function fetchLeadById(id: string): Promise<Lead | null> {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    console.error(`Error fetching lead with ID ${id}:`, error);
    return null;
  }

  return data ? mapDbLead(data) : null;
}

// Create a new lead for the current logged-in user
export async function createLead(lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>): Promise<Lead> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    throw new Error('User not authenticated');
  }

  const dbRow = {
    ...mapLeadToDb(lead),
    user_id: session.user.id,
  };

  const { data, error } = await supabase
    .from('leads')
    .insert([dbRow])
    .select()
    .single();

  if (error) {
    console.error('Error creating lead:', error);
    throw error;
  }

  return mapDbLead(data);
}

// Update an existing lead
export async function updateLead(id: string, updates: Partial<Lead>): Promise<Lead> {
  const dbRow = {
    ...mapLeadToDb(updates),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('leads')
    .update(dbRow)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    console.error(`Error updating lead ${id}:`, error);
    throw error;
  }

  return mapDbLead(data);
}

// Mark a lead as followed up using the latest database row. The updated_at
// condition makes this a compare-and-swap so concurrent lead edits are rejected.
export async function markLeadFollowedUp(
  id: string,
  nowIso: string,
  activityId: string
): Promise<Lead> {
  const { data: currentRow, error: fetchError } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (fetchError) {
    console.error(`Error fetching lead ${id} before follow-up update:`, fetchError);
    throw fetchError;
  }
  if (!currentRow) {
    throw new Error('This lead could not be found. Refresh the page and try again.');
  }

  const currentLead = mapDbLead(currentRow);
  const updates = buildFollowUpUpdate(currentLead, nowIso, activityId);
  const nextUpdatedAt = new Date(
    Math.max(Date.parse(nowIso), Date.parse(currentLead.updatedAt) + 1)
  ).toISOString();
  const { data, error } = await supabase
    .from('leads')
    .update({ ...mapLeadToDb(updates), updated_at: nextUpdatedAt })
    .eq('id', id)
    .eq('updated_at', currentLead.updatedAt)
    .select()
    .maybeSingle();

  if (error) {
    console.error(`Error marking lead ${id} as followed up:`, error);
    throw error;
  }
  if (!data) {
    throw new Error('This lead changed while you were updating it. Refresh and try again.');
  }

  return mapDbLead(data);
}

// Delete a lead
export async function deleteLead(id: string): Promise<void> {
  const { error } = await supabase
    .from('leads')
    .delete()
    .eq('id', id);

  if (error) {
    console.error(`Error deleting lead ${id}:`, error);
    throw error;
  }
}

// Optional utility to seed sample leads into Supabase if explicitly requested
export async function seedSampleLeads(userId: string): Promise<Lead[]> {
  const seeds = mockLeads.map((mockLead) => {
    // Generate valid UUIDs for the seed data so it conforms to the DB primary key constraint
    const generatedId = crypto.randomUUID();
    const updatedActivities = mockLead.activities.map((act) => ({
      ...act,
      id: crypto.randomUUID(),
      leadId: generatedId,
    }));

    return {
      id: generatedId,
      user_id: userId,
      name: mockLead.name,
      phone: mockLead.phone,
      email: mockLead.email || null,
      source: mockLead.source,
      status: mockLead.status,
      score: mockLead.score,
      notes: mockLead.notes,
      service_interested: mockLead.serviceInterested || null,
      last_contacted_at: mockLead.lastContactedAt || null,
      next_follow_up_at: mockLead.nextFollowUpAt || null,
      activities: JSON.stringify(updatedActivities),
      created_at: mockLead.createdAt,
      updated_at: mockLead.updatedAt,
    };
  });

  const { data, error } = await supabase
    .from('leads')
    .insert(seeds)
    .select();

  if (error) {
    console.error('Error inserting seed leads:', error);
    throw error;
  }

  return data.map(mapDbLead);
}
