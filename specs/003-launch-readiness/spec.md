# Feature Specification: Launch readiness

**Feature Branch**: `003-launch-readiness` (work lands on `main`, like 001 and 002)
**Created**: 2026-12-30
**Status**: Approved 2026-12-30 with changes (see Clarifications)
**Input**: "AI consent before the first receipt scan (Apple guideline 5.1.2(i)): what is sent to Google Gemini and why, explicit permission, declining keeps manual entry, revocable in Settings, stored per user, server-enforced in extract-receipt. Production email: OTP emails through a custom SMTP provider on our own domain, with templates. App Review demo account: a way for Apple's reviewer to sign in without our OTP email that cannot weaken real sign-in (scoped, revocable, audited). The two follow-ups from T116: lite-model cascade evaluation (T123) and 'late draft after Enter manually'."

## Why

Three things block an App Store release, and two loose ends from T116 affect cost and trust:

- **Consent.** Apple's guideline 5.1.2(i) requires apps to disclose clearly when personal data is shared with a third party, including third-party AI, and to get explicit permission first. Today the app only has an AI notice in Settings, and scanning starts without asking.
- **Email.** Sign-in depends on a 6-digit email code. The hosted project's built-in email service delivers only to pre-authorized addresses, with a very low hourly limit, so real users could not sign in.
- **App Review.** Guideline 2.1 asks for a working demo account. A reviewer can't receive a code sent to our inbox.
- **T116 follow-ups.** A cheaper, faster model looked as good on four synthetic receipts, which is not enough evidence to switch. And a draft that arrives after "Enter manually instead" is thrown away although the scan is counted.

**Also found while writing this spec:**
- The current AI notice says Google "processes it only to return the result to us". That is incomplete: Google's paid Gemini API terms rule out using the data to improve its products, but Google also logs prompts and responses for a limited time to detect abuse. FR-003 corrects it; research.md R1 quotes the terms.
- The local database has a scan from 2026-12-02 still marked `pending`, and it was counted against the monthly limit. An interrupted scan is never closed or refunded (FR-024).

## User Scenarios & Testing *(mandatory)*

### User Story 1 — I decide whether my receipts go to an AI service (Priority: P1)

The first time a user starts a receipt scan, Glovebox explains, before anything is picked or sent, that the receipt image goes to Google's Gemini AI, what is in it, and why. The user allows it or says no. Saying no never blocks logging a service. The choice can be changed in Settings.

**Why this priority**: Without it, the app risks rejection, and it is the honest thing to do (constitution I, II).

**Independent Test**: With a new account, tap Scan receipt → the consent screen appears. Decline → manual entry works and nothing reached the AI provider. Allow in Settings → a scan works. Turn it off → the server refuses a scan, even when it is called directly.

**Acceptance Scenarios**:
1. **Given** a user who has never answered, **When** they start a scan by camera, photo or PDF, **Then** the consent screen appears before the camera or picker opens, with "Allow" and "Not now" equally easy to find.
2. **Given** the consent screen, **When** the user taps Allow, **Then** the choice is saved to their account and the scan they started continues. They are not asked again on this or another device.
3. **Given** the consent screen, **When** the user taps Not now or closes it, **Then** manual entry opens, nothing is sent to the AI provider and no scan is counted.
4. **Given** a user who declined, **When** they tap Scan receipt again, **Then** the consent screen explains the choice again. It never appears on its own elsewhere.
5. **Given** a user who allowed it, **When** they turn off "Read receipts with AI" in Settings, **Then** the next scan asks again, and existing records, photos and drafts stay.
6. **Given** a user without current consent, **When** any client asks the server to read a receipt, **Then** the server refuses before the image is sent and before a scan is counted.
7. **Given** the provider, the data sent or the purpose changes materially, **When** a user who agreed to the older text next scans, **Then** they are asked again.
8. **Given** the device is offline, **When** the user taps Allow, **Then** the app says a connection is needed and offers manual entry. It never treats an unsaved choice as consent.

---

### User Story 2 — My sign-in code arrives (Priority: P1)

Anyone with an email address gets their Glovebox code quickly, from an address that is clearly Glovebox.

**Why this priority**: Email is one of only two ways in. If codes don't arrive, those users can't use the app.

**Independent Test**: On the hosted project, request codes for addresses at Gmail, Outlook, iCloud and Yahoo that are not on the project team. Each arrives in the inbox from our domain with a 6-digit code and no link, and signs in.

**Acceptance Scenarios**:
1. **Given** a new address, **When** the user asks for a code, **Then** the sign-up email arrives from our own domain; a returning user gets the sign-in email.
2. **Given** either email, **When** it is opened, **Then** it shows the code, the 10-minute expiry, a "didn't ask for this? ignore it" line and a support contact, and reads correctly in light mode, dark mode and plain text.
3. **Given** the email service is down or a sending limit is reached, **When** the user asks for a code, **Then** the app says the code couldn't be sent and when to retry. It doesn't show the code screen as if it had been sent.
4. **Given** a user asks for several codes in a row, **When** they tap Resend too soon, **Then** the app shows the wait instead of a generic error.

---

### User Story 3 — Apple's reviewer can get in, and nobody else can (Priority: P1)

The reviewer signs in with credentials from the App Review notes and sees a filled-in garage. That access works for one demo account only, and the owner can switch it off.

**Why this priority**: Review can't finish without it (guideline 2.1), and a careless version would be a back door.

**Independent Test**: With the access on, the review credentials open the demo account. The same credentials with any other address fail, as does any address with a wrong secret. After switching it off, the review credentials fail and existing demo sessions stop working.

**Acceptance Scenarios**:
1. **Given** review access is on, **When** the reviewer enters the demo address and secret, **Then** they are signed in to the demo account without an email.
2. **Given** any other account, **When** someone tries review access with it, **Then** it fails with the same message as a wrong secret, and that account's normal sign-in is unchanged.
3. **Given** review access is off or expired, **When** the correct credentials are used, **Then** sign-in fails.
4. **Given** repeated wrong attempts, **When** the limit is reached, **Then** further attempts are refused for a while, without locking out any real user.
5. **Given** any attempt, **When** it succeeds or fails, **Then** an audit entry records the time and outcome, never the secret.
6. **Given** the reviewer is signed in, **When** they use the app, **Then** they see sample vehicles, records and reminders, meet the same AI consent screen as everyone else, and can test account deletion. The owner can restore the demo account afterwards.
7. **Given** a fresh or restored demo account, **When** the reviewer first taps Scan receipt, **Then** the consent screen appears, because the demo account comes with consent not yet given.
8. **Given** the App Review notes, **When** the reviewer follows them, **Then** they find the sign-in steps, a sample receipt image (the synthetic Joe's receipt) and numbered steps to try a scan, including what the consent screen should show.

---

### User Story 4 — A late draft is offered, not lost (Priority: P2)

The user taps "Enter manually instead" and starts typing. If the draft then arrives, a small message offers it. The user decides.

**Why this priority**: The scan is already counted, so discarding the result wastes it. Filling the form unasked would overwrite the user's work.

**Independent Test**: Start a scan, tap "Enter manually instead", type a shop name, and let the draft arrive. An offer appears. Accept → empty fields fill and the typed shop name stays. Repeat and dismiss → nothing changes.

**Acceptance Scenarios**:
1. **Given** the user is on the manual form after leaving a scan, **When** the draft arrives, **Then** a non-blocking message offers it. No field changes, and keyboard focus doesn't move.
2. **Given** the offer, **When** the user accepts, **Then** only empty fields are filled, nothing they typed or chose changes, and the usual flags, vehicle mismatch and odometer checks apply (001 FR-013, FR-035, FR-036).
3. **Given** a late draft with a date, shop and total, and a form where the user typed only the odometer, **When** the offer appears, **Then** it names exactly what it would fill ("Fills date, shop and total") before the user accepts. If the user then types a shop name, the list changes to "Fills date and total". If nothing is left to fill, there is no offer.
4. **Given** the offer, **When** the user dismisses it, or saves or leaves first, **Then** the draft is not applied and is not offered again. The scan stays counted, because the receipt was really read.
5. **Given** the late read fails, **When** the user is on the manual form, **Then** nothing interrupts them, and a provider failure is refunded as today.

---

### User Story 5 — The cheapest model that reads real receipts well (Priority: P3)

The owner gets a measured answer on real receipts to one question: stay on the current model, switch to the lite model, or use the lite model first and the current one only when the lite result looks doubtful (a cascade)?

**Why this priority**: It affects cost and speed, not whether the app works. The current model's price roughly doubles after 2026-12-31. It needs about 30 real receipts, so it extends 001 T123 and stays a gate before TestFlight.

**Independent Test**: Run the evaluation on the same receipts for all three options. The written result shows accuracy, totals, latency, cost and escalation rate per option, and names the choice by the rule in FR-022.

**Acceptance Scenarios**:
1. **Given** the real-receipt set, **When** the evaluation runs, **Then** all three options are scored on the same receipts, with results split by receipt type.
2. **Given** a cascade, **When** a lite result fails validation, has totals that don't add up or has a low-confidence key field, **Then** it counts as an escalation, and its cost and time include both reads.
3. **Given** the results, **When** no option beats the current model under FR-022, **Then** the current model stays and the reason is recorded.

### Edge Cases

- The user revokes consent while a receipt is being read: that image has already been sent. Its result may still be offered, and no later image is sent.
- The user allows on one device and revokes on another: the server's answer wins.
- The server says consent is missing but the app believes it was given: the app shows the consent screen, not an error.
- AI reading is switched off remotely (001 `ai_disabled`): the app doesn't ask for consent to something it can't do.
- The user changes the vehicle or removes the photo before the late draft arrives: no offer.
- The user retries the same receipt while the first read is running: at most one offer, for the latest read.
- The reviewer deletes the demo account: review access must not then create or open any other account.
- The email domain's records break after launch: monitoring by the provider, plus Sign in with Apple as the other way in.

## Requirements *(mandatory)*

### Functional Requirements

**AI consent**
- **FR-001**: The app MUST ask for explicit permission before the first receipt is read by AI, on a dedicated screen shown before the camera or picker opens. Nothing may be pre-selected, and accepting the Terms or the sign-in text MUST NOT count as consent.
- **FR-002**: The screen MUST say that:
  - the receipt image or PDF is sent to **Google's Gemini AI service**
  - everything visible on the receipt goes with it, which can include name, address, phone, plate, VIN and part of a card number
  - the purpose is to fill in a draft that the user checks
  - it is optional, and manual entry always works
  - it can be turned off in Settings

  It MUST link to the Privacy Policy. Account email and other records are not sent.
- **FR-003**: The consent screen, the AI notice and the Privacy Policy MUST agree with each other and with the provider's current terms, including that Google doesn't use the data to improve its products under the paid terms and keeps it for a limited time to detect abuse. No user-facing text may state a number of days, or make any other claim about Google's handling, unless research.md quotes the exact current wording from Google's own page with the date it was read. The quotes MUST be re-checked before each App Store submission.
- **FR-004**: Declining MUST lead to complete manual entry. It MUST NOT reduce any other feature or trigger repeated prompts.
- **FR-005**: Settings MUST show the current choice and let the user change it at any time. Revoking takes effect on the server immediately.
- **FR-006**: Consent MUST be stored per user with the version of the text, the choice and the time, keeping a history of grants and revocations. Users can read only their own entries and can't alter past ones. It is included in the data export and removed with the account.
- **FR-007**: The server MUST check for current consent on every receipt read, before counting a scan and before sending anything to the provider, and MUST refuse with a distinct reason. If consent can't be verified, it MUST refuse.
- **FR-008**: A material change to provider, data sent or purpose MUST require new consent.

**Production email**
- **FR-009**: Sign-in emails MUST be sent through a dedicated email provider from an address on a domain the owner controls, with sender authentication (SPF, DKIM and DMARC) passing. The domain is one configuration value, `EMAIL_DOMAIN`, a placeholder until the owner buys it. No screen, template or document may hard-code it.
- **FR-010**: Sign-up and sign-in emails MUST carry the code only, with no sign-in link, and MUST be kept in the repository as the single source for local and hosted projects. They contain no tracking pixels or rewritten links.
- **FR-011**: The app MUST tell apart "couldn't send", "too many requests, wait" and "wrong or expired code", each with a next step.
- **FR-012**: Sending limits MUST be set on purpose for launch traffic and documented, with per-address limits that stop someone flooding an inbox.
- **FR-013**: Email provider credentials MUST exist only in server-side settings, never in the app or repository. The setup, a delivery check and credential rotation MUST be documented. The setup MUST NOT depend on one email provider: changing provider means changing settings and DNS records, not the app or the templates.

**App Review access**
- **FR-014**: Review access MUST open exactly one pre-created demo account, fixed on the server. The request can't choose the account, and it can never create one.
- **FR-015**: Real accounts' sign-in MUST NOT change: no universal code, no longer code lifetime, no skipped verification. Password sign-in MUST NOT work for any account in the project, including the demo account.
- **FR-016**: Review access MUST be off by default, expire automatically, and be switchable by the owner without an app update. Switching it off MUST also end the demo account's sessions.
- **FR-017**: The secret MUST be long and random, stored only in a form that can't be read back, rotated for each submission, and never placed in the app or repository. Attempts MUST be rate-limited.
- **FR-018**: Every attempt, and every switch on or off, MUST leave an audit entry that the demo account and other users can't read or change.
- **FR-019**: The demo account MUST have the same data isolation and limits as any user, hold only made-up data, and be restorable to its starting state with one documented step. Its starting state has no AI consent.
- **FR-025**: The App Review notes MUST include the sign-in steps, the sample receipt image and steps to try a scan. The image is synthetic and names no real person.

**Late draft**
- **FR-020**: A draft that arrives after the user chose manual entry MUST be offered, never applied automatically. Accepting MUST fill only empty fields and MUST NOT overwrite anything the user typed or chose. A field still showing the form's own default (today's date, the preset category) counts as empty until the user changes it. If the user has added any line item, the draft's line items are left out. The offer MUST list the fields it would fill before the user accepts, keep that list current while the user types, and fill exactly those fields. This replaces the "dropped" behavior in 001 research R15.
- **FR-021**: The offer MUST be announced to screen readers, MUST NOT cover Save, and MUST appear at most once per scan. The scan counts once and is not refunded, whether the offer is accepted or not.

**Model evaluation (extends 001 T123)**
- **FR-022**: The current model, the lite model and the cascade MUST be compared on at least 30 real receipts. A cheaper option may be chosen only if it meets 001 SC-003 (≥ 85% of fields, ≥ 95% of totals), is no more than 1 percentage point below the current model on fields, gets no fewer totals right, and stays within 15 s p90. Among the options that pass, the lowest cost per scan wins.
- **FR-023**: Real receipts MUST be used only with their owner's permission, which covers sending them to Google, and stay out of the repository. Only aggregate results are committed. The cascade is built only if the evaluation picks it.

**Interrupted scans**
- **FR-024**: A scan that never finishes (for example, the server stops mid-read) MUST be closed as failed and refunded exactly once. This covers scans that produced no result; a late draft (FR-020) did, so it is not refunded.

### Key Entities

- **AI consent entry**: belongs to a user; choice (granted / revoked), text version, time. The newest entry is the current state.
- **Review access**: one setting; on/off, expiry, the demo account it opens, a non-readable form of the secret.
- **Review access audit entry**: time, event (success, failure, on, off, rotated), no secret.
- **Receipt extraction** (001): now always ends as succeeded or failed.

## Success Criteria *(mandatory)*

- **SC-001**: In tests, 0 receipt images reach the AI provider without current consent, including direct calls to the server.
- **SC-002**: A user who declines can still save a service record without meeting another AI prompt on the way.
- **SC-003**: At least 95% of 20 test codes across Gmail, Outlook, iCloud and Yahoo reach the inbox (not spam) within 60 seconds.
- **SC-004**: Review access opens no account except the demo account in every abuse test, and stops working within 1 minute of being switched off.
- **SC-005**: In every late-draft test, no value typed by the user is changed.
- **SC-006**: The model decision is recorded with accuracy, latency and cost for all three options before the first TestFlight build.
- **SC-007**: The app passes App Review with no rejection under 5.1.1, 5.1.2 or 2.1 (sign-in).

## Assumptions

- Consent covers receipt reading only. Any future AI feature asks separately.
- The consent screen is part of the scan flow, not onboarding, so users who never scan are never asked.
- Existing local test users have no consent and will be asked. There are no production users to migrate.
- Sign in with Apple stays available but isn't enough for review: the reviewer needs an account with sample data.
- App copy, the Privacy Policy and the consent text are drafts for the owner's review, not legal advice.
- The Privacy Policy page itself is 001 T084, the App Privacy answers are T085 and the review notes are T086. This feature supplies their content on consent, email and review access.
- People who use Sign in with Apple with Hide My Email get no email from us today. If we ever email them, the sending domain must first be registered with Apple's Private Email Relay, or the messages won't arrive. (Typing a relay address into email sign-in would hit the same limit.)
- "Email me a report", marketing email and non-email notifications are out of scope.

## Clarifications

### Session 2026-12-30

- Q: Which domain sends the emails? → A: Not bought yet. The owner buys it after checking that the App Store name is available. Until then it is the `EMAIL_DOMAIN` placeholder, and the setup stays provider-agnostic (FR-009, FR-013).
- Q: What happens to a draft that arrives after "Enter manually instead"? → A: Offer it. Fill only empty fields and never overwrite typed ones. No refund, since the scan was really used (FR-020, FR-021).

- Q (review): How does review access work? → A: A server function checks a secret against a stored hash, is rate-limited and opens a session only for the fixed demo user. Password sign-in stays off for the whole project. Rejected alternatives are in research.md R3.
- Q (review): What does the reviewer need for a scan? → A: A sample receipt and steps in the review notes, and a demo account without consent, so the consent screen is seen (US3 AS7–8, FR-025).
- Q (review): Do untouched defaults count as empty? → A: Yes, but the offer lists the fields it would fill before the user accepts (US4 AS3, FR-020).
- Q (review): May user-facing text say "55 days"? → A: Not unless research quotes Google's current wording from the primary page with the date read (FR-003).

## Dependencies on the owner

- **Buy the domain**, then add the DNS records (SPF, DKIM, DMARC) and verify the sender (T001 in `tasks.md`). User Story 2 can be built and tested locally before this, but SC-003 and the App Store release wait for it.
- **Collect about 30 real receipts** with permission (001 T123). User Story 5 waits for it.

## References

- Apple, App Review Guidelines (2.1, 5.1.1, 5.1.2): https://developer.apple.com/app-store/review/guidelines/
- Apple, guideline update naming third-party AI: https://developer.apple.com/news/?id=ey6d8onl
- Google, Gemini API terms: https://ai.google.dev/gemini-api/terms
- Google, abuse monitoring and the 55-day retention: https://ai.google.dev/gemini-api/docs/usage-policies
- Supabase, custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp

The Google and Apple pages were read directly on 2026-12-30; exact quotes are in research.md.
