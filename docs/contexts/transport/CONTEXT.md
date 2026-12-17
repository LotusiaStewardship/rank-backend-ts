# Context: Transport (NNG)

## Purpose

The wire layer to lotusd: nanomsg-next-generation sockets (pub/sub for
notifications, request/reply for RPC) and the flatbuffers message classes
that encode and decode every message.

## Code locations

- `lib/nng-interface/` — generated flatbuffers TypeScript classes
  (`block.ts`, `tx.ts`, `block-header.ts`, `get-block-range-*.ts`,
  `rpc-result.ts`, `block-connected.ts`, `block-disconnected.ts`, ...)
- `nng_interface.fbs` — the flatbuffers schema
- `submodules/lotus-nng-client` — the `NNG` client library (socket
  management, processors, `rpcGetBlockRange`)

## Key concepts

- **Socket types** — `sub` (subscriptions to channels) and `req` (RPC).
- **Channels** — `mempooltxadd`, `mempooltxrem`, `blkconnected`,
  `blkdisconctd`.
- **Message processors** — callbacks registered per NNG message type.

## Integration points

- Socket paths default to `~/.lotus/pub.pipe` and `~/.lotus/rpc.pipe`
  (`NNG_PUB_DEFAULT_SOCKET_PATH`, `NNG_RPC_DEFAULT_SOCKET_PATH`), overridden
  by CLI arguments (`index.ts`).
- Batch and reconnect behavior is tuned by constants in `util/constants.ts`
  (`NNG_MESSAGE_BATCH_SIZE`, `NNG_SOCKET_RECONN`,
  `NNG_REQUEST_TIMEOUT_LENGTH`).

## Invariants

- Block range RPC fetches at most `NNG_RPC_BLOCKRANGE_SIZE` blocks per call.
- Generated classes are checked into `lib/nng-interface/`; regeneration
  follows the flatbuffers schema, not hand edits.
