# syntax=docker/dockerfile:1
# Production image recipe for rank-backend-ts. See docs/DEPLOYMENT.md.
# The TeamCity pipeline builds from this file.
#
# History: reconstructed 2026-12-16 (DEV-740) from the layer history of the
# image that shipped broken that day, then generalized per the Steward's
# rulings: prisma generate replaces the build-time db push (the build needs no
# database; schema sync is an explicit deploy-time step), the node base and
# runtime uid are ARG-parameterized, and the NNG pipe paths moved from
# ENTRYPOINT into CMD so deployments can override them without a rebuild.
ARG NODE_VERSION=24.22.3

FROM node:${NODE_VERSION}-bookworm

WORKDIR /app
COPY . .

# Install dependencies (DO NOT rebuild nanomsg; use the vendored prebuilt binding)
# Regenerate the prisma client from schema.prisma (no database needed at build time)
# Build app for prod
RUN npm install --ignore-scripts \
  && npx prisma generate \
  && npm run 'build:dev' \
  && npm clean-install --ignore-scripts --omit=dev

VOLUME /nng
ARG APP_UID=10605
USER ${APP_UID}
STOPSIGNAL SIGINT
ENTRYPOINT ["npm", "start", "--"]
CMD ["/nng/pub.pipe", "/nng/rpc.pipe"]
