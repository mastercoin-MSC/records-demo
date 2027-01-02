#!/usr/bin/env bash
# 1-command local dev environment + self-check for Mastercoin Records.
# Zero external dependencies — works with node (>=18) or python3.
#
# Usage:
#   ./scripts/dev.sh               # run self-check, then serve demo on :8787
#   ./scripts/dev.sh --check-only  # run self-check only and exit
#   PORT=9000 ./scripts/dev.sh     # serve on a custom port
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-8787}"
CHECK_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --check-only) CHECK_ONLY=1 ;;
    -h|--help)
      echo "Usage: ./scripts/dev.sh [--check-only]"
      echo "  PORT=8787  Local HTTP port for the Record Vault demo (default: 8787)"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 1
      ;;
  esac
done

cd "$ROOT_DIR"

echo "=== Mastercoin Records — Local Dev & Self-Check ==="
echo "Network: Bitcoin Signet (test network, zero protocol fee)"
echo

if command -v node >/dev/null 2>&1; then
  echo "[1/2] Running SDK & Signet recorder test suites..."
  node --test sdk/test/*.mjs recorder/test/*.mjs
  echo
  echo "[2/2] Running partner first-attestation self-test..."
  node examples/first-attestation.mjs --self-test
  echo
else
  echo "Warning: 'node' not found — skipping JS SDK self-tests."
  echo "Install Node.js >= 18 to run the SDK, examples, and Signet recorder."
  echo
  if [ "$CHECK_ONLY" -eq 1 ]; then
    echo "Error: --check-only requires Node.js >= 18." >&2
    exit 1
  fi
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  echo "All local self-checks passed."
  exit 0
fi

echo "Starting local Record Vault demo at http://127.0.0.1:${PORT}"
echo "Press Ctrl+C to stop."
echo

if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT" --bind 127.0.0.1
elif command -v node >/dev/null 2>&1; then
  exec node -e '
    const http = require("node:http");
    const fs = require("node:fs");
    const path = require("node:path");
    const port = Number(process.env.PORT || 8787);
    const root = process.cwd();
    const mime = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".mjs": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".json": "application/json; charset=utf-8",
      ".png": "image/png",
      ".txt": "text/plain; charset=utf-8",
    };
    http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep) && file !== root) {
        res.writeHead(403); return res.end("Forbidden");
      }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
        res.end(data);
      });
    }).listen(port, "127.0.0.1");
  '
else
  echo "Error: neither 'python3' nor 'node' is installed." >&2
  echo "Install Node.js >= 18 or Python 3 to run the local dev server." >&2
  exit 1
fi
