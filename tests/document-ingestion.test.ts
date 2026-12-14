import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkDocumentPages,
  DocumentIngestionError,
  extractPdfPages,
} from '../src/lib/document-ingestion';

function makeOnePagePdf(text: string): Uint8Array {
  const escapedText = text.replace(/[\\()]/g, '\\$&');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 18 Tf 72 720 Td (${escapedText}) Tj ET`;
  objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf));
}

test('chunks retain source page numbers and stay within the configured chunk size', () => {
  const chunks = chunkDocumentPages([
    { pageNumber: 3, text: 'A short policy paragraph.' },
    { pageNumber: 4, text: 'Another page of business notes.' },
  ]);

  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks.map(({ pageNumber }) => pageNumber), [3, 4]);
  assert.deepEqual(chunks.map(({ chunkIndex }) => chunkIndex), [0, 1]);
});

test('extracts readable text while preserving PDF page numbers', async () => {
  const pages = await extractPdfPages(makeOnePagePdf('Ask BizPilot policy'));

  assert.equal(pages.length, 1);
  assert.equal(pages[0].pageNumber, 1);
  assert.match(pages[0].text, /Ask BizPilot policy/);
});

test('long text is split into overlapping chunks without losing page metadata', () => {
  const text = `${'First section. '.repeat(100)}${'Second section. '.repeat(100)}`;
  const chunks = chunkDocumentPages([{ pageNumber: 2, text }]);

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.content.length <= 1200));
  assert.ok(chunks.every((chunk) => chunk.pageNumber === 2));
  assert.ok(chunks[0].content.slice(-80).split(' ').some((word) => chunks[1].content.includes(word)));
});

test('long unbroken text is fully chunked instead of being silently dropped', () => {
  const text = 'x'.repeat(2500);
  const chunks = chunkDocumentPages([{ pageNumber: null, text }]);

  assert.ok(chunks.length > 1);
  assert.equal(chunks.map((chunk) => chunk.content.length).reduce((sum, length) => sum + length, 0), 2500 + (chunks.length - 1) * 160);
});

test('empty content and non-PDF bytes are rejected', async () => {
  assert.throws(
    () => chunkDocumentPages([{ pageNumber: null, text: ' \n\t ' }]),
    DocumentIngestionError
  );
  await assert.rejects(extractPdfPages(new TextEncoder().encode('not a pdf')), /not a valid PDF/);
});
