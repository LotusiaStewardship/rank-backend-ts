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
import {
  Indexer,
  TransactionRANK,
  TransactionRNKC,
  MempoolCacheEntry,
} from '../lib/indexer'
import {
  SubscriptionManager,
  Topic,
  TopicCategory,
  TopicCategorySocial,
} from '../lib/push'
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

// ─── TopicCategorySocial - validateTopic ─────────────────────────────────

describe('TopicCategorySocial validateTopic', () => {
  it('accepts profileUpvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.profileUpvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('accepts profileDownvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.profileDownvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('accepts postUpvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.postUpvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('accepts postDownvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.postDownvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('accepts commentUpvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.commentUpvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('accepts commentDownvoted topic', () => {
    const topic =
      `${TopicCategory.social}:${TopicCategorySocial.commentDownvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(true)
  })

  it('rejects invalid social subcategory', () => {
    const topic = `${TopicCategory.social}:99` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(false)
  })

  it('rejects topic from different category', () => {
    const topic =
      `${TopicCategory.wallet}:${TopicCategorySocial.postUpvoted}` as Topic
    expect(SubscriptionManager.validateTopic(topic)).toBe(false)
  })
})

// ─── toNotification ─────────────────────────────────────────────────────

describe('toNotification', () => {
  function createTestIndexer() {
    const mockState = {}
    const mockDb = {}
    const mockTemporal = { client: {} }
    const mockSubscriptionManager = { on: vi.fn() }
    const indexer = new (Indexer as any)({
      state: mockState,
      db: mockDb,
      temporal: mockTemporal,
      subscriptionManager: mockSubscriptionManager,
      pubUri: 'mock-pub',
      rpcUri: 'mock-rpc',
    } as any)
    return indexer
  }

  function makeRankOverrides(
    overrides: Partial<TransactionRANK>,
  ): TransactionRANK {
    return {
      txid: 'test-txid',
      outIdx: 0,
      sats: 1000n,
      firstSeen: 1234567890n,
      scriptPayload: 'test-voter',
      sentiment: 'positive',
      platform: 'lotusia',
      profileId: 'test-profile',
      ...overrides,
    } as TransactionRANK
  }

  function makeRnkcOverrides(
    overrides: Partial<TransactionRNKC>,
  ): TransactionRNKC {
    return {
      txid: 'test-rnkc-txid',
      outIdx: 0,
      sats: 1000n,
      firstSeen: 1234567890n,
      scriptPayload: 'test-profile',
      data: new Uint8Array(),
      feeRate: 1,
      inReplyToPlatform: 'lotusia',
      ...overrides,
    } as TransactionRNKC
  }

  it('sets topic to postUpvoted for RANK positive with postId', () => {
    const indexer = createTestIndexer()
    const rank = makeRankOverrides({
      sentiment: 'positive',
      postId: 'post-123',
    })
    const notification = indexer.toNotification({ ...rank, type: 'RANK' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.postUpvoted}`,
    )
    expect(notification.title).toBe('You received an upvote')
    expect(notification.body).toBe('You received an upvote on post post-123')
  })

  it('sets topic to profileUpvoted for RANK positive without postId', () => {
    const indexer = createTestIndexer()
    const rank = makeRankOverrides({ sentiment: 'positive' })
    const notification = indexer.toNotification({ ...rank, type: 'RANK' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.profileUpvoted}`,
    )
    expect(notification.title).toBe('You received an upvote')
    expect(notification.body).toBe('Your profile received an upvote')
  })

  it('sets topic to postDownvoted for RANK negative with postId', () => {
    const indexer = createTestIndexer()
    const rank = makeRankOverrides({
      sentiment: 'negative',
      postId: 'post-456',
    })
    const notification = indexer.toNotification({ ...rank, type: 'RANK' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.postDownvoted}`,
    )
    expect(notification.title).toBe('You received a downvote')
    expect(notification.body).toBe('You received a downvote on post post-456')
  })

  it('sets topic to profileDownvoted for RANK negative without postId', () => {
    const indexer = createTestIndexer()
    const rank = makeRankOverrides({ sentiment: 'negative' })
    const notification = indexer.toNotification({ ...rank, type: 'RANK' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.profileDownvoted}`,
    )
    expect(notification.title).toBe('You received a downvote')
    expect(notification.body).toBe('Your profile received a downvote')
  })

  it('handles RANK neutral sentiment', () => {
    const indexer = createTestIndexer()
    const rank = makeRankOverrides({ sentiment: 'neutral', postId: 'post-789' })
    const notification = indexer.toNotification({ ...rank, type: 'RANK' })
    expect(notification.title).toBe('Someone viewed your post')
    expect(notification.body).toBe('Someone viewed your post post-789')
  })

  it('sets topic to commentUpvoted for RNKC with reply context', () => {
    const indexer = createTestIndexer()
    const rnkc = makeRnkcOverrides({
      inReplyToProfileId: 'reply-profile',
      inReplyToPostId: 'reply-post',
    })
    const notification = indexer.toNotification({ ...rnkc, type: 'RNKC' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.commentUpvoted}`,
    )
    expect(notification.title).toBe('New comment on your post')
    expect(notification.body).toContain('reply-post')
    expect(notification.body).toContain('reply-profile')
  })

  it('sets topic to commentUpvoted for RNKC without reply context', () => {
    const indexer = createTestIndexer()
    const rnkc = makeRnkcOverrides({})
    const notification = indexer.toNotification({ ...rnkc, type: 'RNKC' })
    expect(notification.topic).toBe(
      `${TopicCategory.social}:${TopicCategorySocial.commentUpvoted}`,
    )
    expect(notification.title).toBe('New comment on your post')
    expect(notification.body).toContain('test-rnkc-txid')
  })
})
