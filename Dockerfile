# Hanya untuk live (VPS). Server lokal dijalankan langsung di komputer studio.
FROM oven/bun:1.4.4-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN mkdir data && chown bun:bun data
USER bun
CMD ["bun", "src/live.ts"]
