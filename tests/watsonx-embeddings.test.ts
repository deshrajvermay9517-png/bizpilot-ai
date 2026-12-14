import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateEmbeddings,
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
