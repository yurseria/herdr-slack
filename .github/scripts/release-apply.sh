#!/bin/sh
# Writes the new version into mods/slack/version.json and the GitHub Release body.
# version.json keeps every release in `history` (newest first, at most 30) so an install several
# versions behind can show what changed in each; `version`/`date`/`notes` stay the latest (older installs read those).
#   usage: release-apply.sh <version> <out dir>
# Notes come from <out>/notes.json (a JSON array of strings written by Copilot CLI).
# If that file is missing or malformed, the feat/fix/perf subjects (or all subjects) are used.
set -eu
VERSION=$1
OUT=$2
VERSION_FILE=mods/slack/version.json

notes=
if [ -f "$OUT/notes.json" ] && jq -e 'type == "array" and length > 0 and all(.[]; type == "string" and length > 0)' "$OUT/notes.json" > /dev/null 2>&1; then
  notes=$(jq -c '.[:8]' "$OUT/notes.json")
  echo "notes: Copilot"
else
  strip='s/^[a-z]+(\([^)]*\))?!?: //'
  picked=$(grep -E '^(feat|fix|perf)(\([^)]*\))?!?: ' "$OUT/subjects.txt" || true)
  [ -n "$picked" ] || picked=$(cat "$OUT/subjects.txt")
  notes=$(printf '%s\n' "$picked" | sed -E "$strip" | head -n 8 | jq -R . | jq -sc 'map(select(length > 0))')
  echo "notes: commit subjects"
fi

date=$(TZ=Asia/Seoul date +%F)
jq --arg v "$VERSION" --arg d "$date" --argjson n "$notes" \
  '.version = $v | .date = $d | .notes = $n
   | .history = ([{version: $v, date: $d, notes: $n}] + ((.history // []) | map(select(.version != $v))))[:30]' \
  "$VERSION_FILE" > "$OUT/version.json"
mv "$OUT/version.json" "$VERSION_FILE"

{
  printf '%s\n' "$notes" | jq -r '.[] | "- " + .'
  printf '\n<details><summary>Commits</summary>\n\n'
  sed 's/^/- /' "$OUT/subjects.txt"
  printf '\n</details>\n'
} > "$OUT/release.md"
