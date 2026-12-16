const SAFE_REMOTE_RE = /^https:\/\//i;
const LOOPBACK_HTTP_RE = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i;
const FORBIDDEN_SCHEME_RE = /^(?:javascript|vbscript|data|blob|file):/i;

/**
 * Resolve an authored image `src` into a safe browser URL for `<img src>`:
 * - `https://...` (and loopback `http://`) load directly.
 * - `javascript:`, `data:`, `blob:`, `file:` are rejected (returns null).
 * - Everything else (workspace-relative, `thread-storage:...`, `host:<id>:/...`,
 *   `/abs/path`) routes through this plugin's authenticated `/http/media` proxy.
 */
export function resolveDecisionImageUrl(
  rawSrc: string,
  pluginId: string,
  threadId: string,
): { url: string; remote: boolean } | null {
  const src = rawSrc.trim();
  if (!src || src.length > 2000) return null;
  if (FORBIDDEN_SCHEME_RE.test(src)) return null;

  if (SAFE_REMOTE_RE.test(src) || LOOPBACK_HTTP_RE.test(src)) {
    return { url: src, remote: true };
  }

  // Reject other arbitrary schemes (e.g. ftp:, custom:) except our known prefixes.
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(src) &&
    !/^(?:workspace|thread-storage|host|env):/i.test(src) &&
    !/^[a-z]:[\\/]/i.test(src)
  ) {
    return null;
  }

  const params = new URLSearchParams({ threadId, src });
  return {
    url: `/api/v1/plugins/${encodeURIComponent(pluginId)}/http/media?${params.toString()}`,
    remote: false,
  };
}
