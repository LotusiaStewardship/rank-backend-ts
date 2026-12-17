# Context: Indexer

## Purpose

The indexing pipeline. Connects to lotusd over NNG, reconciles the persisted
checkpoint with the chain, parses RANK/RNKC outputs from transactions, keeps
the profile/post aggregates current, and emits push notifications.

## Code locations

- `lib/indexer.ts` — the `Indexer` class
- `lib/state.ts` — `RuntimeState`, the in-memory checkpoint holder

## Key concepts

- **Checkpoint** — the best persisted block; reconciled with lotusd at
  startup (`initReconcileBlockState`) and advanced by block sync
  (`initSyncBlocks`).
- **Mempool cache** — unconfirmed RANK/RNKC outputs keyed by
  `txid_outIdx`, indexed per txid, fed by `mempooltxadd`/`mempooltxrem`.
- **Profile queue** — batched profile upserts and rewinds pending a
  database write (`upsertProfiles`/`rewindProfiles`).
- **Faucet milestones** — `checkFaucetMilestone` advances a wallet's claim
  when its lifetime votes cross a threshold and signals Temporal with a
  `faucetDrip` action.

## Integration points

- NNG channels: `mempooltxadd`, `mempooltxrem`, `blkconnected`,
  `blkdisconctd` (processors registered in `init`).
- Startup order (`index.ts`): database connect, subscription init, indexer
  init, API init, Temporal init.
- Parsing delegates to `xpi-ts` (`ScriptProcessor`, `isOpReturn`); emitted
  notifications go through `SubscriptionManager`.

## Invariants

- Startup rewinds all unconfirmed transactions before syncing.
- A checkpoint that diverges from lotusd triggers block rewinds down to the
  matching height.
- RANK/RNKC/RNKE outputs are LOKAD-dispatched; the split-marker output of a
  marker transaction emits no RANK/RNKC event.
