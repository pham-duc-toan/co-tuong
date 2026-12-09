#!/usr/bin/env bash
# Đưa bản web lên nhánh gh-pages (GitHub Pages). Chạy từ thư mục gốc project: bash tools/deploy.sh
# Chỉ đưa file game cần thiết; bỏ server.js, .bat, tools, bundle.js...
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cd "$ROOT"
REMOTE_URL="$(git remote get-url origin)"
mkdir -p "$TMP/engine/full" "$TMP/engine/lite"
cp index.html README.md "$TMP/"
cp -r css js "$TMP/"
cp engine/COPYING-Pikafish.txt "$TMP/engine/"
cp engine/full/pikafish.js engine/full/pikafish.wasm engine/full/pikafish.data "$TMP/engine/full/"
cp engine/lite/pikafish.js engine/lite/pikafish.wasm engine/lite/pikafish.data "$TMP/engine/lite/"
touch "$TMP/.nojekyll"
cd "$TMP"
git init -q -b gh-pages
git config user.name "$(cd "$ROOT" && git config user.name)"
git config user.email "$(cd "$ROOT" && git config user.email)"
git add -A
git commit -q -m "Deploy $(date +%Y-%m-%d_%H:%M)"
git push -f "$REMOTE_URL" gh-pages
echo "Xong. Trang web sẽ cập nhật sau khoảng 1 phút."
