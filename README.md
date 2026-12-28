# AI-Powered RAG Document Assistant

Production-ready, multi-user **Retrieval-Augmented Generation (RAG)** document assistant built with **React, TypeScript, Tailwind CSS, NestJS, PostgreSQL 16 + `pgvector`, Redis 7 + BullMQ, and Socket.IO**.

All **8 implementation phases** are complete and verified live.

---

## Architecture Overview

```text
React (Vite + Tailwind, :5173 dev / :3000 Docker Nginx)
   ├── REST API (/api/*) ───────────────► NestJS API Backend (:3001)
   └── Socket.IO (/socket.io/*) ────────► WebSocket Gateway (JWT-authenticated)
                                               │
                 ┌─────────────────────────────┼─────────────────────────────┐
                 ▼                             ▼                             ▼
       PostgreSQL 16 + pgvector          Redis 7 (BullMQ)           AI Provider Layer
     (users, refresh_tokens, docs,    (async queues, retries,      (Gemini / OpenAI /
      document_chunks + HNSW, chats)   pub/sub event bridge)        Anthropic streaming)
                                               │
                                               ▼
                                    Dedicated Worker Process
                             (extract → chunk → embed → pgvector)
```

---

## Completed Phases (8 / 8)

- ✅ **Phase 1:** Modular architecture, Docker Compose (5 services), PostgreSQL + `pgvector` migration, Redis, Health API
- ✅ **Phase 2:** JWT auth, `bcryptjs` hashing, rotating hashed refresh tokens with reuse detection, RBAC guards, WebSocket auth helper
- ✅ **Phase 3:** PDF/DOCX/TXT uploads (Multer), extension + MIME + magic-byte validation, UUID storage, CRUD, retry, user isolation
- ✅ **Phase 4:** BullMQ background worker (`rag-worker`), `pdf-parse` (page-preserving), `mammoth`, TXT extraction, semantic recursive chunker, Redis Pub/Sub progress events
- ✅ **Phase 5:** Replaceable embedding providers (`gemini-embedding-001` free tier & `openai text-embedding-3-small`), batching/retries/L2 normalization, transactional `pgvector` HNSW cosine storage & tenant-isolated retrieval
- ✅ **Phase 6:** Conversations API, streaming LLM providers (`gemini` / `openai` / `anthropic`), prompt-injection-hardened RAG prompt with citations, authenticated Socket.IO gateway (`chat:send`, `chat:cancel`, disconnect-safe persistence, Redis→WS bridge)
- ✅ **Phase 7:** Full React frontend (Auth, Protected Routes, responsive Sidebar, Dashboard KPIs, Documents drag-and-drop with live progress bars, ChatGPT-like streaming AI chat with Markdown/code copy, Stop button & expandable citations, automatic 401 refresh rotation)
- ✅ **Phase 8:** HTTP rate limiting (`@nestjs/throttler`), Jest unit test suite, live full-stack E2E smoke script, production documentation

---

## Quick Start (Docker Compose)

1. Copy the root environment template (if not already present):
   ```powershell
   Copy-Item .env.example .env
   ```
   Edit `.env` with strong secrets and choose your AI provider:

   **Free-tier Google Gemini option** (key at https://aistudio.google.com/apikey):
   ```env
   EMBEDDING_PROVIDER=gemini
   EMBEDDING_MODEL=gemini-embedding-001
   EMBEDDING_DIMENSIONS=1536

   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-3.1-flash-lite
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
   *(Or use `OPENAI_API_KEY` with `EMBEDDING_PROVIDER=openai` / `LLM_PROVIDER=openai`, or `ANTHROPIC_API_KEY` with `LLM_PROVIDER=anthropic`.)*

   If a local PostgreSQL service already occupies port `5432`, set `POSTGRES_PORT=5433` in root `.env`.

2. Build and start all 5 services:
   ```powershell
   docker compose up --build -d
   ```

3. Run database migrations:
   ```powershell
   docker compose exec backend npm run migration:run:prod
   ```

4. Open:
   - **Web App:** http://localhost:3000
   - **API Health:** http://localhost:3001/api/health

---

## REST API Reference

| Area | Method | Endpoint | Auth | Notes |
|---|---|---|---|---|
| Health | `GET` | `/api/health` | Public | Postgres, `pgvector`, Redis & RAG config |
| Auth | `POST` | `/api/auth/register` | Public | Rate-limited (15/min); creates `user` role |
| Auth | `POST` | `/api/auth/login` | Public | Rate-limited (15/min); returns JWT pair |
| Auth | `POST` | `/api/auth/refresh` | Public | Rotates refresh token; revokes all on reuse |
| Auth | `POST` | `/api/auth/logout` | Bearer | Revokes refresh token(s) |
| Auth | `GET` | `/api/auth/me` | Bearer | Current user profile |
| Users | `GET` | `/api/users` | Admin | Paginated user list (RBAC) |
| Docs | `POST` | `/api/documents/upload` | Bearer | Multipart `file` (PDF/DOCX/TXT, magic-byte checked) |
| Docs | `GET` | `/api/documents` | Bearer | Paginated list (`status`, `search`) |
| Docs | `GET` | `/api/documents/stats` | Bearer | Counts grouped by status |
| Docs | `GET` | `/api/documents/:id` | Bearer | Owner-only metadata |
| Docs | `DELETE` | `/api/documents/:id` | Bearer | Deletes DB row (cascades vectors) + file on disk |
| Docs | `POST` | `/api/documents/:id/retry` | Bearer | Re-enqueues `FAILED` document |
| Vector | `POST` | `/api/retrieval/search` | Bearer | Semantic cosine HNSW search (owner-scoped) |
| Chat | `POST` | `/api/conversations` | Bearer | Create conversation |
| Chat | `GET` | `/api/conversations` | Bearer | Paginated list (owner-only) |
| Chat | `GET` | `/api/conversations/:id` | Bearer | Single conversation (owner-only) |
| Chat | `GET` | `/api/conversations/:id/messages` | Bearer | History with `sources` citations JSONB |
| Chat | `DELETE` | `/api/conversations/:id` | Bearer | Deletes conversation & messages |

## Socket.IO Events

Authenticate handshake using `auth: { token: "<accessToken>" }` or `Authorization: Bearer <accessToken>`.

- **Client → Server:** `chat:send`, `chat:cancel`, `conversation:join`, `conversation:leave`
- **Server → Client:** `chat:typing`, `chat:token`, `chat:complete`, `chat:error`, `conversation:created`, `conversation:updated`, `document:processing`, `document:progress`, `document:completed`, `document:failed`

---

## Testing

```powershell
# Unit tests (Jest)
cd backend
npm test

# Type checks & production builds
npm run typecheck && npm run build
cd ..\frontend && npm run typecheck && npm run build

# Live full-stack E2E smoke test (requires Docker stack running)
cd ..\backend
npm run test:e2e:smoke
```

---

## Security Checklist

- Passwords hashed with `bcryptjs` (cost 12); `password` column has `select: false`.
- Refresh tokens stored as SHA-256 hashes (avoiding bcrypt's 72-byte limit) with atomic rotation and reuse revocation.
- Global fail-closed `JwtAuthGuard`, `RolesGuard`, and `HttpThrottlerGuard` (100 req/min default, tighter limits on `/api/auth/*`).
- Upload validation enforces extension allowlist, MIME allowlist, file size limit, UUID disk filenames, magic-byte checks, and path-traversal-safe deletion.
- Every vector query, document operation, conversation lookup, and WebSocket room join derives identity strictly from the verified JWT — zero cross-tenant leakage.
- Retrieved chunks are wrapped inside `<retrieved_documents>` and treated explicitly as untrusted data to mitigate prompt injection.
- API keys remain server-side in `.env` (never exposed to frontend or logged in URLs).

## Production Deployment Notes

- Terminate TLS/HTTPS in front of Nginx and restrict `CORS_ORIGIN` to your production domain(s).
- Rotate `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `POSTGRES_PASSWORD` with strong random values.
- Use managed PostgreSQL with `pgvector` and Redis (with `noeviction` for BullMQ), and store uploads on durable object storage (e.g. S3/GCS) if scaling API/worker horizontally across hosts.
- Set `NODE_ENV=production` and avoid sending confidential documents to free-tier AI APIs whose terms allow model improvement on submitted content.
