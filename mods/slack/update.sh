#!/bin/sh
# Slack 레이아웃 업데이트: 새 버전을 받아 mods/ 와 themes/ 를 바꾼다(layouts/slack.json 은 그대로 둔다).
# Herdr 는 바뀐 모드를 곧바로 다시 불러오므로, update.js 가 이 파일을 data/slack/update 로 복사해
# 모드와 따로 실행한다. 바꾸기 전 파일은 data/slack/backup/<시각>/ 에 남기고(최근 3개), 실패하면 되돌린다.
# 결과는 data/slack/update/result.json 에 남긴다.
# 사용법: update.sh <Herdr 홈> <압축 파일 주소> <실행 id>
set -u
HOME_DIR=$1
URL=$2
ID=$3
WORK="$HOME_DIR/data/slack/update"
RESULT="$WORK/result.json"
BACKUPS="$HOME_DIR/data/slack/backup"
mkdir -p "$WORK" || exit 1
TMP=$(mktemp -d "${TMPDIR:-/tmp}/herdr-slack-update.XXXXXX") || exit 1
trap 'rm -rf "$TMP"' EXIT

result() { # ok version message
  printf '{"id":"%s","ok":%s,"version":"%s","message":"%s"}\n' "$ID" "$1" "$2" "$3" > "$RESULT.tmp" && mv "$RESULT.tmp" "$RESULT"
}
fail() { echo "fail: $1"; result false "" "$1"; exit 1; }

echo "download $URL"
curl -fsSL --max-time 180 "$URL" -o "$TMP/archive.tgz" || fail "새 버전을 내려받지 못했어요."
mkdir "$TMP/src" && tar -xzf "$TMP/archive.tgz" -C "$TMP/src" --strip-components 1 || fail "받은 파일의 압축을 풀지 못했어요."
[ -f "$TMP/src/mods/slack/version.json" ] || fail "받은 파일에 slack 모드가 없어요."
GOT=$(sed -n 's/.*"version" *: *"\([^"]*\)".*/\1/p' "$TMP/src/mods/slack/version.json" | head -n 1)
[ -n "$GOT" ] || fail "받은 파일의 버전을 읽지 못했어요."
MODS=$(cd "$TMP/src/mods" && ls)
echo "version $GOT, mods: $(echo $MODS)"

BACKUP="$BACKUPS/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP/mods" "$BACKUP/themes" || fail "백업 폴더를 만들지 못했어요."
for m in $MODS; do
  if [ -d "$HOME_DIR/mods/$m" ]; then cp -R "$HOME_DIR/mods/$m" "$BACKUP/mods/" || fail "백업하지 못했어요."; fi
done
for f in "$TMP/src/themes/"*.json; do
  b=$(basename "$f")
  if [ -f "$HOME_DIR/themes/$b" ]; then cp "$HOME_DIR/themes/$b" "$BACKUP/themes/" || fail "백업하지 못했어요."; fi
done
echo "backup $BACKUP"

restore() {
  echo "restore from $BACKUP"
  for m in $MODS; do
    if [ -d "$BACKUP/mods/$m" ]; then cp -R "$BACKUP/mods/$m/." "$HOME_DIR/mods/$m/"; fi
  done
  for f in "$BACKUP/themes/"*.json; do [ -f "$f" ] && cp "$f" "$HOME_DIR/themes/"; done
}
for m in $MODS; do
  mkdir -p "$HOME_DIR/mods/$m" && cp -R "$TMP/src/mods/$m/." "$HOME_DIR/mods/$m/" || { restore; fail "파일을 바꾸다 실패해서 원래대로 되돌렸어요."; }
done
mkdir -p "$HOME_DIR/themes" && cp "$TMP/src/themes/"*.json "$HOME_DIR/themes/" || { restore; fail "테마 파일을 바꾸다 실패해서 원래대로 되돌렸어요."; }
if [ -f "$TMP/src/layouts/slack.svg" ]; then cp "$TMP/src/layouts/slack.svg" "$HOME_DIR/layouts/slack.svg"; fi

# 백업은 최근 3개만 남긴다.
ls -1 "$BACKUPS" | sort -r | tail -n +4 | while read -r old; do rm -rf "${BACKUPS:?}/$old"; done
echo "done $GOT"
result true "$GOT" ""
