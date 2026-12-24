#!/bin/bash
set -eu
cd "$(dirname "$0")"
url=http://127.0.0.1:3000
if curl -fs "$url/" | grep -q '科普编导'; then
  open "$url/"
  exit 0
fi
echo "正在启动本机工作台，试用时请保留此窗口。停止服务请按 Control+C。"
(
  for i in {1..80}; do
    if curl -fs "$url/" | grep -q '科普编导'; then
      open "$url/"
      exit 0
    fi
    sleep .5
  done
) &
exec bash scripts/start.sh
