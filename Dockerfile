FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json bun.lock* package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/apps ./apps
COPY --from=builder /app/tsconfig.json ./tsconfig.json

RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
  && mkdir -p /app/.data && chown -R appuser:appgroup /app

USER appuser
EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
