export const KNOWLEDGE_EMBEDDING_DIMENSIONS = 384;
export const DEFAULT_GEMINI_EMBEDDING_MODEL_ID = 'gemini-embedding-001';
const EMBEDDING_BATCH_SIZE = 25;

export interface WatsonxEmbeddingConfig {
  apiKey: string;
  projectId: string;
  url: string;
  modelId: string;
}

export interface GeminiEmbeddingConfig {
  provider: 'gemini';
  apiKey: string;
  modelId: string;
}

export type EmbeddingConfig = WatsonxEmbeddingConfig | GeminiEmbeddingConfig;
export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

function isGeminiEmbeddingConfig(config: EmbeddingConfig): config is GeminiEmbeddingConfig {
  return 'provider' in config && config.provider === 'gemini';
}

export class EmbeddingProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmbeddingProviderError';
  }
}

export class WatsonxEmbeddingError extends EmbeddingProviderError {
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

export function loadEmbeddingConfig(
  env: Record<string, string | undefined> = process.env
): EmbeddingConfig | null {
  const geminiApiKey = env.GEMINI_API_KEY?.trim();
  if (geminiApiKey) {
    const modelId = (env.GEMINI_EMBEDDING_MODEL_ID?.trim() || DEFAULT_GEMINI_EMBEDDING_MODEL_ID)
      .replace(/^models\//, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(modelId)) return null;
    return { provider: 'gemini', apiKey: geminiApiKey, modelId };
  }

  return loadWatsonxEmbeddingConfig(env);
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
  config: EmbeddingConfig,
  fetcher: typeof fetch = fetch,
  taskType: EmbeddingTaskType = 'RETRIEVAL_DOCUMENT'
): Promise<number[][]> {
  if (texts.length === 0 || texts.some((text) => !text.trim())) {
    throw new WatsonxEmbeddingError('Cannot create embeddings for empty text.');
  }

  if (isGeminiEmbeddingConfig(config)) {
    return generateGeminiEmbeddings(texts, config, fetcher, taskType);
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

async function generateGeminiEmbeddings(
  texts: string[],
  config: GeminiEmbeddingConfig,
  fetcher: typeof fetch,
  taskType: EmbeddingTaskType
): Promise<number[][]> {
  const embeddings: number[][] = [];

  for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    const isSingleInput = batch.length === 1;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.modelId)}:${isSingleInput ? 'embedContent' : 'batchEmbedContents'}`;
    const body = isSingleInput
      ? {
          content: { parts: [{ text: batch[0] }] },
          taskType,
          outputDimensionality: KNOWLEDGE_EMBEDDING_DIMENSIONS,
        }
      : {
          requests: batch.map((text) => ({
            model: `models/${config.modelId}`,
            content: { parts: [{ text }] },
            taskType,
            outputDimensionality: KNOWLEDGE_EMBEDDING_DIMENSIONS,
          })),
        };

    let response: Response;
    try {
      response = await fetcher(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': config.apiKey,
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new EmbeddingProviderError('Google Gemini embeddings could not be reached.');
    }
    if (!response.ok) {
      throw new EmbeddingProviderError('Google Gemini embedding generation failed.');
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new EmbeddingProviderError('Google Gemini returned an invalid embedding response.');
    }

    let values: unknown[];
    if (
      typeof payload === 'object' &&
      payload !== null &&
      isRecord(payload) &&
      isRecord(payload.embedding) &&
      isNumberArray(payload.embedding.values)
    ) {
      values = [payload.embedding.values];
    } else if (
      typeof payload === 'object' &&
      payload !== null &&
      isRecord(payload) &&
      Array.isArray(payload.embeddings)
    ) {
      values = payload.embeddings.map((item: unknown) =>
        isRecord(item) && isNumberArray(item.values) ? item.values : null
      );
    } else {
      throw new EmbeddingProviderError('Google Gemini returned an invalid embedding response.');
    }

    if (values.length !== batch.length) {
      throw new EmbeddingProviderError('Google Gemini returned an invalid embedding response.');
    }

    for (const value of values) {
      if (!isNumberArray(value) || value.length !== KNOWLEDGE_EMBEDDING_DIMENSIONS) {
        throw new EmbeddingProviderError(
          `Embedding model must return ${KNOWLEDGE_EMBEDDING_DIMENSIONS} finite numeric values.`
        );
      }
      const magnitude = Math.sqrt(value.reduce((sum, component) => sum + component * component, 0));
      if (!Number.isFinite(magnitude) || magnitude === 0) {
        throw new EmbeddingProviderError('Google Gemini returned an invalid embedding vector.');
      }
      embeddings.push(value.map((component) => component / magnitude));
    }
  }

  return embeddings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
