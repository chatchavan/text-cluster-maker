#!/bin/bash
# Sets up LM Studio + the models this app needs, on macOS (Apple Silicon).
# Idempotent: safe to re-run; already-installed pieces are skipped.
#
# Usage:
#   ./scripts/setup-lmstudio.sh          # LM Studio + required models (~12 GB)
#   ./scripts/setup-lmstudio.sh --all    # also the optional comparison models (~20 GB more)
set -euo pipefail

LMS="$HOME/.lmstudio/bin/lms"
REQUIRED_MODELS=(
  "openai/gpt-oss-20b"                    # default chat model (~12 GB)
  "text-embedding-nomic-embed-text-v1.5"  # embedding model (~85 MB)
)
OPTIONAL_MODELS=(
  "google/gemma-4-26b-a4b-qat"            # alternative chat model (~16 GB)
  "qwen2.5-vl-3b-instruct"                # small/fast chat model (~5 GB)
)

step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "This script targets macOS on Apple Silicon (LM Studio requirement)." >&2
  exit 1
fi

step "LM Studio application"
if [ -d "/Applications/LM Studio.app" ]; then
  echo "already installed."
elif command -v brew >/dev/null; then
  brew install --cask lm-studio
else
  echo "Homebrew not found. Either install it (https://brew.sh) and re-run," >&2
  echo "or download LM Studio manually from https://lmstudio.ai and re-run." >&2
  exit 1
fi

step "lms command-line tool"
if [ ! -x "$LMS" ]; then
  # The CLI appears after the app has run once.
  echo "launching LM Studio once to bootstrap its CLI..."
  open -a "LM Studio"
  for _ in $(seq 1 60); do
    [ -x "$LMS" ] && break
    sleep 2
  done
  if [ ! -x "$LMS" ]; then
    echo "lms CLI did not appear at $LMS — finish the LM Studio onboarding dialog and re-run." >&2
    exit 1
  fi
fi
echo "lms found: $LMS"

step "Models"
MODELS=("${REQUIRED_MODELS[@]}")
if [ "${1:-}" = "--all" ]; then
  MODELS+=("${OPTIONAL_MODELS[@]}")
fi
DOWNLOADED="$("$LMS" ls 2>/dev/null || true)"
for model in "${MODELS[@]}"; do
  if printf '%s' "$DOWNLOADED" | grep -qF "$model"; then
    echo "$model — already downloaded."
  else
    echo "downloading $model ..."
    "$LMS" get "$model" -y
  fi
done

step "API server (with CORS, required for the web app)"
"$LMS" server start --cors

step "Verify"
if curl -sf --max-time 10 http://localhost:1234/v1/models >/dev/null; then
  echo "LM Studio API is reachable at http://localhost:1234/v1 ✓"
  echo
  echo "Next: python3 scripts/serve.py   then open http://127.0.0.1:8741"
else
  echo "Server did not respond on http://localhost:1234 — open LM Studio and check the Developer tab." >&2
  exit 1
fi
