# Implementation Spec: Car Nerd Buddies Site Refresh - Phase 3 (Home content + pins strip)

**Contract**: ./contract.md
**Estimated Effort**: S
**Prereq (human gate)**: John supplies each buddy's name, car (year/make/model + one line) and one photo.

## Technical Approach

Replace the placeholder garage cards in `public/index.html` with one `<div class="card buddy">` per buddy, using John's content. Buddy photos go in `public/img/` (resized to ≤1600px wide JPEG, ~200KB each, with `loading="lazy"`, width/height set and real alt text). Add `<section id="pins">` with a ~15-line inline script that fetches `/feed.json`, renders the latest 6 as linked thumbnails (image posts → `/feed/img/:id`, links → og image or the title), and links to `/feed`. If the fetch fails the section stays hidden.

## Decisions Considered and Rejected

- **Hand-edited home HTML with a client-fetched pins strip**: rejected D1 profiles / a worker-rendered home.
- **Professional = real content + one stylesheet**: rejected portfolio / rebrand.
- **Positive structural checks**: rejected a negated grep alone.

## Feedback Strategy

**Inner-loop command**: `npx wrangler dev`, then load `/`
**Playground**: dev server with a few seeded posts.
**Why this approach**: this is static content plus a tiny client script; the browser is the check.

## File Changes
| File Path | Change |
| --- | --- |
| `public/index.html` | Real buddy cards; `#pins` section + script; Feed nav |
| `public/img/*.jpg` | Buddy photos (new) |
| `public/site.css` | `.buddy` and `#pins` grid styles |

## Implementation Details

- Build the DOM with `textContent` and `createElement`. Never use `innerHTML` with feed data (XSS).
- Keep the "What we do" section; cut it only if John asks.

## Testing Requirements
No unit tests (static HTML). Covered by the contract's grep checks and John's phone check.

## Failure Modes
| Component | Failure | Trigger | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| pins script | feed.json errors or is empty | outage or no posts | empty box | hide the section |
| photos | huge originals | phone files committed raw | slow page | resize before commit (`sips -Z 1600`) |

## Validation Commands
- `! grep -q 'Buddy One' public/index.html && test $(grep -o 'class="card buddy' public/index.html | wc -l) -ge 3`
- `grep -q 'id="pins"' public/index.html && grep -q /feed.json public/index.html`
