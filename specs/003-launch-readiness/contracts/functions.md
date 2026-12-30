# Contracts: Launch readiness

Common rules (error shape, auth) are in 001 `contracts/edge-functions.md`.

## `POST /extract-receipt` (changed)

New order: verify the user → check ownership → read config (`ai_disabled`) → **check consent** → check the file → count the scan → read.

| Status | Code | When |
|---|---|---|
| 403 | `consent_required` | no current consent, or it couldn't be checked. No file is downloaded, no scan is counted, no extraction row is written |

**Client**: on `consent_required`, show the consent screen and keep the chosen receipt. Allow retries the read; Not now opens manual entry with the photo attached.

At the start of each call, the caller's stale pending scans are closed and refunded.

## `POST /review-sign-in` (new)

No user JWT (`verify_jwt = false`). It is refused unless review access is on.

**Request**: `{ "email": "…", "secret": "…" }`

**Processing**
1. Validate types and lengths (email ≤ 254, secret ≤ 128).
2. Call `review_access_attempt`. If off, expired or without a demo user: compare against a dummy hash, then refuse.
3. Hash the secret and compare in constant time. Load the demo user by the stored id and compare the address with it.
4. Mint a session for that user (research R3). Check that the returned user id equals the stored one; if not, refuse and remove any user this call created.
5. Write the audit entry, then answer.

**200**: `{ "access_token": "…", "refresh_token": "…" }`. The app passes both to `setSession`.

| Status | Code | When |
|---|---|---|
| 400 | `bad_request` | malformed body |
| 401 | `review_denied` | wrong secret, wrong address, off, expired or no demo account. Always the same answer |
| 429 | `rate_limited` | too many attempts |

Never logged: the secret, tokens, or the address typed.

## RPC `set_ai_consent(p_granted boolean, p_version int)`

For signed-in users. Returns the new row. `22023` if the version is below 1 or above the required one.

## Owner script `supabase/scripts/review-access.ts`

Runs on the owner's machine with the service-role key from the environment. It never prints that key.

| Command | Does |
|---|---|
| `open --days 14` | creates and fills the demo account, prints the address and secret **once**, switches access on |
| `restore` | deletes and rebuilds the demo account; the secret stays |
| `close` | switches access off and deletes the demo account |
| `status` | on/off, expiry and recent audit entries |

## Email settings

| Setting | Value |
|---|---|
| Sender | `Glovebox <support@EMAIL_DOMAIN>` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | from the provider, set in the hosted project only |
| Emails per hour | 100 |
| Wait between codes, per address | 60 s |

Local development keeps using Mailpit.
