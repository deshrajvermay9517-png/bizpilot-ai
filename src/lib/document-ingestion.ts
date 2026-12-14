export interface DocumentPage {
  pageNumber: number | null;
  text: string;
}

export interface DocumentChunk {
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
}

const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 160;
const MAX_PAGES = 100;
const MAX_EXTRACTED_CHARACTERS = 120_000;
const MAX_CHUNKS = 100;

export class DocumentIngestionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentIngestionError';
  }
}

export async function extractPdfPages(data: Uint8Array): Promise<DocumentPage[]> {
  if (data.byteLength < 5 || new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-') {
    throw new DocumentIngestionError('The uploaded file is not a valid PDF.');
  }

  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    if (!Array.isArray(result.pages) || result.pages.length === 0) {
      throw new DocumentIngestionError('The PDF does not contain readable pages.');
    }
    if (result.pages.length > MAX_PAGES) {
      throw new DocumentIngestionError('The PDF has too many pages to process.');
    }

    let totalCharacters = 0;
    const pages = result.pages.map((page) => {
      if (!Number.isInteger(page.num) || page.num < 1 || typeof page.text !== 'string') {
        throw new DocumentIngestionError('The PDF contains an unreadable page.');
      }
      totalCharacters += page.text.length;
      if (totalCharacters > MAX_EXTRACTED_CHARACTERS) {
        throw new DocumentIngestionError('The extracted PDF text is too large to process.');
      }
      return { pageNumber: page.num, text: page.text };
    });

    return pages;
  } finally {
    await parser.destroy();
  }
}

export function chunkDocumentPages(pages: DocumentPage[]): DocumentChunk[] {
  if (pages.length === 0) {
    throw new DocumentIngestionError('The document has no readable text.');
  }

  const chunks: DocumentChunk[] = [];
  let totalCharacters = 0;

  for (const page of pages) {
    const normalized = page.text
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    totalCharacters += normalized.length;
    if (totalCharacters > MAX_EXTRACTED_CHARACTERS) {
      throw new DocumentIngestionError('The document text is too large to process.');
    }

    let start = 0;
    while (start < normalized.length) {
      let end = Math.min(start + CHUNK_SIZE, normalized.length);
      if (end < normalized.length) {
        const boundary = normalized.lastIndexOf(' ', end);
        if (boundary > start + CHUNK_SIZE * 0.6) end = boundary;
      }

      const content = normalized.slice(start, end).trim();
      if (content) {
        chunks.push({
          chunkIndex: chunks.length,
          pageNumber: page.pageNumber,
          content,
        });
        if (chunks.length > MAX_CHUNKS) {
          throw new DocumentIngestionError('The document creates too many text chunks.');
        }
      }

      if (end >= normalized.length) break;
      start = Math.max(start + 1, end - CHUNK_OVERLAP);
    }
  }

  if (chunks.length === 0) {
    throw new DocumentIngestionError('The document does not contain readable text.');
  }

  return chunks;
}
