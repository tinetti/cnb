# Spec: Feed Photo Locations

## Approach
Parse GPS from the uploaded JPEG's EXIF (APP1) in the Worker on upload, store `lat`/`lng` on `posts`, and render a Google Maps link under image posts that have them. `feed.json` gains `lat`/`lng`.

## File changes
| File | Change |
| --- | --- |
| `src/exif.ts` | new: `gps(bytes): {lat,lng} \| null`, JPEG only, any parse error → null |
| `migrations/0004_post_location.sql` | new: `posts.lat REAL`, `posts.lng REAL` |
| `src/feed.ts` | parse on upload, insert lat/lng, render link, add to feed.json |
| `test/exif.test.ts`, `test/feed.test.ts`, `test/helpers.ts` | tests + GPS JPEG builder |

## Feedback strategy
Inner loop: `npx vitest run test/exif.test.ts test/feed.test.ts`.

## Failure modes
| Component | Failure | Mitigation |
| --- | --- | --- |
| parser | truncated/garbage bytes, PNG, HEIC | try/catch + non-finite check → null, post still succeeds |
| parser | 0/0 rationals (no fix) | NaN → null |

## Validation
`npm test`; `npx wrangler d1 migrations apply carnerdbuddies --remote` before commit.

## Decisions considered and rejected
See contract: device GPS, place names, rounding, embedded map, parse-on-render, exifr dependency, backfill (no existing photos).
