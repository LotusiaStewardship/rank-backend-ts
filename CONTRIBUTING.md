# Contributing

## Setup

Clone with submodules, or initialize them in an existing checkout:

```sh
git clone --recurse-submodules https://github.com/LotusiaStewardship/rank-backend-ts.git
cd rank-backend-ts
mise install
npm ci
npx prisma generate
```

## Verifying your work

The verify contract is the build plus the test suite:

```sh
npm run build:dev
npm test
```

Both run in CI on every pull request and on `master`. The build emits to
`.output/`; never stage `.output/`, `prisma/`, or `node_modules/`.

## Branches

- Branch from `master`, keep it alive for less than two days.
- One logical change per branch, named after the change, e.g.
  `api-static-routes-before-catch-all`.

## Commits

`type(scope): summary`, with types: `feat`, `fix`, `docs`, `refactor`,
`test`, `chore`. No emojis in commit messages.

## Before you commit

- [ ] `npm run build:dev` passes
- [ ] `npm test` passes
- [ ] New behaviour has a test that fails without the change
- [ ] No generated files staged (`.output/`, `prisma/`, `node_modules/`)
- [ ] Documentation-only changes touch no source under `lib/`, `util/`, or
  `index.ts`

## Pull requests

- Push the card branch and open a PR into its target base: the feature branch
  when one exists, otherwise the default branch. The PR title carries the card
  key (`LOTU-12: <summary>`).
- PR CI must be green at the reviewed head; the review gate and the readiness
  check must pass before the owner reviews.
- The owner reviews and merges. Never push the default branch, merge, rebase a
  pushed branch, or force-push.

Small, reviewed for design before style.
