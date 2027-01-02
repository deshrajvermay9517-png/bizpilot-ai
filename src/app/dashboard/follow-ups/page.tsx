'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  Copy,
  CheckCircle,
  MessageSquare,
  Mail,
  Smartphone,
  Clock,
  ChevronDown,
  ChevronUp,
  Zap,
  Users,
  Plus,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import clsx from 'clsx';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Avatar from '@/components/ui/Avatar';
import Tabs from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import { useToast } from '@/contexts/ToastContext';

import { fetchLeads, markLeadFollowedUp } from '@/lib/leads-db';
import {
  extractFollowUpErrorMessage,
  getFollowUpScheduleBadge,
  getPendingFollowUpLeads,
} from '@/lib/follow-ups';
import { mockMessageTemplates } from '@/lib/mock-data';
import { supabase } from '@/lib/supabase';
import { TONE_OPTIONS } from '@/lib/constants';
import { generateId, timeAgo, getLeadStatusColor, getScoreColor } from '@/lib/utils';
import type { Lead, MessageTone, MessageChannel } from '@/lib/types';

// ── Channel Config ──────────────────────────────────────────
const CHANNELS: { value: MessageChannel; label: string; icon: React.ReactNode }[] = [
  { value: 'whatsapp', label: 'WhatsApp', icon: <MessageSquare className="h-4 w-4" /> },
  { value: 'sms', label: 'SMS', icon: <Smartphone className="h-4 w-4" /> },
  { value: 'email', label: 'Email', icon: <Mail className="h-4 w-4" /> },
];

// ── Template Category Tabs ──────────────────────────────────
const TEMPLATE_TABS = [
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'welcome', label: 'Welcome' },
  { value: 'appointment_reminder', label: 'Appointment' },
  { value: 'invoice', label: 'Invoice' },
  { value: 'review_request', label: 'Review' },
];

export default function FollowUpsPage() {
  const { showToast } = useToast();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);
  const expandedLeadIdRef = useRef<string | null>(null);
  const leadRevision = useRef(0);
  const [selectedTone, setSelectedTone] = useState<MessageTone>('friendly');
  const [selectedChannel, setSelectedChannel] = useState<MessageChannel>('whatsapp');
  const [generatedMessage, setGeneratedMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const generationRequestId = useRef(0);
  const [copyingIds, setCopyingIds] = useState<Set<string>>(new Set());
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());
  const activeCopyIds = useRef(new Set<string>());
  const copiedTimeouts = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const isMounted = useRef(false);
  const [followedUp, setFollowedUp] = useState<Set<string>>(new Set());
  const [markingIds, setMarkingIds] = useState<Set<string>>(new Set());
  const activeMarkIds = useRef(new Set<string>());
  const [templateTab, setTemplateTab] = useState('follow_up');

  // Load live user leads from Supabase
  useEffect(() => {
    let active = true;

    fetchLeads()
      .then((data) => {
        if (!active) return;
        setLeads(data);
        setError(null);
      })
      .catch((err) => {
        console.error('Failed to load leads for follow-ups:', err);
        if (!active) return;
        setLeads([]);
        setError(extractFollowUpErrorMessage(err));
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleReloadLeads() {
    if (isLoading) return;
    const refreshRevision = leadRevision.current;
    invalidateGeneration();
    expandedLeadIdRef.current = null;
    setExpandedLeadId(null);
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchLeads();
      if (!isMounted.current) return;
      if (refreshRevision !== leadRevision.current) return;
      setLeads(data);
    } catch (err) {
      console.error('Failed to load leads for follow-ups:', err);
      if (!isMounted.current) return;
      if (refreshRevision !== leadRevision.current) return;
      setLeads([]);
      setError(extractFollowUpErrorMessage(err));
    } finally {
      if (isMounted.current) {
        setIsLoading(false);
      }
    }
  }

  // Leads that need follow-up (new, contacted, or hot), ordered by urgency
  const pendingLeads = useMemo(() => getPendingFollowUpLeads(leads), [leads]);

  function invalidateGeneration() {
    generationRequestId.current += 1;
    setIsGenerating(false);
    setGeneratedMessage(null);
  }

  // ── Generate message for a lead ───────────────────────────
  async function handleGenerate(lead: Lead) {
    const requestId = ++generationRequestId.current;
    const tone = selectedTone;
    const channel = selectedChannel;
    setIsGenerating(true);
    setGeneratedMessage(null);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) {
        throw new Error('Your session expired. Please sign in again.');
      }

      const response = await fetch('/api/ai/follow-up', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          leadId: lead.id,
          tone,
          channel,
        }),
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const message =
          typeof payload === 'object' &&
          payload !== null &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : 'AI could not generate a message right now. Please try again.';
        throw new Error(message);
      }

      if (
        typeof payload !== 'object' ||
        payload === null ||
        !('message' in payload) ||
        typeof payload.message !== 'string' ||
        !payload.message.trim()
      ) {
        throw new Error('AI returned an invalid message. Please try again.');
      }

      if (generationRequestId.current === requestId) {
        setGeneratedMessage(payload.message.trim());
        showToast('AI follow-up message generated successfully!', 'success');
      }
    } catch (err) {
      if (generationRequestId.current === requestId) {
        showToast(
          err instanceof Error ? err.message : 'Failed to generate message. Please try again.',
          'error'
        );
      }
    } finally {
      if (generationRequestId.current === requestId) {
        setIsGenerating(false);
      }
    }
  }

  useEffect(() => {
    isMounted.current = true;
    const timeouts = copiedTimeouts.current;
    const activeIds = activeCopyIds.current;
    const activeMarks = activeMarkIds.current;
    return () => {
      isMounted.current = false;
      timeouts.forEach((timeout) => clearTimeout(timeout));
      timeouts.clear();
      activeIds.clear();
      activeMarks.clear();
    };
  }, []);

  // ── Copy to clipboard ────────────────────────────────────
  async function handleCopy(text: string, id: string) {
    if (activeCopyIds.current.has(id)) return;

    activeCopyIds.current.add(id);
    setCopyingIds((current) => new Set(current).add(id));

    try {
      await navigator.clipboard.writeText(text);
      if (!isMounted.current) return;
      showToast('Message copied to clipboard!', 'success');
      setCopiedIds((current) => new Set(current).add(id));
      copiedTimeouts.current.set(
        id,
        setTimeout(() => {
          copiedTimeouts.current.delete(id);
          activeCopyIds.current.delete(id);
          setCopiedIds((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
        }, 2000)
      );
    } catch {
      if (isMounted.current) {
        showToast('Could not access the clipboard. Please copy the message manually.', 'error');
      }
      activeCopyIds.current.delete(id);
    } finally {
      if (isMounted.current) {
        setCopyingIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }
    }
  }

  // ── Send via 1-Click WhatsApp ─────────────────────────────
  function handleSendWhatsApp(lead: Lead, message: string) {
    const cleanPhone = (lead.phone || '').replace(/[^0-9]/g, '');
    const phoneWithCode = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    if (phoneWithCode) {
      window.open(`https://wa.me/${phoneWithCode}?text=${encodeURIComponent(message)}`, '_blank');
      showToast(`Opening WhatsApp for ${lead.name}...`, 'success');
    } else {
      showToast('No valid phone number on file for WhatsApp dispatch.', 'warning');
    }
  }

  // ── Send via 1-Click Email ────────────────────────────────
  function handleSendEmail(lead: Lead, message: string) {
    if (lead.email) {
      const subject = `Follow-up regarding ${lead.serviceInterested || 'your inquiry'}`;
      window.open(`mailto:${lead.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`, '_blank');
      showToast(`Opening email client for ${lead.name}...`, 'success');
    } else {
      showToast('No email address on file for this lead.', 'warning');
    }
  }

  // ── Mark as followed up ───────────────────────────────────
  async function handleMarkFollowedUp(leadId: string) {
    if (activeMarkIds.current.has(leadId)) return;
    if (!leads.some((lead) => lead.id === leadId)) return;

    activeMarkIds.current.add(leadId);
    setMarkingIds((prev) => new Set(prev).add(leadId));

    try {
      const nowIso = new Date().toISOString();
      const updated = await markLeadFollowedUp(leadId, nowIso, `act-${generateId()}`);

      if (!isMounted.current) return;
      leadRevision.current += 1;
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      setFollowedUp((prev) => new Set(prev).add(leadId));
      if (expandedLeadIdRef.current === leadId) {
        invalidateGeneration();
        expandedLeadIdRef.current = null;
        setExpandedLeadId(null);
      }
      showToast('Lead marked as followed up! ✅', 'success');
    } catch (err) {
      console.error('Failed to mark lead as followed up:', err);
      if (isMounted.current) {
        showToast(
          extractFollowUpErrorMessage(err, 'Failed to update follow-up status. Please try again.'),
          'error'
        );
      }
    } finally {
      activeMarkIds.current.delete(leadId);
      if (isMounted.current) {
        setMarkingIds((prev) => {
          const next = new Set(prev);
          next.delete(leadId);
          return next;
        });
      }
    }
  }

  // ── Toggle expanded lead ──────────────────────────────────
  function toggleLead(leadId: string) {
    invalidateGeneration();
    if (expandedLeadId === leadId) {
      expandedLeadIdRef.current = null;
      setExpandedLeadId(null);
    } else {
      expandedLeadIdRef.current = leadId;
      setExpandedLeadId(leadId);
    }
  }

  // ── Filter templates ──────────────────────────────────────
  const filteredTemplates = mockMessageTemplates.filter((t) => t.category === templateTab);

  return (
    <div className="space-y-8 animate-fade-in">
      {/* ── Header ────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center h-9 w-9 rounded-xl bg-indigo-100">
            <Sparkles className="h-5 w-5 text-indigo-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">AI Follow-Up Agent</h1>
        </div>
        <p className="text-slate-500 mt-1.5 ml-[46px]">
          Generate personalized follow-up messages for your leads in English &amp; Hinglish
        </p>
      </div>

      {/* ── Pending Follow-ups ────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
            <Clock className="h-5 w-5 text-amber-500" />
            Pending Follow-ups
            {!isLoading && !error && (
              <Badge className="bg-amber-100 text-amber-700 text-xs">{pendingLeads.length}</Badge>
            )}
          </h2>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleReloadLeads()}
              disabled={isLoading}
            >
              <RefreshCw className={clsx('h-4 w-4 mr-1.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
            <Link href="/dashboard/leads">
              <Button variant="outline" size="sm">
                <Plus className="h-4 w-4 mr-1.5" />
                Add Lead
              </Button>
            </Link>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Card key={idx} className="p-5 animate-pulse flex items-center gap-4">
                <div className="h-10 w-10 bg-slate-200 rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-slate-200 rounded w-1/4" />
                  <div className="h-3 bg-slate-200 rounded w-1/3" />
                </div>
                <div className="h-6 w-16 bg-slate-200 rounded" />
              </Card>
            ))}
          </div>
        ) : error ? (
          <Card className="p-8 border-rose-200 bg-rose-50/40 text-center">
            <AlertCircle className="h-10 w-10 text-rose-500 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-rose-900">Failed to Load Leads</h3>
            <p className="text-sm text-rose-700 mt-1 mb-4">{error}</p>
            <Button variant="primary" size="sm" onClick={() => void handleReloadLeads()}>
              <RefreshCw className="h-4 w-4 mr-1.5" />
              Retry
            </Button>
          </Card>
        ) : pendingLeads.length === 0 ? (
          <Card className="p-10">
            <EmptyState
              icon={<Users className="h-12 w-12 text-slate-300" />}
              title="No pending follow-ups"
              description={
                leads.length === 0
                  ? 'Your Leads CRM is empty. Add your first customer lead to generate AI follow-ups!'
                  : 'Great job! None of your leads currently require follow-up.'
              }
              action={
                <Link href="/dashboard/leads">
                  <Button variant="primary" size="sm">
                    {leads.length === 0 ? (
                      <>
                        <Plus className="h-4 w-4 mr-1.5" /> Add Lead
                      </>
                    ) : (
                      'View Lead CRM'
                    )}
                  </Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
          {pendingLeads.map((lead) => {
            const isExpanded = expandedLeadId === lead.id;
            const isDone = followedUp.has(lead.id);
            const scheduleBadge = getFollowUpScheduleBadge(lead);

            return (
              <Card
                key={lead.id}
                className={clsx(
                  'overflow-hidden transition-all duration-300',
                  isDone && 'opacity-60',
                  isExpanded && 'ring-2 ring-indigo-200'
                )}
              >
                {/* ── Lead Row ──────────────────────────── */}
                <button
                  onClick={() => toggleLead(lead.id)}
                  className={clsx(
                    'w-full flex items-center gap-4 p-4 text-left hover:bg-slate-50/60 transition-colors',
                    isDone && 'line-through decoration-slate-300'
                  )}
                  disabled={isDone}
                >
                  <Avatar name={lead.name} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900">{lead.name}</span>
                      <Badge className={clsx('text-xs capitalize', getLeadStatusColor(lead.status))}>
                        {lead.status}
                      </Badge>
                      {scheduleBadge && (
                        <Badge
                          className={clsx(
                            'text-xs',
                            scheduleBadge.tone === 'overdue'
                              ? 'bg-rose-100 text-rose-700'
                              : scheduleBadge.tone === 'due'
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-slate-100 text-slate-600'
                          )}
                        >
                          {scheduleBadge.label}
                        </Badge>
                      )}
                      {isDone && (
                        <Badge className="bg-emerald-100 text-emerald-700 text-xs">✓ Followed Up</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-0.5">
                      <span className="text-xs text-slate-500">{lead.phone}</span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs text-slate-500">{lead.serviceInterested || 'No service'}</span>
                    </div>
                  </div>
                  <div className="hidden sm:flex items-center gap-3">
                    <div className="text-right">
                      <span className={clsx('text-sm font-bold', getScoreColor(lead.score))}>{lead.score}</span>
                      <p className="text-[10px] text-slate-400 uppercase tracking-wider">Score</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-500">
                        {lead.lastContactedAt ? timeAgo(lead.lastContactedAt) : 'Never contacted'}
                      </span>
                    </div>
                  </div>
                  {!isDone && (
                    isExpanded
                      ? <ChevronUp className="h-5 w-5 text-slate-400 flex-shrink-0" />
                      : <ChevronDown className="h-5 w-5 text-slate-400 flex-shrink-0" />
                  )}
                </button>

                {/* ── Expanded Composer ──────────────────── */}
                {isExpanded && !isDone && (
                  <div className="border-t border-slate-100 bg-slate-50/50 p-5 space-y-5">
                    {/* Tone Selector */}
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                        Message Tone
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {TONE_OPTIONS.map((tone) => (
                          <button
                            key={tone.value}
                            onClick={() => {
                              invalidateGeneration();
                              setSelectedTone(tone.value);
                            }}
                            className={clsx(
                              'px-3 py-1.5 rounded-full text-sm font-medium border transition-all',
                              selectedTone === tone.value
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-600'
                            )}
                          >
                            {tone.emoji} {tone.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Channel Selector */}
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                        Channel
                      </p>
                      <div className="flex gap-2">
                        {CHANNELS.map((ch) => (
                          <button
                            key={ch.value}
                            onClick={() => {
                              invalidateGeneration();
                              setSelectedChannel(ch.value);
                            }}
                            className={clsx(
                              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-all',
                              selectedChannel === ch.value
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                            )}
                          >
                            {ch.icon} {ch.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Generate Button */}
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={isGenerating}
                      onClick={() => handleGenerate(lead)}
                    >
                      <Sparkles className="h-4 w-4 mr-1.5" /> Generate Follow-up Message
                    </Button>

                    {/* Generated Message Editor */}
                    {generatedMessage && (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-500">
                          Review and edit the AI draft before opening your messaging app.
                        </p>
                        <div
                          className={clsx(
                            'rounded-xl p-4 text-sm leading-relaxed',
                            selectedChannel === 'whatsapp'
                              ? 'bg-emerald-50 border border-emerald-200 text-slate-800 rounded-tl-none'
                              : selectedChannel === 'email'
                              ? 'bg-white border border-slate-200 text-slate-700 shadow-sm'
                              : 'bg-blue-50 border border-blue-200 text-slate-800'
                          )}
                        >
                          {selectedChannel === 'email' && (
                            <div className="mb-3 pb-3 border-b border-slate-100">
                              <p className="text-xs text-slate-400">
                                To: {lead.name} &lt;{lead.email || 'No email available'}&gt;
                              </p>
                              <p className="text-xs text-slate-400">
                                Subject: Follow-up regarding {lead.serviceInterested || 'your inquiry'}
                              </p>
                            </div>
                          )}
                          <textarea
                            aria-label="Edit generated follow-up message"
                            value={generatedMessage}
                            onChange={(event) => setGeneratedMessage(event.target.value)}
                            rows={5}
                            className="w-full resize-y bg-transparent text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-400"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {selectedChannel === 'whatsapp' && (
                            <Button
                              variant="primary"
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              disabled={!generatedMessage.trim()}
                              onClick={() => handleSendWhatsApp(lead, generatedMessage)}
                            >
                              <MessageSquare className="h-4 w-4 mr-1.5" /> Review in WhatsApp
                            </Button>
                          )}

                          {selectedChannel === 'email' && (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={!generatedMessage.trim()}
                              onClick={() => handleSendEmail(lead, generatedMessage)}
                            >
                              <Mail className="h-4 w-4 mr-1.5" /> Review in Email
                            </Button>
                          )}

                          <Button
                            variant="outline"
                            size="sm"
                            isLoading={copyingIds.has(lead.id)}
                            disabled={!generatedMessage.trim() || copiedIds.has(lead.id)}
                            onClick={() => handleCopy(generatedMessage, lead.id)}
                          >
                            {copiedIds.has(lead.id) ? (
                              <><CheckCircle className="h-4 w-4 mr-1.5 text-emerald-500" /> Copied!</>
                            ) : (
                              <><Copy className="h-4 w-4 mr-1.5" /> Copy to Clipboard</>
                            )}
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            isLoading={markingIds.has(lead.id)}
                            disabled={markingIds.has(lead.id)}
                            onClick={() => void handleMarkFollowedUp(lead.id)}
                          >
                            <CheckCircle className="h-4 w-4 mr-1.5" /> Mark as Followed Up
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>

      {/* ── Message Templates ────────────────────────── */}
      <div>
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Zap className="h-5 w-5 text-indigo-500" />
          Message Templates
        </h2>

        <Tabs tabs={TEMPLATE_TABS} activeTab={templateTab} onChange={setTemplateTab} />

        <div className="mt-4 space-y-3">
          {filteredTemplates.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="text-sm text-slate-400">No templates in this category yet.</p>
            </Card>
          ) : (
            filteredTemplates.map((tpl) => (
              <Card key={tpl.id} className="p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <h4 className="text-sm font-semibold text-slate-900">{tpl.name}</h4>
                      <Badge className="bg-slate-100 text-slate-600 text-xs capitalize">{tpl.channel}</Badge>
                      <Badge className="bg-indigo-50 text-indigo-600 text-xs capitalize">{tpl.tone}</Badge>
                    </div>
                    <p className="text-sm text-slate-500 line-clamp-2">{tpl.body}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-shrink-0"
                    onClick={() => {
                      navigator.clipboard.writeText(tpl.body);
                      showToast(`Template "${tpl.name}" copied to clipboard! 📋`, 'success');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy
                  </Button>
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
