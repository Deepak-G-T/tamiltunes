#!/bin/sh
set -eu

ML_HOST="127.0.0.1"
ML_PORT="${ML_PORT:-8001}"
NODE_PORT="${PORT:-10000}"

export PORT="${NODE_PORT}"
export ML_SERVICE_URL="${ML_SERVICE_URL:-http://${ML_HOST}:${ML_PORT}}"

ML_PID=""
NODE_PID=""
SHUTTING_DOWN=0

shutdown() {
  if [ "$SHUTTING_DOWN" -eq 1 ]; then
    return
  fi
  SHUTTING_DOWN=1
  echo "[unified] Shutdown signal received; stopping Node and ML processes..."

  if [ -n "$NODE_PID" ] && kill -0 "$NODE_PID" 2>/dev/null; then
    kill -TERM "$NODE_PID" 2>/dev/null || true
  fi
  if [ -n "$ML_PID" ] && kill -0 "$ML_PID" 2>/dev/null; then
    kill -TERM "$ML_PID" 2>/dev/null || true
  fi

  if [ -n "$NODE_PID" ]; then
    wait "$NODE_PID" 2>/dev/null || true
  fi
  if [ -n "$ML_PID" ]; then
    wait "$ML_PID" 2>/dev/null || true
  fi
  echo "[unified] Shutdown complete."
  exit 0
}

trap shutdown TERM INT

echo "[unified] Starting Python ML service on ${ML_HOST}:${ML_PORT}..."
(
  cd /app/ml-service
  exec uvicorn app.main:app --host "$ML_HOST" --port "$ML_PORT" --workers 1 --limit-concurrency 32 --no-access-log
) &
ML_PID=$!

# Best-effort wait up to 10s for ML readiness; never block Node startup if ML is slow
i=0
while [ "$i" -lt 20 ]; do
  if python3 -c "import urllib.request; urllib.request.urlopen('http://${ML_HOST}:${ML_PORT}/health', timeout=1)" 2>/dev/null; then
    echo "[unified] Python ML health check passed."
    break
  fi
  i=$((i + 1))
  sleep 0.5
done

echo "[unified] Starting Node.js backend on port ${NODE_PORT} (ML_SERVICE_URL=${ML_SERVICE_URL})..."
(
  cd /app/backend
  exec node src/index.js
) &
NODE_PID=$!

wait "$NODE_PID"
NODE_EXIT=$?

echo "[unified] Node.js process exited with status ${NODE_EXIT}; stopping ML service..."
if [ -n "$ML_PID" ] && kill -0 "$ML_PID" 2>/dev/null; then
  kill -TERM "$ML_PID" 2>/dev/null || true
  wait "$ML_PID" 2>/dev/null || true
fi

exit "$NODE_EXIT"
