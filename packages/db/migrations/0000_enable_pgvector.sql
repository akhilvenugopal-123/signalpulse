-- pgvector must exist before any table uses the `vector` type (chunks.embedding).
-- Available on Neon and in the pgvector/pgvector Docker image.
CREATE EXTENSION IF NOT EXISTS vector;
