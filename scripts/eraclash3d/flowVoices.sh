#!/bin/bash
# flowVoices.sh — Roland's and Chen's boat lines from Kenne's Google Flow performances, in place of the Chatterbox
# reads. Flow split each line into takes of 8 s or less (<id>-A, -B, -C in docs/era-clash-3d-flow-assets.md): each
# take's speech is cut out (edges trimmed of silence), joined with 0.3 s gaps, and levelled to the game's other voice
# clips (-22.5 LUFS). The Chatterbox file is kept once in $BACKUP before it is replaced.
# usage (from the repo root): bash scripts/eraclash3d/flowVoices.sh [id ...]
set -e
FF=${FFMPEG_BIN:-/d/plajah-ffmpeg-source/check/ffmpeg-n8.1.3-29-gad3b795b72-win64-gpl-8.1/bin}
ROOT=${FLOW_ASSETS:-"D:/plajah game assets deign from promtps/Era clash assest"}
VOICE=public/games/era-clash/3d/assets/voice
BACKUP=${BACKUP:-D:/plajah-tmp/voice-chatterbox-backup}
WORK=${WORK:-D:/plajah-tmp/flowvoice}
IDS=${*:-r-voy1-tease r-voy1-love c-voy1-fish r-voy2-thrill c-voy2-humor r-voy3-honor c-voy3-tea c-voy4-past1 c-voy4-past2 r-voy4-quiet c-voy4-fate c-hold-boat r-hull-charge r-hull-mid r-hull-clear}
mkdir -p "$BACKUP" "$WORK"
"$FF/ffmpeg" -v error -y -f lavfi -i anullsrc=r=48000:cl=mono -t 0.3 "$WORK/gap.wav" < /dev/null
for id in $IDS; do
  D="$WORK/$id.$$"; mkdir -p "$D"
  grep -E "^\| $id(-[A-C])? \|" docs/era-clash-3d-flow-assets.md | cut -d'|' -f3 | cut -d';' -f1 | sed 's/^ *//;s/ *$//' \
    | sed "s#^P1/#$ROOT/Era Clash Assets 12-17-26_part_1/#;s#^P2/#$ROOT/Era Clash Assets 12-17-26_part_2/#" > "$D/parts.txt"
  n=0; : > "$D/list.txt"
  while IFS= read -r p; do
    [ -z "$p" ] && continue
    "$FF/ffmpeg" -v error -y -i "$p" -vn -ac 1 -ar 48000 \
      -af "highpass=f=80,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.08,areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.15,areverse" \
      "$D/$n.wav" < /dev/null
    [ $n -gt 0 ] && echo "file '$WORK/gap.wav'" >> "$D/list.txt"
    echo "file '$D/$n.wav'" >> "$D/list.txt"
    n=$((n+1))
  done < "$D/parts.txt"
  if [ $n -eq 0 ]; then echo "$id: no Flow take, kept as is"; continue; fi
  "$FF/ffmpeg" -v error -y -f concat -safe 0 -i "$D/list.txt" -af loudnorm=I=-22.5:TP=-2:LRA=9 -ar 44100 -c:a libmp3lame -b:a 128k "$D/$id.mp3" < /dev/null
  if [ -f "$VOICE/$id.mp3" ] && [ ! -f "$BACKUP/$id.mp3" ]; then cp "$VOICE/$id.mp3" "$BACKUP/"; fi
  cp "$D/$id.mp3" "$VOICE/$id.mp3"
  echo "$id: $n take(s), $("$FF/ffprobe" -v error -show_entries format=duration -of csv=p=0 "$VOICE/$id.mp3") s"
done
