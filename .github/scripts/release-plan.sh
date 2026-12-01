#!/bin/sh
# Picks the next version from the Conventional Commits since the last release.
#   usage: release-plan.sh <out dir>
#   stdout: base=<ref>, current=<x.y.z>, bump=<major|minor|patch|none>, version=<x.y.z or empty>
#   files:  <out>/commits.txt (subject, body, "---"), <out>/subjects.txt
# Last release = newest v* tag, else the last commit that touched version.json.
#   breaking (type! or BREAKING CHANGE) -> major, feat -> minor,
#   anything else -> patch, except when every commit is docs/style/test/build/ci/chore -> none.
set -eu
OUT=$1
VERSION_FILE=mods/slack/version.json
mkdir -p "$OUT"

current=$(jq -r .version "$VERSION_FILE")
base=$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || git log -1 --format=%H -- "$VERSION_FILE")

git log --no-merges --format='%s%n%b%n---' "$base..HEAD" > "$OUT/commits.txt"
git log --no-merges --format='%s' "$base..HEAD" | grep -v '^chore(release)' > "$OUT/subjects.txt" || true

SCOPE='(\([^)]*\))?'
if grep -Eq "^[a-z]+$SCOPE!: " "$OUT/subjects.txt" || grep -Eq '^BREAKING[ -]CHANGE' "$OUT/commits.txt"; then
  bump=major
elif grep -Eq "^feat$SCOPE: " "$OUT/subjects.txt"; then
  bump=minor
elif grep -Evq "^(docs|style|test|build|ci|chore)$SCOPE: " "$OUT/subjects.txt"; then
  bump=patch
else
  bump=none
fi

version=
if [ "$bump" != none ]; then
  version=$(echo "$current" | awk -F. -v b="$bump" '{
    if (b == "major") { $1++; $2 = 0; $3 = 0 }
    else if (b == "minor") { $2++; $3 = 0 }
    else { $3++ }
    printf "%d.%d.%d", $1, $2, $3 }')
fi

echo "base=$base"
echo "current=$current"
echo "bump=$bump"
echo "version=$version"
