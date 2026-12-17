# Context: Persistence

## Purpose

The PostgreSQL data layer: the Prisma schema and every database query the
service performs — profile/post aggregates, indexed transactions, push and
topic subscriptions, referrals, wallet engagement, checkpoints, and the
feed/stats queries.

## Code locations

- `schema.prisma` — Prisma schema (client generated into
  `prisma/prisma-client-js`)
- `lib/database.ts` — the `Database` class
- `install/rank-index.sql` — bootstrap SQL for the `lotusrank`
  role/database/schema

## Key concepts

- **Aggregates** — `Profile` and `Post` rows with `ranking`,
  `satsPositive`/`satsNegative`, and vote counts, updated by
  `upsertProfiles`/`rewindProfiles` batches from the indexer.
- **Indexed transactions** — `RankTransaction` and `RankComment` rows keyed
  by outpoint (`txid`, `outIdx`).
- **Timespan** — query windows (`today`, `week`, `month`, `year`, `all`,
  `now`) resolved by `getTimestampUTC`.
- **Feed ranking** — composite feed scores with z-score capping, velocity
  dampening, and controversy sorting (`util/feedRanking.ts`), queried by
  `apiGetPlatformPosts` and friends.

## Integration points

- Consumed by every other context: indexer (upserts/rewinds/checkpoints),
  API (queries), push (subscriptions), Temporal (activity queries),
  engagement (metrics).

## Invariants

- The generated client is never committed (`prisma/` is gitignored);
  `npx prisma generate` produces it.
- Unconfirmed transactions (height `null`) are rewound at indexer startup.
- All writes go through the `Database` class; nothing reaches PostgreSQL
  directly.
