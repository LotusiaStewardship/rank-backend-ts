import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock external module dependencies before importing Indexer
vi.mock('xpi-ts/lib/bitcore', () => ({
  BufferUtil: { reverse: (b: Uint8Array) => b },
  Opcode: {},
  Output: class {},
  Script: class {},
  Transaction: class {},
}))

vi.mock('xpi-ts/lib/rank', () => ({
  ScriptProcessor: class {
    process() {}
  },
}))

vi.mock('xpi-ts/lib/rank/script', () => ({
  isOpReturn: () => false,
}))

vi.mock('xpi-ts/utils/constants', () => ({
  RANK_OUTPUT_MIN_VALID_SATS: 1000,
  MAX_OP_RETURN_OUTPUTS: 1,
}))

vi.mock('lotus-nng-client', () => ({
  NNG: class {},
  NNG_RPC_BLOCKRANGE_SIZE: 1000,
}))

vi.mock('../util/functions', () => ({
  log: () => {},
}))

// Now safe to import
import { Indexer } from '../lib/indexer'
import { FAUCET_MILESTONE_VOTES, FAUCET_DRIP_AMOUNTS } from '../util/constants'

// ─── Helpers ────────────────────────────────────────────────────────────

/**
 * Creates a mock FaucetClaim with a given milestone.
 */
function mockClaim(milestone: number) {
  return {
    scriptPayload: 'test-payload',
    referralCode: 'REF-001',
    milestone,
    totalDripped: 0n,
    lastDripAt: new Date(),
    createdAt: new Date(),
  }
}

/**
 * Creates an Indexer instance with mocked dependencies.
 * Returns the Indexer and the mock objects for assertions.
 */
function createIndexer() {
  // Mock Temporal client
  const mockSignalWithStart = vi.fn()
  const mockTemporalClient = {
    workflow: {
      signalWithStart: mockSignalWithStart,
    },
  }

  const mockTemporal = {
    client: mockTemporalClient,
  }

  // Mock Database
  const mockGetFaucetClaim = vi.fn()
  const mockAdvanceFaucetMilestone = vi.fn()

  const mockDb = {
    getFaucetClaim: mockGetFaucetClaim,
    advanceFaucetMilestone: mockAdvanceFaucetMilestone,
  }

  // Mock remaining Indexer dependencies (minimal stubs)
  const mockState = {}
  const mockSubscriptionManager = { on: vi.fn() }

  const indexer = new (Indexer as any)({
    state: mockState,
    db: mockDb,
    temporal: mockTemporal,
    subscriptionManager: mockSubscriptionManager,
    pubUri: 'mock-pub',
    rpcUri: 'mock-rpc',
  } as any)

  return {
    indexer,
    mockDb,
    mockTemporal,
    mockSignalWithStart,
    mockGetFaucetClaim,
    mockAdvanceFaucetMilestone,
  }
}

// ─── Tests ──────────────────────────────────────────────────────────────

describe('checkFaucetMilestone', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns early when no FaucetClaim exists', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    mockGetFaucetClaim.mockResolvedValue(null)

    await (indexer as any).checkFaucetMilestone('test-payload', 5)

    // No claim → return early → no advance or temporal signal
    expect(mockAdvanceFaucetMilestone).not.toHaveBeenCalled()
    expect(mockSignalWithStart).not.toHaveBeenCalled()
  })

  it('returns early when all milestones are already completed', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    // milestone > FAUCET_MILESTONE_VOTES.length (4)
    mockGetFaucetClaim.mockResolvedValue(mockClaim(5))

    await (indexer as any).checkFaucetMilestone('test-payload', 10)

    expect(mockAdvanceFaucetMilestone).not.toHaveBeenCalled()
    expect(mockSignalWithStart).not.toHaveBeenCalled()
  })

  it('returns early when milestone index is past the last milestone', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    // milestone = FAUCET_MILESTONE_VOTES.length (4) → nextMilestoneIndex >= length
    mockGetFaucetClaim.mockResolvedValue(mockClaim(4))

    await (indexer as any).checkFaucetMilestone('test-payload', 10)

    expect(mockAdvanceFaucetMilestone).not.toHaveBeenCalled()
    expect(mockSignalWithStart).not.toHaveBeenCalled()
  })

  it('does not advance when totalVotes is below the required threshold', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    // milestone 1 → requiredVotes = FAUCET_MILESTONE_VOTES[1] = 1
    // totalVotes = 0 < 1 → no advance
    mockGetFaucetClaim.mockResolvedValue(mockClaim(1))

    await (indexer as any).checkFaucetMilestone('test-payload', 0)

    expect(mockAdvanceFaucetMilestone).not.toHaveBeenCalled()
    expect(mockSignalWithStart).not.toHaveBeenCalled()
  })

  it('advances milestone and signals Temporal when totalVotes meets the threshold', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    const claim = mockClaim(1) // milestone 1 → requiredVotes = 1
    mockGetFaucetClaim.mockResolvedValue(claim)

    mockAdvanceFaucetMilestone.mockResolvedValue({
      ...claim,
      milestone: 2,
    })

    await (indexer as any).checkFaucetMilestone('test-payload', 1)

    // Should advance milestone from 1 → 2 with the appropriate drip amount
    expect(mockAdvanceFaucetMilestone).toHaveBeenCalledWith(
      'test-payload',
      2,
      FAUCET_DRIP_AMOUNTS[1],
    )

    // Should signal Temporal with faucetDrip action
    expect(mockSignalWithStart).toHaveBeenCalledTimes(1)
    const signalArgs = mockSignalWithStart.mock.calls[0][1].signalArgs[0]
    expect(signalArgs.action).toBe('faucetDrip')
    expect(signalArgs.data.scriptPayload).toBe('test-payload')
    expect(signalArgs.data.milestone).toBe(2)
    expect(signalArgs.data.amount).toBe(FAUCET_DRIP_AMOUNTS[1].toString())
  })

  it('advances milestone for each threshold crossing', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    // Test milestone 2 → requiredVotes = 5
    const claim = mockClaim(2)
    mockGetFaucetClaim.mockResolvedValue(claim)
    mockAdvanceFaucetMilestone.mockResolvedValue({ ...claim, milestone: 3 })

    await (indexer as any).checkFaucetMilestone('test-payload', 5)

    expect(mockAdvanceFaucetMilestone).toHaveBeenCalledWith(
      'test-payload',
      3,
      FAUCET_DRIP_AMOUNTS[2],
    )
    expect(mockSignalWithStart).toHaveBeenCalledTimes(1)
  })

  it('uses the totalVotes parameter directly (not a DB query)', async () => {
    const {
      indexer,
      mockGetFaucetClaim,
      mockAdvanceFaucetMilestone,
      mockSignalWithStart,
    } = createIndexer()

    // milestone 1 → requiredVotes = 1
    // Passing totalVotes = 99 should still work (no DB query involved)
    mockGetFaucetClaim.mockResolvedValue(mockClaim(1))
    mockAdvanceFaucetMilestone.mockResolvedValue(mockClaim(2))

    await (indexer as any).checkFaucetMilestone('test-payload', 99)

    // Should advance because 99 >= 1
    expect(mockAdvanceFaucetMilestone).toHaveBeenCalledWith(
      'test-payload',
      2,
      FAUCET_DRIP_AMOUNTS[1],
    )
    expect(mockSignalWithStart).toHaveBeenCalledTimes(1)

    // With totalVotes = 0, should NOT advance even though claim exists
    vi.clearAllMocks()
    mockGetFaucetClaim.mockResolvedValue(mockClaim(1))
    await (indexer as any).checkFaucetMilestone('test-payload', 0)
    expect(mockAdvanceFaucetMilestone).not.toHaveBeenCalled()
    expect(mockSignalWithStart).not.toHaveBeenCalled()
  })
})
