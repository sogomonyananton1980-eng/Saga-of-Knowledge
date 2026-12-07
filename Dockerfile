FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production SAGA_HOST=0.0.0.0
EXPOSE 8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force \
    && install -d -o node -g node /home/node/Saga-of-Knowledge

COPY server.mjs env.mjs accounts.mjs database.mjs tutor.mjs local-compiler.mjs daily-quests.mjs russian_trusted_root_ca.pem ./
COPY index.html 404.html offline.html style.css script.js account-ui.js course-ui.js sw.js course.json ./
COPY fonts ./fonts
COPY diagrams ./diagrams

USER node
CMD ["node", "server.mjs"]
