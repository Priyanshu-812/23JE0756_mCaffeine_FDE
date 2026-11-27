FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY supabase-ca.crt ./
ENV NODE_ENV=production
USER node
CMD ["node", "src/server.js"]
