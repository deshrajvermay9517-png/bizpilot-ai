'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Brain,
  FileText,
  FileUp,
  IndianRupee,
  LoaderCircle,
  MessageSquareText,
  Sparkles,
  UserRound,
  Users,
} from 'lucide-react';
import clsx from 'clsx';
import Badge from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import type { KnowledgeCitation, SupportingMetrics } from '@/lib/ask-bizpilot';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';

type SourceMode = 'pdf' | 'notes';
type MessageRole = 'user' | 'assistant';

interface KnowledgeDocument {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  status: 'pending' | 'processing' | 'ready' | 'failed' | string;
  created_at: string;
}

interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  citations?: KnowledgeCitation[];
  supportingMetrics?: SupportingMetrics;
  isError?: boolean;
}

const suggestedQuestions = [
  'How much revenue have I collected?',
  'Which leads are marked hot?',
  'What do my uploaded documents say?',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function responseError(payload: unknown, fallback: string): string {
  return isRecord(payload) && typeof payload.error === 'string' ? payload.error : fallback;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDocumentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

async function readKnowledgeDocuments(userId: string): Promise<KnowledgeDocument[]> {
  const { data, error } = await supabase
    .from('knowledge_documents')
    .select('id,file_name,mime_type,size_bytes,status,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as unknown as KnowledgeDocument[];
}

async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  return data.session.access_token;
}

function statusStyles(status: string): string {
  switch (status) {
    case 'ready':
      return 'bg-emerald-50 text-emerald-700';
    case 'processing':
      return 'bg-amber-50 text-amber-700';
    case 'failed':
      return 'bg-rose-50 text-rose-700';
    default:
      return 'bg-slate-100 text-slate-600';
  }
}

function MetricsBadges({ metrics }: { metrics: SupportingMetrics }) {
  const badges = [
    { label: `${metrics.leadCount} leads`, icon: Users },
    { label: `${metrics.invoiceCount} invoices`, icon: FileText },
    { label: `Collected ${formatCurrency(metrics.revenueCollected)}`, icon: IndianRupee },
    { label: `Unpaid ${formatCurrency(metrics.outstandingRevenue)}`, icon: IndianRupee },
    { label: `Overdue ${formatCurrency(metrics.overdueRevenue)}`, icon: AlertCircle },
  ];

  return (
    <div className="mt-4 flex flex-wrap gap-2" aria-label="Supporting business metrics">
      {badges.map(({ label, icon: Icon }) => (
        <span
          key={label}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600"
        >
          <Icon className="h-3.5 w-3.5 text-indigo-500" />
          {label}
        </span>
      ))}
    </div>
  );
}

export default function AskBizPilotPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(true);
  const [documentsError, setDocumentsError] = useState('');
  const [sourceMode, setSourceMode] = useState<SourceMode>('pdf');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [notesFileName, setNotesFileName] = useState('Business notes');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [chatError, setChatError] = useState('');

  const loadDocuments = useCallback(async () => {
    if (!user?.id) {
      setDocuments([]);
      setIsLoadingDocuments(false);
      return;
    }

    setIsLoadingDocuments(true);
    setDocumentsError('');
    try {
      setDocuments(await readKnowledgeDocuments(user.id));
    } catch (error) {
      console.error('Failed to load Ask BizPilot documents:', error);
      setDocumentsError('Unable to load your knowledge base. Please try again.');
    } finally {
      setIsLoadingDocuments(false);
    }
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setDocuments([]);
      setIsLoadingDocuments(false);
      return () => {
        active = false;
      };
    }

    setIsLoadingDocuments(true);
    setDocumentsError('');
    readKnowledgeDocuments(user.id)
      .then((rows) => {
        if (active) setDocuments(rows);
      })
      .catch((error: unknown) => {
        console.error('Failed to load Ask BizPilot documents:', error);
        if (active) setDocumentsError('Unable to load your knowledge base. Please try again.');
      })
      .finally(() => {
        if (active) setIsLoadingDocuments(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError('');

    if (sourceMode === 'pdf' && !selectedFile) {
      setUploadError('Choose a PDF file to upload.');
      return;
    }
    if (sourceMode === 'notes' && !notes.trim()) {
      setUploadError('Add some notes before uploading.');
      return;
    }

    setIsUploading(true);
    try {
      const token = await getAccessToken();
      const formData = new FormData();
      if (sourceMode === 'pdf' && selectedFile) {
        formData.set('file', selectedFile);
      } else {
        formData.set('notes', notes.trim());
        formData.set('fileName', notesFileName.trim() || 'Business notes');
      }

      const response = await fetch('/api/ai/documents', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(responseError(payload, 'Unable to add this source. Please try again.'));
      }

      setSelectedFile(null);
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadDocuments();
      showToast('Added to your knowledge base.', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to add this source.';
      setUploadError(message);
      showToast(message, 'error');
    } finally {
      setIsUploading(false);
    }
  }

  async function askQuestion(rawQuestion: string) {
    const nextQuestion = rawQuestion.trim();
    if (!nextQuestion || isAsking) return;

    setQuestion('');
    setChatError('');
    setMessages((current) => [
      ...current,
      { id: `user-${Date.now()}`, role: 'user', content: nextQuestion },
    ]);
    setIsAsking(true);

    try {
      const token = await getAccessToken();
      const response = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: nextQuestion }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(responseError(payload, 'Ask BizPilot could not answer. Please try again.'));
      }
      if (!isRecord(payload) || typeof payload.answer !== 'string' || !payload.answer.trim()) {
        throw new Error('Ask BizPilot returned an invalid response. Please try again.');
      }

      const citations = Array.isArray(payload.citations)
        ? (payload.citations as KnowledgeCitation[])
        : [];
      const supportingMetrics = isRecord(payload.supportingMetrics)
        ? (payload.supportingMetrics as unknown as SupportingMetrics)
        : undefined;
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: payload.answer as string,
          citations,
          supportingMetrics,
        },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Ask BizPilot could not answer.';
      setChatError(message);
      setMessages((current) => [
        ...current,
        { id: `error-${Date.now()}`, role: 'assistant', content: message, isError: true },
      ]);
    } finally {
      setIsAsking(false);
    }
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void askQuestion(question);
  }

  function handleQuestionKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void askQuestion(question);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-6">
      <header className="flex flex-col gap-4 rounded-2xl bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 px-6 py-7 text-white shadow-lg shadow-indigo-200 sm:px-8 sm:py-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-indigo-100">
          <Sparkles className="h-4 w-4" />
          BizPilot AI 2.0
        </div>
        <div>
          <h2 className="text-2xl font-bold sm:text-3xl">Ask your business.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-indigo-100 sm:text-base">
            Get grounded answers from your leads, invoices, and the knowledge you upload. Every answer shows its sources and supporting metrics.
          </p>
        </div>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[0.82fr_1.18fr]">
        <aside className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-5 sm:px-6">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <FileUp className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="font-semibold text-slate-900">Knowledge base</h3>
                  <p className="mt-1 text-sm text-slate-500">Add documents and notes the assistant can cite.</p>
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-6">
              <div className="mb-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Choose a knowledge source type">
                {(['pdf', 'notes'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === mode}
                    onClick={() => {
                      setSourceMode(mode);
                      setUploadError('');
                    }}
                    className={clsx(
                      'rounded-lg px-3 py-2 text-sm font-medium capitalize transition-colors',
                      sourceMode === mode
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    {mode === 'pdf' ? 'PDF document' : 'Text notes'}
                  </button>
                ))}
              </div>

              <form onSubmit={handleUpload} className="space-y-4">
                {sourceMode === 'pdf' ? (
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      aria-label="Choose PDF document"
                      onChange={(event) => {
                        const file = event.target.files?.[0] || null;
                        setSelectedFile(file);
                        setUploadError('');
                      }}
                      className="block w-full cursor-pointer rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-600 file:mr-4 file:cursor-pointer file:border-0 file:bg-indigo-50 file:px-4 file:py-3 file:text-sm file:font-semibold file:text-indigo-700 hover:border-indigo-300"
                    />
                    <p className="mt-2 text-xs text-slate-500">PDF only · up to 4 MB</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-semibold text-slate-600">Source name</span>
                      <input
                        value={notesFileName}
                        onChange={(event) => setNotesFileName(event.target.value)}
                        maxLength={250}
                        placeholder="Business notes"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-semibold text-slate-600">Notes</span>
                      <textarea
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        rows={6}
                        maxLength={120000}
                        placeholder="Add policies, service details, pricing notes, or anything your assistant should know…"
                        className="w-full resize-y rounded-xl border border-slate-200 px-3.5 py-3 text-sm leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                      />
                      <span className="mt-1 block text-right text-[11px] text-slate-400">{notes.length.toLocaleString('en-IN')} / 120,000</span>
                    </label>
                  </div>
                )}

                {uploadError && (
                  <p role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    {uploadError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={isUploading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isUploading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                  {isUploading ? 'Adding to knowledge base…' : sourceMode === 'pdf' ? 'Upload PDF' : 'Save notes'}
                </button>
              </form>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <h3 className="font-semibold text-slate-900">Your sources</h3>
                <p className="mt-0.5 text-xs text-slate-500">Private to your business</p>
              </div>
              <Badge className="bg-slate-100 text-slate-600">{documents.length}</Badge>
            </div>
            <div className="divide-y divide-slate-100">
              {isLoadingDocuments ? (
                <div className="flex items-center justify-center gap-2 px-6 py-8 text-sm text-slate-500">
                  <LoaderCircle className="h-4 w-4 animate-spin text-indigo-500" /> Loading sources…
                </div>
              ) : documentsError ? (
                <div className="px-5 py-5 text-sm text-rose-700">
                  <p>{documentsError}</p>
                  <button type="button" onClick={() => void loadDocuments()} className="mt-2 font-semibold text-indigo-600 hover:text-indigo-700">Try again</button>
                </div>
              ) : documents.length === 0 ? (
                <div className="px-6 py-8 text-center">
                  <FileText className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-700">Your knowledge base is empty</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Upload a PDF or add notes to give answers more context.</p>
                </div>
              ) : (
                documents.map((document) => (
                  <div key={document.id} className="flex items-start gap-3 px-5 py-4 sm:px-6">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="max-w-full truncate text-sm font-medium text-slate-800">{document.file_name}</p>
                        <span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize', statusStyles(document.status))}>
                          {document.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {document.mime_type === 'application/pdf' ? 'PDF' : 'Notes'} · {formatFileSize(document.size_bytes)} · {formatDocumentDate(document.created_at)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>

        <section className="flex min-h-[680px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Brain className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-semibold text-slate-900">Ask BizPilot</h3>
              <p className="mt-0.5 text-xs text-slate-500">Grounded in your documents and live business data</p>
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto bg-slate-50/60 px-4 py-5 sm:px-6" aria-live="polite">
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                  <MessageSquareText className="h-7 w-7" />
                </div>
                <h4 className="mt-4 text-lg font-semibold text-slate-900">What would you like to know?</h4>
                <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  Ask about your leads and invoices, or find an answer in the documents you have added.
                </p>
                <div className="mt-6 flex max-w-xl flex-wrap justify-center gap-2">
                  {suggestedQuestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      disabled={isAsking}
                      onClick={() => void askQuestion(suggestion)}
                      className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message) => (
                <article
                  key={message.id}
                  className={clsx('flex gap-3', message.role === 'user' && 'flex-row-reverse')}
                >
                  <span className={clsx(
                    'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    message.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-violet-100 text-violet-700'
                  )}>
                    {message.role === 'user' ? <UserRound className="h-4 w-4" /> : <Brain className="h-4 w-4" />}
                  </span>
                  <div className={clsx(
                    'max-w-[88%] min-w-0 rounded-2xl px-4 py-3.5 shadow-sm sm:max-w-[82%]',
                    message.role === 'user'
                      ? 'rounded-tr-md bg-indigo-600 text-white'
                      : message.isError
                        ? 'rounded-tl-md border border-rose-100 bg-rose-50 text-rose-800'
                        : 'rounded-tl-md border border-slate-200 bg-white text-slate-800'
                  )}>
                    <p className="whitespace-pre-wrap text-sm leading-6">{message.content}</p>

                    {message.role === 'assistant' && !message.isError && (
                      <>
                        <div className="mt-4 border-t border-slate-100 pt-3">
                          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <FileText className="h-3.5 w-3.5" /> Source citations
                          </p>
                          {message.citations?.length ? (
                            <div className="space-y-2">
                              {message.citations.map((citation, index) => (
                                <div key={`${citation.documentId}-${index}`} className="rounded-xl bg-slate-50 px-3 py-2.5">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-700">
                                    <span className="truncate">{citation.fileName}</span>
                                    <span className="font-medium text-slate-400">
                                      {citation.pageNumber === null ? 'Page not specified' : `Page ${citation.pageNumber}`}
                                    </span>
                                  </div>
                                  <p className="mt-1.5 text-xs leading-5 text-slate-600">“{citation.snippet}”</p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">No document citation was needed for this answer.</p>
                          )}
                        </div>
                        {message.supportingMetrics && <MetricsBadges metrics={message.supportingMetrics} />}
                      </>
                    )}
                  </div>
                </article>
              ))
            )}

            {isAsking && (
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-violet-700">
                  <Brain className="h-4 w-4" />
                </span>
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-sm">
                  <LoaderCircle className="h-4 w-4 animate-spin text-indigo-500" /> Looking through your business context…
                </div>
              </div>
            )}
            {chatError && <p className="sr-only" role="status">{chatError}</p>}
          </div>

          <form onSubmit={handleAskSubmit} className="border-t border-slate-100 bg-white p-4 sm:p-5">
            <div className="flex items-end gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm transition focus-within:border-indigo-300 focus-within:ring-2 focus-within:ring-indigo-100">
              <textarea
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  setChatError('');
                }}
                onKeyDown={handleQuestionKeyDown}
                rows={2}
                maxLength={4000}
                placeholder="Ask about revenue, leads, invoices, or a document…"
                aria-label="Ask BizPilot a question"
                className="max-h-40 min-h-12 flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={isAsking || !question.trim()}
                aria-label="Send question"
                className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                {isAsking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-slate-400">
              <span>Enter to send · Shift + Enter for a new line</span>
              <span>{question.length}/4,000</span>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
