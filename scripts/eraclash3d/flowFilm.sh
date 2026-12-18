#!/bin/bash
# flowFilm.sh — cut the opening film (?intro=film, games/era-clash-3d/src/flowFilm.ts) from Kenne's Google Flow clips.
# Each beat I01–I13: Sayo speaking on camera (the I..-voice clip) for 2.5 s, then the I..-action clip's last 5.5 s,
# her voice running across the cut and the action clip's own sound at 0.32 under it; 8.0 s, picture and sound the
# same length (a longer audio track leaves the browser sitting on the last frame without 'ended'). Kenne's Flow score
# runs under it at 0.2, continuous across its beats: Chronicle Opening (1-7), Sayo's Letter (8-12), Sea Fog (13).
# Clip choices come from docs/era-clash-3d-flow-assets.md (the first file listed for each ID).
# usage: bash scripts/eraclash3d/flowFilm.sh   (writes public/games/era-clash/3d/assets/film/I01–I13.mp4)
set -e
FF=${FFMPEG_BIN:-/d/plajah-ffmpeg-source/check/ffmpeg-n8.1.3-29-gad3b795b72-win64-gpl-8.1/bin}
ROOT=${FLOW_ASSETS:-"D:/plajah game assets deign from promtps/Era clash assest"}
OUT=public/games/era-clash/3d/assets/film
CUT=${CUT:-2.5}
mkdir -p "$OUT"
clip() {   # first file listed for an ID in the asset manifest, as a full path
  grep -E "^\| $1 " docs/era-clash-3d-flow-assets.md | cut -d'|' -f3 | cut -d';' -f1 | sed 's/^ *//;s/ *$//' \
    | sed "s#^P1/#$ROOT/Era Clash Assets 12-17-26_part_1/#;s#^P2/#$ROOT/Era Clash Assets 12-17-26_part_2/#"
}
score() { ls "$ROOT/Era Clash Assets 12-17-26_part_2/"score_0$1_*.mp4 | head -1; }
for i in $(seq -w 1 13); do
  V=$(clip "I$i-voice"); A=$(clip "I$i-action"); n=$((10#$i))
  if [ $n -le 7 ]; then M=$(score 5); OFF=$(( (n-1)*8 )); elif [ $n -le 12 ]; then M=$(score 4); OFF=$(( (n-8)*8 )); else M=$(score 2); OFF=0; fi
  FADE=""; case $n in 1|8|13) FADE=",afade=t=in:st=0:d=1.2";; esac
  case $n in 7|12) FADE="$FADE,afade=t=out:st=6.8:d=1.2";; 13) FADE="$FADE,afade=t=out:st=6:d=2";; esac
  "$FF/ffmpeg" -v error -y -i "$V" -i "$A" -ss $OFF -t 8 -i "$M" -filter_complex \
    "[0:v]trim=0:$CUT,setpts=PTS-STARTPTS,fps=24,format=yuv420p[v0];[1:v]trim=$(awk "BEGIN{print 8.04-(8-$CUT)}"):8.04,setpts=PTS-STARTPTS,fps=24,format=yuv420p[v1];[v0][v1]concat=n=2:v=1:a=0[v];[0:a]atrim=0:8,asetpts=PTS-STARTPTS,highpass=f=70[va];[1:a]atrim=0:8,asetpts=PTS-STARTPTS,volume=0.32[aa];[2:a]aresample=48000,volume=0.2$FADE[ma];[va][aa][ma]amix=inputs=3:duration=first:normalize=0,afade=t=out:st=7.75:d=0.25[a]" \
    -map "[v]" -map "[a]" -t 8.0 -c:v libx264 -crf 20 -preset medium -c:a aac -b:a 160k -ar 48000 "$OUT/I$i.mp4" < /dev/null
  echo "I$i  $(basename "$V")  +  $(basename "$A")"
done
