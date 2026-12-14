import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  AIProviderError,
  generateFollowUpMessage,
  loadTextGenerationConfig,
  type FollowUpChannel,
  type FollowUpTone,
} from '@/lib/watsonx';

const tones: readonly string[] = ['professional', 'friendly', 'hinglish', 'short', 'persuasive'];
const channels: readonly string[] = ['whatsapp', 'sms', 'email'];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isTone(value: unknown): value is FollowUpTone {
  return typeof value === 'string' && tones.includes(value);
}

function isChannel(value: unknown): value is FollowUpChannel {
  return typeof value === 'string' && channels.includes(value);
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

  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > 2048) {
    return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
  }

  let payload: unknown;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 2048) {
      return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
    }
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !['leadId', 'tone', 'channel'].includes(key)) ||
    typeof body.leadId !== 'string' ||
    !uuidPattern.test(body.leadId) ||
    !isTone(body.tone) ||
    !isChannel(body.channel)
  ) {
    return NextResponse.json({ error: 'Invalid lead, tone, or channel.' }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select('name, service_interested')
    .eq('id', body.leadId)
    .eq('user_id', authData.user.id)
    .maybeSingle();

  if (leadError) {
    console.error('Failed to load lead for AI follow-up:', leadError.message);
    return NextResponse.json({ error: 'Unable to load this lead.' }, { status: 500 });
  }
  if (!lead) {
    return NextResponse.json({ error: 'Lead not found.' }, { status: 404 });
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('business_name, business_type')
    .eq('user_id', authData.user.id)
    .maybeSingle();

  if (profileError) {
    console.error('Failed to load business profile for AI follow-up:', profileError.message);
    return NextResponse.json({ error: 'Unable to load your business profile.' }, { status: 500 });
  }

  const textGenerationConfig = loadTextGenerationConfig();
  if (!textGenerationConfig) {
    return NextResponse.json(
      { error: 'AI message generation is not configured on the server.' },
      { status: 503 }
    );
  }

  try {
    const message = await generateFollowUpMessage(
      {
        leadName: lead.name,
        service: lead.service_interested || 'your services',
        businessName: profile?.business_name || undefined,
        businessType: profile?.business_type || undefined,
        tone: body.tone,
        channel: body.channel,
      },
      textGenerationConfig
    );
    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof AIProviderError) {
      console.error('AI follow-up failed:', error.message);
      return NextResponse.json(
        { error: 'AI could not generate a message right now. Please try again.' },
        { status: 502 }
      );
    }

    console.error('Unexpected AI follow-up error:', error);
    return NextResponse.json({ error: 'Unable to generate a message right now.' }, { status: 500 });
  }
}
