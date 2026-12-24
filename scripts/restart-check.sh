#!/bin/bash
set -eu
cd "$(dirname "$0")/../backend"
export STUDIO_DIR="${RESTART_CHECK_DIR:?}"
case "$1" in
start)
  port="$(.venv/bin/python -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])")"
  echo "$port" > "$STUDIO_DIR/port"
  nohup .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$port" --no-access-log > "$STUDIO_DIR/server.log" 2>&1 </dev/null &
  pid=$!
  for i in {1..100}; do
    kill -0 "$pid" 2>/dev/null || exit 1
    if curl -fs -H 'X-Studio: local' "http://127.0.0.1:$port/api/v1/projects" >/dev/null; then echo "$pid"; exit 0; fi
    sleep .1
  done
  kill "$pid"; exit 1;;
write|read)
  .venv/bin/python - "$1" "$2" <<'PY'
import os,sys,urllib.request as web,json
port=open(os.path.join(os.environ['STUDIO_DIR'],'port')).read().strip()
write=sys.argv[1]=='write'
url='http://127.0.0.1:'+port+'/api/v1/projects'+('' if write else '/'+sys.argv[2])
body=json.dumps({'text':sys.argv[2],'mode':'save'}).encode() if write else None
request=web.Request(url,body,headers={'X-Studio':'local','Content-Type':'application/json'})
print(json.load(web.urlopen(request,timeout=4))['id' if write else 'text'])
PY
;;
stop) :;;
*) exit 1;;
esac
