FROM node:22-bookworm-slim

ENV NODE_ENV=production

# ffmpeg (and ffprobe, which ships with it) converts and measures the audio.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY app.js ./
COPY bin ./bin
COPY src ./src

# The application files stay owned by root and the server runs unprivileged,
# so a compromised process cannot modify its own code.
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "./bin/www"]
