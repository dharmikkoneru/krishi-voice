# Krishi Voice - production image (Node 22, matches package.json engines)
FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

# Install dependencies first so editing app code does not bust this layer.
# There is no lockfile for npm (the repo ships bun.lock), so install from
# package.json directly; no secrets or env file are needed to build.
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# App code: index.html, kb.json, server.js, src/, sw.js, assets.
COPY --chown=node:node . .

USER node
EXPOSE 3000

# The app answers / with index.html, so a 200 there means the main screen is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
