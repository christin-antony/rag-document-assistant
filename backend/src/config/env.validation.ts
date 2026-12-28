import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3001),
  CORS_ORIGIN: Joi.string().default('http://localhost:5173,http://localhost:3000'),

  // PostgreSQL + pgvector
  POSTGRES_HOST: Joi.string().default('localhost'),
  POSTGRES_PORT: Joi.number().port().default(5432),
  POSTGRES_USER: Joi.string().required(),
  POSTGRES_PASSWORD: Joi.string().required(),
  POSTGRES_DB: Joi.string().required(),
  DB_POOL_SIZE: Joi.number().integer().min(1).max(100).default(10),
  DB_LOGGING: Joi.boolean().default(false),

  // Redis (BullMQ)
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),

  // JWT Auth (required from Phase 2; validated with defaults in dev)
  JWT_ACCESS_SECRET: Joi.string().min(16).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_SECRET: Joi.string().min(16).required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  // File Uploads
  UPLOAD_DIR: Joi.string().default('./uploads'),
  MAX_FILE_SIZE_MB: Joi.number().integer().min(1).max(100).default(20),

  // AI & RAG Providers
  LLM_PROVIDER: Joi.string().valid('openai', 'anthropic', 'gemini').default('openai'),
  LLM_MODEL: Joi.string().default('gpt-4o-mini'),
  OPENAI_API_KEY: Joi.string().allow('').optional(),
  ANTHROPIC_API_KEY: Joi.string().allow('').optional(),
  GEMINI_API_KEY: Joi.string().allow('').optional(),

  EMBEDDING_PROVIDER: Joi.string().valid('openai', 'gemini').default('openai'),
  EMBEDDING_MODEL: Joi.string().default('text-embedding-3-small'),
  EMBEDDING_DIMENSIONS: Joi.number().integer().min(64).max(4096).default(1536),

  CHUNK_SIZE_TOKENS: Joi.number().integer().min(100).max(2000).default(650),
  CHUNK_OVERLAP_TOKENS: Joi.number().integer().min(0).max(500).default(80),
  RAG_TOP_K: Joi.number().integer().min(1).max(30).default(5),
  RAG_SIMILARITY_THRESHOLD: Joi.number().min(0).max(1).default(0.65),

  WORKER_CONCURRENCY: Joi.number().integer().min(1).max(20).default(3),
  WORKER_MODE: Joi.boolean().default(false),
});
