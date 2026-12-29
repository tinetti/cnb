# Implementation Spec: Multiple CarPool Entries

**Contract**: ./contract.md
**Estimated Effort**: M

## Technical Approach

A garage is one row holding its owner, three car ids and a `submitted` flag, so it is always complete. Voting and results read submitted garages. A ballot is up to three rows per voter, one per rank. The contest page stays the only picker; the garage page manages what has been saved.

## Decisions Considered and Rejected

- **Save any number of garages, submit up to 5** — rejected: Unlimited submissions; up to 3; up to 2. User first chose no limit, then changed it to 5 submitted with extra ones saved.
- **Rank your top 3 for 3, 2 and 1 points** — rejected: One vote each; vote for any you like. User choice; separates close sets when there are many.
- **Edit and delete each entry** — rejected: Delete only. Changing one car shouldn't mean picking all three again.
- **Only a 1st choice is required** — rejected: All three required. Works even when fewer than three sets are available to a voter.
- **Ties go to the most 1st choices, then co-champions** — rejected: Always co-champions. User choice; fewer shared wins.
- **Remove automatic picks** — rejected: Keep them for the first entry. Every entry is deliberate and complete.
- **Vote buttons on each set** — rejected: Dropdowns at the bottom. Choose while looking at the cars.
- **Create new tables first and drop the old ones in a second migration after the deploy** — rejected: Replace the tables in one migration. Migrations run before the deploy, so replacing them would break the live site in between; the old entries table must still go, because its foreign keys would block deleting cars.
- **Block one player from entering the same three cars twice** — rejected: Allow it and rely on Delete. Submitting twice by accident used to be harmless because it replaced the entry.
- **Build directly on main** — rejected: An ideation/ isolation branch. The repo's CLAUDE.md requires working on main, where each commit deploys.

## Feedback Strategy

**Inner-loop command**: `npx vitest run test/entries.test.ts test/votes.test.ts`
**Playground**: vitest against local D1 and R2, then `wrangler dev` for layout.
**Why this approach**: Nearly everything is server-rendered HTML and routes the tests call directly.

## File Changes

| File Path | Changes |
| --- | --- |
| `migrations/0005_garages.sql` (new) | `garages` and `ballots`; copy complete entries as submitted |
| `migrations/0006_drop_entries.sql` (new, second commit) | Drop `votes` and `entries` |
| `src/index.ts` | Garage storage and routes, picker modes, ballot, scoring |
| `public/site.css` | Rank buttons, garage actions |
| `test/entries.test.ts`, `test/migration.test.ts` (new) | Cases named in the contract |
| `test/votes.test.ts`, `test/pool.test.ts`, `test/garage.test.ts`, `test/stages.test.ts` | Rewrite only tests of replaced behavior |
| `test/helpers.ts`, `test/setup.ts` | Garage and ballot helpers; clean up the new tables |

## Implementation Details

### Saving a garage: `POST /carpool1/entry`
- Fields: `slot0`-`slot2`, `player`, `code`, `action` (`save`, anything else submits) and `garage` when editing.
- The duplicate check ignores order. It and the limit of 5 are conditions inside the one write, so simultaneous requests can't get past them.
- Editing keeps the submitted status. A garage that isn't the player's is rejected.
- **Feedback loop**: `npx vitest run test/entries.test.ts`; try 5 and 6 submitted, swapped cars, another player's garage and a closed stage.

### Managing garages: `POST /carpool1/garage/submit`, `/withdraw`, `/remove`
- Use the garage cookie, as adding and deleting cars do.
- `GET /carpool1?garage=ID#pool-form` opens the picker with that garage, only for its owner.
- Deleting a car is refused with 409 while any garage uses it.

### Voting and results
- Sets are ordered by total price, then cars. Letters run A to Z, then AA.
- Each set has radios `rank1`, `rank2` and `rank3`. A small script clears a tapped choice and stops a set holding two ranks. The server checks again.
- Saving replaces the voter's whole ballot in one batch.
- Points are 4 minus the rank. Order by points, then 1st choices. If one person owns every top set, name them once.
- **Feedback loop**: `npx vitest run test/votes.test.ts`; try only a 1st choice, a repeated set, own set, unknown or unsubmitted set, and both kinds of tie.

## Failure Modes

| Component | Failure | Trigger | Mitigation |
| --- | --- | --- | --- |
| Entry route | Second identical garage | Double tap | Rejected as a duplicate |
| Entry route | More than 5 submitted | Two tabs | Limit is part of the write |
| Garage page | Player forgets to submit | Save for later | Status on each garage and a count at the top |
| Rollout | Entry saved on the old code after the copy | Submitting mid-deploy | Compare and copy before 0006 |
| Rollout | Old foreign keys block deleting a car | Old table still present | Gone after 0006 |

## Validation Commands

```bash
npm test
npx tsc --noEmit
```

## Rollout

1. `npx wrangler d1 migrations apply carnerdbuddies --remote` with only 0005 pending, then commit straight away.
2. Check the deploy, then compare old and new:
   `SELECT e.player_id, group_concat(e.car_id) FROM (SELECT * FROM entries ORDER BY player_id, slot) e GROUP BY e.player_id` against `SELECT player_id, daily_id, sports_id, xfactor_id FROM garages`. Copy over anything missing, without overwriting newer edits.
3. Create 0006, test, apply and commit. Then push.

**Rollback**: until step 3 the old tables are untouched, so reverting the commit restores the old site.
