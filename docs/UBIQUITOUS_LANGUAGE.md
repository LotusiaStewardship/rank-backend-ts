# Ubiquitous Language

**Last updated:** 2026-12-16

Canonical terminology for `rank-backend-ts`, as used by the code itself.
Protocol-level terms are specified in `docs/spec/`.

---

## B

### BlockDataSig
The authentication scheme used by the REST API. The server answers with a
`WWW-Authenticate: BlockDataSig blockhash=<hash> blockheight=<height>`
challenge; the client signs that block data with its wallet key and retries
with an `Authorization: BlockDataSig <signature>` header. Implemented in
`lib/api/authCache.ts`, `util/auth.ts`, and `util/validators.ts`; the cache
entry TTL is `API_AUTH_CACHE_ENTRY_TTL` blocks.

### Burn
To spend XPI on a RANK/RNKC vote, paying satoshis that establish the
reputation signal. Tracked per profile and post as `satsPositive`,
`satsNegative`, and total burned sats.

---

## C

### Checkpoint
The best block the indexer has processed and persisted. Held in
`RuntimeState` (`lib/state.ts`), reconciled against lotusd at startup
(`initReconcileBlockState`), and advanced as blocks are saved. On reorgs the
indexer rewinds blocks from the checkpoint down to the matching height.

---

## E

### Engagement Points (EP)
The composite engagement score computed by `lib/engagement.ts` from lifetime
votes, redeemed referrals, RNKC comments, total burn, voting streak, and
account age. EP determines the engagement **tier**, which multiplies the
faucet drip payout.

### Engagement Tier
A level assigned from EP: Newcomer (0), Voter (1), Regular (2), Advocate
(3), Champion (4), Steward (5). Defined by `TIER_THRESHOLDS` in
`lib/engagement.ts`.

---

## F

### Faucet Milestone
A vote-count threshold at which a wallet receives a drip of XPI.
`checkFaucetMilestone` in `lib/indexer.ts` advances the claim and signals
Temporal with a `faucetDrip` action; amounts live in `util/constants.ts`
(`FAUCET_DRIP_MILESTONE_*`).

### First Seen
Unix timestamp (ms) recorded when a transaction output is first observed,
stored as `firstSeen` on every indexed transaction. Used to bound time
windows in feed and stats queries.

---

## I

### Instance ID
An identifier minted by a wallet/extension instance to subscribe to push
notifications (`instanceId`). Bound to `scriptPayload` through the API; the
indexer emits notifications to all subscribed instances.

---

## L

### LOKAD Prefix
The 4-byte OP_RETURN prefix identifying a protocol: `0x52414e4b` ("RANK"),
`0x524e4b43` ("RNKC"), `0x524e4b45` ("RNKE"). The indexer dispatches each
OP_RETURN output by its LOKAD prefix.

---

## M

### Mempool
Unconfirmed transactions. The indexer keeps a runtime `MempoolCache` keyed by
`txid_outIdx` plus a `MempoolTxidIndex` of outpoints, fed by the
`mempooltxadd`/`mempooltxrem` NNG channels and the startup mempool sync.

---

## N

### NNG
Nanomsg-next-generation sockets used to talk to lotusd: a `sub` socket for
block/mempool notifications and a `req` socket for RPC
(`getblockrange`, block fetch). Provided by the `lotus-nng-client`
submodule; message classes live in `lib/nng-interface/`.

---

## O

### Outpoint
The `txid` plus `outIdx` pair identifying a specific transaction output.
Used as the mempool cache key and as the primary key that connects saved
transactions to blocks on rewind.

---

## P

### Platform
The one-byte platform code carried in a RANK/RNKC output: `0` (Lotusia) or
`1` (Twitter/X). Determines the `profileId` and `postId` encodings
(`docs/spec/RANK.md`).

### Post
A ranked entity owned by a profile. Carries `profileId`, optional `data`,
`firstVoted`, and `lastVoted` (used for temporal decay in feed ranking).

### Profile
The ranked entity targeted by RANK votes: an online identity on a platform.
Aggregates `ranking`, `satsPositive`/`satsNegative`, vote counts, and its
posts.

### Profile Queue
The indexer's batch of profile upserts/rewinds pending a database write
(`profileQueue`, a `ProfileMap`). Flushed by `upsertProfiles` or
`rewindProfiles` in `lib/database.ts`.

---

## R

### RANK
The LOKAD protocol for sentiment votes: OP_RETURN outputs encoding
sentiment, platform, profile ID, and optional post ID, funded by burned
sats. See `docs/spec/RANK.md`.

### Rewind
To undo indexed state when a block is disconnected (`blkdisconctd`) or a
checkpoint diverges from lotusd. Removes the block's transactions and
rewinds the affected profiles' aggregates.

### RNKC
The LOKAD comment protocol attaching text to a RANK vote, funded at a
minimum fee rate per byte. See `docs/spec/RNKC.md`.

### RNKE
The LOKAD comment-edit protocol: an RLSW patch applied to a confirmed RNKC
comment. See `docs/spec/RNKE.md`.

---

## S

### Script Payload
The hex public-key-hash script that identifies a voter or target wallet
(`scriptPayload`). Extracted from the transaction input for votes; used to
authenticate API requests and to key wallet engagement.

### Sentiment
One of three vote intents encoded as an opcode: negative (`0x00`), positive
(`0x51`), neutral (`0x60`).

### Streak
Consecutive days with at least one vote, computed by
`computeStreakFromDates` in `lib/engagement.ts`. Streak bonuses multiply the
faucet drip payout.

---

## T

### Timespan
A query time-window keyword accepted by API and Temporal activity calls:
`today`, `week`, `month`, `year`, `all`, `now`. Resolved to a UTC timestamp
by `getTimestampUTC` in `lib/database.ts`.

### Topic
A push notification channel in `category:subcategory` form, e.g.
`social:postUpvoted`. Categories: `wallet`, `stewardship`, `system`,
`social` (`lib/push.ts`). Topics are validated by
`SubscriptionManager.validateTopic`.

---

## V

### VAPID
Voluntary Application Server Identification, the web-push authentication
scheme used by `SubscriptionManager` (`VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`). Legacy GCM delivery is supported through `GCM_API_KEY`.

---

## X

### XAddress
The human-readable Lotus address form returned by wallet activity
activities and endpoints (`Address.toXAddress()` in `lib/temporal/setup.ts`).
