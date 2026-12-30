# Tasks: Launch readiness

**Input**: `specs/003-launch-readiness/` (spec, plan, research, data-model, contracts).
**Status**: Approved 2026-12-30, with T041 added.
**Tests**: Test-first (constitution V). A test task comes before the code that makes it pass and must fail first.
**Format**: `- [ ] T### [P] [US#] Description with file path`. IDs are local to 003.

## Phase 1: Owner setup (can run in parallel with the code)

- [ ] T001 [US2] **Kutay buys the domain; then DNS (SPF, DKIM, DMARC) and sender verification.** Check that the App Store name is available first. Then set `EMAIL_DOMAIN`, add the DNS records the chosen email provider asks for, and verify the sender. Blocks T022 and the release, not local development.
- [ ] T002 [US1] Kutay: in AI Studio, for the production Gemini project, confirm billing is active and turn **Logs** off (research R1). Record the date in `docs/ops/gemini.md`.
- [ ] T003 [US5] Kutay: collect about 30 real receipts with permission that covers sending them to Google (001 T123).

## Phase 2: Foundation (blocks all stories)

- [ ] T004 [P] Write `supabase/tests/ai_consent.test.sql`: own rows only; no direct writes; newest row wins; an old version doesn't count; a version above the required one is refused; rows go with the account (FR-005 to FR-008).
- [ ] T005 [P] Write `supabase/tests/review_access.test.sql`: users and anon can't read or change either table; one row only; expiry needed and capped; attempt limits; closing deletes the demo user and writes the audit; no path returns another user (FR-014 to FR-018).
- [ ] T006 [P] Write `supabase/tests/stale_scans.test.sql`: a scan pending over 10 minutes closes and refunds once, in its own month; a newer one is left alone; a second run changes nothing (FR-024).
- [ ] T041 Write `supabase/tests/no_password.test.sql` (FR-015): the trigger exists and is enabled; inserting a user with a password, and setting one later, both leave no usable password. Then add a CI job in `.github/workflows/ci.yml` that starts the real local Supabase stack with a pinned CLI version and runs this test together with T025, which tries password sign-up and sign-in against the real Auth service. Either one failing fails the build. The existing `db-tests` job runs the SQL test too, but it uses plain Postgres without Auth, so on its own it can't catch a Supabase upgrade. (Written with T004–T006, before T007. The CI job goes green once T025 exists.)
- [ ] T007 Add `supabase/migrations/20261230000001_launch_readiness.sql` (data-model.md). Extend `supabase/tests/_stubs.sql` with `encrypted_password`. Apply with `supabase migration up`, not `db reset`. Regenerate `app/src/data/types.ts`.

## Phase 3: US1 — AI consent (P1)

- [ ] T008 [US1] Extend `supabase/functions/extract-receipt/index.test.ts`: without consent, with revoked or outdated consent, or when the check fails → 403 `consent_required`, provider never called, file not downloaded, no scan counted, no extraction row (SC-001). Existing tests grant consent first.
- [ ] T009 [US1] Implement the check in `extract-receipt/handler.ts` and the code in `_shared/errors.ts`; read `consent_version` in `_shared/config.ts`.
- [ ] T010 [P] [US1] Write `app/__tests__/domain/consent.test.ts` (never asked, granted, revoked, outdated, offline, AI off), then `app/src/domain/consent.ts`.
- [ ] T011 [US1] Write `app/__tests__/ui/ConsentScreen.test.tsx`: shown before the picker; every FR-002 point present; equal buttons, nothing pre-selected; Allow continues the scan; Not now opens manual entry; an offline Allow is not treated as consent.
- [ ] T012 [US1] Build `app/src/features/scan/ConsentScreen.tsx` and wire it into `app/app/scan/index.tsx`, including the server's `consent_required` with the chosen receipt kept. Text in `en.json`, taken from research R1.
- [ ] T013 [US1] Add the "Read receipts with AI" switch to `app/app/(tabs)/settings.tsx`, test first.
- [ ] T014 [P] [US1] Correct the AI notice in `app/app/legal/[doc].tsx` and move it to `en.json`. Test: the notice and the consent screen name the same recipient and purpose, and neither states a number of days (FR-003).
- [ ] T015 [P] [US1] Extend `export-data/index.test.ts`, then add `ai_consents` to the export.

**Checkpoint**: a new local account is asked, can decline, can allow, can revoke, and a direct call without consent is refused.

## Phase 4: US2 — Production email (P1)

- [ ] T016 [P] [US2] Extend `supabase/functions/_shared/auth_email.test.ts`: the "ignore this" and "reply" lines; no link; no hard-coded domain; readable as plain text. Then update both templates.
- [ ] T017 [P] [US2] Write `app/__tests__/domain/authErrors.test.ts`, then `app/src/domain/authErrors.ts` (couldn't send, wait N seconds, wrong or expired code) (FR-011).
- [ ] T018 [US2] Use it in `app/app/(auth)/sign-in.tsx`, with a component test: a failed send stays on the email step, and Resend shows the wait.
- [ ] T019 [US2] Add the SMTP block to `supabase/config.toml`, off locally, with environment values only.
- [ ] T020 [P] [US2] Write `docs/ops/email.md`: any-provider setup, DNS, limits, template copy step, delivery check, credential rotation, and the Private Email Relay note.
- [ ] T021 [US2] Update 001 `quickstart.md` §3 to point to `docs/ops/email.md`.
- [ ] T022 [US2] After T001: send 20 codes across Gmail, Outlook, iCloud and Yahoo from the hosted project and record inbox placement and time (SC-003).

## Phase 5: US3 — App Review access (P1)

- [ ] T023 [US3] Write `supabase/functions/review-sign-in/index.test.ts`: correct credentials open the demo account; wrong secret, other real address, off, expired and deleted demo account all give the same 401; no user is ever created; limits give 429; the audit holds no secret, address or raw IP; an old token reads nothing after closing (SC-004).
- [ ] T024 [US3] Implement `review-sign-in/{index,handler}.ts` (contracts/functions.md) and its `config.toml` entry.
- [ ] T025 [P] [US3] Write a function test that password sign-up and password sign-in fail for every account while code sign-in works (research R4). It runs in the CI job from T041 and must fail if Supabase isn't reachable, never skip.
- [ ] T026 [US3] Write `supabase/scripts/review-access.ts` (open, restore, close, status) with made-up sample data and **no consent row**; test against local Supabase, including restore after the reviewer deletes the account.
- [ ] T027 [P] [US3] Add `supabase/cron/review-access-expiry.sql`, and the 180-day audit cleanup to `_shared/sweep.ts`, test first.
- [ ] T028 [US3] Add the "App Review sign-in" entry to `app/app/(auth)/sign-in.tsx`, visible only while `review_access_visible` is true; component test for both states.
- [ ] T029 [US3] Write the sign-in and scan sections of `docs/app-store/review-notes.md` (shared with 001 T086): steps, the consent screen to expect, and `docs/qa/receipts/synthetic-joes-oil-change.jpg` as the image to attach. No credentials in the file (FR-025).

**Checkpoint**: follow the notes as a reviewer on the simulator: sign in, see the consent screen, scan the sample receipt, delete the account, restore it.

## Phase 6: US4 — Late draft and interrupted scans (P2)

- [ ] T030 [P] [US4] Write `app/__tests__/domain/lateDraft.test.ts`: the list equals what is filled; typed values never change; untouched defaults count as empty; any user line item keeps the draft's items out; total only when it applies; nothing to fill → no offer (FR-020, SC-005).
- [ ] T031 [US4] Implement `app/src/domain/lateDraft.ts`.
- [ ] T032 [US4] Write `app/__tests__/ui/LateDraftOffer.test.tsx`: the offer names the fields and updates while typing; accept, dismiss, save first, vehicle changed, late failure; announced, focus unmoved, Save not covered (FR-021).
- [ ] T033 [US4] Keep the running read in `features/scan/session.ts`, build `LateDraftOffer.tsx`, and wire `scan/index.tsx`, `scan/review.tsx` and `record/_form.tsx`.
- [ ] T034 [US4] Call `close_stale_extractions` from `extract-receipt` and the nightly sweep, tests first; make the handler's updates apply only to `pending` rows.

## Phase 7: US5 — Model evaluation (P3)

- [ ] T035 [P] [US5] Write tests for the escalation rule and per-type, cost and p90 scoring, then extend `_shared/ai/{eval,evalScore,cascade}.ts` (research R9).
- [ ] T036 [US5] After T003: run all three options, record the results in `research.md`, and pick by FR-022. This also completes 001 T123. If the cascade wins, write its build tasks then.

## Phase 8: Finish

- [ ] T037 Security review of consent and review access. Record it in `docs/qa/security-review.md` (001 T089).
- [ ] T038 On the hosted project: confirm that password sign-up and sign-in fail (research R4), access opens and closes, and the expiry job runs.
- [ ] T039 Re-read the Google and Apple pages, update the quotes and dates in research R1 and R2, and fix any text that no longer matches (FR-003). Repeat before each submission.
- [ ] T040 Converge: check the code against spec, plan and tasks, and add tasks for any gap.

## Dependencies & Execution Order

- Phase 2 blocks everything after it.
- US1, US2 and US4 are independent. US3's scan steps need US1.
- T022 needs T001. T036 needs T003. T038 needs the hosted project.
- Before TestFlight: T001 to T034, T036, T038, T041.
- After every Supabase version change (CLI, local images or the hosted project): rerun T041 and T025, and repeat the password part of T038 on the hosted project. Before submission: T039.
