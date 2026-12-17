# Context Map

**Last updated:** 2026-12-16

Bounded contexts within `rank-backend-ts`. The service runs as one process
(`index.ts`); the contexts below are its cooperating modules, each with its
own vocabulary and contract. Per-context detail lives in
`docs/contexts/<context>/CONTEXT.md`.

## Context overview

```
                        lotusd (NNG pub/sub + RPC)
                                  |
                    ┌─────────────▼─────────────┐
                    │        Transport          │
                    │ lib/nng-interface/,       │
                    │ lotus-nng-client          │
                    └─────────────┬─────────────┘
                                  |
                    ┌─────────────▼─────────────┐
                    │         Indexer           │
                    │ lib/indexer.ts            │
                    │ lib/state.ts (checkpoint) │
                    └──┬────────────┬───────────┘
                       |            |
          ┌────────────▼───┐  ┌─────▼──────────────┐
          │  Persistence   │  │  Push              │
          │ lib/database.ts│  │ lib/push.ts        │
          │ schema.prisma  │  │ (VAPID/GCM web-push)│
          └──┬───────┬─────┘  └──────────┬──────────┘
             |       |                   |
   ┌─────────▼──┐ ┌──▼──────────┐  ┌─────▼──────────────┐
   │ Engagement │ │  REST API   │  │  Temporal          │
   │            │ │ lib/api/    │  │ lib/temporal/      │
   └────────────┘ └─────────────┘  └────────────────────┘
```

## Contexts

| Context | Code | Responsibility |
| --- | --- | --- |
| Transport | `lib/nng-interface/`, `lotus-nng-client` submodule | Flatbuffers message classes and the NNG socket layer that carries block/mempool notifications and RPC requests to and from lotusd |
| Indexer | `lib/indexer.ts`, `lib/state.ts` | The indexing pipeline: checkpoint reconciliation, block and mempool sync, RANK/RNKC output parsing, profile upserts and rewinds, faucet milestones, notification emission |
| Persistence | `lib/database.ts`, `schema.prisma` | Prisma/PostgreSQL access: profiles, posts, transactions, subscriptions, referrals, engagement, checkpoints, and the feed/stats queries |
| REST API | `lib/api/` | Express server at `/api/v1` (port 10655) with domain sub-routers, BlockDataSig authorization, and rate limiting |
| Push | `lib/push.ts` | SubscriptionManager: web-push (VAPID/GCM) subscriptions, topic subscriptions, expiry and cleanup |
| Temporal | `lib/temporal/` | Temporal client/worker wrapper, activities, and the workflow bundle used for workflow-backed endpoints |
| Engagement | `lib/engagement.ts` | Engagement Points (EP), tiers, streaks, and the faucet drip milestones |

## Relationships

- **Indexer** depends on **Transport** for block/mempool events and RPC, on
  **Persistence** for state reads/writes, on **Push** for emitting
  notifications, and on **Temporal** for milestone signals.
- **REST API** depends on **Persistence**, **Push**, **Temporal**, and the
  authorization cache (`lib/api/authCache.ts`); it is the HTTP surface for
  wallet and extension consumers.
- **Push** persists subscriptions through **Persistence** and exposes its
  endpoints through the REST API (`lib/api/routes/push.ts`).
- **Temporal** reads ranking data through **Persistence**.
- **Engagement** computes over metrics read from **Persistence** and is
  consumed by the Indexer (faucet milestones) and the REST API (wallet
  engagement endpoints).

## Cross-cutting

- `util/` is shared vocabulary-free plumbing: logging, HTTP helpers,
  validators, feed-ranking math, and constants.
- `config.ts` reads environment configuration for all contexts.
