# Implementation Plan: Launch readiness

**Branch**: `003-launch-readiness` (reviewed on `spec/003-launch-readiness`, code lands on `main`) | **Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md) (approved 2026-12-30)

## Summary

Add an AI consent step that the server enforces, move sign-in email to our own domain, give App Review a tightly limited way in, offer late drafts instead of dropping them, close interrupted scans, and measure the lite model on real receipts.

## Technical Context

Same stack as 001 (Expo, Supabase, Deno functions, Gemini). **No new dependencies.** One migration, one new Edge Function, one owner script.

- **Testing**: `node:test` for domain, Jest for UI, SQL tests, `deno test` against local Supabase.
- **Performance**: the consent check adds one indexed query to a scan. The 15 s p90 stays.
- **Unknowns left**: the domain and email provider (owner), and how the hosted project treats a trigger on `auth.users` (T038).

## Constitution Check

*Checked before research and again after design.*

| Principle | How the plan satisfies it | Status |
|---|---|---|
| I. User owns data | Consent is the user's to give and withdraw, is exported, and goes with the account. Notices match Google's terms (R1). Our own Gemini request log gets switched off. | ✅ |
| II. AI drafts, humans decide | A late draft is offered with the exact fields it would fill. Typed values are never changed, and nothing is saved without Save. | ✅ |
| III. Works without AI | Declining, revoking or a failed consent check all lead to manual entry. | ✅ |
| IV. Secure by default | Consent is checked on the server and refused if it can't be verified. Review access is off by default, expires, and opens one fixed account. Password sign-in is closed for everyone (R4). New tables have RLS. Secrets stay server-side. | ✅ with two items below |
| V. Test-first | SQL, function and domain tests come first and must fail first, including abuse tests for review access. | ✅ |
| VI. Simple for one person | No new services in the code or dependencies. The cascade is built only if it wins the evaluation. | ✅ with one item below |
| VII. Accessible, honest | "Allow" and "Not now" carry equal weight. The late offer is announced and doesn't move focus. Text goes in `en.json`. | ✅ |

**After design**: still passes. No amendment to the constitution is needed.

## Design

- **Consent**: `app/src/domain/consent.ts` decides ask, allow or manual. The scan screen shows `ConsentScreen` before the picker. Settings gets a "Read receipts with AI" switch. `extract-receipt` checks `has_ai_consent` before touching the file.
- **Review access**: `review-sign-in` plus `review-access.ts`. The sign-in screen shows a small "App Review sign-in" link on the email step only while `review_access_visible` is true. A job checks expiry every 5 minutes and closes access.
- **Email**: templates gain an "ignore this if you didn't ask" line and "Questions? Reply to this email", which avoids a hard-coded address. `authErrors.ts` maps send failures, limits and wrong codes to separate messages.
- **Late draft**: `lateDraft.ts` (`planLateFill`) drives both the offer text and the fill. `_form.tsx` tracks which fields the user touched. Accepting links the extraction, so corrections are still measured.
- **Interrupted scans**: `close_stale_extractions`, called by the scan function and the nightly sweep.
- **Evaluation**: `eval.ts` runs all three options on the same receipts and reports by receipt type.

## Standing check: the password trigger

The trigger sits on a table that Supabase owns, so an upgrade could drop it, bypass it or change the column. **Re-check it after every Supabase version change**: the CLI, the local images or the hosted project.

- **CI** runs the SQL test and a real sign-up and sign-in attempt against the pinned local stack (T041, T025). Upgrades are made by changing the pinned version, so the build tests them first.
- **CI can't see the hosted project**, which Supabase upgrades separately. After such an upgrade, repeat the password check there by hand (T038).

## Release order

1. Deploy the migration, then the functions, then the app. Nothing is live yet, so there is no old app to support.
2. The owner's steps (domain, DNS, Gemini logging, real receipts) can run in parallel.
3. Open review access just before submitting and close it after approval.

## Project Structure

```text
supabase/migrations/20261230000001_launch_readiness.sql       # new
supabase/tests/{ai_consent,review_access,stale_scans,no_password}.test.sql # new
.github/workflows/ci.yml                                      # job with the real Supabase stack
supabase/functions/review-sign-in/{index,handler,index.test}.ts # new
supabase/functions/extract-receipt/handler.ts                 # consent, stale scans
supabase/functions/export-data/handler.ts                     # ai_consents
supabase/functions/_shared/{errors,config,sweep}.ts           # changed
supabase/functions/_shared/ai/{eval,evalScore,cascade}.ts     # evaluation
supabase/scripts/review-access.ts                             # new
supabase/cron/review-access-expiry.sql                        # new
supabase/templates/*.html, supabase/config.toml               # changed
app/src/domain/{consent,lateDraft,authErrors}.ts              # new
app/src/features/scan/{ConsentScreen,LateDraftOffer}.tsx      # new
app/app/scan/{index,review}.tsx, app/app/record/_form.tsx     # changed
app/app/(tabs)/settings.tsx, app/app/(auth)/sign-in.tsx       # changed
app/app/legal/[doc].tsx                                       # AI notice
docs/ops/email.md, docs/app-store/review-notes.md             # new
```

## Complexity Tracking

| Item | Why it is needed | Simpler option rejected |
|---|---|---|
| A second way to sign in (`review-sign-in`) | The reviewer can't receive our code | Passwords or a fixed code weaken real accounts (R3) |
| A trigger on `auth.users` | Supabase can't switch passwords off separately from codes | Leaving it open breaks FR-015; the hook needs a higher plan (R4) |
| Switching off deletes the demo account | An issued token outlives a revoked session by up to an hour | Revoking sessions only misses SC-004 |
