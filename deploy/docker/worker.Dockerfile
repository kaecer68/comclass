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
RUN pnpm --filter @comclass/worker build
RUN CI=true pnpm prune --prod

FROM node:22-alpine AS runtime
RUN apk add --no-cache libstdc++
ENV NODE_ENV=production
WORKDIR /app/apps/worker
COPY --from=build --chown=node:node /app /app
USER node
CMD ["node", "dist/index.js"]
