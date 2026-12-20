#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_DIR="${HOME}/.gemini/config/plugins/layercraft"

cd "$SRC_DIR"
npm run build

mkdir -p "$PLUGIN_DIR"
rm -rf "$PLUGIN_DIR/dist" "$PLUGIN_DIR/assets" "$PLUGIN_DIR/skills" "$PLUGIN_DIR/bin"

cp "$SRC_DIR/plugin.json" "$PLUGIN_DIR/plugin.json"
cp "$SRC_DIR/mcp_config.json" "$PLUGIN_DIR/mcp_config.json"
cp "$SRC_DIR/README.md" "$PLUGIN_DIR/README.md"
cp "$SRC_DIR/package.json" "$PLUGIN_DIR/package.json"
cp "$SRC_DIR/package-lock.json" "$PLUGIN_DIR/package-lock.json"
cp -R "$SRC_DIR/dist" "$PLUGIN_DIR/dist"
cp -R "$SRC_DIR/assets" "$PLUGIN_DIR/assets"
cp -R "$SRC_DIR/skills" "$PLUGIN_DIR/skills"
cp -R "$SRC_DIR/bin" "$PLUGIN_DIR/bin"
chmod +x "$PLUGIN_DIR/bin/layercraft-server"

# Copy runtime node_modules if not present or package.json changed
if [[ ! -d "$PLUGIN_DIR/node_modules" ]]; then
  cp -a "$SRC_DIR/node_modules" "$PLUGIN_DIR/node_modules"
fi

echo "LayerCraft plugin installed to: $PLUGIN_DIR"
