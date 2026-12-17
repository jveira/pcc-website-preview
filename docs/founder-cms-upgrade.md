# PCC content editor

The editor accepts per-person keys only. Store the name-to-SHA256 digest map in the sensitive Vercel production variable CMS_EDITOR_KEY_HASHES. Generate each key from 32 random bytes and deliver privately. Remove a digest and redeploy to revoke a key. Retire older deployments when revoking access. Restrict the GitHub integration to this repository, contents and pull requests. Never give editors service tokens.

The API accepts English and Spanish stories, programs and people. Published files and photos enter a public repository. Tab drafts exclude photos. History restores a whole collection in one language. Check both languages before publishing.

The main deployment workflow must stay enabled. It builds and checks the bilingual pages, then publishes the commit identifier in published.txt alongside the site. The editor checks that identifier before claiming a live update. On timeout check Actions and the Vercel deployment before retrying.
