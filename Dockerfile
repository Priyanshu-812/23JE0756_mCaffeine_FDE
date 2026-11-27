FROM node:24-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:24-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv tesseract-ocr-eng tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/src ./src
COPY backend/supabase-ca.crt ./
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist
WORKDIR /app/processor
COPY processor/requirements.txt ./
RUN python3 -m venv /app/venv && /app/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY processor/app.py processor/validation.py ./
COPY deploy/start.sh /app/start.sh
ENV NODE_ENV=production \
    PROCESSOR_URL=http://127.0.0.1:5001 \
    TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata
WORKDIR /app/backend
USER node
ENTRYPOINT ["/usr/bin/tini", "--", "/bin/bash", "/app/start.sh"]
