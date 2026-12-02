#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
cargo test
cargo build --target wasm32-unknown-unknown --release
mkdir -p ../wasm
cp target/wasm32-unknown-unknown/release/foliocheck_core.wasm ../wasm/foliocheck_core.wasm
ls -lh ../wasm/foliocheck_core.wasm
