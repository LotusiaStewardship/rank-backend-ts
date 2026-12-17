# Building and deploying the production image

This file owns how the production image of `rank-backend-ts` is built and how it is deployed. The image recipe lives in the repository `Dockerfile`; this document is the reference for everything around it.

## Building the production image

The recipe uses the `# syntax=docker/dockerfile:1` directive, so BuildKit is required:

```bash
docker build -t lotusia/rank_backend_ts:<version> .
```

The build needs no database, no secrets, and no compiler toolchain. The Prisma client is regenerated from `schema.prisma` by `npx prisma generate` inside the build; generate reads the schema and emits code and never connects to a database. Historically the recipe ran a build-time `prisma db push` against a build-time database; that step was removed on 2026-12-16 so a build cannot touch any database.

The build context must contain the checked-out submodules (`git clone --recurse-submodules`, or `git submodule update --init --recursive` in an existing checkout). `COPY . .` carries `submodules/` into the image, and npm resolves the `lotus-nng-client` and `nanomsg` file dependencies from that directory by symlink.

The `nanomsg` submodule ignores its `build/` output directory, so a freshly cloned checkout contains no compiled native binding, and the build runs npm with `--ignore-scripts`, so nothing compiles one. The repository vendors the prebuilt binding at `vendor/nanomsg/node_nanomsg.node` (see `vendor/nanomsg/README.md` for provenance); the Dockerfile copies it into the submodule checkout, and the build's last step loads it (`node -e "require('nanomsg')"`) so an image cannot ship without a working binding.

Two build arguments parameterize infrastructure-specific values. The defaults reproduce the deployed image:

| Argument       | Default   | Controls                                  |
| -------------- | --------- | ----------------------------------------- |
| `NODE_VERSION` | `24.22.3` | Base image tag (`node:${NODE_VERSION}-bookworm`) |
| `APP_UID`      | `10605`   | UID the container runs as                 |

## The bundle gate (mandatory)

Named after the 2026-12-16 incident, where an image shipped with no bundle inside. Before anything is tagged or pushed, this must succeed:

```bash
docker run --rm --entrypoint ls <image> /app/.output/index.js
```

Never push an image that has not passed this gate.

## Runtime contract

- `ENTRYPOINT ["npm", "start", "--"]` with `CMD ["/nng/pub.pipe", "/nng/rpc.pipe"]`. The two CMD entries are the NNG pipe paths, passed as arguments to `npm start`. Override CMD per deployment to point at different pipes; no rebuild needed.
- `VOLUME /nng` holds the NNG pipes shared with `lotusd`.
- `STOPSIGNAL SIGINT`; the process shuts down gracefully on `SIGINT`.
- The container runs as the `APP_UID` build argument's UID (default `10605`); it is baked in at build time, not an environment variable.

## Deploying

Reference configuration, verified 2026-12-16:

- Bind-mount the environment file at `/app/.env`. This file carries `DATABASE_URL` pointing at the `lotusrank` PostgreSQL database, the Temporal host and namespace, and the push notification keys. It does not carry the NNG pipe paths: those come only from the CMD arguments named in the runtime contract above (the app defaults to `~/.lotus/pub.pipe` and `~/.lotus/rpc.pipe` when no arguments are given).
- Bind-mount the Temporal workflows bundle over `/app/.output/lib/temporal/workflows.js`. This overlay is required, and never remove it: the repository build emits an empty stub at that path, because Temporal workflows need a webpack bundle the repository build does not produce, so the overlay is the only functional workflows bundle. The bundled file dates from 2025-05-23, newer than the last `workflows.ts` change (2025-04-22).
- Bind-mount the `lotusd` chronik volume directory at `/nng` so the container shares the pipes with the node.
- Attach the container to the production bridge network with a static IP.
- Set the restart policy to `unless-stopped`.

## Schema sync at deploy time

Before the first boot against a new database, or after the Prisma schema changes, run:

```bash
npx prisma db push
```

Run it from a checkout with the target `DATABASE_URL` set. Schema sync is an explicit, reviewed deploy-time step, never a build side effect.

## What a healthy boot logs

In order:

1. `init=database status=connected`
2. `init=nng status=connected`
3. `init=best ...` (checkpoint height)
4. `init=syncBlocks ... status=finished`
5. `init=nng status=subscribed`
6. `init=api status=connected httpServer=listening`

An `IDX_BLOCKS_SYNC` error during sync is evidence of a decode bug: stop, capture the full logs, and never blind-restart through it. A Temporal connect warning degrades workflow-backed features, but the indexer and API keep running (documented from the 2026-12-16 boot).

## Build host

The build host is TeamCity. It is read-only for agents; the pipeline configuration lives server-side.
