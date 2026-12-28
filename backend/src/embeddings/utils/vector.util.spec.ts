import {
  formatPgVector,
  RetryableEmbeddingError,
  retryWithBackoff,
  validateAndNormalizeVector,
} from './vector.util';

describe('vector.util', () => {
  it('validates dimensions and L2-normalizes vectors', () => {
    const normalized = validateAndNormalizeVector([3, 4], 2);
    expect(normalized[0]).toBeCloseTo(0.6, 5);
    expect(normalized[1]).toBeCloseTo(0.8, 5);
  });

  it('rejects wrong dimensions, NaN, Infinity, and zero-magnitude vectors', () => {
    expect(() => validateAndNormalizeVector([1, 2], 3)).toThrow(/dimension mismatch/i);
    expect(() => validateAndNormalizeVector([1, NaN], 2)).toThrow(/non-finite/i);
    expect(() => validateAndNormalizeVector([1, Infinity], 2)).toThrow(/non-finite/i);
    expect(() => validateAndNormalizeVector([0, 0], 2)).toThrow(/zero-magnitude/i);
  });

  it('serializes validated vectors into pgvector literal syntax', () => {
    expect(formatPgVector([0.5, -0.25, 1])).toBe('[0.5,-0.25,1]');
    expect(() => formatPgVector([0.5, NaN])).toThrow(/non-finite/i);
  });

  it('retries transient RetryableEmbeddingError and succeeds', async () => {
    let calls = 0;
    const result = await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 2) throw new RetryableEmbeddingError('429 rate limited');
        return 'ok';
      },
      { maxRetries: 3, baseDelayMs: 1 },
    );

    expect(result).toBe('ok');
    expect(calls).toBe(2);
  });

  it('does not retry non-retryable errors', async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error('401 invalid API key');
        },
        { maxRetries: 3, baseDelayMs: 1 },
      ),
    ).rejects.toThrow('401 invalid API key');
    expect(calls).toBe(1);
  });
});
