import { describe, it, expect, vi } from 'vitest'

// Mock heavy or native module dependencies before importing the API class.
// Only the middleware mount order is under test; no route handler runs.
vi.mock('xpi-ts/lib/bitcore', () => ({
  Address: { fromPublicKeyHash: () => ({}) },
  BufferUtil: { from: () => ({}), reverse: (b: unknown) => b },
  Message: class {},
  Networks: { livenet: {} },
}))

vi.mock('xpi-ts/lib/rank', () => ({
  PlatformConfiguration: new Map(),
  ScriptProcessor: class {},
}))

vi.mock('../lib/database', () => ({ Database: class {} }))
vi.mock('../lib/temporal', () => ({ Temporal: class {} }))
vi.mock('../lib/engagement', () => ({
  getTierName: () => '',
  getTierBonus: () => 0,
  computeStreakBonus: () => 0,
}))
vi.mock('../lib/push', () => ({
  SubscriptionManager: class {},
  Topic: {},
  TopicCategory: {},
  TopicCategorySocial: {},
}))
vi.mock('../util/functions', () => ({
  log: () => {},
  sendJSON: () => {},
  sendAndLogError: () => {},
  sendRateLimitExceededJSON: () => {},
  toLogEntries: () => [],
  recomputeInstanceId: async () => true,
  extractScriptPayload: () => null,
}))

// Now safe to import
import { API } from '../lib/api/router'

interface AppLayer {
  name: string
  regexp: RegExp
  handle: { resetKey?: unknown; getKey?: unknown }
}

function apiStack(): AppLayer[] {
  const api = new API({
    authCache: {} as never,
    routers: [],
    state: {} as never,
    db: {} as never,
    temporal: {} as never,
    subscriptionManager: {} as never,
  })
  const app = (api as unknown as { app: unknown }).app as {
    _router: { stack: AppLayer[] }
  }
  return app._router.stack
}

describe('API middleware mount order', () => {
  it('mounts the rate limiter before the /api/v1 router', () => {
    // The express-rate-limit middleware is the only layer whose handler
    // carries resetKey/getKey; the API router layer is named 'router'.
    const stack = apiStack()
    const rateLimitIndex = stack.findIndex(
      layer => typeof layer.handle.resetKey === 'function',
    )
    const apiRouterIndex = stack.findIndex(
      layer => layer.name === 'router' && layer.regexp.test('/api/v1'),
    )
    expect(rateLimitIndex).toBeGreaterThan(-1)
    expect(apiRouterIndex).toBeGreaterThan(-1)
    // Route handlers end the response without calling next(), so a limiter
    // mounted after the router never runs.
    expect(rateLimitIndex).toBeLessThan(apiRouterIndex)
  })
})
