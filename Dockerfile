# Unified TamilTune Backend (Node.js 22 + Python 3.11 FastAPI ML)
# Standalone ml-service/Dockerfile remains untouched.

FROM node:24-bookworm-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NODE_ENV=production \
    PORT=10000 \
    ML_PORT=8001 \
    ML_SERVICE_URL=http://127.0.0.1:8001 \
    WEB_CONCURRENCY=1 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    MALLOC_ARENA_MAX=2 \
    NODE_OPTIONS="--max-old-space-size=200"

# Install Python 3.11, venv, OpenSSL (required by Prisma), and tini for clean signal handling
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip python3-venv openssl ca-certificates tini procps \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1. Install Python ML dependencies into isolated venv (excluding pytest in production)
COPY ml-service/requirements.txt ./ml-service/requirements.txt
RUN python3 -m venv /opt/ml-venv \
    && /opt/ml-venv/bin/pip install --no-cache-dir --upgrade pip \
    && grep -v '^pytest' ./ml-service/requirements.txt > /tmp/ml-prod-reqs.txt \
    && /opt/ml-venv/bin/pip install --no-cache-dir -r /tmp/ml-prod-reqs.txt \
    && rm -f /tmp/ml-prod-reqs.txt

ENV PATH="/opt/ml-venv/bin:${PATH}"

# 2. Install Node.js backend dependencies and generate Prisma Client
COPY backend/package*.json ./backend/
RUN cd /app/backend && npm ci --omit=dev

COPY backend/prisma ./backend/prisma
RUN cd /app/backend && npx prisma generate

# 3. Copy backend, ML application, and unified supervisor script
COPY backend ./backend
COPY ml-service/app ./ml-service/app
COPY scripts/start-unified.sh ./scripts/start-unified.sh

RUN chmod +x /app/scripts/start-unified.sh \
    && useradd --create-home --shell /bin/sh appuser \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=4s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 10000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/app/scripts/start-unified.sh"]
