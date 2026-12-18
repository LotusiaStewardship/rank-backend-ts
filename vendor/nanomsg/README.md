# Vendored nanomsg prebuilt binding

The `nanomsg` dependency is a `file:` link into
`submodules/lotus-nng-client/submodules/nanomsg`, whose `.gitignore` excludes
its `build/` output directory. A freshly cloned checkout therefore contains no
compiled binding, and the production build runs npm with `--ignore-scripts`, so
nothing in the recipe compiles one. This directory vendors the prebuilt
binding; the Dockerfile copies it into the submodule checkout's
`build/Release/` where the `node_modules/nanomsg` symlink resolves it at
runtime.

## Provenance

- Source: `node-nanomsg` 4.2.4, commit `0c88bc8b081faf8e31fcec03a0a5886cc292705d`
  (`https://github.com/zboszor/node-nanomsg`), with the nanomsg C library
  submodule `deps/nanomsg` at commit `96113e933971f095a44cc2bdcb6694e3976c5d2b`
  (`https://github.com/nanomsg/nanomsg`), MIT licensed.
- Target: linux/amd64, Node.js 24 ABI (`NODE_MODULE_VERSION` 137). Links only
  against system libraries (`libstdc++`, `libm`, `libgcc_s`, `libc`); the
  nanomsg C library is statically linked in.
- Identity: md5 `f99363a6553bd3e2ed1241966c62d5c6`, 383,520 bytes. This is the
  byte-identical binary baked into the deployed image
  `lotusia/rank_backend_ts:0.5.4-e45b094` (digest `sha256:9e683d31...`), which
  boots with `init=nng status=connected`.

Do not rebuild this binding at image build time. If the binding needs a
rebuild (Node ABI bump, architecture change, nanomsg source update), rebuild
it in a checked-out submodule (`npm rebuild` in
`submodules/lotus-nng-client/submodules/nanomsg` with its nested `deps/nanomsg`
submodule initialized), verify it against a scratch node process, and replace
the file here along with this provenance block.
