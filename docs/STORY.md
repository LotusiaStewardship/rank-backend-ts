# rank-backend-ts: the human story

> The RANK and RNKC backend service that indexes protocol transactions from lotusd over NNG into PostgreSQL and exposes HTTP APIs (source: README.md).

## Purpose

rank-backend-ts connects to the Lotus daemon using NNG, indexes transactions containing valid RANK and RNKC outputs into PostgreSQL, and exposes that indexed state through HTTP APIs for wallet, extension, and app consumers (source: README.md). It runs an indexer, a REST API at `/api/v1`, a push API at `/push`, and an optional Temporal integration in one process (source: README.md).

## Who it serves

- Wallet, extension, and application consumers of the RANK API (source: README.md).
- The RANK dashboard, which reads ranking order and R62-R66 dampening from this backend rather than re-deriving it (source: rank-dashboard/AGENTS.md; rank-dashboard/docs/adr/0002-one-ranking-implementation.md).

## Non-negotiables

- NNG messages are queued and processed in order to preserve index consistency (source: README.md).
- `worker_threads` parallelization is intentionally not used now and can be revisited if runtime needs evolve (source: README.md).
- The REST API listens on port `10655` under `/api/v1`; the push API listens on port `3001` under `/push` (source: README.md).
- RANK, RNKC, and RNKE are OP_RETURN protocols with the documented LOKAD prefixes and transaction layouts (source: docs/spec/RANK.md; docs/spec/RNKC.md; docs/spec/RNKE.md).
- RNKE requires an existing indexed RNKC transaction, signature continuity from the same key, and the most recent valid RNKE as canonical (source: docs/spec/RNKE.md).
- The repository carries the MIT license (source: LICENSE).

## Scope

In scope: the indexer (historical sync, mempool sync, NNG subscriptions), the REST and push APIs, the PostgreSQL schema through Prisma, and the optional Temporal workflows (source: README.md; docs/API.md).

Out of scope: the lotusd node and Chronik indexer, the ranking display surface owned by rank-dashboard, and the wallet and extension signing surfaces (source: README.md; rank-dashboard/docs/adr/0001-read-only-reflection.md).

## Why, and where its record lives

- RANK and RNKC are the non-negotiable reputation layer named in the guidepost, and this service exposes it to consumers (source: monorepo/stewardship/GUIDEPOST.md; README.md).
- The protocol specifications live in `docs/spec/` (source: docs/spec/RANK.md; docs/spec/RNKC.md; docs/spec/RNKE.md).
- The repository tree contains no `AGENTS.md`, `CONTRIBUTING.md`, `docs/definition-of-done.md`, or `docs/adrs/` directory (source: repository tree listing).
- `TODO(owner): Who owns the repository contract for rank-backend-ts (AGENTS.md, CONTRIBUTING.md, definition of done, ADRs), and what is the recorded reason for having none?`
