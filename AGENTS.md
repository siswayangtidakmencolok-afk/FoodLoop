<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## FoodLoop project rules

Before working, read `docs/foodloop/` (README, ROADMAP, PHASES, AI_GUIDE). Work on one small
task per request, stay inside the current phase, run `npx tsc --noEmit`, `npm run lint` and
`npm run build` before claiming success, and log notable changes in `docs/foodloop/CHANGELOG.md`.
Never put secrets in the repo or in `NEXT_PUBLIC_` variables.
AI/RAG claims need live evidence (see `docs/foodloop/AI-INTEGRATION.md`): a Playground answer or a
successful fallback is not proof that retrieval or the primary provider works. Before committing, check
`git status` for untracked files that committed code imports.
