# Implementation Spec: Shared Car Pool

**Contract**: ./contract.md
**Estimated Effort**: S

## Technical Approach

`entries.car_id` already references `cars(id)` with no same-owner rule, so pooling needs no migration. The contest page renders every saved car as radio choices in `#pool-form`, which posts to a new `POST /topnerd2026/entry`. That route checks the stage, group code and player, saves all three picks, sets the garage cookie and redirects to the garage as confirmation.

The contest form is the only picker. The garage's entry form and `garage/entry` action are removed. The garage shows the entry read-only.

## Decisions Considered and Rejected

- **Entries to Jan 3, voting to Jan 10** — rejected: Jan 1 and Jan 3; Jan 10 and Jan 17. Covers the holiday weekend with a full week to vote.
- **Pool shows cars only** — rejected: who saved it; names and pick counts. Keeps voting reasonably anonymous.
- **Anyone with the link can browse** — rejected: only after signing in. No step in front of the cars.
- **One form on the contest page** — rejected: browse there, pick in the garage. One page, one submit.
- **Keep today's category rule** — rejected: any car in any category. Short lists, no rule change.
- **Allow identical trios** — rejected: block exact copies. Nobody is turned away.
- **Entries point at the shared car row** — rejected: copying cars into each garage. No migration or duplicate images.
- **Contest form is the only entry picker** — rejected: a second picker in the garage. No goal needs it.
- **Ask John before clearing early votes** — rejected: silently keeping or deleting them. Votes are stored against a player and would carry over.
- **Build directly on main** — rejected: an isolation branch. CLAUDE.md requires main.

## Feedback Strategy

**Inner-loop command**: `npx vitest run test/pool.test.ts`
**Playground**: vitest against local D1 and R2, then `wrangler dev` for the phone layout.
**Why this approach**: Nearly everything is server-rendered HTML and routes the tests can call directly.

## File Changes

| File Path | Changes |
| --- | --- |
| `test/pool.test.ts` (new) | The pool cases named in the contract |
| `src/index.ts` | Pool form, entry route, public images, grouping, delete guard, auto-pick, read-only garage entry |
| `src/stage.ts` | New deadlines |
| `public/site.css` | Photo choices and sticky total |
| `test/helpers.ts` | New stage times; `enter()` replaces `saveEntry()` |
| `test/garage.test.ts`, `test/stages.test.ts` | Rewrite only tests of replaced behavior |
| `tsconfig.json` | Vite's `import.meta` types, to fix the existing typecheck error |

## Implementation Details

### Entry route and rules
- `ENTRY_CAR` selects `e.player_id`, so sets belong to the entrant.
- All three slots are required and distinct. `inEntrySlot` still decides category fit.
- Auto-pick's `NOT IN` looks only at that player's entry.
- Deleting is refused with 409 if another player's entry uses the car. Foreign keys cover the race.
- **Feedback loop**: `npx vitest run test/pool.test.ts`; try no cars, 2 picks, duplicate, wrong category, wrong code and closed stage.

### Pool form
- Ordered by price, so cars don't cluster by who saved them. X-factor keeps its category groups.
- With a valid garage cookie, the player and their current picks are preselected.
- A small inline script updates the total and disables an x-factor car already used above. The server remains the authority.
- **Feedback loop**: `wrangler dev`, phone and desktop widths, with 0 and 12 cars.

## Failure Modes

| Component | Failure | Trigger | Mitigation |
| --- | --- | --- | --- |
| Entry route | Car no longer exists | Deleted after the page loaded | 400, entry unchanged |
| Entry route | Overwrites an earlier entry | Resubmission | Stated on the page; picks preselected |
| Delete | Breaks another entry | Owner deletes a pooled car | 409 with an explanation |
| Pool form | Category has no cars | Empty pool | Says so and links to adding a car |

## Validation Commands

```bash
npm test
npx tsc --noEmit
```

After deploy: `curl -fsS https://carnerdbuddies.com/topnerd2026 | grep -c 'id="pool-form"'`, and fetch one `/img/` source from the page without a cookie.
