-- Runs automatically on first PostgreSQL container initialization.
-- Enables UUID generation and pgvector extension for semantic similarity search.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Verify extensions are installed
SELECT extname, extversion
FROM pg_extension
WHERE extname IN ('pgcrypto', 'vector');
