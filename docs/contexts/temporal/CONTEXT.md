# Context: Temporal Workflows

## Purpose

The Temporal client/worker integration: starts, queries, lists, and signals
workflows, and runs the activities that back workflow-driven endpoints
(wallet activity charts, top-ranked profiles/posts, faucet drip signals).

## Code locations

- `lib/temporal/setup.ts` — the `Temporal` class (client, worker,
  activities)
- `lib/temporal/workflows.ts` — the workflow bundle loaded by the worker
- `lib/temporal/index.ts` — exports

## Key concepts

- **Activities** — `listWorkflows`, `resultWorkflow`, `queryWorkflow`,
  `startWorkflow`, `signalWithStart`, `getWalletRankActivity`,
  `getWalletRankActivitySummary`, `getAllTimeTopRankedProfiles`,
  `getTopRankedProfiles`, `getTopRankedPosts`.
- **Local activities** — `getTimestampUTC`.
- **Faucet drip signal** — the indexer signals a command workflow with a
  `faucetDrip` action when a milestone is crossed.

## Integration points

- Configured by the `TEMPORAL_*` environment variables (`config.ts`); the
  client/worker initialize only when configuration is complete, and log a
  warning on failure.
- Activity data comes from `lib/database.ts`; wallet activity converts the
  script payload to an XAddress (`lib/temporal/setup.ts`).

## Invariants

- A missing or unreachable Temporal server degrades to a warning, not a
  crash (`init` in `setup.ts`).
- Workflow/query-backed endpoints require a working Temporal configuration
  to function.
