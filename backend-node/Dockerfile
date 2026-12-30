FROM node:22-bookworm-slim
WORKDIR /srv/register
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY *.js schema.sql ./
COPY config ./config
COPY routes ./routes
COPY public ./public
USER node
CMD ["node", "server.js"]
