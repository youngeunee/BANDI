set -e

PROJECT_DIR="/workspace/S14P31C103/BandiAI"
VENV_DIR="/workspace/venv"

cd "$PROJECT_DIR"

apt update
apt install -y python3.9 python3.9-venv python3.9-dev redis-server git ffmpeg musescore3 xvfb fonts-noto-cjk fontconfig
rm -rf "$VENV_DIR"
python3.9 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

python -m pip install --upgrade pip
python -m pip install -r requirements3.txt
python -m pip install boto3 fastapi "uvicorn[standard]" redis python-multipart

cd "$PROJECT_DIR/bandi_score/arrangement/REMI-z"
python -m pip install -e .

cd "$PROJECT_DIR"

nohup redis-server --bind 127.0.0.1 --port 6379 > redis.log 2>&1 &

echo "bootstrap done"
echo "Run this before starting:"
echo "source /workspace/venv/bin/activate"
