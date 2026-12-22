# Implementation Spec: Car Nerd Buddies Site Refresh - Phase 2 (Feed)

**Contract**: ./contract.md
**Estimated Effort**: M

## Technical Approach

Add one `posts` table and feed routes to the existing `handle()` router in `src/index.ts` (add a `kind === "feed"` branch; split it into `src/feed.ts` if it grows past ~150 lines). Images go into the existing `SHOTS` R2 bucket under `feed/<uuid>`. Posting auth reuses the existing group-code and player check (`whoForm` + `timingSafeEqual`). Viewing is public.

A post is either an image or a link. For links, YouTube URLs (youtube.com/watch?v=, youtu.be/, /shorts/) are rendered as an `<iframe src="https://www.youtube-nocookie.com/embed/ID">`. Any other URL gets a single OpenGraph fetch when it's pinned (3s `AbortSignal.timeout`; parse `og:title` and `og:image` with a regex over the first ~64KB) and the results are stored in the row. On any failure the post falls back to a plain card showing the hostname plus the poster's caption. No retries.

The form uses `<input type=file multiple accept="image/*">`. A ~20-line inline script on `/feed` sends one `fetch` POST per file, so a batch never hits the Workers 100MB request limit. Without JS, the form still posts one file. The per-file cap is 15MB.

## Decisions Considered and Rejected

- **Public viewing, group-code posting**: rejected private / public with accounts.
- **Single tagged feed**: rejected boards per person.
- **Multi-file upload in the feed form**: rejected a local bulk script.
- **YouTube embed + OG card**: rejected plain links / embeds for every platform.
- **Poster or admin deletes**: rejected admin only / no deletes.
- **Provision ADMIN_CODE and remote migration before the feed commit**: rejected setting them up after shipping. Every commit deploys.
- **One POST per file**: rejected a single multipart POST, because of the 100MB body cap.
- **OG: 3s timeout, fallback, stubbed in tests**: rejected unbounded fetches and network access in tests.

## Pre-commit human steps (every commit deploys)
1. John: `npx wrangler secret put ADMIN_CODE`
2. `npx wrangler d1 migrations apply carnerdbuddies --remote`
3. Then commit, check the deploy, push.

## Feedback Strategy

**Inner-loop command**: `npx vitest run test/feed.test.ts`
**Playground**: the test suite; `npx wrangler dev` for the upload script and layout.
**Why this approach**: most of the logic is routing, auth and parsing, which tests cover tightly; the JS uploader needs a browser check.

## File Changes

### New Files
| File Path | Purpose |
| --- | --- |
| `migrations/0003_posts.sql` | `posts(id INTEGER PK, player_id INT NOT NULL REFERENCES players(id), kind TEXT CHECK(kind IN ('image','link')), image_key TEXT, url TEXT, title TEXT, og_image TEXT, caption TEXT, tags TEXT NOT NULL DEFAULT ',', created_at INTEGER NOT NULL)` + index on created_at |
| `test/feed.test.ts` | `describe("upload")`, `describe("tag")`, `describe("delete")`, `describe("youtube")`, `describe("og")` |

### Modified Files
| File Path | Changes |
| --- | --- |
| `src/index.ts` | `Env.ADMIN_CODE`; feed routes; nav link |
| `vitest.config.ts` | bindings add `ADMIN_CODE: "admin-code"` |
| `test/helpers.ts` | `postImage`, `postLink`, `deletePost` helpers |

## Implementation Details

Routes:
- `GET /feed?tag=x`: masonry via CSS `columns`, newest first, 60 per page (`?before=<id>` for "older"). Tag chips link to `?tag=`.
- `GET /feed.json`: `[{id, kind, url, title, image, caption, tags, author, created_at}]`, latest 30, `cache-control: public, max-age=60`.
- `GET /feed/img/:id`: streams from R2, `public, max-age=86400`.
- `POST /feed`: form fields `player, code, file | url, caption, tags`. Validation: wrong code → 403; unknown player → 400; the post must have exactly one of file or url (else 400); the file must be `image/*` and ≤ 15MB (else 413/400); the url must be http(s) (else 400). Tags are lowercased and split on comma or space, keeping `[a-z0-9-]` only, at most 5, stored as `,a,b,`. Respond 303 → `/feed` for form posts, or 201 JSON when `accept: application/json` (used by the uploader script).
- `POST /feed/:id/delete`: allowed when `code` is the group code and `player` matches the post owner, OR when `admin` equals `env.ADMIN_CODE` (rejected outright if `ADMIN_CODE` is empty). Deletes the R2 object too.

Pattern to follow: the `img` route and the group-code check in `src/index.ts` (around lines 196-226); the test style in `test/garage.test.ts`.

Write each describe block's failing tests before the code. Stub the OG fetch with `fetchMock` from `cloudflare:test` (activate it, call `disableNetConnect()`, intercept example.com) and cover the success, timeout or 500, and no-og-tags cases.

## Testing Requirements
| describe | Cases |
| --- | --- |
| upload | image post stored + served at /feed/img/:id; >15MB → 413; non-image → 400; bad code 403; both/neither file+url → 400 |
| tag | tags normalized; `?tag=jdm` filters; feed.json includes tags |
| delete | owner deletes; other player 403; admin code deletes; empty ADMIN_CODE never authorizes; R2 object gone |
| youtube | watch / youtu.be / shorts URLs → nocookie embed with the right id; non-YouTube is not embedded |
| og | title/image saved; fetch failure → plain card with hostname; `javascript:` url rejected |

## Failure Modes
| Component | Failure | Trigger | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| OG fetch | hang / block / huge page | hostile or slow site | slow post | 3s timeout, read ≤64KB, fallback card |
| OG image | hotlinked image breaks | origin blocks referrers | broken img | `referrerpolicy=no-referrer`, `onerror` hides it |
| XSS | caption/title/url injected | malicious input | script on site | `esc()` everything; only http(s) urls |
| Upload | HEIC not displayable | iPhone original | broken image | iOS Safari picker converts to JPEG; accept image/* and note it |
| Deploy | routes live before table | migration not applied | 500 on /feed | pre-commit steps above |
| Delete | partial (row gone, R2 kept) | R2 error | orphan object | delete R2 first, then the row |

## Validation Commands
- `npm test`
- `for t in upload tag delete youtube og; do grep -q "describe(\"$t" test/feed.test.ts || exit 1; done`
- After deploy: `curl -sf https://carnerdbuddies.com/feed | grep -q 'href="/site.css"'`
