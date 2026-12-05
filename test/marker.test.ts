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

  /**
   * RNKC script, byte layout per xpi-ts lib/rank/index.ts
   * (ScriptChunksRNKCMap): OP_RETURN <push4> 'RNKC' <0x01> <platform>
   * <push20> <profileId>
   */
  function buildRnkcScript(profileId: Buffer): Script {
    const script = Buffer.concat([
      Buffer.from('6a04524e4b43', 'hex'), // OP_RETURN <04> 'RNKC'
      Buffer.from('0100', 'hex'), // <push1> platform 0x00 lotusia
      Buffer.from('14', 'hex'), // <push20>
      profileId,
    ])
    return Script.fromBuffer(script)
  }

  /**
   * Supplemental comment script (outIdx 1/2): OP_RETURN <OP_PUSHDATA1>
   * <len> <data>
   */
  function buildCommentScript(data: Buffer): Script {
    const script = Buffer.concat([
      Buffer.from('6a4c', 'hex'), // OP_RETURN <OP_PUSHDATA1>
      Buffer.from([data.length]),
      data,
    ])
    return Script.fromBuffer(script)
  }

  /**
   * Neutral-sentiment RANK script (OP_16), used for zero-value supplemental
   * RANK outputs at outIdx 1.
   */
  function buildNeutralRankScript(profileId: Buffer): Script {
    const script = Buffer.concat([
      Buffer.from('6a0452414e4b', 'hex'), // OP_RETURN <04> 'RANK'
      Buffer.from('60', 'hex'), // OP_16 → neutral sentiment
      Buffer.from('0100', 'hex'), // <push1> platform 0x00 lotusia
      Buffer.from('14', 'hex'), // <push20>
      profileId,
    ])
    return Script.fromBuffer(script)
  }

  it('an RNKC transaction with a trailing marker indexes the comment from outIdx 1 only (addScript break)', () => {
    const indexer = createIndexer()
    const tx = new Transaction()
    tx.addInput(buildInput())
    tx.addOutput(
      new Output({
        script: buildRnkcScript(Buffer.alloc(20, 0xcd)),
        satoshis: 20_000_000, // RNKC burn: >= RNKC_MIN_FEE_RATE * 1 byte
      }),
    )
    const commentData = Buffer.from([0x41]) // 'A'
    tx.addOutput(
      new Output({
        script: buildCommentScript(commentData),
        satoshis: 0,
      }),
    )
    tx.addSplitMarker()
    expect(tx.outputs[tx.outputs.length - 1].satoshis).toBe(
      SPLIT_MARKER_SATOSHIS,
    )
    const parsed = parseLikeIndexer(tx)
    const processed = indexer.processTransaction(parsed, stubNngTx(), null)
    // The RNKC still indexes — the marker only stops supplemental collection
    expect(processed.rnkc).not.toBeNull()
    const rnkc = processed.rnkc!
    expect(rnkc.outIdx).toBe(0)
    expect(rnkc.inReplyToPlatform).toBe('lotusia')
    expect(rnkc.inReplyToProfileId).toBe(Buffer.alloc(20, 0xcd).toString('hex'))
    // Comment data comes from outIdx 1 alone; the marker script (P2PKH, not
    // OP_RETURN) made addScript return false and was never appended
    expect(Buffer.from(rnkc.data).toString()).toBe('A')
    expect(rnkc.data.length).toBe(1)
    expect(rnkc.feeRate).toBe(20_000_000)
    expect(rnkc.scriptPayload).toBe(VOTER_PAYLOAD)
    expect(processed.ranks).toEqual([])
  })

  it('a supplemental neutral RANK at outIdx 1 indexes in order before the marker stops outIdx 2', () => {
    const indexer = createIndexer()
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
        script: buildNeutralRankScript(Buffer.alloc(20, 0xab)),
        satoshis: 0,
      }),
    )
    tx.addSplitMarker() // marker lands at outIdx 2
    const parsed = parseLikeIndexer(tx)
    const processed = indexer.processTransaction(parsed, stubNngTx(), null)
    expect(processed.ranks).toHaveLength(2)
    // Ordering: primary vote first, supplemental second
    expect(processed.ranks[0].outIdx).toBe(0)
    expect(processed.ranks[0].sentiment).toBe('positive')
    expect(processed.ranks[0].sats).toBe(BigInt(2 * RANK_OUTPUT_MIN_VALID_SATS))
    expect(processed.ranks[1].outIdx).toBe(1)
    expect(processed.ranks[1].sentiment).toBe('neutral')
    expect(processed.ranks[1].sats).toBe(0n)
    // firstSeen increments per output in order
    expect(processed.ranks[1].firstSeen).toBe(
      processed.ranks[0].firstSeen + 1n,
    )
    expect(processed.rnkc).toBeNull()
  })

  it('a RANK-shaped output after the marker is ignored (post-marker outputs never processed)', () => {
    const indexer = createIndexer()
    const tx = new Transaction()
    tx.addInput(buildInput())
    tx.addOutput(
      new Output({
        script: buildRankScript(Buffer.alloc(20, 0xab)),
        satoshis: 2 * RANK_OUTPUT_MIN_VALID_SATS,
      }),
    )
    // A perfectly valid zero-value neutral RANK, which ends up after the
    // marker below — must never be indexed
    tx.addOutput(
      new Output({
        script: buildNeutralRankScript(Buffer.alloc(20, 0xab)),
        satoshis: 0,
      }),
    )
    // Marker inserted mid-transaction (outIdx 1). NOTE: xpi-ts 0.5.0 refuses
    // to *decode* such a transaction (`_checkSplitMarkerShape` runs inside
    // fromBuffer), so the indexer can never see this shape through the parse
    // path. We splice the marker into the in-memory outputs array to unit-test
    // the indexer's own loop break (satoshis < 0 → break) as defense in depth.
    const marker = new Output({
      script: Script.fromBuffer(Buffer.from(SPLIT_MARKER_SCRIPT_HEX, 'hex')),
      satoshis: SPLIT_MARKER_SATOSHIS,
    })
    ;(tx.outputs as Output[]).splice(1, 0, marker)
    expect(tx.outputs[1].satoshis).toBe(SPLIT_MARKER_SATOSHIS)
    expect(tx.outputs[2].satoshis).toBe(0)

    // In-memory object directly (no re-decode: the decoder would reject this
    // shape before the indexer ever ran)
    const processed = indexer.processTransaction(tx, stubNngTx(), null)
    // Only the primary RANK at outIdx 0 indexes
    expect(processed.ranks).toHaveLength(1)
    expect(processed.ranks[0].outIdx).toBe(0)
    expect(processed.ranks[0].sats).toBe(BigInt(2 * RANK_OUTPUT_MIN_VALID_SATS))
    // The outIdx 2 RANK-shaped output produced nothing, and no negative
    // sats leaked into any result
    for (const rank of processed.ranks) {
      expect(rank.sats).toBeGreaterThanOrEqual(0n)
    }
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
