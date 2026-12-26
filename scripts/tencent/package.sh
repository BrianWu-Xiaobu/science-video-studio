#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ ${1:-} =~ ^[0-9.]+$ ]] || { echo "Expected public IP"; exit 1; }
export STUDIO_PUBLIC_ORIGIN="https://$1"
mkdir -p data/cloud
scratch=$(mktemp -d "$PWD/data/cloud/release.XXXXXXXX")
mkdir "$scratch/web" "$scratch/dist"
cp -R frontend/{app,public,tsconfig.json,package.json,package-lock.json,next.config.mjs,postcss.config.mjs} "$scratch/web/"
ln -s "$PWD/frontend/node_modules" "$scratch/web/node_modules"
(
  cd "$scratch/web"
  python3 -c 'from pathlib import Path;p=Path("app/globals.css");p.write_text(p.read_text().replace("url(/v6/","url(/science/v6/"))'
  STUDIO_EXPORT=1 NEXT_PUBLIC_STUDIO_PATH=/science NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build --webpack
)
mv "$scratch/web/out" "$scratch/dist/web"
uv pip install --target "$scratch/dist/packages" --python-version 3.11 --python-platform x86_64-unknown-linux-gnu -r backend/requirements.txt --only-binary=:all:
cp -R backend/{app,alembic} scripts/tencent/{studio.inc,studio.service,install.sh} "$scratch/dist/"
python3 - "$scratch/dist/studio.env" <<'PY'
import secrets, hashlib, sys, os
from pathlib import Path
p=Path("data/cloud/邀请码.txt")
if not p.exists():
    with open(p,"x",opener=lambda name,flags:os.open(name,flags,0o600)) as f:
        f.write(secrets.token_urlsafe(15)+"\n")
secret=p.read_bytes().strip()
assert len(secret)>=16
Path(sys.argv[1]).write_text("STUDIO_PUBLIC_ORIGIN="+os.environ["STUDIO_PUBLIC_ORIGIN"]+"\nSTUDIO_INVITE_HASH="+hashlib.sha256(secret).hexdigest()+"\n")
PY
COPYFILE_DISABLE=1 tar -czf "$scratch/studio.tgz" --exclude='__pycache__' --exclude='.DS_Store' --exclude='._*' --exclude='*.pyc' --exclude='.env*' -C "$scratch/dist" .
shasum -a 256 "$scratch/studio.tgz"
