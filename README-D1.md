# Private shared Avon tour notes

This staging branch is **not production-ready until the Cloudflare account owner creates and binds a free D1 database and sets a private Worker secret**. Production remains on the original static main branch.

## Provision in Cloudflare
1. Open Cloudflare dashboard > Storage & databases > D1 > Create database. Name it `avon-tour-notes` and choose a free-plan database.
2. Copy the database UUID (not a password) from the database details. Do not include personal notes, exported backups, or credentials in GitHub.
3. Copy `wrangler.example.jsonc` to `wrangler.jsonc` and replace only `REPLACE_WITH_DATABASE_UUID`. The Worker name remains `avonpreviews`, binding name `AVON_DB`. Confirm existing Git build settings deploy the Worker with this config (not an old assets-only command overriding the configured public directory).
4. In Workers & Pages > avonpreviews > Settings > Variables and Secrets, add the encrypted Worker secret `TOUR_CODE`. Use a randomly generated code of at least 24 characters, preferably 32 or more, and share only with the buyer privately. Never commit it to the repository or paste it in chat. Keep it in a password manager. Changing the secret revokes existing sessions.
5. Merge/deploy the configured branch only after reviewing the existing build settings and binding. No migration SQL needs to be run manually: the first successful login initializes the two tables and history triggers. No existing browser storage is touched by first login.
6. Verify that the site still shows all 11 listings, an unauthenticated request to /api/tour/state returns 401 (or 503 if misconfigured), and authenticated sign-in works. Test one disposable note from two devices before importing the real backup. The free plan's usage limits apply.

## Recover and migrate
- Keep the original Edge browser data plus the downloaded JSON and CSV backups. Don't clear browser storage.
- In Edge, unlock the private shared workspace with the access code. Choose **Upload existing device notes** to populate currently empty cloud fields; existing nonempty cloud fields are not overwritten.
- Or unlock on any device and use **Import notes** with the saved CSV or JSON. Import merges only nonempty source values into empty fields. Wait for the green/successful shared-cloud status after sync and export a fresh JSON.
- Open Chrome/Safari on the same URL, unlock with the same code, and compare notes against the original export. Both users can view and edit all note fields and favorites with the same code.
- A cloud edit uses an expected field revision; concurrent changes flag a conflict instead of silently replacing data. All accepted versions (including cleared fields) are retained in `note_history`. A cloud draft is kept separately from the original local-storage key until acknowledged. Keep regular external JSON backups.
- The site itself remains public; private note data is not part of the repository or static website, and the authenticated notes endpoints return no-store responses. A shared code grants access to all notes and should be shared only with the client. This is shared access, not per-person roles or authorship.

## Files and local tests
- `public/index.html`: client with original static listing content, town STR status, protected synchronization, exports, and non-destructive import.
- `worker.mjs`: Worker authentication and D1 APIs; parameterized SQL, field-revision protection, append-only history, no unauthenticated access.
- `wrangler.example.jsonc`: deployment template; copy to actual config with your D1 UUID.
- `test-worker.mjs`: Node v24 SQLite-backed logic tests. Run `node test-worker.mjs`. These tests simulate D1; production Cloudflare deployment still needs verification.
