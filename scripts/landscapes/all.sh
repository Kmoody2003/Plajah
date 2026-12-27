#!/usr/bin/env bash
# Every landscape, four at a time: scripts/landscapes/all.sh   (DRAFT=1 for quick shapes)
cd "$(dirname "$0")/../.." && npx esbuild scripts/landscapes/bake.ts --bundle --platform=node --format=esm --external:sharp --outfile=scripts/landscapes/.bake.mjs --log-level=error
printf '%s\n' ${@:-mirror meadow pine shore snow dunes loch aurora autumn above lavender moonlit} | xargs -P 4 -I{} node scripts/landscapes/.bake.mjs {}
rm -f scripts/landscapes/.bake.mjs
