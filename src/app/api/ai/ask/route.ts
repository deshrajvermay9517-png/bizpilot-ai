import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildGroundedChatPrompt,
  buildSupportingMetrics,
  parseGroundedAnswer,
  retrieveKnowledgeChunks,
  type InvoiceMetricRow,
  type LeadMetricRow,
} from '@/lib/ask-bizpilot';
import {
  AIProviderError,
  generateGroundedAnswer,
  loadTextGenerationConfig,
} from '@/lib/watsonx';
import {
  generateEmbeddings,
  loadEmbeddingConfig,
  EmbeddingProviderError,
} from '@/lib/watsonx-embeddings';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_BODY_CHARACTERS = 12_000;
const MAX_QUESTION_CHARACTERS = 4_000;
const PAGE_SIZE = 500;
const MAX_BUSINESS_RECORDS = 20_000;
const PROMPT_RECORD_LIMIT = 50;
type AskSupabaseClient = SupabaseClient<any, 'public'>;

interface BusinessData {
  leads: Record<string, unknown>[];
  invoices: Record<string, unknown>[];
}

async function fetchAllUserRows(
  supabase: AskSupabaseClient,
  table: 'leads' | 'invoices',
  columns: string,
  userId: string
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];

  for (let offset = 0; offset <= MAX_BUSINESS_RECORDS; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw new Error(error.message);
    const page = (data || []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
    if (offset === MAX_BUSINESS_RECORDS) {
      throw new Error(`The user's ${table} dataset exceeds the supported size.`);
    }
  }

  return rows;
}

async function loadBusinessData(
  supabase: AskSupabaseClient,
  userId: string
): Promise<BusinessData> {
  const [leads, invoices] = await Promise.all([
    fetchAllUserRows(
      supabase,
      'leads',
      'name,status,service_interested,score,next_follow_up_at,created_at',
      userId
    ),
    fetchAllUserRows(
      supabase,
      'invoices',
      'invoice_number,lead_name,service,amount,status,due_date,paid_at,created_at',
      userId
    ),
  ]);
  return { leads, invoices };
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function promptText(value: unknown, maxLength = 160): string | null {
  if (typeof value !== 'string') return null;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

function summarizeBusinessRecords(data: BusinessData) {
  return {
    leads: data.leads.slice(0, PROMPT_RECORD_LIMIT).map((lead) => ({
      name: promptText(lead.name, 120),
      status: promptText(lead.status, 40),
      serviceInterested: promptText(lead.service_interested, 120),
      score: typeof lead.score === 'number' ? lead.score : null,
      nextFollowUpAt: promptText(lead.next_follow_up_at, 40),
      createdAt: promptText(lead.created_at, 40),
    })),
    invoices: data.invoices.slice(0, PROMPT_RECORD_LIMIT).map((invoice) => ({
      invoiceNumber: promptText(invoice.invoice_number, 80),
      leadName: promptText(invoice.lead_name, 120),
      service: promptText(invoice.service, 120),
      amount: typeof invoice.amount === 'number' || typeof invoice.amount === 'string'
        ? invoice.amount
        : null,
      status: promptText(invoice.status, 40),
      dueDate: promptText(invoice.due_date, 40),
      paidAt: promptText(invoice.paid_at, 40),
      createdAt: promptText(invoice.created_at, 40),
    })),
  };
}

async function readQuestion(request: Request): Promise<string | null> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_CHARACTERS) return null;

  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let rawBody = '';
  let bytesRead = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        rawBody += decoder.decode();
        break;
      }
      bytesRead += value.byteLength;
      if (bytesRead > MAX_BODY_CHARACTERS) {
        await reader.cancel();
        return null;
      }
      rawBody += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return null;
  }

  if (
    !isJsonObject(payload) ||
    Object.keys(payload).some((key) => key !== 'question') ||
    typeof payload.question !== 'string'
  ) {
    return null;
  }

  const question = payload.question.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!question || question.length > MAX_QUESTION_CHARACTERS) return null;
  return question;
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: 'The service is not configured.' }, { status: 503 });
  }

  const question = await readQuestion(request);
  if (!question) {
    return NextResponse.json(
      { error: 'Provide a valid question of up to 4,000 characters.' },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const embeddingConfig = loadEmbeddingConfig();
  const textGenerationConfig = loadTextGenerationConfig();
  if (!embeddingConfig || !textGenerationConfig) {
    return NextResponse.json(
      { error: 'Ask BizPilot AI is not configured on the server.' },
      { status: 503 }
    );
  }

  let embeddings: number[][];
  try {
    embeddings = await generateEmbeddings([question], embeddingConfig, fetch, 'RETRIEVAL_QUERY');
  } catch (error) {
    if (error instanceof EmbeddingProviderError) {
      console.error('Ask BizPilot query embedding failed:', error.message);
      return NextResponse.json({ error: 'Could not prepare your question for search.' }, { status: 502 });
    }
    console.error('Unexpected Ask BizPilot embedding error:', error);
    return NextResponse.json({ error: 'Unable to search your business knowledge.' }, { status: 500 });
  }

  try {
    const [chunks, businessData] = await Promise.all([
      retrieveKnowledgeChunks(supabase, embeddings[0]),
      loadBusinessData(supabase, authData.user.id),
    ]);
    const metrics = buildSupportingMetrics(
      businessData.leads as unknown as LeadMetricRow[],
      businessData.invoices as unknown as InvoiceMetricRow[]
    );
    const prompt = buildGroundedChatPrompt(
      question,
      chunks,
      metrics,
      summarizeBusinessRecords(businessData)
    );
    const generatedText = await generateGroundedAnswer(prompt, textGenerationConfig);
    const groundedAnswer = parseGroundedAnswer(generatedText, chunks);

    return NextResponse.json({
      answer: groundedAnswer.answer,
      citations: groundedAnswer.citations,
      supportingMetrics: metrics,
    });
  } catch (error) {
    if (error instanceof AIProviderError) {
      console.error('Ask BizPilot generation failed:', error.message);
      return NextResponse.json(
        { error: 'AI could not answer right now. Please try again.' },
        { status: 502 }
      );
    }
    if (error instanceof Error && error.message === 'IBM watsonx.ai returned an invalid grounded answer.') {
      console.error('Ask BizPilot returned an invalid grounded response.');
      return NextResponse.json({ error: 'AI returned an invalid answer. Please try again.' }, { status: 502 });
    }
    console.error('Ask BizPilot retrieval or business data request failed:', error);
    return NextResponse.json({ error: 'Unable to load your business context.' }, { status: 500 });
  }
}
