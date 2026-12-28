/**
 * Validates vector dimensions and numerical integrity, then L2-normalizes
 * so cosine similarity works consistently across embedding providers
 * (including Matryoshka-truncated Gemini embeddings).
 */
export function validateAndNormalizeVector(
  values: unknown,
  expectedDimensions: number,
): number[] {
  if (!Array.isArray(values) || values.length !== expectedDimensions) {
    const actual = Array.isArray(values) ? values.length : typeof values;
    throw new Error(
      `Embedding dimension mismatch: expected ${expectedDimensions}, got ${actual}.`,
    );
  }

  let sumSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    const num = values[i];
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      throw new Error(`Invalid non-finite embedding value at index ${i}.`);
    }
    sumSq += num * num;
  }

  if (sumSq === 0) {
    throw new Error('Embedding provider returned a zero-magnitude vector.');
  }

  const norm = Math.sqrt(sumSq);
  return values.map((v) => v / norm);
}

/**
 * Serializes a validated finite numeric vector into pgvector literal syntax:
 * "[0.123456,-0.654321,...]" for safe parameterized SQL binding ($1::vector).
 */
export function formatPgVector(vector: number[]): string {
  for (let i = 0; i < vector.length; i += 1) {
    if (typeof vector[i] !== 'number' || !Number.isFinite(vector[i])) {
      throw new Error(`Cannot serialize non-finite vector value at index ${i}.`);
    }
  }
  return `[${vector.join(',')}]`;
}

export class RetryableEmbeddingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableEmbeddingError';
  }
}

export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  options: { maxRetries: number; baseDelayMs: number; onRetry?: (attempt: number, err: Error) => void },
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const isRetryable =
        error instanceof RetryableEmbeddingError ||
        error.name === 'AbortError' ||
        error.name === 'TimeoutError' ||
        error instanceof TypeError;

      if (!isRetryable || attempt >= options.maxRetries) {
        throw error;
      }

      attempt += 1;
      options.onRetry?.(attempt, error);
      const jitter = Math.floor(Math.random() * 250);
      const delayMs = options.baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
