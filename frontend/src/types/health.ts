export interface ServiceCheck {
  status: 'up' | 'down';
  latencyMs?: number;
  version?: string;
  error?: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  phase: number;
  timestamp: string;
  environment: string;
  services: {
    database: ServiceCheck;
    pgvector: ServiceCheck;
    redis: ServiceCheck;
  };
  ragConfig: {
    llmProvider: string;
    llmModel: string;
    embeddingProvider: string;
    embeddingModel: string;
    embeddingDimensions: number;
    chunkSizeTokens: number;
    chunkOverlapTokens: number;
    ragTopK: number;
  };
}
