export type EmbeddingTask = 'document' | 'query';

export interface EmbeddingProvider {
  readonly providerName: 'openai' | 'gemini';
  readonly modelName: string;
  readonly dimensions: number;
  embedBatch(texts: string[], task: EmbeddingTask): Promise<number[][]>;
}
