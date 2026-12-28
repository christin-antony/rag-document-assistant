import { Logger } from '@nestjs/common';
import {
  EmbeddingProvider,
  EmbeddingTask,
} from '../interfaces/embedding-provider.interface';
import {
  RetryableEmbeddingError,
  retryWithBackoff,
  validateAndNormalizeVector,
} from '../utils/vector.util';

interface GeminiBatchEmbedResponse {
  embeddings?: Array<{ values?: number[] }>;
  error?: { message?: string; status?: string };
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = 'gemini' as const;
  private readonly logger = new Logger(GeminiEmbeddingProvider.name);
  private readonly batchSize = 50;

  constructor(
    private readonly apiKey: string,
    readonly modelName: string,
    readonly dimensions: number,
  ) {}

  async embedBatch(texts: string[], task: EmbeddingTask): Promise<number[][]> {
    if (!this.apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured. Get a free key at https://aistudio.google.com/apikey and set GEMINI_API_KEY in .env.',
      );
    }

    const results: number[][] = [];
    const taskType = task === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';

    for (let i = 0; i < texts.length; i += this.batchSize) {
      const slice = texts.slice(i, i + this.batchSize);
      const vectors = await this.requestBatch(slice, taskType);
      results.push(...vectors);
    }

    return results;
  }

  private async requestBatch(
    inputs: string[],
    taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT',
  ): Promise<number[][]> {
    const normalizedModel = this.modelName.startsWith('models/')
      ? this.modelName
      : `models/${this.modelName}`;
    const shortModel = normalizedModel.replace(/^models\//, '');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${shortModel}:batchEmbedContents`;

    return retryWithBackoff(
      async () => {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Header keeps API key out of URLs and access logs
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({
            requests: inputs.map((text) => ({
              model: normalizedModel,
              content: {
                parts: [{ text }],
              },
              taskType,
              outputDimensionality: this.dimensions,
            })),
          }),
          signal: AbortSignal.timeout(30000),
        });

        const payload = (await response.json().catch(() => ({}))) as GeminiBatchEmbedResponse;

        if (!response.ok) {
          const message = payload.error?.message ?? `Gemini embeddings HTTP ${response.status}`;
          if (response.status === 429 || response.status >= 500) {
            throw new RetryableEmbeddingError(message);
          }
          throw new Error(message);
        }

        if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== inputs.length) {
          throw new Error('Gemini embeddings returned an unexpected number of vectors.');
        }

        return payload.embeddings.map((item) =>
          validateAndNormalizeVector(item.values, this.dimensions),
        );
      },
      {
        maxRetries: 3,
        baseDelayMs: 1200,
        onRetry: (attempt, err) => {
          this.logger.warn(`Retrying Gemini embeddings (attempt ${attempt}): ${err.message}`);
        },
      },
    );
  }
}
