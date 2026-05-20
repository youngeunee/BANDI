set -e

PROJECT_DIR="/workspace/S14P31C103/BandiAI"

cd "$PROJECT_DIR"
source /workspace/venv/bin/activate

export BANDI_DEMUCS_DEVICE=cuda
export BANDI_ARRANGEMENT_DEVICE=cuda
export AWS_DEFAULT_REGION=ap-northeast-2
export BANDI_RESULT_BUCKET=bandi-s3-bucket
export BANDI_RESULT_PREFIX=bandi

pkill -f "uvicorn" || true
pkill -f "bandi_api.worker" || true

redis-cli ping >/dev/null 2>&1 || nohup redis-server --bind 127.0.0.1 --port 6379 > redis.log 2>&1 &

nohup python -m uvicorn bandi_api.main:app --host 0.0.0.0 --port 8000 > api.log 2>&1 &
nohup python -m bandi_api.worker > worker-1.log 2>&1 &
nohup python -m bandi_api.worker > worker-2.log 2>&1 &

echo "started api + 2 workers"
