# Simulator walkthrough — 2026-11-30

Covers 001 **T107** (US2 photo import, 002 Edit-vehicle VIN card, US3 rules/reminders, T108 total-only) and 002 **T012** (fuel-type suggestion).
Environment: local Supabase on Postgres 17 (T111), started with `cd app && npm run dev` (T112), `GEMINI_API_KEY` set in `supabase/.env.local`.

| Step | What | Result | Evidence |
|------|------|--------|----------|
| 0 | App launches, no red error screen | pass | /tmp/glovebox.png (onboarding) |
| a | Add vehicle by VIN → form suggests **Hybrid** (002 T012) | **pass** (user confirmed) | VIN decode fills year/make/model and switches Fuel type to Hybrid. Second car saved from a VIN decode: 2026 Hyundai Sonata Limited, fuel_type=hybrid, vin set (VIN not copied here). /tmp/glovebox-c.png |
| b | Scan receipt → Choose a photo | **fail → T114**; fallback partly verified | 3 tries, each: upload ok (`attachments.bytes` 239279 = object size 239279, image/jpeg); `receipt_extractions` failed: `timeout` (30052 ms), `provider_error` ×2; `usage_counters.scans` = 0 (all refunded). No record saved yet: no `save_record` call reached the server after the scans, all 3 attachments have `record_id` NULL (user was still on the form, /tmp/glovebox-b.png). |
| c | Edit vehicle: VIN suggestion card | **pass** (user confirmed) | Card shows the suggested changes with Apply/Dismiss. No edit was saved (both vehicles' `updated_at` = `created_at`), so a saved, applied suggestion isn't in the DB. |
| d | US3: generic rule + notification pre-prompt; log service from Reminders → rule reset in DB; short-lead notification fires | pending | |
| e | Total-only record (T108) | pending | |

## Notes
- Step a, first try: Save was off-screen below Fuel type → **T113** (sticky Save footer on Add/Edit vehicle and the record form; test `__tests__/ui/StickySave.test.tsx`, red then green). Commit `aeb105a`.
- While fixing it: Metro had been started with `CI=1` by `dev-up.sh`, which turns off file watching, so no edit reached the simulator. Fixed in the same commit; Metro restarted and the app relaunched (form state lost).
- Step a: the vehicle saved with the sticky Save (T113 works on device), but `vin` is NULL, so the VIN field was left empty and Hybrid was chosen by hand; the decode → Hybrid suggestion still needs checking. NHTSA vPIC for this VIN: 2009 TOYOTA Prius, FuelTypePrimary Gasoline / Secondary Electric, Strong HEV, **ErrorCode 1 (check digit)**, so the app should show its "check digit may be wrong" note and still decode.
- Step b root cause (T114): Gemini returned HTTP 400 INVALID_ARGUMENT "schema produces a constraint that has too many states for serving" (bounds/lengths/patterns/maxItems in the steering schema). The function logged nothing useful. Fixed in `ddd4edf` (structure-only schema; provider errors and a JSON log line carry HTTP status + Google status). Key type: Google AI Studio Gemini API key (`generativelanguage` + `x-goog-api-key` → 200; Vertex express endpoint → 403 API not enabled). Live re-test: one success (total 6807, 2 items) at 46 s, then 429 RESOURCE_EXHAUSTED (free-tier quota used up by the probes).
- Step b, keyboard (T115): on the scan review, with the number pad up, the sticky Save is behind the keyboard (KeyboardAvoidingView misses the header height).
- Environment: the disk filled up (1.1 GB free) and Docker Desktop stopped during the T114 probes; Supabase and functions serve are down.
- Step b retry (2026-12-01 04:50 UTC, after the stack restart): fell back to the manual form again. Log line: `provider_error`, HTTP 429 `RESOURCE_EXHAUSTED`, 612 ms, refunded. Not the timeout: the free-tier key allows 20 generate requests per day per model for `gemini-3.6-flash` (quotaId `GenerateRequestsPerDayPerProjectPerModel-FreeTier`; resets about 3 AM New York). `functions serve` was running ddd4edf (restarted by `dev-up` at 04:37; the new JSON line proves it). → **T119** (log the quota id and retry delay).
- Saved record: Oil change $100 on the Sonata reached Postgres (`9cb91924…`), attachment `8e506040…` linked (`record_id` set). Its date was Dec 1 (UTC "today", **T118**); corrected to 2026-11-30 through `save_record`.
- Banner "2 changes couldn't sync": a `save_record` (Oil change $100, Sonata, 2026-11-30, saved ~8:10 PM New York on Nov 30 while Docker was down) and the link of attachment `40bfe177…` to it. Both: 5 × "fetch failed: Could not connect to the server". Never reached the server. → **T117**. Retrying both would create a second $100 oil change on Nov 30 next to `9cb91924…`.
- A third dead entry belongs to an older test account (odometer reading for a deleted vehicle, 42501 RLS): a real rejection, correctly dead, not shown to this user.

## Continued 2026-12-30
- **T115 confirmed** by the user: Save stays visible above the number pad on the scan review.
- **T114, partly verified**: two scans succeeded in the app (6.5 s from a RAV4, not saved; 7.3 s from Jabbar, saved as `dceb7900…`). The saved record has 2 items, total 6807, `source = ai`, and its photo is linked (239279 bytes in both places). `usage_counters.scans` went from 2 to 4, one per scan.
- **T114, still open**: the shop-name correction is not in the database. The record says JOE'S AUTO REPAIR and `corrected_fields` is empty. The app sent `save_record` about 6 s after the Jabbar draft arrived, and there was no later edit. Possibly the name was changed on the first, unsaved draft. To repeat.
- Found by reading the code, not yet reproduced: **T124** (the notifications switch in Settings does nothing) and **T125** (the first reminder isn't scheduled after permission is granted).
- **Step e, first try: fail.** Manual entry → Expense → Fuel. The server log has three rejected `save_record` calls: two with `line item amount mismatch` (19:38:51 and 19:39:11 UTC) and one with `line_items_description_check` (19:40:34). New forms open without a line item row; after "Add item" one blank row replaced the editable Total with $0.00. Fixed test-first in **T126–T129**. To redo.
- **Step d, DB check: not confirmed.** The user reported a pass. In the DB: rules Oil change (baseline 2026-06-01, 150,123 mi) and Wiper blades exist, and iOS has a notification scheduled for Wiper blades (due 2027-12-30), so permission was granted. But the Oil change rule was never reset (`last_done_on` still 2026-06-01, `updated_at` = `created_at`), no December oil change exists (one record saved at 19:38:23 was deleted at 19:39:24), and no short-lead custom reminder exists, so no notification will fire on 2026-12-31.
- **T114 repeat:** not done yet (still 4 scans; shop name unchanged).
