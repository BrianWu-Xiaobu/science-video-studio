#!/bin/bash
# First install on a prepared Python 3.11 x86_64 host. Pass the existing TLS vhost file.
set -euo pipefail
cd "$(dirname "$0")"
vhost=${1:?pass TLS vhost file}
root=/opt/science-video-studio
unit=/etc/systemd/system/science-video-studio.service
test -f "$vhost"
test ! -e "$root" && test ! -e "$unit" || { echo 'Existing installation detected'; exit 1; }
test "$(uname -m)" = x86_64
python3 -c 'import sys;assert sys.version_info[:2]==(3,11)'
if ss -lnt | grep -q ':8317 '; then echo 'Port already in use'; exit 1; fi
nginx -t
origin=$(sed -n 's/^STUDIO_PUBLIC_ORIGIN=//p' studio.env)
ip=${origin#https://}
[[ $ip =~ ^[0-9.]+$ ]]
check() { curl -fsS --max-time 8 --resolve "$ip:443:127.0.0.1" "$origin$1"; }
before=$(check / | sha256sum)
cp -a "$vhost" "$PWD/previous-vhost"
changed=0
rollback() {
    set +e
    if [ "$changed" = 1 ]; then
        cp -a "$PWD/previous-vhost" "$vhost"
        nginx -t && nginx -s reload
    fi
    journalctl -u science-video-studio -n 10 --no-pager
    systemctl disable --now science-video-studio
    mv "$unit" "$PWD/failed-unit"
    systemctl daemon-reload
    mv "$root" "$PWD/failed-install"
    echo 'Install rolled back'
}
install -d -m755 "$root/current"
cp -R packages alembic app web studio.inc studio.env "$root/current/"
install -m644 studio.service "$unit"
trap rollback ERR
systemctl daemon-reload
systemctl enable --now science-video-studio
api=/api/v1/session
curl -fsS --retry 6 --retry-connrefused --retry-delay 1 -H 'X-Studio: local' "http://127.0.0.1:8317$api" | grep -q '"inviteRequired":true'
python3 - "$vhost" "$ip" <<'PY'
from pathlib import Path
import sys,re
p=Path(sys.argv[1])
s=p.read_text()
assert "/science" not in s
pattern=r"(?m)^([ \t]*)listen\s+443\s+ssl\s+default_server;"
assert len(re.findall(pattern,s))==1 and "server_name "+sys.argv[2]+";" in s
p.write_text(re.sub(pattern,lambda m:m[0]+"\n"+m[1]+"include /opt/science-video-studio/current/studio.inc;",s))
PY
changed=1
nginx -t
nginx -s reload
sleep 1
check /science/ | grep '科普编导' >/dev/null
curl -fsS --resolve "$ip:443:127.0.0.1" -H 'X-Studio: local' "$origin/science$api" | grep -q '"inviteRequired":true'
test "$before" = "$(check / | sha256sum)"
trap - ERR
echo "STUDIO_OK $origin/science/   HOME_UNCHANGED"
