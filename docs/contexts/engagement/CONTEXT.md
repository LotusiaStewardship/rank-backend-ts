# Context: Engagement

## Purpose

The engagement scoring system: Engagement Points (EP), tiers, streaks, and
referral bonuses that convert wallet activity into a tiered faucet drip
multiplier.

## Code locations

- `lib/engagement.ts` — weights, thresholds, and computation functions
- `util/constants.ts` — faucet drip milestones and amounts
  (`FAUCET_DRIP_MILESTONE_*`)

## Key concepts

- **EP weights** — votes, referrals, referee milestones, comments, burn
  (square-root scaled), streak, and capped account age
  (`EP_WEIGHTS`).
- **Tiers** — Newcomer through Steward (`TIER_THRESHOLDS`), each with a
  payout bonus multiplier.
- **Streaks** — consecutive voting days (`STREAK_BONUS_THRESHOLDS`,
  `computeStreakFromDates`).
- **Referrals** — `REFERRER_BONUS` applied when a referee crosses vote
  milestones; redemption is gated by `util/constants.ts`
  (`REFERRAL_*`).

## Integration points

- `computeFullEngagement` gathers metrics from `lib/database.ts` and returns
  the full profile ready for upsert.
- The REST API exposes wallet engagement via `lib/api/routes/wallet.ts`.
- The indexer's `checkFaucetMilestone` applies drip amounts by milestone.

## Invariants

- Burn contributes at square-root scale to limit whale dominance.
- Account age is capped at 12 months for scoring.
- A streak breaks when more than one day passes between vote dates.
