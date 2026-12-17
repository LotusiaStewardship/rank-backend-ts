# Context: REST API

## Purpose

The HTTP surface for wallet, extension, and app consumers: profile and post
rankings, feeds, wallet activity, referrals, charts, and push subscription
management, guarded by BlockDataSig authorization and rate limiting.

## Code locations

- `lib/api/router.ts` — the `API` class; Express app at `/api/v1`, port
  `API_SERVER_PORT` (10655)
- `lib/api/routes/` — domain sub-routers: `profiles`, `feed`, `wallet`,
  `referral`, `system`, `push`
- `lib/api/authCache.ts` — `AuthorizationCache`, the BlockDataSig challenge
  cache
- `lib/api/types.ts` — request/response types and endpoint handlers
- `util/validators.ts` — instance ID, script payload, signature, search
  type, referral code, and admin secret validation

## Key concepts

- **BlockDataSig** — the server challenges with the current checkpoint's
  blockhash/blockheight; the client signs that data with the key behind its
  `scriptPayload` and retries. Entries expire after
  `API_AUTH_CACHE_ENTRY_TTL` blocks.
- **Sub-routers** — static-prefixed routers are mounted before the dynamic
  `/:platform` catch-all (`router.ts`).
- **Rate limiting** — `express-rate-limit` per endpoint handler.

## Integration points

- Reads ranking and feed data through `lib/database.ts`.
- Wallet engagement endpoints use `lib/engagement.ts` computations.
- Push endpoints delegate to `SubscriptionManager` (`lib/push.ts`).
- Temporal-backed chart/activity endpoints go through `lib/temporal/`.

## Invariants

- Every wallet-specific request passes signature validation against the
  checkpoint before data is returned.
- Errors follow the `HTTP`/`ERR` codes in `util/constants.ts` and are logged
  as key/value entries via `util/functions.ts`.
