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

interface OpenAIEmbeddingResponse {
  data?: Array<{ index: number; embedding: number[] }>;
  error?: { message?: string };
}

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = 'openai' as const;
  private readonly logger = new Logger(OpenAIEmbeddingProvider.name);
  private readonly batchSize = 64;

  constructor(
    private readonly apiKey: string,
    readonly modelName: string,
    readonly dimensions: number,
  ) {}

  async embedBatch(texts: string[], _task: EmbeddingTask): Promise<number[][]> {
    if (!this.apiKey) {
      throw new Error(
        'OPENAI_API_KEY is not configured. Set it in .env or switch EMBEDDING_PROVIDER=gemini.',
      );
    }

    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += this.batchSize) {
      const slice = texts.slice(i, i + this.batchSize);
      const vectors = await this.requestBatch(slice);
      results.push(...vectors);
    }

    return results;
  }

  private async requestBatch(inputs: string[]): Promise<number[][]> {
    return retryWithBackoff(
      async () => {
        const body: Record<string, unknown> = {
          model: this.modelName,
          input: inputs,
        };

        // OpenAI v3 embedding models support configurable dimensions
        if (this.modelName.startsWith('text-embedding-3-')) {
          body.dimensions = this.dimensions;
        }

        const response = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30000),
        });

        const payload = (await response.json().catch(() => ({}))) as OpenAIEmbeddingResponse;

        if (!response.ok) {
          const message = payload.error?.message ?? `OpenAI embeddings HTTP ${response.status}`;
          if (response.status === 429 || response.status >= 500) {
            throw new RetryableEmbeddingError(message);
          }
          throw new Error(message);
        }

        if (!Array.isArray(payload.data) || payload.data.length !== inputs.length) {
          throw new Error('OpenAI embeddings returned an unexpected number of vectors.');
        }

        const sorted = [...payload.data].sort((a, b) => a.index - b.index);
        return sorted.map((item) =>
          validateAndNormalizeVector(item.embedding, this.dimensions),
        );
      },
      {
        maxRetries: 3,
        baseDelayMs: 1000,
        onRetry: (attempt, err) => {
          this.logger.warn(`Retrying OpenAI embeddings (attempt ${attempt}): ${err.message}`);
        },
      },
    );
  }
}
