# Implementation Spec: Car Nerd Buddies Site Refresh - Phase 1 (Shared design)

**Contract**: ./contract.md
**Estimated Effort**: S

## Technical Approach

Move the home page's inline `<style>` into `public/site.css`, served as a static asset by the existing `assets` binding. Link it from `public/index.html` and from the `page()` template in `src/index.ts`, replacing that template's inline styles. Extend the existing dark palette (`--bg/--fg/--accent/--card`) with the form, fieldset and button rules the contest needs, so all pages share the same header, nav and footer look. Add the shared header (logo + nav: Home, Feed, Top Car Nerd 2026) to `page()`. No build step, no framework.

## Decisions Considered and Rejected

- **Professional = real content + one stylesheet**: rejected portfolio showcase / full rebrand. Smallest change that removes the template look.
- **Hand-edited home HTML**: rejected D1 profiles / a worker-rendered home. Home stays a static asset.

## Feedback Strategy

**Inner-loop command**: `npm test`
**Playground**: `npx wrangler dev`, viewing `/` and `/topnerd2026` at 375px and desktop widths.
**Why this approach**: the change is visual; existing tests guard that contest markup (form ids, text) survives.

## File Changes

### New Files
| File Path | Purpose |
| --- | --- |
| `public/site.css` | Shared tokens, layout, header/nav/footer, cards, forms, buttons |

### Modified Files
| File Path | Changes |
| --- | --- |
| `public/index.html` | Remove `<style>`, add `<link rel="stylesheet" href="/site.css">`, add a Feed nav link |
| `src/index.ts` | `page()` links `/site.css`, drops inline CSS, renders the shared header/footer; keep `.over/.under` classes in the CSS |
| `test/stages.test.ts` (or a new small test) | Assert contest HTML contains `href="/site.css"` |

## Implementation Details

- Keep the existing class names used by the contest (`.set`, `.over`, `.under`, fieldset/label/input rules) so the contest's markup doesn't change.
- Use a mobile-first layout, a 960px max width, and visible focus outlines (accessibility).
- Test first: write the `site.css` assertion, watch it fail, then implement.

## Testing Requirements
| Test | Asserts |
| --- | --- |
| contest page links stylesheet | `GET /topnerd2026` HTML contains `href="/site.css"` |

## Failure Modes
| Component | Failure | Trigger | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| page() | CSS rule removed that the contest depends on | Overzealous cleanup | Ugly or unusable forms | Manual check at 375px in wrangler dev before commit |

## Validation Commands
- `npm test`
- `! grep -q '<style' public/index.html && grep -q 'href="/site.css"' public/index.html`
