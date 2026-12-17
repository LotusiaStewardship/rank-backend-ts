# syntax=docker/dockerfile:1
# Production image recipe for rank-backend-ts. See docs/DEPLOYMENT.md.
# The TeamCity pipeline builds from this file.
#
# The build needs no database and no secrets: the prisma client is
# regenerated from schema.prisma, and schema sync is an explicit deploy-time
# step. The node base image and the runtime uid are ARG-parameterized, and
# the NNG pipe paths live in CMD so deployments can override them without a
# rebuild.
ARG NODE_VERSION=24.22.3

FROM node:${NODE_VERSION}-bookworm

WORKDIR /app
COPY . .

# The nanomsg submodule ignores its build/ output, so the prebuilt binding
# cannot live in git there. The repository vendors it instead; place it into
# the submodule checkout where node_modules/nanomsg's symlink resolves it.
# DO NOT rebuild nanomsg at image build time (no toolchain is installed).
COPY vendor/nanomsg/node_nanomsg.node \
  /app/submodules/lotus-nng-client/submodules/nanomsg/build/Release/node_nanomsg.node

# Install dependencies (no scripts: nothing compiles native code)
# Regenerate the prisma client from schema.prisma (no database needed at build time)
# Build app for prod, then prune dev dependencies and prove the vendored
# nanomsg binding loads before the image can ship.
RUN npm install --ignore-scripts \
  && npx prisma generate \
  && npm run 'build:dev' \
  && npm clean-install --ignore-scripts --omit=dev \
  && node -e "require('nanomsg')"

VOLUME /nng
ARG APP_UID=10605
USER ${APP_UID}
STOPSIGNAL SIGINT
ENTRYPOINT ["npm", "start", "--"]
CMD ["/nng/pub.pipe", "/nng/rpc.pipe"]
