# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @comclass/realtime build
RUN pnpm --filter @comclass/realtime deploy --prod --legacy --prefer-offline /prod/realtime

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /prod/realtime
COPY --from=build --chown=node:node /prod/realtime /prod/realtime
USER node
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3002/healthz >/dev/null || exit 1
CMD ["node", "dist/server.js"]
