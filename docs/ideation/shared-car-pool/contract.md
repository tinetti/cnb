# Shared Car Pool Contract

**Created**: 2026-12-28
**Readiness**: All 5 gates ready
**Status**: Approved
**Approval**: Interactive review
**Supersedes**: None

## Problem Statement

Only Johnny and Austin entered Top Car Nerd 2026 before entries closed on Dec 27. The other five players never saved a car. With two sets, the two entrants can only vote for each other.

Entering today means finding three listings and, for each one, typing a name and price and uploading a screenshot. That is a lot of work for a casual participant. Twelve cars are already saved, but only their owners can enter them.

## Goals

1. A player with an empty garage can submit a complete 3-car entry from one form on the contest page, with no uploads
2. Every saved car, existing and new, is in the shared pool and visible to anyone while entries are open, without showing on the page who saved it or who entered it
3. Entries reopen until 2027-01-03 23:59 America/New_York and voting runs until 2027-01-10 23:59 America/New_York

## Success Criteria

- [ ] Full test suite passes. Only tests for replaced behavior are rewritten: the old deadlines, no cars on the public entries page, rejecting another player's car, hiding images during entries, and the garage entry form — check: `npm test` → exits 0
- [ ] Typecheck passes (it fails on main today at test/stages.test.ts:57) — check: `npx tsc --noEmit` → exits 0
- [ ] A player with no saved cars submits three pooled cars using the action and field names in the rendered form, and they appear as that player's own set in voting and results — check: `grep -q 'enters with only pooled cars' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'enters with only pooled cars'` → exits 0
- [ ] During entries, with no cookie, every saved car is in the pool form and its image loads; each car's markup has no player name or player id — check: `grep -q 'pool is public and nameless' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'pool is public and nameless'` → exits 0
- [ ] The contest form rejects a wrong group code, fewer than 3 cars, the same car twice and a car in the wrong category; once entries close it returns 403, leaves entries unchanged and is no longer shown — check: `grep -q 'contest form validation' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'contest form validation'` → exits 0
- [ ] Submitting again replaces the whole entry, and a signed-in player's current picks are preselected — check: `grep -q 'resubmitting replaces the entry' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'resubmitting replaces the entry'` → exits 0
- [ ] A car in another player's entry cannot be deleted by the person who saved it — check: `grep -q 'cannot delete a car someone else entered' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'cannot delete a car someone else entered'` → exits 0
- [ ] Automatic picks still work for a car that another player has entered — check: `grep -q 'auto-pick ignores other entries' test/pool.test.ts && npx vitest run test/pool.test.ts -t 'auto-pick ignores other entries'` → exits 0
- [ ] Stages switch exactly at 2027-01-03 23:59 ET and 2027-01-10 23:59 ET — check: `grep -q 'Jan 10' test/stages.test.ts && npx vitest run test/stages.test.ts` → exits 0
- [ ] The live form works on a phone — judgment call: John opens the live contest page on his phone, checks the photos, running total and preselected picks, submits his entry and sees it saved

## Scope Boundaries

### In Scope

- Contest page form: pooled cars with photo, price and listing under each category, a running total against $150k, then name, group code and one submit; a signed-in player's current picks are preselected, and the page says submitting replaces any earlier entry — User chose one form on the contest page
- All saved cars are pooled automatically with images served publicly during entries; entries may use any pooled car — The core request; entries already reference cars by id, so no migration
- Voting sets grouped by the entrant instead of the person who saved the car — Pooled picks would otherwise land in the wrong set
- Garage page keeps add and delete, and shows the current entry read-only with a link to the contest form — One picker instead of two; the old form would erase pooled picks on save
- Automatic picks check only that player's own entry — Someone else entering your car must not stop it being picked for you
- Refuse to delete a car that is in another player's entry — Deleting it would silently break their entry
- New deadlines and updated page copy — Entries are closed, and the page promises nobody sees cars until the deadline

### Out of Scope

- Showing who saved a car, or pick counts — User chose cars only; names would hint at who owns a set
- Blocking identical trios — User chose to allow them
- Any car in any category — User kept today's category rule
- Making the screenshot optional or scraping listings — Pooled cars already need no upload
- Reminders or notifications — John can nudge the group chat
- Hiding owners from someone who reads the voting page's source — Already possible today: player ids are in the vote form and the name list. Accepted for a contest among friends

### Future Considerations

- None.

## Decisions Considered and Rejected

- **Entries to Jan 3, voting to Jan 10** — rejected: Jan 1 and Jan 3; Jan 10 and Jan 17. Covers the holiday weekend with a full week to vote, without a deadline that is easy to put off
- **Pool shows cars only** — rejected: Show who saved it; show names and pick counts. Keeps voting reasonably anonymous
- **Anyone with the link can browse the pool** — rejected: Only after signing in. No step in front of the cars; the group code is needed only to submit
- **One form on the contest page** — rejected: Browse there, then pick in the garage. One page and one submit
- **Keep today's category rule** — rejected: Any car in any category. Short lists and no rule change
- **Allow identical trios** — rejected: Block exact copies. User choice; nobody is turned away
- **Entries point at the shared car row** — rejected: Copy the car into each player's garage. No migration, duplicate rows or duplicate images
- **Build directly on main** — rejected: An ideation/ isolation branch. The repo's CLAUDE.md requires working on main, where each commit deploys
- **Contest form is the only entry picker** — rejected: Keeping a second picker on the garage page. Two critics noted no goal needs it; preselected picks keep editing easy
- **Ask John before clearing any votes cast before the site reopens** — rejected: Silently keeping or deleting them. A vote is stored against a player, so it would carry over to whatever that player enters later

## Execution Plan

_Added during Phase 5 handoff. Pick up this contract cold and know exactly how to execute._

### Dependency Graph

```
Shared pool and reopened entries
```

### Execution Steps

**Run the project** (recommended) — autopilot reads this contract, plans dependency waves, runs independent phases in parallel, and gates on failure:

```bash
/ideation:autopilot docs/ideation/shared-car-pool/contract.md
```

**Or run it unattended** — a `/goal` is a durability wrapper around the same autopilot run: Claude re-checks the condition before it is allowed to stop, so failures get repaired and re-run. Generated by `contract-gen --print-goal`; this is the only copy of that string:

```
/goal Drive the Shared Car Pool contract (shared-car-pool) to completion with /ideation:autopilot.

1. Run `/ideation:autopilot docs/ideation/shared-car-pool/contract.md`.
2. It dispatches a BACKGROUND workflow. Wait for the completion notification — never start a second autopilot run while one is in flight.
3. Then run the ideation plugin's `scripts/verify.mjs` against `docs/ideation/shared-car-pool/contract-data.json` and leave its VERIFY line in the conversation. Resolve the plugin's install directory first — `${CLAUDE_PLUGIN_ROOT}/scripts/verify.mjs` is a placeholder, not a shell variable, and bash will not expand it. That line is the only evidence this goal is judged on.
4. If anything failed, fix the spec or the implementation and go back to step 1. Autopilot skips phases that already have commits.

Done when the most recent VERIFY line reads fail=0 and commits=1/1 — or when two consecutive VERIFY lines are identical and still failing, in which case name the failing checks and stop, because a contract whose checks have rotted must not trap the run.
```

**Or run phases manually** in dependency order:

**Strategy**: Sequential

1. **Phase 1** — Shared pool and reopened entries _(blocking)_

   ```bash
   /ideation:execute-spec docs/ideation/shared-car-pool/spec.md
   ```

---

_This contract was generated from brain dump input. Review and approve before proceeding to specification._
