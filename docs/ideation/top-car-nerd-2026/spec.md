# Implementation Spec: Top Car Nerd 2026 - Phase 1

**Contract**: ./contract-data.json
**Estimated Effort**: M

## Technical Approach

One Cloudflare Worker (TypeScript) serving server-rendered HTML with inline CSS. D1 stores
players, picks and votes; R2 stores screenshots, served back through the Worker so visibility
rules apply. No frontend framework, no runtime deps.

The contest stage (`picks` | `voting` | `results`) is a pure function of an injected `now`
compared against two fixed deadlines (entries close 2026-12-27 23:59 ET = 2026-12-28T04:59:00Z;
votes close 2027-01-03 23:59 ET = 2027-01-04T04:59:00Z). The stage flips at exactly 23:59:00.000 ET.
The request handler takes `now` as a parameter so tests can drive every stage.

Update (shared code): there are no per-player links and no admin page. `/topnerd2026` is a public,
read-only, stage-aware view for everyone. Submitting picks or voting requires choosing your name
from the player dropdown plus the shared group code, compared in constant time against the
`GROUP_CODE` Worker secret (wrong/missing → 403, nothing saved; unknown player → 400). The static
home page `public/index.html` stays at `/` and links to `/topnerd2026`. Players are still seeded by
`scripts/seed.ts` (its `token` column is now unused).

## Decisions Considered and Rejected

- **One vote per person for best set, no self-vote** — rejected: Ranked sets / per-car scoring. Simplest, clear for 7-15 people
- **Secret personal links** — rejected: Shared passcode; real accounts. Prevents impersonation with zero login friction
- **Picks hidden until entries close; anonymous sets during voting** — rejected: Visible as submitted; names during voting. No copying, vote on cars not friends
- **Fixed deadlines** — rejected: Admin advance buttons. User choice
- **Required screenshot upload, optional URL** — rejected: Pasted image URL. Evidence survives listing removal
- **$150k total cap displayed, not enforced** — rejected: Per-car or enforced cap. User choice
- **Co-champions on tie** — rejected: Runoff; admin tiebreak. No extra code
- **Admin page lists links** — rejected: Email delivery. No email setup needed tonight
- **Live check hits a D1-backed route plus an authed form probe** — rejected: curl / returns 200. Critic: placeholder page would pass
- **Player tokens seeded into D1, admin token as wrangler secret** — rejected: Tokens in committed config. Critic: committed tokens allow impersonation
- **DNS record removal is an explicit human gate before deploy** — rejected: Implicit note in phase. Critic: custom domain bind fails otherwise
- **Host on Cloudflare Workers + D1 + R2** — rejected: Home PC (tinetti.net); DigitalOcean droplet. Fastest to launch tonight, free, no server to keep up during deadlines

## Feedback Strategy

**Inner-loop command**: `npm test`

**Playground**: vitest with `@cloudflare/vitest-pool-workers` (real D1 + R2 in workerd, migrations applied per run).

**Why this approach**: all rules live in the request handler and are observable through HTTP responses, so an in-workerd test suite is the tightest loop.

## File Changes

### New Files

| File Path | Purpose |
| --- | --- |
| `package.json` | scripts (`test`, `deploy`), dev deps |
| `tsconfig.json` | strict TS config |
| `vitest.config.ts` | workers pool, applies D1 migrations |
| `migrations/0001_init.sql` | players, picks, votes tables |
| `src/index.ts` | router + handlers + HTML |
| `src/stage.ts` | deadlines and `stageAt(now)` |
| `scripts/seed.ts` | emits INSERT SQL with random tokens (output gitignored) |
| `test/*.test.ts` | contract tests |
| `.gitignore` | node_modules, .wrangler, .admin-token, .test-token, seed output |

### Modified Files

| File Path | Changes |
| --- | --- |
| `wrangler.jsonc` | add `main`, D1 + R2 bindings; drop `assets`; keep custom_domain routes |

### Deleted Files

| File Path | Reason |
| --- | --- |
| `public/index.html` | placeholder replaced by the Worker |

## Implementation Details

- `GET /p/:token` — unknown token 404. Picks stage: `form id="picks-form"` (multipart) for 3 cars
  (name required, screenshot required on first save — image/*, <=5MB, price number, URL optional),
  running total vs $150,000 shown as "over"/"under". Voting stage: anonymous Set A, B, C... ordered
  by player id; vote radio buttons (own set disabled). Results stage: names, counts, champion(s).
- `POST /p/:token/picks/:slot` — picks stage only; saves one car (slot 0–2). A set counts once all 3 are saved.
- `POST /p/:token/vote` — voting stage only; upsert (latest wins); own set → 400.
- `GET /img/:pickId/:token` — owner any time; others only after entries close.
- `GET /admin/:token` — constant-time compare against `ADMIN_TOKEN`; lists full links + status.

### Shared-code model (supersedes the token routes above)

- `GET /topnerd2026` — picks stage: players + who submitted (no cars), "Need ideas?" box with 3 random
  cars from `src/ideas.ts` totalling <= $150k, picks form. Voting: anonymous sets + who voted.
  Results: names, counts, co-champions.
- `POST /topnerd2026/garage` (`player` + `code`) — sets an HttpOnly `garage` cookie with the player's token and 303s to the garage.
  `POST /topnerd2026/vote` uses `player` + `code` directly.
- `GET /topnerd2026/garage` (cookie) — the player's saved cars (`cars`, any number per category), add form and
  "My entry" (one car per category, stored in `entries`). Actions, picks stage only: `POST .../garage/add`,
  `.../garage/delete` (`car`), `.../garage/entry` (`slot0`..`slot2`). A set counts once all 3 entry slots are filled.
- `GET /img/:carId` — owner (cookie) any time; everyone else only after entries close.
- Tests: `test/code.test.ts` replaces `auth.test.ts`; `test/ideas.test.ts` covers the picker.

## Testing Requirements

### `test/auth.test.ts`
- unknown player token returns 404
- POST picks with unknown token returns 404 and writes nothing
- POST vote with unknown token returns 404
- admin page rejects wrong token with 404
- admin page lists every player's full link

### `test/picks.test.ts`
- valid 3-car submission is saved and re-rendered
- pick without screenshot is rejected
- non-image or >5MB screenshot is rejected
- listing URL is optional
- total over $150k shows "over" but is still saved
- total under $150k shows "under"
- resubmitting replaces picks (editable until deadline)

### `test/stages.test.ts`
- stageAt: picks at 23:58:59.999 ET Dec 27, voting at 23:59:00.000 ET Dec 27
- stageAt: voting at 23:58:59.999 ET Jan 3, results at 23:59:00.000 ET Jan 3
- other players' picks and images hidden before entries close
- owner can always fetch own image
- voting page shows anonymous sets without names
- picks submission rejected after entries close
- results page reveals names after votes close

### `test/votes.test.ts`
- self-vote rejected
- latest vote wins (one counted vote per player)
- tie produces co-champions
- vote rejected outside voting stage

## Failure Modes

| Failure | Handling |
| --- | --- |
| Custom domain attach fails (error 100117, existing DNS records) | Human gate: delete A records, redeploy; workers.dev URL still works |
| Oversized / non-image upload | 400 with message; nothing written |
| Partial picks write | picks written in a single D1 batch |
| Token leak | per-player tokens are 128-bit random; admin token is a secret |
