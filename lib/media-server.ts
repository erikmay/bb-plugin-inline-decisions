import {
  experimental_isHostPathWithin,
  experimental_resolveHostPath,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
};

const MAX_SRC_LENGTH = 2000;
const CONTEXT_CACHE_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 64;

interface RootCandidate {
  hostId: string;
  rootPath: string;
}

interface ThreadMediaContext {
  expiresAt: number;
  workspaceRoots: RootCandidate[];
  storageRoot: RootCandidate | null;
  defaultHostId: string | null;
}

export type ParsedMediaSource =
  | { kind: "workspace"; relativePath: string }
  | { kind: "thread-storage"; relativePath: string }
  | { kind: "relative"; relativePath: string }
  | { kind: "host"; hostId: string | null; absPath: string };

function getExtension(filePath: string): string {
  const clean = filePath.split(/[?#]/)[0] ?? filePath;
  const lastSlash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  const base = clean.slice(lastSlash + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

function isAbsoluteHostPath(p: string): boolean {
  return p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);
}

function hasPathTraversal(rel: string): boolean {
  const normalized = rel.replace(/\\/g, "/");
  if (normalized.startsWith("/") || normalized.includes("\0")) return true;
  return normalized.split("/").some((segment) => segment === "..");
}

/** Parse and classify a raw image `src` parameter into a structured local source. */
export function parseMediaSource(rawSrc: string): ParsedMediaSource | null {
  const src = rawSrc.trim();
  if (!src || src.length > MAX_SRC_LENGTH || src.includes("\0")) return null;

  const threadStoragePrefix = src.match(/^(?:thread-storage:|\$BB_THREAD_STORAGE\/)(.+)$/i);
  if (threadStoragePrefix) {
    const rel = threadStoragePrefix[1]!.replace(/^\.\//, "");
    if (!rel || hasPathTraversal(rel)) return null;
    return { kind: "thread-storage", relativePath: rel };
  }

  const workspacePrefix = src.match(/^workspace:(.+)$/i);
  if (workspacePrefix) {
    const rel = workspacePrefix[1]!.replace(/^\.\//, "");
    if (!rel || hasPathTraversal(rel)) return null;
    return { kind: "workspace", relativePath: rel };
  }

  const hostPrefix = src.match(/^host:([A-Za-z0-9_-]{1,128}):(.+)$/i);
  if (hostPrefix) {
    const absPath = hostPrefix[2]!.trim();
    if (!isAbsoluteHostPath(absPath)) return null;
    return { kind: "host", hostId: hostPrefix[1]!, absPath };
  }

  if (isAbsoluteHostPath(src)) {
    return { kind: "host", hostId: null, absPath: src };
  }

  // Reject any other URI scheme (http:, https:, file:, javascript:, etc.).
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return null;

  const rel = src.replace(/^\.\//, "");
  if (!rel || hasPathTraversal(rel)) return null;
  return { kind: "relative", relativePath: rel };
}

/** Verify decoded file bytes match the claimed image MIME type (prevents disguised secrets). */
export function verifyImageMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length === 0) return false;

  switch (mime) {
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return (
        bytes.length >= 6 &&
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) &&
        bytes[5] === 0x61
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case "image/avif": {
      if (bytes.length < 12) return false;
      const box = Buffer.from(bytes.subarray(4, Math.min(bytes.length, 32))).toString("ascii");
      return box.startsWith("ftyp") && /(?:avif|avis|mif1|msf1)/.test(box);
    }
    case "image/svg+xml": {
      const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 2048)))
        .toString("utf8")
        .replace(/^\uFEFF/, "")
        .trimStart();
      if (head.includes("\0")) return false;
      return /^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE\s+svg[\s\S]*?>\s*)?<svg[\s>]/i.test(
        head,
      );
    }
    default:
      return false;
  }
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const rec = error as { status?: unknown; code?: unknown; message?: unknown };
  if (rec.status === 404) return true;
  if (typeof rec.code === "string" && /not_found|enoent|never_attached/i.test(rec.code)) {
    return true;
  }
  if (typeof rec.message === "string" && /not found|enoent|no such file|never_attached/i.test(rec.message)) {
    return true;
  }
  return false;
}

/**
 * Create the Hono GET handler for `/media?threadId=...&src=...` backed by `bb.sdk.files.read`.
 */
export function createMediaRouteHandler(bb: BbPluginApi) {
  const contextCache = new Map<string, ThreadMediaContext>();

  async function resolveThreadContext(
    threadId: string,
    signal?: AbortSignal,
  ): Promise<ThreadMediaContext> {
    const now = Date.now();
    const cached = contextCache.get(threadId);
    if (cached && cached.expiresAt > now) return cached;

    const workspaceRoots: RootCandidate[] = [];
    let storageRoot: RootCandidate | null = null;
    let defaultHostId: string | null = null;

    const threadResult = await bb.sdk.threads.get({
      threadId,
      include: "environment",
      signal,
    });
    const env =
      "environment" in threadResult && threadResult.environment
        ? threadResult.environment
        : null;

    if (env && env.hostId && env.path) {
      workspaceRoots.push({ hostId: env.hostId, rootPath: env.path });
      defaultHostId = env.hostId;
    }

    // For hostless bb-harness threads (or multi-environment threads), also inspect linked environments.
    if (workspaceRoots.length === 0) {
      try {
        const linked = await bb.sdk.threads.experimental_environments.list({
          threadId,
          signal,
        });
        for (const link of linked.environments) {
          try {
            const linkedEnv = await bb.sdk.environments.get({
              environmentId: link.environmentId,
              signal,
            });
            if (linkedEnv.hostId && linkedEnv.path) {
              workspaceRoots.push({ hostId: linkedEnv.hostId, rootPath: linkedEnv.path });
              if (!defaultHostId) defaultHostId = linkedEnv.hostId;
            }
          } catch {
            // Skip unavailable linked environments.
          }
        }
      } catch {
        // Ignore if linked environments aren't supported/available.
      }
    }

    try {
      const loc = await bb.sdk.threads.storageLocation({ threadId, signal });
      if (loc.hostId && loc.storageRootPath) {
        storageRoot = { hostId: loc.hostId, rootPath: loc.storageRootPath };
        if (!defaultHostId) defaultHostId = loc.hostId;
      }
    } catch {
      // Server-only threads (e.g. bb-harness) have no $BB_THREAD_STORAGE.
    }

    const ctx: ThreadMediaContext = {
      expiresAt: now + CONTEXT_CACHE_TTL_MS,
      workspaceRoots,
      storageRoot,
      defaultHostId,
    };
    if (contextCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = contextCache.keys().next().value;
      if (oldest !== undefined) contextCache.delete(oldest);
    }
    contextCache.set(threadId, ctx);
    return ctx;
  }

  async function readConfined(
    root: RootCandidate,
    relativePath: string,
    signal?: AbortSignal,
  ) {
    const resolved = experimental_resolveHostPath({
      rootPath: root.rootPath,
      path: relativePath,
    });
    if (!resolved || !experimental_isHostPathWithin({ rootPath: root.rootPath, candidatePath: resolved })) {
      return null;
    }
    return bb.sdk.files.read({
      hostId: root.hostId,
      rootPath: root.rootPath,
      path: resolved,
      signal,
    });
  }

  return async function handleMediaRequest(c: {
    req: { query(name: string): string | undefined; header(name: string): string | undefined; raw: Request };
  }): Promise<Response> {
    const threadId = c.req.query("threadId")?.trim() ?? "";
    const rawSrc = c.req.query("src")?.trim() ?? "";
    if (!threadId || threadId.length > 256 || !rawSrc) {
      return errorResponse(400, "Missing threadId or src parameter.");
    }

    const parsed = parseMediaSource(rawSrc);
    if (!parsed) {
      return errorResponse(400, "Invalid image path.");
    }

    const pathForExt = parsed.kind === "host" ? parsed.absPath : parsed.relativePath;
    const ext = getExtension(pathForExt);
    const mime = IMAGE_MIME_BY_EXT[ext];
    if (!mime) {
      return errorResponse(415, "Only image files (.png, .jpg, .webp, .gif, .avif, .svg) are supported.");
    }

    const signal = c.req.raw.signal;
    let threadCtx: ThreadMediaContext;
    try {
      threadCtx = await resolveThreadContext(threadId, signal);
    } catch (error) {
      if (isNotFoundError(error)) {
        return errorResponse(404, "Thread not found.");
      }
      bb.log.warn(`Media thread lookup failed for ${threadId}: ${String(error)}`);
      return errorResponse(502, "Could not resolve thread environment.");
    }

    let fileResult: Awaited<ReturnType<typeof bb.sdk.files.read>> | null = null;
    let lastError: unknown = null;

    try {
      if (parsed.kind === "thread-storage") {
        if (!threadCtx.storageRoot) {
          return errorResponse(404, "Thread storage is not available for this thread.");
        }
        fileResult = await readConfined(threadCtx.storageRoot, parsed.relativePath, signal);
      } else if (parsed.kind === "workspace") {
        for (const root of threadCtx.workspaceRoots) {
          try {
            fileResult = await readConfined(root, parsed.relativePath, signal);
            if (fileResult) break;
          } catch (error) {
            lastError = error;
            if (!isNotFoundError(error)) throw error;
          }
        }
      } else if (parsed.kind === "relative") {
        for (const root of threadCtx.workspaceRoots) {
          try {
            fileResult = await readConfined(root, parsed.relativePath, signal);
            if (fileResult) break;
          } catch (error) {
            lastError = error;
            if (!isNotFoundError(error)) throw error;
          }
        }
        if (!fileResult && threadCtx.storageRoot) {
          try {
            fileResult = await readConfined(threadCtx.storageRoot, parsed.relativePath, signal);
          } catch (error) {
            lastError = error;
            if (!isNotFoundError(error)) throw error;
          }
        }
      } else {
        // Explicit host path: pass rootPath when the file lies inside a known thread root.
        const hostId = parsed.hostId ?? threadCtx.defaultHostId ?? undefined;
        const matchingRoot =
          threadCtx.workspaceRoots.find(
            (r) =>
              (!hostId || r.hostId === hostId) &&
              experimental_isHostPathWithin({ rootPath: r.rootPath, candidatePath: parsed.absPath }),
          ) ??
          (threadCtx.storageRoot &&
          (!hostId || threadCtx.storageRoot.hostId === hostId) &&
          experimental_isHostPathWithin({
            rootPath: threadCtx.storageRoot.rootPath,
            candidatePath: parsed.absPath,
          })
            ? threadCtx.storageRoot
            : null);

        fileResult = await bb.sdk.files.read({
          ...(hostId ? { hostId } : {}),
          ...(matchingRoot ? { rootPath: matchingRoot.rootPath } : {}),
          path: parsed.absPath,
          signal,
        });
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        return errorResponse(404, "Image file not found.");
      }
      const status =
        error && typeof error === "object" && "status" in error && typeof error.status === "number"
          ? error.status
          : 502;
      if (status === 413) return errorResponse(413, "Image file is too large.");
      bb.log.warn(`Media read failed for ${rawSrc}: ${String(error)}`);
      return errorResponse(status >= 400 && status < 600 ? status : 502, "Could not load image.");
    }

    if (!fileResult) {
      if (lastError && !isNotFoundError(lastError)) {
        return errorResponse(502, "Could not load image.");
      }
      return errorResponse(404, "Image file not found.");
    }

    const etag = `"${fileResult.sha256}"`;
    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch && ifNoneMatch.split(",").map((s) => s.trim()).includes(etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          etag,
          "cache-control": "private, max-age=60, must-revalidate",
          "x-content-type-options": "nosniff",
        },
      });
    }

    const bytes = Buffer.from(
      fileResult.content,
      fileResult.contentEncoding === "base64" ? "base64" : "utf8",
    );
    if (!verifyImageMagicBytes(bytes, mime)) {
      return errorResponse(415, "File contents do not match an allowed image format.");
    }

    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": mime,
        "content-length": String(bytes.byteLength),
        etag,
        "cache-control": "private, max-age=60, must-revalidate",
        "x-content-type-options": "nosniff",
        "content-security-policy":
          "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      },
    });
  };
}
