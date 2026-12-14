import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  chunkDocumentPages,
  DocumentIngestionError,
  extractPdfPages,
  type DocumentChunk,
  type DocumentPage,
} from '@/lib/document-ingestion';
import {
  generateEmbeddings,
  loadWatsonxEmbeddingConfig,
  WatsonxEmbeddingError,
} from '@/lib/watsonx-embeddings';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_NOTES_CHARACTERS = 120_000;
const BUCKET = 'bizpilot-knowledge';
const MAX_MULTIPART_BYTES = MAX_FILE_BYTES + 64 * 1024;

interface PreparedDocument {
  fileName: string;
  mimeType: 'application/pdf' | 'text/plain';
  bytes: Uint8Array;
  pages: DocumentPage[];
}

function safeFileName(value: string): string {
  const cleaned = value
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 255);
  return cleaned || 'Business notes.txt';
}

async function readUploadForm(request: Request): Promise<FormData> {
  const contentType = request.headers.get('content-type');
  if (!contentType?.toLowerCase().startsWith('multipart/form-data;')) {
    throw new DocumentIngestionError('Request must be multipart form data.');
  }

  if (!request.body) {
    throw new DocumentIngestionError('Upload request body is empty.');
  }

  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_MULTIPART_BYTES) {
        await reader.cancel();
        throw new DocumentIngestionError('Upload is too large.');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.byteLength;
  }

  try {
    return await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    throw new DocumentIngestionError('Request must contain valid multipart form data.');
  }
}

async function prepareDocument(form: FormData): Promise<PreparedDocument> {
  const file = form.get('file');
  const notes = form.get('notes');
  const requestedName = form.get('fileName');

  if (file instanceof File && notes === null) {
    if (file.size < 1 || file.size > MAX_FILE_BYTES) {
      throw new DocumentIngestionError('PDF uploads must be between 1 byte and 4 MB.');
    }
    if (!file.name.toLowerCase().endsWith('.pdf') || (file.type && file.type !== 'application/pdf')) {
      throw new DocumentIngestionError('Only PDF documents are supported for file uploads.');
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const pages = await extractPdfPages(bytes);
    return {
      fileName: safeFileName(file.name),
      mimeType: 'application/pdf',
      bytes,
      pages,
    };
  }

  if (file !== null) {
    throw new DocumentIngestionError('Upload one PDF file or provide notes, not both.');
  }

  if (typeof notes === 'string') {
    const normalized = notes.trim();
    if (!normalized || normalized.length > MAX_NOTES_CHARACTERS) {
      throw new DocumentIngestionError('Notes must contain between 1 and 120,000 characters.');
    }
    const bytes = new TextEncoder().encode(normalized);
    if (bytes.byteLength > MAX_FILE_BYTES) {
      throw new DocumentIngestionError('Notes must be no larger than 4 MB when encoded.');
    }
    const title =
      typeof requestedName === 'string'
        ? safeFileName(requestedName).slice(0, 250)
        : 'Business notes';
    const fileName = title.toLowerCase().endsWith('.txt') ? title : `${title}.txt`;
    return {
      fileName,
      mimeType: 'text/plain',
      bytes,
      pages: [{ pageNumber: null, text: normalized }],
    };
  }

  throw new DocumentIngestionError('Provide a PDF file or a notes field.');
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
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    return NextResponse.json({ error: 'Upload is too large.' }, { status: 413 });
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const embeddingConfig = loadWatsonxEmbeddingConfig();
  if (!embeddingConfig) {
    return NextResponse.json(
      { error: 'Document embeddings are not configured on the server.' },
      { status: 503 }
    );
  }

  let form: FormData;
  try {
    form = await readUploadForm(request);
  } catch (error) {
    if (error instanceof DocumentIngestionError && error.message === 'Upload is too large.') {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    return NextResponse.json(
      { error: error instanceof DocumentIngestionError ? error.message : 'Invalid upload request.' },
      { status: 400 }
    );
  }
  if ([...form.keys()].some((key) => !['file', 'notes', 'fileName'].includes(key))) {
    return NextResponse.json({ error: 'Unexpected upload field.' }, { status: 400 });
  }
  if ([...new Set(form.keys())].some((key) => form.getAll(key).length !== 1)) {
    return NextResponse.json({ error: 'Each upload field must be provided only once.' }, { status: 400 });
  }

  let prepared: PreparedDocument;
  let chunks: DocumentChunk[];
  try {
    prepared = await prepareDocument(form);
    chunks = chunkDocumentPages(prepared.pages);
  } catch (error) {
    if (error instanceof DocumentIngestionError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Failed to parse uploaded business document:', error);
    return NextResponse.json({ error: 'Unable to read this document.' }, { status: 400 });
  }

  try {
    const embeddings = await generateEmbeddings(
      chunks.map((chunk) => chunk.content),
      embeddingConfig
    );
    if (embeddings.length !== chunks.length) {
      throw new WatsonxEmbeddingError('Embedding count did not match the document chunks.');
    }

    const documentId = randomUUID();
    const extension = prepared.mimeType === 'application/pdf' ? 'pdf' : 'txt';
    const storagePath = `${authData.user.id}/${documentId}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, new Blob([prepared.bytes.slice().buffer], { type: prepared.mimeType }), {
        contentType: prepared.mimeType,
        upsert: false,
      });

    if (uploadError) {
      console.error('Failed to store Ask BizPilot source document:', uploadError.message);
      return NextResponse.json({ error: 'Unable to store this document.' }, { status: 500 });
    }

    const { error: documentError } = await supabase.from('knowledge_documents').insert({
      id: documentId,
      user_id: authData.user.id,
      file_name: prepared.fileName,
      storage_path: storagePath,
      mime_type: prepared.mimeType,
      size_bytes: prepared.bytes.byteLength,
      status: 'ready',
    });

    if (documentError) {
      console.error('Failed to create Ask BizPilot document record:', documentError.message);
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([storagePath]);
      if (cleanupError) {
        console.error('Failed to clean up uploaded Ask BizPilot source:', cleanupError.message);
      }
      return NextResponse.json({ error: 'Unable to register this document.' }, { status: 500 });
    }

    const chunkRows = chunks.map((chunk, index) => ({
      document_id: documentId,
      user_id: authData.user.id,
      chunk_index: chunk.chunkIndex,
      content: chunk.content,
      embedding: `[${embeddings[index].join(',')}]`,
      metadata: { page_number: chunk.pageNumber },
    }));

    const { error: chunksError } = await supabase.from('knowledge_chunks').insert(chunkRows);
    if (chunksError) {
      console.error('Failed to store Ask BizPilot embeddings:', chunksError.message);
      const { error: documentCleanupError } = await supabase
        .from('knowledge_documents')
        .delete()
        .eq('id', documentId)
        .eq('user_id', authData.user.id);
      if (documentCleanupError) {
        console.error('Failed to clean up Ask BizPilot document record:', documentCleanupError.message);
      }
      const { error: storageCleanupError } = await supabase.storage.from(BUCKET).remove([storagePath]);
      if (storageCleanupError) {
        console.error('Failed to clean up Ask BizPilot source document:', storageCleanupError.message);
      }
      return NextResponse.json({ error: 'Unable to index this document.' }, { status: 500 });
    }

    return NextResponse.json(
      { documentId, fileName: prepared.fileName, chunkCount: chunks.length },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof WatsonxEmbeddingError) {
      console.error('Ask BizPilot embedding generation failed:', error.message);
      return NextResponse.json(
        { error: 'Could not create document embeddings. Please check the configured model.' },
        { status: 502 }
      );
    }
    console.error('Unexpected Ask BizPilot ingestion failure:', error);
    return NextResponse.json({ error: 'Unable to process this document.' }, { status: 500 });
  }
}
