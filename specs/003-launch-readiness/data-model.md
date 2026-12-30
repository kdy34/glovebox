# Data Model: Launch readiness

Conventions follow 001 `data-model.md`. New migration: `supabase/migrations/20261230000001_launch_readiness.sql`.

## `ai_consents` (new, append-only)

| Column | Type | Rules |
|---|---|---|
| id | bigint identity | primary key; also breaks ties between equal times |
| user_id | uuid | not null, references `auth.users`, cascade on delete |
| choice | text | `granted` or `revoked` |
| text_version | int | ≥ 1; the version of the text the user saw |
| created_at | timestamptz | not null, server time |

- **Index**: `(user_id, id desc)`.
- **RLS**: users select their own rows. Nobody has direct insert, update or delete.
- **Current state**: the newest row. No row means never asked.
- **Transitions**: none → granted or revoked; granted ↔ revoked. "Not now" on the first screen writes nothing.
- **Export**: added to `data.json`. **Deletion**: cascades with the account.

## `review_access` (new, one row)

| Column | Type | Rules |
|---|---|---|
| id | boolean | primary key, always true (one row only) |
| enabled | boolean | default false |
| expires_at | timestamptz | required when enabled; at most 30 days ahead |
| demo_user_id | uuid | references `auth.users`, set null on delete |
| secret_hash | text | SHA-256, hex; null when off |
| updated_at | timestamptz | |

- **Access**: service role only. RLS is on with no policies.
- **States**: off → on (owner opens) → off (owner closes, or it expires). Closing clears the hash and deletes the demo user.

## `review_access_audit` (new, append-only)

| Column | Type | Rules |
|---|---|---|
| id | bigint identity | primary key |
| event | text | `opened`, `closed`, `expired`, `restored`, `success`, `failure`, `rate_limited` |
| ip_hash | text | keyed hash; null for owner events |
| created_at | timestamptz | server time |

- **Access**: service role only. It never holds the secret, the address typed or a raw IP.
- Entries older than 180 days are removed by the nightly sweep.

## `receipt_extractions` (changed)

- `error_code` also allows `interrupted`.
- Status changes only from `pending`, so a closed scan can't be reopened by a slow answer.

## `auth.users` (trigger)

- `strip_password` blanks `encrypted_password` on insert and update (research R4).

## `app_config` (changed)

| Key | Change |
|---|---|
| `ai` | new field `consent_version` (int, default 1) |
| `review_access_visible` | new boolean, default false; shows the review sign-in entry. Set only by open and close |

## Database functions

| Function | Caller | Does |
|---|---|---|
| `set_ai_consent(p_granted, p_version)` | signed-in user | adds a row for the caller; refuses a version above the required one |
| `has_ai_consent(p_user_id)` | service role | true only if the newest row is a grant at or above the required version |
| `review_access_attempt(p_ip_hash)` | service role | takes a lock, checks on/off, expiry and limits; returns the stored hash and demo user id, or a refusal |
| `review_access_log(p_event, p_ip_hash)` | service role | adds an audit entry |
| `open_review_access(...)`, `close_review_access(p_event)` | service role | switch on and off in one transaction, with audit |
| `close_stale_extractions(p_user_id default null)` | service role | closes scans pending over 10 minutes and refunds the month they were counted in |
