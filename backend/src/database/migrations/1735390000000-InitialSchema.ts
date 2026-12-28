import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial normalized schema for the RAG Document Assistant:
 * - Enables pgcrypto (UUIDs) and pgvector (vector similarity search)
 * - Creates enums for user roles, document statuses, and message roles
 * - Creates users, refresh_tokens, documents, document_chunks, conversations, messages
 * - Creates HNSW cosine index on document_chunks.embedding
 */
export class InitialSchema1735390000000 implements MigrationInterface {
  name = 'InitialSchema1735390000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rawDimensions = parseInt(process.env.EMBEDDING_DIMENSIONS ?? '1536', 10);
    const embeddingDimensions =
      Number.isInteger(rawDimensions) && rawDimensions >= 64 && rawDimensions <= 4096
        ? rawDimensions
        : 1536;

    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "vector"`);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "user_role_enum" AS ENUM ('user', 'admin');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "document_status_enum" AS ENUM ('UPLOADED', 'PROCESSING', 'COMPLETED', 'FAILED');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "message_role_enum" AS ENUM ('user', 'assistant', 'system');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;
    `);

    // users
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "name" VARCHAR(120) NOT NULL,
        "email" VARCHAR(255) NOT NULL,
        "password" VARCHAR(255) NOT NULL,
        "role" "user_role_enum" NOT NULL DEFAULT 'user',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_users_email" UNIQUE ("email")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_users_email" ON "users" ("email")`);

    // refresh_tokens (hashed, rotatable, revocable per session/device)
    await queryRunner.query(`
      CREATE TABLE "refresh_tokens" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "token_hash" VARCHAR(255) NOT NULL,
        "expires_at" TIMESTAMPTZ NOT NULL,
        "revoked_at" TIMESTAMPTZ NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_refresh_tokens_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_refresh_tokens_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_refresh_tokens_user_id" ON "refresh_tokens" ("user_id")`,
    );

    // documents
    await queryRunner.query(`
      CREATE TABLE "documents" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "filename" VARCHAR(255) NOT NULL,
        "original_filename" VARCHAR(255) NOT NULL,
        "file_path" TEXT NOT NULL,
        "file_type" VARCHAR(50) NOT NULL,
        "mime_type" VARCHAR(120) NOT NULL,
        "file_size" BIGINT NOT NULL,
        "status" "document_status_enum" NOT NULL DEFAULT 'UPLOADED',
        "error_message" TEXT NULL,
        "total_chunks" INTEGER NOT NULL DEFAULT 0,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_documents_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_documents_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_documents_user_id" ON "documents" ("user_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_documents_status" ON "documents" ("status")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_documents_user_created" ON "documents" ("user_id", "created_at" DESC)`,
    );

    // document_chunks (with pgvector embedding + HNSW cosine index)
    await queryRunner.query(`
      CREATE TABLE "document_chunks" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "document_id" UUID NOT NULL,
        "content" TEXT NOT NULL,
        "embedding" vector(${embeddingDimensions}) NOT NULL,
        "chunk_index" INTEGER NOT NULL,
        "page_number" INTEGER NULL,
        "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_document_chunks_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_document_chunks_document" FOREIGN KEY ("document_id")
          REFERENCES "documents"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_document_chunks_doc_idx" UNIQUE ("document_id", "chunk_index")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_document_chunks_document_id" ON "document_chunks" ("document_id")`,
    );
    await queryRunner.query(`
      CREATE INDEX "IDX_document_chunks_embedding_hnsw"
      ON "document_chunks"
      USING hnsw ("embedding" vector_cosine_ops)
      WITH (m = 16, ef_construction = 64)
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_document_chunks_metadata_gin" ON "document_chunks" USING gin ("metadata")`,
    );

    // conversations
    await queryRunner.query(`
      CREATE TABLE "conversations" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "title" VARCHAR(255) NOT NULL DEFAULT 'New Conversation',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_conversations_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_conversations_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_user_updated" ON "conversations" ("user_id", "updated_at" DESC)`,
    );

    // messages (stores source citations and token/model metadata in JSONB)
    await queryRunner.query(`
      CREATE TABLE "messages" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "conversation_id" UUID NOT NULL,
        "role" "message_role_enum" NOT NULL,
        "content" TEXT NOT NULL,
        "sources" JSONB NOT NULL DEFAULT '[]'::jsonb,
        "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_messages_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_messages_conversation" FOREIGN KEY ("conversation_id")
          REFERENCES "conversations"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_messages_conversation_created" ON "messages" ("conversation_id", "created_at" ASC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "messages"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "conversations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "document_chunks"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "documents"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "refresh_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "message_role_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "document_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "user_role_enum"`);
  }
}
