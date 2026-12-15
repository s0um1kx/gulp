import type { ContentTag, ExtractedSignals, ScreenshotItem } from "../core/types.ts";
import {
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  parseCookies,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  sha256Hex,
  verifyPassword,
} from "./auth.ts";

export interface SyncedItemDto {
  id: string;
  sha256: string;
  dhash: string | null;
  originalFilename: string | null;
  relativePath: string | null;
  sourceMode: "directory_handle" | "file_import";
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  createdAt: number;
  updatedAt: number;
  state: ScreenshotItem["state"];
  errorMessage?: string;
  retryCount: number;
  ocrEngine: string;
  ocrText: string;
  ocrGist: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  ocrDurationMs: number;
  signals: ExtractedSignals;
  contentTag: ContentTag;
  tags: ContentTag[];
  verdictTier: ScreenshotItem["verdictTier"];
  verdictCategory: ScreenshotItem["verdictCategory"];
  reasonLine: string;
  ruleEvidence: string[];
  trashedAt: number | null;
  trashedFilename: string | null;
  purgeAfterAt: number | null;
  userFeedback: ScreenshotItem["userFeedback"];
  hasThumb: boolean;
}

interface AuthUser {
  id: string;
  email: string;
}

interface D1ItemRow {
  id: string;
  sha256: string;
  dhash: string | null;
  original_filename: string | null;
  relative_path: string | null;
  source_mode: "directory_handle" | "file_import";
  byte_size: number;
  width: number;
  height: number;
  captured_at: number;
  created_at: number;
  updated_at: number;
  state: ScreenshotItem["state"];
  error_message: string | null;
  retry_count: number;
  ocr_engine: string;
  ocr_text: string;
  ocr_gist: string;
  ocr_mean_conf: number;
  ocr_min_code_conf: number;
  ocr_duration_ms: number;
  signals_json: string;
  content_tag: ContentTag;
  tags_json: string;
  verdict_tier: ScreenshotItem["verdictTier"];
  verdict_category: ScreenshotItem["verdictCategory"];
  reason_line: string;
  rule_evidence_json: string;
  trashed_at: number | null;
  trashed_filename: string | null;
  purge_after_at: number | null;
  user_feedback: ScreenshotItem["userFeedback"];
  thumb_r2_key: string | null;
}

const MAX_THUMB_BYTES = 512 * 1024;
const MAX_UPSERT_BATCH = 100;

let schemaReady: Promise<void> | null = null;

function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            created_at INTEGER NOT NULL
          )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          )`,
        ),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)"),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS items (
            user_id TEXT NOT NULL,
            id TEXT NOT NULL,
            sha256 TEXT NOT NULL,
            dhash TEXT,
            original_filename TEXT,
            relative_path TEXT,
            source_mode TEXT NOT NULL,
            byte_size INTEGER NOT NULL,
            width INTEGER NOT NULL,
            height INTEGER NOT NULL,
            captured_at INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            state TEXT NOT NULL,
            error_message TEXT,
            retry_count INTEGER NOT NULL DEFAULT 0,
            ocr_engine TEXT NOT NULL,
            ocr_text TEXT NOT NULL,
            ocr_gist TEXT NOT NULL,
            ocr_mean_conf REAL NOT NULL,
            ocr_min_code_conf REAL NOT NULL,
            ocr_duration_ms INTEGER NOT NULL,
            signals_json TEXT NOT NULL,
            content_tag TEXT NOT NULL,
            tags_json TEXT NOT NULL,
            verdict_tier TEXT NOT NULL,
            verdict_category TEXT NOT NULL,
            reason_line TEXT NOT NULL,
            rule_evidence_json TEXT NOT NULL,
            trashed_at INTEGER,
            trashed_filename TEXT,
            purge_after_at INTEGER,
            user_feedback TEXT,
            thumb_r2_key TEXT,
            PRIMARY KEY (user_id, id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          )`,
        ),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_items_user_state ON items(user_id, state)"),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_items_user_updated ON items(user_id, updated_at)",
        ),
      ])
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}

async function readJsonBody(request: Request, maxBytes = 1024 * 1024): Promise<unknown> {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && Number(lenHeader) > maxBytes) {
    throw new Error("Payload too large");
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new Error("Payload too large");
  }
  return JSON.parse(text) as unknown;
}

function rowToDto(row: D1ItemRow): SyncedItemDto {
  return {
    id: row.id,
    sha256: row.sha256,
    dhash: row.dhash,
    originalFilename: row.original_filename,
    relativePath: row.relative_path,
    sourceMode: row.source_mode,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    capturedAt: row.captured_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    state: row.state,
    errorMessage: row.error_message ?? undefined,
    retryCount: row.retry_count,
    ocrEngine: row.ocr_engine,
    ocrText: row.ocr_text,
    ocrGist: row.ocr_gist,
    ocrMeanConf: row.ocr_mean_conf,
    ocrMinCodeConf: row.ocr_min_code_conf,
    ocrDurationMs: row.ocr_duration_ms,
    signals: JSON.parse(row.signals_json) as ExtractedSignals,
    contentTag: row.content_tag,
    tags: JSON.parse(row.tags_json) as ContentTag[],
    verdictTier: row.verdict_tier,
    verdictCategory: row.verdict_category,
    reasonLine: row.reason_line,
    ruleEvidence: JSON.parse(row.rule_evidence_json) as string[],
    trashedAt: row.trashed_at,
    trashedFilename: row.trashed_filename,
    purgeAfterAt: row.purge_after_at,
    userFeedback: row.user_feedback,
    hasThumb: Boolean(row.thumb_r2_key),
  };
}

async function getAuthenticatedUser(request: Request, env: Env): Promise<AuthUser | null> {
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?1`,
  )
    .bind(tokenHash)
    .first<{ id: string; email: string; expires_at: number }>();

  if (!row || row.expires_at <= now) {
    if (row) {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(tokenHash).run();
    }
    return null;
  }
  return { id: row.id, email: row.email };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseCredentials(body: unknown): { email: string; password: string } | null {
  if (!isRecord(body)) return null;
  if (typeof body.email !== "string" || typeof body.password !== "string") return null;
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return null;
  if (body.password.length < 8 || body.password.length > 128) return null;
  return { email, password: body.password };
}

function isValidSyncedItem(item: unknown): item is Omit<SyncedItemDto, "hasThumb"> {
  if (!isRecord(item)) return false;
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    item.id.length <= 128 &&
    typeof item.sha256 === "string" &&
    typeof item.byteSize === "number" &&
    typeof item.capturedAt === "number" &&
    typeof item.createdAt === "number" &&
    typeof item.state === "string" &&
    typeof item.verdictTier === "string" &&
    typeof item.verdictCategory === "string" &&
    typeof item.contentTag === "string" &&
    typeof item.reasonLine === "string"
  );
}

async function handleAuth(request: Request, env: Env, path: string): Promise<Response> {
  const isHttps = new URL(request.url).protocol === "https:";

  if (path === "/api/auth/me" && request.method === "GET") {
    const user = await getAuthenticatedUser(request, env);
    return json({ user });
  }

  if (path === "/api/auth/logout" && request.method === "POST") {
    const cookies = parseCookies(request.headers.get("Cookie"));
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      const tokenHash = await sha256Hex(token);
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(tokenHash).run();
    }
    return json(
      { ok: true },
      200,
      { "Set-Cookie": buildSessionCookie("", 0, isHttps) },
    );
  }

  if (path === "/api/auth/register" && request.method === "POST") {
    const body = await readJsonBody(request, 8192);
    const creds = parseCredentials(body);
    if (!creds) {
      return json({ error: "Enter a valid email and a password of at least 8 characters." }, 400);
    }

    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?1")
      .bind(creds.email)
      .first<{ id: string }>();
    if (existing) {
      return json({ error: "An account with this email already exists." }, 409);
    }

    const userId = crypto.randomUUID();
    const { hashHex, saltHex } = await hashPassword(creds.password);
    const now = Date.now();
    const { token, tokenHash } = await generateSessionToken();

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
      ).bind(userId, creds.email, hashHex, saltHex, now),
      env.DB.prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
      ).bind(tokenHash, userId, now + SESSION_TTL_SECONDS * 1000, now),
    ]);

    return json(
      { user: { id: userId, email: creds.email } },
      201,
      { "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS, isHttps) },
    );
  }

  if (path === "/api/auth/login" && request.method === "POST") {
    const body = await readJsonBody(request, 8192);
    const creds = parseCredentials(body);
    if (!creds) {
      return json({ error: "Invalid email or password." }, 400);
    }

    const userRow = await env.DB.prepare(
      "SELECT id, email, password_hash, password_salt FROM users WHERE email = ?1",
    )
      .bind(creds.email)
      .first<{ id: string; email: string; password_hash: string; password_salt: string }>();

    if (!userRow || !(await verifyPassword(creds.password, userRow.password_hash, userRow.password_salt))) {
      return json({ error: "Invalid email or password." }, 401);
    }

    const now = Date.now();
    const { token, tokenHash } = await generateSessionToken();
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
    )
      .bind(tokenHash, userRow.id, now + SESSION_TTL_SECONDS * 1000, now)
      .run();

    return json(
      { user: { id: userRow.id, email: userRow.email } },
      200,
      { "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS, isHttps) },
    );
  }

  return json({ error: "Method not allowed" }, 405);
}

async function handleItems(request: Request, env: Env, path: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) {
    return json({ error: "Unauthorized" }, 401);
  }

  // GET /api/items
  if (path === "/api/items" && request.method === "GET") {
    const res = await env.DB.prepare(
      "SELECT * FROM items WHERE user_id = ?1 ORDER BY captured_at DESC",
    )
      .bind(user.id)
      .all<D1ItemRow>();
    return json({ items: (res.results ?? []).map(rowToDto) });
  }

  // PUT /api/items
  if (path === "/api/items" && request.method === "PUT") {
    const body = await readJsonBody(request, 2 * 1024 * 1024);
    if (!isRecord(body) || !Array.isArray(body.items)) {
      return json({ error: "Expected { items: [...] }" }, 400);
    }
    if (body.items.length > MAX_UPSERT_BATCH) {
      return json({ error: `Max ${MAX_UPSERT_BATCH} items per batch` }, 400);
    }

    const statements: D1PreparedStatement[] = [];
    for (const raw of body.items) {
      if (!isValidSyncedItem(raw)) {
        return json({ error: "Invalid item payload" }, 400);
      }
      const updatedAt = typeof raw.updatedAt === "number" ? raw.updatedAt : raw.createdAt;
      statements.push(
        env.DB.prepare(
          `INSERT INTO items (
            user_id, id, sha256, dhash, original_filename, relative_path, source_mode,
            byte_size, width, height, captured_at, created_at, updated_at, state, error_message,
            retry_count, ocr_engine, ocr_text, ocr_gist, ocr_mean_conf, ocr_min_code_conf,
            ocr_duration_ms, signals_json, content_tag, tags_json, verdict_tier, verdict_category,
            reason_line, rule_evidence_json, trashed_at, trashed_filename, purge_after_at, user_feedback
          ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
            ?16, ?17, ?18, ?19, ?20, ?21,
            ?22, ?23, ?24, ?25, ?26, ?27,
            ?28, ?29, ?30, ?31, ?32, ?33
          )
          ON CONFLICT(user_id, id) DO UPDATE SET
            dhash = excluded.dhash,
            relative_path = excluded.relative_path,
            updated_at = excluded.updated_at,
            state = excluded.state,
            error_message = excluded.error_message,
            retry_count = excluded.retry_count,
            ocr_engine = excluded.ocr_engine,
            ocr_text = excluded.ocr_text,
            ocr_gist = excluded.ocr_gist,
            ocr_mean_conf = excluded.ocr_mean_conf,
            ocr_min_code_conf = excluded.ocr_min_code_conf,
            ocr_duration_ms = excluded.ocr_duration_ms,
            signals_json = excluded.signals_json,
            content_tag = excluded.content_tag,
            tags_json = excluded.tags_json,
            verdict_tier = excluded.verdict_tier,
            verdict_category = excluded.verdict_category,
            reason_line = excluded.reason_line,
            rule_evidence_json = excluded.rule_evidence_json,
            trashed_at = excluded.trashed_at,
            trashed_filename = excluded.trashed_filename,
            purge_after_at = excluded.purge_after_at,
            user_feedback = excluded.user_feedback
          WHERE excluded.updated_at >= items.updated_at`,
        ).bind(
          user.id,
          raw.id,
          raw.sha256,
          raw.dhash ?? null,
          raw.originalFilename ?? null,
          raw.relativePath ?? null,
          raw.sourceMode,
          raw.byteSize,
          raw.width,
          raw.height,
          raw.capturedAt,
          raw.createdAt,
          updatedAt,
          raw.state,
          raw.errorMessage ?? null,
          raw.retryCount ?? 0,
          raw.ocrEngine ?? "",
          raw.ocrText ?? "",
          raw.ocrGist ?? "",
          raw.ocrMeanConf ?? 0,
          raw.ocrMinCodeConf ?? 0,
          raw.ocrDurationMs ?? 0,
          JSON.stringify(raw.signals ?? { dates: [], codes: [], urls: [], amounts: [] }),
          raw.contentTag,
          JSON.stringify(raw.tags ?? [raw.contentTag]),
          raw.verdictTier,
          raw.verdictCategory,
          raw.reasonLine,
          JSON.stringify(raw.ruleEvidence ?? []),
          raw.trashedAt ?? null,
          raw.trashedFilename ?? null,
          raw.purgeAfterAt ?? null,
          raw.userFeedback ?? null,
        ),
      );
    }

    if (statements.length > 0) {
      await env.DB.batch(statements);
    }
    return json({ synced: statements.length });
  }

  // /api/items/:id/thumb
  const thumbMatch = path.match(/^\/api\/items\/([^/]+)\/thumb$/);
  if (thumbMatch) {
    const itemId = decodeURIComponent(thumbMatch[1]!);
    const r2Key = `${user.id}/${itemId}.webp`;

    if (request.method === "PUT") {
      const contentLength = Number(request.headers.get("Content-Length") ?? "0");
      if (contentLength > MAX_THUMB_BYTES) {
        return json({ error: "Thumbnail exceeds 512 KB limit" }, 413);
      }
      const buf = await request.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > MAX_THUMB_BYTES) {
        return json({ error: "Invalid thumbnail size" }, 413);
      }
      const contentType = request.headers.get("Content-Type") || "image/webp";
      await env.THUMBS.put(r2Key, buf, { httpMetadata: { contentType } });
      await env.DB.prepare(
        "UPDATE items SET thumb_r2_key = ?1 WHERE user_id = ?2 AND id = ?3",
      )
        .bind(r2Key, user.id, itemId)
        .run();
      return json({ ok: true });
    }

    if (request.method === "GET") {
      const obj = await env.THUMBS.get(r2Key);
      if (!obj) {
        return json({ error: "Thumbnail not found" }, 404);
      }
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "image/webp");
      }
      headers.set("Cache-Control", "private, max-age=86400");
      return new Response(obj.body, { status: 200, headers });
    }
  }

  // DELETE /api/items/:id
  const itemMatch = path.match(/^\/api\/items\/([^/]+)$/);
  if (itemMatch && request.method === "DELETE") {
    const itemId = decodeURIComponent(itemMatch[1]!);
    await env.THUMBS.delete(`${user.id}/${itemId}.webp`);
    await env.DB.prepare("DELETE FROM items WHERE user_id = ?1 AND id = ?2")
      .bind(user.id, itemId)
      .run();
    return json({ ok: true });
  }

  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/auth/")) {
      try {
        await ensureSchema(env.DB);
        return await handleAuth(request, env, url.pathname);
      } catch (err) {
        console.error(JSON.stringify({ route: url.pathname, error: String(err) }));
        return json({ error: "Request failed" }, 400);
      }
    }
    if (url.pathname === "/api/items" || url.pathname.startsWith("/api/items/")) {
      try {
        await ensureSchema(env.DB);
        return await handleItems(request, env, url.pathname);
      } catch (err) {
        console.error(JSON.stringify({ route: url.pathname, error: String(err) }));
        return json({ error: "Sync request failed" }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
