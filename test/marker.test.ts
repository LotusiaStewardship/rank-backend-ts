/**
 * Split-marker transactions through the indexer's parse path (DEV-464)
 *
 * The ADR 004 `xpi-ts` 0.5.0 decodes marker transactions: the last output
 * may carry value -2 on the marker P2PKH script (wire bytes
 * `feffffffffffffff`). These tests feed real serialized marker
 * transactions — built with the pinned `xpi-ts` — through the indexer and
 * assert that:
 * - parsing succeeds (0.4.1 would throw on the negative value),
 * - the marker output emits no RANK/RNKC event,
 * - a real RANK output on the same transaction still indexes, with sats
 *   uncontaminated by the marker's -2.
 *
 * Reference: xpi-ts lib/bitcore/transaction/output.ts (SPLIT_MARKER_*)
 * Reference: lib/indexer.ts processTransaction / processBlockOrMempool
 */

import { describe, it, expect, vi } from 'vitest'

// Mock the NNG transport so the suite never loads the native nanomsg
// binding. xpi-ts is NOT mocked: these tests exercise the real 0.5.0
// decoder, exactly as the indexer consumes it.
vi.mock('lotus-nng-client', () => ({
  NNG: class {},
  NNG_RPC_BLOCKRANGE_SIZE: 1000,
}))
vi.mock('lotus-nng-client/lib/nng-interface', () => ({
  Block: class Block {},
}))
vi.mock('../util/functions', () => ({
  log: () => {},
}))

import {
  Address,
  BufferUtil,
  Input,
  Networks,
  Output,
  PrivateKey,
  Script,
  Transaction,
} from 'xpi-ts/lib/bitcore'
import { Indexer } from '../lib/indexer'

// ─── Fixtures ───────────────────────────────────────────────────────────

/** ADR 004 consensus constants, mirrored from xpi-ts output.ts */
const SPLIT_MARKER_SATOSHIS = -2
const SPLIT_MARKER_SCRIPT_HEX =
  '76a9143cef0aa1e78a891f8aa34e08831605e085fbc67488ac'
const RANK_OUTPUT_MIN_VALID_SATS = 1_000_000 // xpi-ts utils/constants.ts

const KEY = new PrivateKey(Buffer.from('11'.repeat(32), 'hex'), 'regtest')
const PREV_SATOSHIS = 260_000_000

/** Voter identity the indexer derives from the input script */
const VOTER_PAYLOAD = Buffer.from(
  Script.buildPublicKeyHashIn(
    KEY.publicKey,
    Buffer.alloc(64, 2), // signature bytes; never script-verified here
    0x41, // SIGHASH_ALL | forkid, value irrelevant to parsing
  )
    .toAddress()
    .hashBuffer,
).toString('hex')

/** The P2PKH-signed input shared by every fixture */
function buildInput(): Input {
  return new Input({
    prevTxId: Buffer.alloc(32, 1),
    outputIndex: 0,
    sequenceNumber: 0xffffffff,
    script: Script.buildPublicKeyHashIn(
      KEY.publicKey,
      Buffer.alloc(64, 2), // signature bytes; never script-verified here
      0x41, // SIGHASH_ALL | forkid, value irrelevant to parsing
    ),
    output: new Output({
      script: Script.fromAddress(
        Address.fromPublicKey(KEY.publicKey, Networks.regtest),
      ),
      satoshis: PREV_SATOSHIS,
    }),
  })
}

/**
 * A minimal P2PKH-signed transaction, the way xpi-ts's own fixtures build
 * them: one input spending a P2PKH prevout, one P2PKH change output.
 */
function buildTx(): Transaction {
  const tx = new Transaction()
  tx.addInput(buildInput())
  tx.addOutput(
    new Output({
      script: Script.buildPublicKeyHashOut(KEY.toAddress()),
      satoshis: PREV_SATOSHIS - 1000,
    }),
  )
  return tx
}

/**
 * Serialize to raw bytes and parse back through the exact call the indexer
 * makes (`new Transaction(BufferUtil.from(rawArray))`).
 */
function parseLikeIndexer(tx: Transaction): Transaction {
  const raw = Buffer.from(tx.toString(), 'hex')
  return new Transaction(BufferUtil.from(new Uint8Array(raw)))
}

/** The stub of `NNGInterface.Tx` the parse path needs (no spent_coins) */
function stubNngTx() {
  return {
    spentCoinsLength: () => 0,
    spentCoins: () => null,
  }
}

/** Marker-only transaction: normal P2PKH output + trailing split marker */
function buildMarkerOnlyTx(): Transaction {
  const tx = buildTx()
  tx.addSplitMarker()
  return tx
}

/**
 * RANK script, byte layout per xpi-ts lib/rank/index.ts
 * (ScriptChunksRANKMap): OP_RETURN <push4> 'RANK' <sentiment op>
 * <0x01> <platform> <push20> <profileId>
 */
function buildRankScript(profileId: Buffer): Script {
  const script = Buffer.concat([
    Buffer.from('6a0452414e4b', 'hex'), // OP_RETURN <04> 'RANK'
    Buffer.from('51', 'hex'), // OP_1 → positive sentiment
    Buffer.from('0100', 'hex'), // <push1> platform 0x00 lotusia
    Buffer.from('14', 'hex'), // <push20>
    profileId,
  ])
  return Script.fromBuffer(script)
}

/** RANK vote transaction + trailing split marker */
function buildRankTxWithMarker(): Transaction {
  const tx = new Transaction()
  tx.addInput(buildInput())
  tx.addOutput(
    new Output({
      script: buildRankScript(Buffer.alloc(20, 0xab)),
      satoshis: 2 * RANK_OUTPUT_MIN_VALID_SATS,
    }),
  )
  tx.addOutput(
    new Output({
      script: Script.buildPublicKeyHashOut(KEY.toAddress()),
      satoshis: PREV_SATOSHIS - 1000 - 2 * RANK_OUTPUT_MIN_VALID_SATS,
    }),
  )
  tx.addSplitMarker()
  return tx
}

function createIndexer(): any {
  return new (Indexer as any)({
    state: {},
    db: {},
    temporal: {},
    subscriptionManager: { on: vi.fn() },
    pubUri: 'mock-pub',
    rpcUri: 'mock-rpc',
  })
}

// ─── Tests ──────────────────────────────────────────────────────────────

describe('split marker transactions (DEV-464)', () => {
  it('round-trips a marker transaction through the xpi-ts 0.5.0 decoder', () => {
    const tx = buildMarkerOnlyTx()
    const marker = tx.outputs[tx.outputs.length - 1]
    expect(marker.satoshis).toBe(SPLIT_MARKER_SATOSHIS)
    expect(marker.script.toBuffer().toString('hex')).toBe(
      SPLIT_MARKER_SCRIPT_HEX,
    )
    // The indexer's parse call must not throw on the negative value
    const parsed = parseLikeIndexer(tx)
    const last = parsed.outputs[parsed.outputs.length - 1]
    expect(last.satoshis).toBe(SPLIT_MARKER_SATOSHIS)
    expect(last.script.toBuffer().toString('hex')).toBe(SPLIT_MARKER_SCRIPT_HEX)
  })

  it('a marker-only transaction emits no RANK or RNKC event', () => {
    const indexer = createIndexer()
    const parsed = parseLikeIndexer(buildMarkerOnlyTx())
    const processed = indexer.processTransaction(parsed, stubNngTx(), null)
    expect(processed.ranks).toEqual([])
    expect(processed.rnkc).toBeNull()
  })

  it('a RANK output on a marker transaction still indexes, sats uncontaminated', () => {
    const indexer = createIndexer()
    const tx = buildRankTxWithMarker()
    // marker is the last output, value -2
    expect(tx.outputs[tx.outputs.length - 1].satoshis).toBe(
      SPLIT_MARKER_SATOSHIS,
    )
    const parsed = parseLikeIndexer(tx)
    const processed = indexer.processTransaction(parsed, stubNngTx(), null)
    expect(processed.ranks).toHaveLength(1)
    const rank = processed.ranks[0]
    expect(rank.outIdx).toBe(0)
    expect(rank.sentiment).toBe('positive')
    expect(rank.platform).toBe('lotusia')
    expect(rank.profileId).toBe(Buffer.alloc(20, 0xab).toString('hex'))
    expect(rank.scriptPayload).toBe(VOTER_PAYLOAD)
    // Only the RANK burn enters the sats field — never the marker's -2
    expect(rank.sats).toBe(BigInt(2 * RANK_OUTPUT_MIN_VALID_SATS))
    expect(processed.rnkc).toBeNull()
  })

  it('a mempool-style batch of txs (marker + RANK + plain) parses without error', () => {
    const indexer = createIndexer()
    const txs = [
      buildMarkerOnlyTx(), // marker only → no events
      buildRankTxWithMarker(), // RANK + marker → one RANK event
      buildTx(), // plain P2PKH → no events
    ]
    const batch = {
      txsLength: () => txs.length,
      txs: (i: number) => ({
        tx: () => ({
          rawArray: () =>
            new Uint8Array(Buffer.from(txs[i].toString(), 'hex')),
          spentCoinsLength: () => 0,
          spentCoins: () => null,
        }),
      }),
    }
    const results = indexer.processBlockOrMempool(batch)
    expect(results.ranks).toHaveLength(1)
    expect(results.ranks[0].sats).toBe(BigInt(2 * RANK_OUTPUT_MIN_VALID_SATS))
    expect(results.rnkcs).toEqual([])
  })
})
