# Car Nerd Buddies Site Refresh Contract

**Created**: 2026-12-21
**Readiness**: All 5 gates ready
**Status**: Approved
**Approval**: Interactive review
**Supersedes**: None

## Problem Statement

carnerdbuddies.com looks like a template: the home page has placeholder buddies, and the contest pages use a different bare-bones style. For a site run by a software engineer it should look finished.

The group's car photos sit unsorted in John's camera roll, and the videos and articles they share have nowhere to live. There's no shared place to collect them.

## Goals

1. One shared stylesheet (public/site.css) styles the home page, the feed and the contest pages
2. Home page shows real buddies and their cars, with no placeholder text, plus a strip of the 6 latest pins
3. Public /feed shows a masonry wall of posts (image, YouTube embed or link card) filterable by tag
4. Anyone with the group code can post one or many images, or a link, with tags; the poster or the admin can delete a post

## Success Criteria

- [ ] Full test suite passes — check: `npm test` → exits 0
- [ ] Feed tests cover upload, tags, delete auth, YouTube embed and OG card (incl. fallback) — check: `for t in upload tag delete youtube og; do grep -q "describe(\"$t" test/feed.test.ts || exit 1; done && npx vitest run test/feed.test.ts` → exits 0
- [ ] Placeholders replaced by at least 3 real buddy cards — check: `! grep -q "Buddy One" public/index.html && test $(grep -o "class=\"card buddy" public/index.html | wc -l) -ge 3` → exits 0
- [ ] Home has the latest-pins strip wired to /feed.json — check: `grep -q "id=\"pins\"" public/index.html && grep -q /feed.json public/index.html` → exits 0
- [ ] Home drops inline styles for the shared stylesheet — check: `! grep -q "<style" public/index.html && grep -q "href=\"/site.css\"" public/index.html` → exits 0
- [ ] Live feed and contest pages render the shared stylesheet (after deploy + remote migration) — check: `curl -sf https://carnerdbuddies.com/feed | grep -q "href=\"/site.css\"" && curl -sf https://carnerdbuddies.com/topnerd2026 | grep -q "href=\"/site.css\""` → exits 0
- [ ] Feed JSON is live and returns an array (smoke only) — check: `curl -sf https://carnerdbuddies.com/feed.json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.exit(Array.isArray(JSON.parse(s))?0:1))"` → exits 0
- [ ] Site looks professional on John's phone and the real flow works — judgment call: John opens home, /feed and /topnerd2026 on his phone, posts a batch of 10+ real photos, pins a YouTube and an article link, and deletes one of his posts

## Scope Boundaries

### In Scope

- public/site.css shared by home, feed and contest page() template — Consistent design is the 'professional' definition the user picked
- posts table (D1) + images in existing R2 bucket; GET /feed, GET /feed.json, GET /feed/img/:id, POST /feed, POST /feed/:id/delete — Core pin board
- Multi-select image upload (15MB each); client sends one POST per file so batches never hit the 100MB request cap — How John's phone photos get in
- YouTube embed; other links get an OpenGraph title/image card fetched once when pinned (3s timeout, falls back to plain link card, no retries; tests stub fetch) — User-chosen link rendering
- Tags on posts with ?tag= filter — User chose one tagged feed
- Delete by poster (group code + name) or ADMIN_CODE secret; admin path rejects when ADMIN_CODE is unset — User-chosen moderation
- Real buddy/car content in public/index.html + latest-6 pins strip via /feed.json — Removes placeholders

### Out of Scope

- Text-message trivia — Privacy risk on a public repo/site; needs LLM or hand authoring
- Boards / per-user collections — User chose a single tagged feed
- Individual accounts / public contributions — Group code model kept
- Bulk upload script — Multi-file picker covers it
- Instagram/TikTok/X embeds — YouTube + OG card chosen
- D1-backed editable profiles — Hand-edited HTML chosen

### Future Considerations

- Text-message trivia (needs a privacy decision first)

## Decisions Considered and Rejected

- **Public viewing, group-code posting** — rejected: Fully private / fully public with accounts. Matches existing contest auth; no moderation system needed
- **Single tagged feed** — rejected: Boards per person. One table, smallest useful Pinterest
- **Trivia out of scope** — rejected: Later phase or MVP. Private messages on a public repo; LLM/hand authoring cost
- **Professional = real content + one stylesheet** — rejected: Portfolio showcase / full rebrand. Smallest change that removes the template look
- **Multi-file upload in the feed form** — rejected: Local bulk script. One upload path for everyone; John curates an album in Photos
- **YouTube embed + OG card** — rejected: Plain links / embed every platform. Covers the common case; one fetch at pin time
- **Poster or admin deletes** — rejected: Admin only / no deletes. Buddies fix their own mistakes
- **Hand-edited home HTML with client-fetched pins strip** — rejected: D1 profiles / worker-rendered home. Home stays a static asset
- **Provision ADMIN_CODE (Env, vitest binding, wrangler secret) and apply remote migration before the feed commit** — rejected: Ship feed code and set up secret/migration afterward. Critic: every commit deploys immediately, so admin delete and /feed would be broken live
- **One POST per file from the client** — rejected: All selected files in one multipart POST. Critic: Workers 100MB body cap breaks a batch of 7+ phone photos
- **OG fetch: 3s timeout, plain-card fallback, stubbed in tests** — rejected: Unbounded fetch hitting the network in tests. Critic: external sites fail/block; tests must be hermetic
- **Positive structural checks (buddy card count, pins id, rendered site.css link)** — rejected: Negated grep / any-mention grep. Critic: original checks could pass without the work being done

## Execution Plan

_Added during Phase 5 handoff. Pick up this contract cold and know exactly how to execute._

### Dependency Graph

```
Shared design
  └── Feed  (blocked by Shared design)
        └── Home content + pins strip  (blocked by Feed, Content from John)
Content from John
```

### Execution Steps

**Run the project** (recommended) — autopilot reads this contract, plans dependency waves, runs independent phases in parallel, and gates on failure:

```bash
/ideation:autopilot contract.md
```

**Or run it unattended** — a `/goal` is a durability wrapper around the same autopilot run: Claude re-checks the condition before it is allowed to stop, so failures get repaired and re-run. Generated by `contract-gen --print-goal`; this is the only copy of that string:

```
/goal Drive the Car Nerd Buddies Site Refresh contract (site-refresh) to completion with /ideation:autopilot.

1. Run `/ideation:autopilot contract.md`.
2. It dispatches a BACKGROUND workflow. Wait for the completion notification — never start a second autopilot run while one is in flight.
3. Then run the ideation plugin's `scripts/verify.mjs` against `contract-data.json` and leave its VERIFY line in the conversation. Resolve the plugin's install directory first — `${CLAUDE_PLUGIN_ROOT}/scripts/verify.mjs` is a placeholder, not a shell variable, and bash will not expand it. That line is the only evidence this goal is judged on.
4. If anything failed, fix the spec or the implementation and go back to step 1. Autopilot skips phases that already have commits.

Done when the most recent VERIFY line reads fail=0 and commits=3/3 — or when two consecutive VERIFY lines are identical and still failing, in which case name the failing checks and stop, because a contract whose checks have rotted must not trap the run.
```

**Or run phases manually** in dependency order:

**Strategy**: Sequential

1. **Phase 1** — Shared design _(blocking)_

   ```bash
   /ideation:execute-spec docs/ideation/site-refresh/spec-phase-1.md
   ```

2. **Phase 2** — Feed _(blocking)_

   ```bash
   /ideation:execute-spec docs/ideation/site-refresh/spec-phase-2.md
   ```

3. **Phase 3** — Content from John _(blocking)_

   ```bash
   # Review: Content from John
   ```

4. **Phase 4** — Home content + pins strip _(blocked by Feed, Content from John)_

   ```bash
   /ideation:execute-spec docs/ideation/site-refresh/spec-phase-3.md
   ```

---

_This contract was generated from brain dump input. Review and approve before proceeding to specification._
