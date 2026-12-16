# AGENTS.md

Operating rules and navigation for coding agents in this repository.

## Hard Guardrails

- **No remote mutations without approval:** Never push, tag, create a `.changeset/*.md` release file, or run marketplace publication commands unless explicitly asked.
- **Releases use Changesets:** Everyday changes land on `main` and are verified by CI (`ci.yml`). Releases trigger **only** when a `.changeset/<kebab-name>.md` file lands on `main` and CI passes (`release.yml` bumps `package.json`, updates `CHANGELOG.md`, tags `vX.Y.Z`, and creates a GitHub Release). See `.changeset/README.md`.
- **Keep `dependencies` runtime-only:** `bb` installs git plugins with `npm install --omit=dev --omit=optional --ignore-scripts`. Never move runtime imports into `devDependencies`, and never put host-shimmed packages (`react`, `@get-bb/plugin-sdk`, `@radix-ui/*` shims, etc.) into `dependencies`.
- **Never test on the user's real bb server:** Use `pnpm check` or `scripts/sandbox.sh` for throwaway UI checks; never create test threads on the live bb instance.
- **No secrets or artifacts in Git:** Never commit `dist/`, `node_modules/`, `.sandbox/`, or `.env*`.

## Commands

| Task                        | Command                             |
| --------------------------- | ----------------------------------- |
| Full check (fast, offline)  | `pnpm check`                        |
| Format                      | `pnpm format`                       |
| Tests only                  | `pnpm test`                         |
| Typecheck only              | `pnpm typecheck`                    |
| Build plugin bundle         | `pnpm build` (`bb plugin build`)    |
| Sync SDK type pins          | `pnpm types` (`bb plugin types`)    |
| Marketplace preflight check | `bb plugin publish --check`         |
| Throwaway bb UI sandbox     | `sh scripts/sandbox.sh up` / `down` |

## Where Things Are

| Surface                           | Entry point                                                      |
| --------------------------------- | ---------------------------------------------------------------- |
| Server plugin, SQLite, `/media`   | `server.ts`, `lib/media-server.ts`                               |
| Shared RPC & realtime contract    | `contract.ts`                                                    |
| Frontend slot & code-fence render | `app.tsx`, `components/DecisionBlock.tsx`, `DecisionsBanner.tsx` |
| Parser, formatter, client store   | `lib/parser.ts`, `lib/format.ts`, `lib/store.ts`                 |
| Agent skill                       | `skills/inline-decisions/SKILL.md`                               |
| Tests                             | `server.test.ts`, `app.test.tsx`, `lib/*.test.ts`                |

## Verification Gate

1. **Always:** `pnpm check` must pass (format, type-aware lint, TypeScript 7 typecheck, Vitest suite, and changeset validation).
2. **Before release / install:** `pnpm build` (`bb plugin build`) and `bb plugin publish --check` must pass cleanly.
