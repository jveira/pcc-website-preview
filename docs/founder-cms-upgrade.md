# Founder CMS upgrade — staging handoff

Existing production baseline: bedad6d3d66f392fc1e4157ad6ebd8353b6f781e.
No public site content or templates changed by this branch.

## Credentials
Set CMS_EDITOR_KEY_HASHES in Vercel project environment variables to a JSON object mapping individual editor names to SHA-256 hex digests of cryptographically random editor keys. Never put raw credentials in the repository. Existing CMS_EDITOR_KEY/CMS_EDITOR_KEYS remain accepted for compatibility; remove them only after new individual keys are verified. Keep GITHUB_TOKEN, GITHUB_REPO and GITHUB_BRANCH configured as before. The token must be restricted to the PCC repo and only required contents/PR permissions.

## Workflow
Open /admin/, sign in with individual key, select Stories & films, choose the Enzo Petto story. Edit title, author, summary and content blocks. Language switching preserves pending edits. Use Preview draft, then publish after checking both languages and permission. Drafts are session-tab storage, not shared or server-persistent; photo uploads are staged in memory and must be published in the same session. Do not publish unapproved private images. The repository is public. Version history loads a previous content file into a draft; review before publishing.

## QA gate
- JS syntax and backend validation smoke tests passed locally against production Enzo and program data.
- Full browser QA not completed (local Chromium binary absent).
- Vercel authentication and existing production env not verified.
- Before merging test named login, existing login, EN/ES article edits, program narrative, team, record/language switch, media upload, local draft restore, stale-revision rejection, version history, CI build, deployment and live content.
- Do not merge until this passes. Check PR preview/staging; production pipeline currently auto-deploys main.
