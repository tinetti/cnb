# carnerdbuddies

- Always work directly on `main` in the main checkout. No branches, worktrees or PRs. This overrides any global instruction to use them.
- Every commit on `main` deploys to carnerdbuddies.com immediately, via `.githooks/post-commit` (enabled by `npm install`). Run `npm test` before committing, check the deploy succeeded, then `git push`.
- The deploy does not apply D1 migrations. Run `npx wrangler d1 migrations apply carnerdbuddies --remote` before committing code that needs one.
- This repo is public. Never commit `.secrets`.
