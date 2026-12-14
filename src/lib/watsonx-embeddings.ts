export const KNOWLEDGE_EMBEDDING_DIMENSIONS = 384;
const EMBEDDING_BATCH_SIZE = 25;

export interface WatsonxEmbeddingConfig {
  apiKey: string;
  projectId: string;
  url: string;
  modelId: string;
}

export class WatsonxEmbeddingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WatsonxEmbeddingError';
  }
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(
    (item: unknown) => typeof item === 'number' && Number.isFinite(item)
  );
}

export function loadWatsonxEmbeddingConfig(
  env: Record<string, string | undefined> = process.env
): WatsonxEmbeddingConfig | null {
  const apiKey = env.WATSONX_API_KEY?.trim();
  const projectId = env.WATSONX_PROJECT_ID?.trim();
  const rawUrl = env.WATSONX_URL?.trim();
  const modelId = env.WATSONX_EMBEDDING_MODEL_ID?.trim();

  if (!apiKey || !projectId || !rawUrl || !modelId) return null;

  try {
    const url = new URL(rawUrl);
    if (
      url.protocol !== 'https:' ||
      !url.hostname.endsWith('.ml.cloud.ibm.com') ||
      url.pathname !== '/' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    return {
      apiKey,
      projectId,
      url: url.toString().replace(/\/+$/, ''),
      modelId,
    };
  } catch {
    return null;
  }
}

async function postJson(
  fetcher: typeof fetch,
  url: string,
  headers: HeadersInit,
  body: BodyInit
): Promise<Response> {
  try {
    return await fetcher(url, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new WatsonxEmbeddingError('IBM watsonx.ai could not be reached.');
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new WatsonxEmbeddingError('IBM watsonx.ai returned an invalid embedding response.');
  }
}

async function fetchAccessToken(
  config: WatsonxEmbeddingConfig,
  fetcher: typeof fetch
): Promise<string> {
  const response = await postJson(
    fetcher,
    'https://iam.cloud.ibm.com/identity/token',
    { 'Content-Type': 'application/x-www-form-urlencoded' },
    new URLSearchParams({
      grant_type: 'urn:ibm:params:oauth:grant-type:apikey',
      apikey: config.apiKey,
    })
  );
  if (!response.ok) throw new WatsonxEmbeddingError('IBM Cloud authentication failed.');

  const payload = await readJson(response);
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('access_token' in payload) ||
    typeof payload.access_token !== 'string'
  ) {
    throw new WatsonxEmbeddingError('IBM Cloud returned an invalid authentication response.');
  }
  return payload.access_token;
}

export async function generateEmbeddings(
  texts: string[],
  config: WatsonxEmbeddingConfig,
  fetcher: typeof fetch = fetch
): Promise<number[][]> {
  if (texts.length === 0 || texts.some((text) => !text.trim())) {
    throw new WatsonxEmbeddingError('Cannot create embeddings for empty text.');
  }

  const accessToken = await fetchAccessToken(config, fetcher);
  const embeddings: number[][] = [];

  for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    const response = await postJson(
      fetcher,
      `${config.url}/ml/v1/text/embeddings?version=2023-05-29`,
      {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      JSON.stringify({
        model_id: config.modelId,
        project_id: config.projectId,
        inputs: batch,
        parameters: { truncate_input: 'END' },
      })
    );
    if (!response.ok) {
      throw new WatsonxEmbeddingError('IBM watsonx.ai embedding generation failed.');
    }

    const payload = await readJson(response);
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('results' in payload) ||
      !Array.isArray(payload.results) ||
      payload.results.length !== batch.length
    ) {
      throw new WatsonxEmbeddingError('IBM watsonx.ai returned an invalid embedding response.');
    }

    for (const result of payload.results) {
      if (
        typeof result !== 'object' ||
        result === null ||
        !('embedding' in result) ||
        !isNumberArray(result.embedding) ||
        result.embedding.length !== KNOWLEDGE_EMBEDDING_DIMENSIONS
      ) {
        throw new WatsonxEmbeddingError(
          `Embedding model must return ${KNOWLEDGE_EMBEDDING_DIMENSIONS} finite numeric values.`
        );
      }
      embeddings.push(result.embedding);
    }
  }

  return embeddings;
}
