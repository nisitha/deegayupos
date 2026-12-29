# Deegayu owner count release candidate

Base e215de74e7528c3e1ed05288158e899a7daac231. Local candidate only. No production approval implied.

## Workflow

Open Stock Count in the POS menu with an email/password Owner session. Select a branch, start or resume its count, search and enter quantities, then use Save. Changes are sent together. A second read checks every edited value and revision. Only verified saved edits persist across navigation. Offline edits from the old browser queue are not imported. Keep the original device available until old unsynced entries are checked. If a response is lost, use Reload to check values before entering them again.

Review changes fetches the saved count again. Update stock asks for a branch-specific confirmation. This closes the entire count, including items on other pages. Uncounted items are left alone. An explicit zero is a count. Conflicting or multiple active batches are recorded as excluded, never reconciled by this action. A closed shift and at least one eligible count are required. Stale quantities must be recounted. Earlier submitted counts can be reviewed directly or reopened. Earlier commits remain locked.

## Local verification

Use the locked workspace dependencies and a separate NODE_PATH containing @electric-sql/pglite 0.6.4 and playwright-core 1.66.1. From the release root in PowerShell with Chrome installed run

```powershell
pnpm --filter @pixelcraft/types build
pnpm --filter @pixelcraft/web exec tsc --noEmit --incremental false
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:54321'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='synthetic-test'
pnpm --filter @pixelcraft/web build
node tests/owner-count/db.cjs
node tests/owner-count/browser.cjs
```

Both scripts use synthetic fixtures in memory. The SQL file contains schema definitions only. Chrome runs the exported POS with simulated signed-in sessions. All requests are intercepted. Count RPCs reach the in-memory PostgreSQL engine. Other calls receive fixture responses. Tests cover desktop and mobile POS entry, three branches, saved draft verification, history, staff URL denial and RPC denial, stale inventory/version checks, an open shift, one-time posting, decimals, Modaka carry-forward, skips and rollback.

No real login, production permissions, physical device, multi-connection lock contention or complete retail day was tested. The browser build is test-only. Never upload it.

## Release after explicit Owner confirmation

1. Confirm production still matches e215de7 and the original count migration. Check for outstanding device edits and coordinate a short quiet window. Take a fresh restorable snapshot including count tables, privileges, functions, events, batches, movements and stock. Verify the enrolled Owner identity and check for new RPCs or grants since the baseline.
2. Apply only supabase/migrations/20261230100000_owner_physical_count.sql in one transaction with a short lock timeout. Never reapply the original migration. The original RPC moves into the private schema with client execution revoked. The new wrapper checks the active enrolled Owner. The additive exclusion flag and revised shift carry function support partial counts. No historical inventory is rewritten.
3. Verify staff denial, owner branch listing and session history using read-only checks. Publish the candidate branch through the existing release workflow with its production configuration. Verify build ID and POS navigation on a fresh browser load. Check the staff direct URL and the Owner read path. Never create test counts or post stock in production. Keep main and unrelated WIP separate.
4. Monitor errors, access grants and lock waits. The original short inventory locks apply during finalization. Review unresolved batch discrepancies separately. Integrate this change before any future deployment from main.

## Rollback

Before migration commit, roll back the transaction on any error. After commit, use supabase/rollback/owner_count_readonly.sql first, then restore the original e215de7 frontend if necessary. This intentionally pauses count writes while retaining Owner inspection from the previous frontend. The previous menu can appear for staff again but cannot retrieve counts. Keep exclusion markers, history and the safe shift trigger. Do not restore the old staff RPC permissions or reverse posted inventory automatically. To resume after fixing the issue, replace only the public wrapper from the candidate migration using CREATE OR REPLACE, verify its grants and reload the API schema. Do not repeat the schema move or column addition.
