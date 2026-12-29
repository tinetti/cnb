# Multiple CarPool Entries Contract

**Created**: 2026-12-28
**Readiness**: All 5 gates ready
**Status**: Approved
**Approval**: Express — single consolidated confirmation, no per-artifact review
**Supersedes**: None

## Problem Statement

A CarPool 1 player can hold only one entry. Anyone with a second idea has to overwrite their first, because submitting again replaces the three cars they already picked.

Votes are stored against a person, not an entry, so several entries per person would be impossible to tell apart in voting and results. More sets with the same 7 voters would also make ties more common under one vote each.

## Goals

1. A player can save any number of 3-car garages and submit up to 5 of them, and can edit, submit, withdraw or delete each one until entries close on 2027-01-03 23:59 America/New_York
2. Each submitted garage is its own set in voting and results, and each voter ranks up to 3 sets that aren't theirs for 3, 2 and 1 points
3. The 2 entries already in the live database carry over as submitted garages

## Success Criteria

- [ ] Full test suite passes — check: `npm test` → exits 0
- [ ] Typecheck passes — check: `npx tsc --noEmit` → exits 0
- [ ] A player submits several different entries; each is listed in their garage with its total and appears as its own set in voting and results — check: `grep -q '^it("one player can submit several entries"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'one player can submit several entries'` → exits 0
- [ ] A player can save more than 5 garages, but submitting a 6th is rejected, whether from the picker or the garage page. Withdrawing or deleting a submitted one frees a place — check: `grep -q '^it("only 5 garages can be submitted"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'only 5 garages can be submitted'` → exits 0
- [ ] A saved garage that isn't submitted never appears in voting or results, can't receive votes, and doesn't mark its owner as submitted on the contest page — check: `grep -q '^it("saved garages do not compete"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'saved garages do not compete'` → exits 0
- [ ] Editing a submitted garage keeps it submitted, and editing a saved one keeps it saved — check: `grep -q '^it("editing keeps submitted status"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'editing keeps submitted status'` → exits 0
- [ ] A player cannot submit the same three cars twice, even with the sports car and x-factor swapped, whether by adding or editing. Saving an entry unchanged or swapping its own two cars is allowed, and another player can enter those cars — check: `grep -q '^it("same three cars rejected"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'same three cars rejected'` → exits 0
- [ ] Edit opens the picker with that entry's cars chosen, and saving changes that entry and no other — check: `grep -q '^it("editing changes only that entry"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'editing changes only that entry'` → exits 0
- [ ] Another player cannot edit or delete an entry, and nobody can once entries close — check: `grep -q '^it("only the owner can edit or delete an entry"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'only the owner can edit or delete an entry'` → exits 0
- [ ] Deleting one of two entries removes only that one; the other is unchanged and the cars stay in the pool — check: `grep -q '^it("deleting an entry leaves the others"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'deleting an entry leaves the others'` → exits 0
- [ ] A car used in any entry, including its owner's, cannot be deleted until it is out of every entry — check: `grep -q '^it("cars in an entry cannot be deleted"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'cars in an entry cannot be deleted'` → exits 0
- [ ] Saving a car in each category creates no entry — check: `grep -q '^it("adding cars does not create an entry"' test/entries.test.ts && npx vitest run test/entries.test.ts -t 'adding cars does not create an entry'` → exits 0
- [ ] 1st, 2nd and 3rd choices score 3, 2 and 1 points, and voting again replaces the whole ballot — check: `grep -q '^it("ranked ballot scores 3, 2 and 1"' test/votes.test.ts && npx vitest run test/votes.test.ts -t 'ranked ballot scores 3, 2 and 1'` → exits 0
- [ ] A ballot is rejected, leaving any saved ballot unchanged, if it has no 1st choice, ranks a set twice, includes the voter's own entry or names an unknown set; 2nd and 3rd are optional — check: `grep -q '^it("ballot validation"' test/votes.test.ts && npx vitest run test/votes.test.ts -t 'ballot validation'` → exits 0
- [ ] Equal points are decided by the number of 1st choices; if those are equal too, the sets are co-champions. Results show each set's points and 1st choices — check: `grep -q '^it("ties go to most 1st choices"' test/votes.test.ts && npx vitest run test/votes.test.ts -t 'ties go to most 1st choices'` → exits 0
- [ ] The voting page's sets show no owner name or player id, set order doesn't depend on who submitted or when and stays the same between page loads, and sets past Z have unique letters — check: `grep -q '^it("voting page hides owners"' test/votes.test.ts && npx vitest run test/votes.test.ts -t 'voting page hides owners'` → exits 0
- [ ] Starting from the schema at 0004 with two complete entries and one incomplete one, migration 0005 creates exactly two submitted garages with the same players and cars — check: `grep -q '^it("existing entries carry over"' test/migration.test.ts && npx vitest run test/migration.test.ts -t 'existing entries carry over'` → exits 0
- [ ] The live flow works on a phone — judgment call: John opens the live contest page on his phone, saves two garages, submits both, withdraws one, edits one, deletes one, and sees the list update each time
- [ ] The voting buttons are clear and a choice can be cleared — judgment call: John opens a local preview with sample sets and a locally changed, never committed, entry deadline, taps 1st, 2nd and 3rd on different sets, and clears one

## Scope Boundaries

### In Scope

- The picker offers Submit and Save for later; a player can save any number of garages and submit up to 5 — User choice: save multiple, submit 5
- One player can't enter the same three cars twice — A double submit would otherwise create a second identical entry that splits its own votes
- Voting sets are ordered by total price, each with a unique letter — Ordering by player would put one person's entries side by side and hint at who owns them; 7 players with 5 garages each can run past Z
- The garage page lists every garage with its total, whether it is submitted, and Edit, Delete and Submit or Withdraw, plus a count such as 2 of 5 submitted — User chose edit and delete; the status must be obvious so nobody forgets to submit
- Entries come only from the picker; automatic picks are removed — User choice; an automatic pick has no clear target once there are several entries
- A car in any saved or submitted garage can't be deleted, including your own — Every garage stays complete; the message says to change or delete the garage first
- 1st, 2nd and 3rd buttons under each set, with only 1st required and a tap to clear — User chose choosing next to the cars
- Results rank sets by points, then 1st choices, and show both — User chose the tie-break; showing both explains the order
- New tables for entries and ballots, with existing entries copied — Current tables allow one entry and one vote per player

### Out of Scope

- Saving unfinished garages with fewer than 3 cars — Not requested; every saved garage is ready to submit
- Submitting saved garages automatically when entries close — Submitting is the player's choice
- Combining a person's points across their entries — Each entry competes on its own
- Stopping one person from taking several top places, or a voter from ranking several sets by the same person — Owners are hidden during voting, and entries stand alone
- Changes to deadlines, category rules, the car pool or the $150k target — Not part of the request

### Future Considerations

- None.

## Decisions Considered and Rejected

- **Save any number of garages, submit up to 5** — rejected: Unlimited submissions; up to 3; up to 2. User first chose no limit, then changed it to 5 submitted with extra ones saved
- **Rank your top 3 for 3, 2 and 1 points** — rejected: One vote each; vote for any you like. User choice; separates close sets when there are many
- **Edit and delete each entry** — rejected: Delete only. Changing one car shouldn't mean picking all three again
- **Only a 1st choice is required** — rejected: All three required. Works even when fewer than three sets are available to a voter
- **Ties go to the most 1st choices, then co-champions** — rejected: Always co-champions. User choice; fewer shared wins
- **Remove automatic picks** — rejected: Keep them for the first entry. Every entry is deliberate and complete
- **Vote buttons on each set** — rejected: Dropdowns at the bottom. Choose while looking at the cars
- **Create new tables first and drop the old ones in a second migration after the deploy** — rejected: Replace the tables in one migration. Migrations run before the deploy, so replacing them would break the live site in between; the old entries table must still go, because its foreign keys would block deleting cars
- **Block one player from entering the same three cars twice** — rejected: Allow it and rely on Delete. Submitting twice by accident used to be harmless because it replaced the entry
- **Build directly on main** — rejected: An ideation/ isolation branch. The repo's CLAUDE.md requires working on main, where each commit deploys

## Execution Plan

_Added during Phase 5 handoff. Pick up this contract cold and know exactly how to execute._

### Dependency Graph

```
Multiple entries and ranked voting
```

### Execution Steps

**Run the project** (recommended) — autopilot reads this contract, plans dependency waves, runs independent phases in parallel, and gates on failure:

```bash
/ideation:autopilot docs/ideation/multiple-entries/contract.md
```

**Or run it unattended** — a `/goal` is a durability wrapper around the same autopilot run: Claude re-checks the condition before it is allowed to stop, so failures get repaired and re-run. Generated by `contract-gen --print-goal`; this is the only copy of that string:

```
/goal Drive the Multiple CarPool Entries contract (multiple-entries) to completion with /ideation:autopilot.

1. Run `/ideation:autopilot docs/ideation/multiple-entries/contract.md`.
2. It dispatches a BACKGROUND workflow. Wait for the completion notification — never start a second autopilot run while one is in flight.
3. Then run the ideation plugin's `scripts/verify.mjs` against `docs/ideation/multiple-entries/contract-data.json` and leave its VERIFY line in the conversation. Resolve the plugin's install directory first — `${CLAUDE_PLUGIN_ROOT}/scripts/verify.mjs` is a placeholder, not a shell variable, and bash will not expand it. That line is the only evidence this goal is judged on.
4. If anything failed, fix the spec or the implementation and go back to step 1. Autopilot skips phases that already have commits.

Done when the most recent VERIFY line reads fail=0 and commits=1/1 — or when two consecutive VERIFY lines are identical and still failing, in which case name the failing checks and stop, because a contract whose checks have rotted must not trap the run.
```

**Or run phases manually** in dependency order:

**Strategy**: Sequential

1. **Phase 1** — Multiple entries and ranked voting _(blocking)_

   ```bash
   /ideation:execute-spec docs/ideation/multiple-entries/spec.md
   ```

---

_This contract was generated from brain dump input. Review and approve before proceeding to specification._
