import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateEmbeddings,
  loadEmbeddingConfig,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
  loadWatsonxEmbeddingConfig,
  WatsonxEmbeddingError,
  type WatsonxEmbeddingConfig,
} from '../src/lib/watsonx-embeddings';

const config: WatsonxEmbeddingConfig = {
  apiKey: 'test-api-key',
  projectId: 'test-project',
  url: 'https://us-south.ml.cloud.ibm.com',
  modelId: 'test-embedding-model',
};

test('embedding configuration requires a secure IBM endpoint and model', () => {
  assert.equal(loadWatsonxEmbeddingConfig({}), null);
  assert.equal(
    loadWatsonxEmbeddingConfig({
      WATSONX_API_KEY: 'key',
      WATSONX_PROJECT_ID: 'project',
      WATSONX_URL: 'http://example.test',
      WATSONX_EMBEDDING_MODEL_ID: 'model',
    }),
    null
  );
  assert.equal(
    loadWatsonxEmbeddingConfig({
      WATSONX_API_KEY: 'key',
      WATSONX_PROJECT_ID: 'project',
      WATSONX_URL: config.url,
      WATSONX_EMBEDDING_MODEL_ID: config.modelId,
    })?.modelId,
    config.modelId
  );
});

test('Gemini embedding configuration wins when a Gemini key is set', () => {
  assert.deepEqual(
    loadEmbeddingConfig({ GEMINI_API_KEY: ' gemini-key ' }),
    { provider: 'gemini', apiKey: 'gemini-key', modelId: 'gemini-embedding-001' }
  );
  assert.deepEqual(
    loadEmbeddingConfig({ GEMINI_API_KEY: 'gemini-key', GEMINI_EMBEDDING_MODEL_ID: 'models/gemini-embedding-2' }),
    { provider: 'gemini', apiKey: 'gemini-key', modelId: 'gemini-embedding-2' }
  );
  assert.equal(loadEmbeddingConfig({ GEMINI_API_KEY: 'key', GEMINI_EMBEDDING_MODEL_ID: '../bad' }), null);
});

test('Gemini batch embeddings request 384 dimensions and normalize retrieval vectors', async () => {
  let requestUrl = '';
  let requestBody: Record<string, unknown> | undefined;
  let requestHeaders: Headers | undefined;
  const fetcher: typeof fetch = async (url, init) => {
    requestUrl = String(url);
    requestBody = JSON.parse(String(init?.body));
    requestHeaders = new Headers(init?.headers);
    assert.ok(requestBody);
    const requests = requestBody.requests as Record<string, unknown>[];
    return Response.json({
      embeddings: requests.map((_, index) => ({
        values: Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, () => index + 1),
      })),
    });
  };

  const embeddings = await generateEmbeddings(
    ['first document chunk', 'second document chunk'],
    { provider: 'gemini', apiKey: 'secret-key', modelId: 'gemini-embedding-001' },
    fetcher
  );

  assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents');
  assert.equal(requestHeaders?.get('x-goog-api-key'), 'secret-key');
  assert.equal(requestBody?.requests && (requestBody.requests as Record<string, unknown>[]).length, 2);
  const firstRequest = (requestBody?.requests as Record<string, unknown>[])[0];
  assert.equal(firstRequest.model, 'models/gemini-embedding-001');
  assert.equal(firstRequest.outputDimensionality, KNOWLEDGE_EMBEDDING_DIMENSIONS);
  assert.equal(firstRequest.taskType, 'RETRIEVAL_DOCUMENT');
  assert.equal(embeddings.length, 2);
  assert.equal(embeddings[0].length, KNOWLEDGE_EMBEDDING_DIMENSIONS);
  assert.ok(Math.abs(Math.hypot(...embeddings[0]) - 1) < 1e-10);
});

test('Gemini query embeddings use embedContent with the retrieval query task', async () => {
  let requestUrl = '';
  let requestBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (url, init) => {
    requestUrl = String(url);
    requestBody = JSON.parse(String(init?.body));
    return Response.json({
      embedding: { values: Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, index) => index + 1) },
    });
  };

  const embeddings = await generateEmbeddings(
    ['How much revenue did I collect?'],
    { provider: 'gemini', apiKey: 'key', modelId: 'gemini-embedding-001' },
    fetcher,
    'RETRIEVAL_QUERY'
  );

  assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent');
  assert.equal(requestBody?.outputDimensionality, KNOWLEDGE_EMBEDDING_DIMENSIONS);
  assert.equal(requestBody?.taskType, 'RETRIEVAL_QUERY');
  assert.equal(embeddings[0].length, KNOWLEDGE_EMBEDDING_DIMENSIONS);
});

test('embeddings authenticate, batch inputs, and enforce the pgvector dimension', async () => {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    if (requests.length === 1) return Response.json({ access_token: 'access-token' });
    const body = JSON.parse(String(init?.body)) as { inputs: string[] };
    return Response.json({
      results: body.inputs.map(() => ({
        embedding: Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, i) => i / 384),
      })),
    });
  };

  const embeddings = await generateEmbeddings(
    Array.from({ length: 26 }, (_, i) => `chunk ${i}`),
    config,
    fetcher
  );

  assert.equal(embeddings.length, 26);
  assert.equal(embeddings[0].length, KNOWLEDGE_EMBEDDING_DIMENSIONS);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, 'https://iam.cloud.ibm.com/identity/token');
  assert.equal(
    requests[1].url,
    'https://us-south.ml.cloud.ibm.com/ml/v1/text/embeddings?version=2023-05-29'
  );
  assert.equal(new Headers(requests[1].init?.headers).get('Authorization'), 'Bearer access-token');
  assert.equal(JSON.parse(String(requests[1].init?.body)).inputs.length, 25);
  assert.equal(JSON.parse(String(requests[2].init?.body)).inputs.length, 1);
  assert.equal(String(requests[0].init?.body).includes(config.apiKey), true);
  assert.equal(String(requests[1].init?.body).includes(config.apiKey), false);
});

test('wrong-sized or empty embeddings are rejected', async () => {
  let call = 0;
  const fetcher: typeof fetch = async () => {
    if (++call === 1) return Response.json({ access_token: 'token' });
    return Response.json({ results: [{ embedding: [0.1, 0.2] }] });
  };

  await assert.rejects(
    generateEmbeddings(['chunk'], config, fetcher),
    (error: unknown) =>
      error instanceof WatsonxEmbeddingError &&
      error.message.includes(`${KNOWLEDGE_EMBEDDING_DIMENSIONS}`)
  );
  await assert.rejects(generateEmbeddings([], config), /Cannot create embeddings/);
});
