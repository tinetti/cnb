# Context Map: site-refresh

**Phase**: 2
**Gates**: 5/5 ready
**Verdict**: GO

## Spec corrections
- `fetchMock` is not exported by the installed vitest pool (0.23.0): stub with `vi.spyOn(globalThis, "fetch")`.
- `test/setup.ts` must delete `posts` before `players` (foreign key).
- `test/env.d.ts` needs `ADMIN_CODE`; `public/site.css` needs feed styles.
- `page()` hardcodes the contest h1 and `fail()` links to `/topnerd2026`: both need a parameter, defaults unchanged.

## Key patterns
- Router in `src/index.ts` `handle()`: feed branch goes before the `kind !== "topnerd2026"` 404.
- Upload: `addCar`. Image streaming: the `img` route. Group code and player check: end of `handle()`.
- Tests: `test/garage.test.ts`; helpers `req()`, `png()`, `auth()`.

## Dependencies
- `/feed.json` is consumed by phase 3's pins strip.

## Conventions
- Work on `main`; every commit deploys. `esc()` every user value. `fail()` for form errors, `text("Not found", 404)` for routes.

## Risks
- SVG uploads would be stored XSS. Photo GPS EXIF would be public. ADMIN_CODE and the migration must precede the commit.
- Do not sweep John's uncommitted files into the commit.
