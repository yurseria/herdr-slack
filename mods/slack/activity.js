// '내 활동': 내가 작업한 세션(에이전트)을 마지막으로 움직인 시각의 역순으로, 날짜별로 묶어 보인다(슬랙처럼).
//   shared "slack.activityAt"  { [terminal address]: { at: ms, seq, st, seenTo } }   마지막으로 움직인 때와 그때 상태
//     seq 가 오르고 상태가 일한 쪽으로 바뀌었을 때만 지금으로 적는다(보기만 한 것은 활동이 아니다)
//     seenTo: 대기 중(idle)일 때의 at. 내가 이미 본 데까지다. 그 뒤로 움직이지 않았는데 '끝남'이 오면 읽지 않은 것이 아니다
//   shared "slack.activityUnread"  true 면 읽지 않은 것(입력 필요 · 끝났는데 안 본 것)만
// Herdr 는 에이전트가 언제 바뀌었는지 시각으로 주지 않아서, 레일이 seq 가 오르는 것을 보고 적어 둔다.
// 처음 보는 에이전트는 그 탭의 changed_at(없으면 working_since)으로 시작한다. 둘 다 없으면(앱을 켠 뒤 한 번도
// 안 바뀐 세션) 대화 로그의 마지막 메시지 시각을 읽어 채운다(fillFromLogs).
import { agents, spaces, terminals, shared, setShared, exec, appHome } from "herdr";
import * as fs from "fs/promises";

export const ACTIVITY_KEY = "slack.activityAt";
export const UNREAD_ONLY_KEY = "slack.activityUnread";

// 레일의 타이머에서 부른다. 바뀐 것이 있을 때만 쓴다.
export function trackActivity() {
  const saved = shared(ACTIVITY_KEY) ?? {};
  const tabs = new Map(spaces().flatMap((s) => s.tabs.map((t) => [t.id, t])));
  const live = agents();
  const next = {};
  let changed = false;
  for (const a of live) {
    const old = saved[a.address];
    if (!old) {
      const tab = tabs.get(a.tab);
      next[a.address] = { at: tab?.changed_at ?? tab?.working_since ?? null, seq: a.seq, st: a.status };
      changed = true;
    } else if (a.seq > old.seq) {
      // seq 는 일을 하지 않아도 오른다(끝난 것을 보기만 해서 done → idle, 다시 연결돼 상태를 또 알림).
      // 그래서 일하는 중 · 입력 필요 · 끝남으로 바뀌었거나, 일하다 멈췄을 때만 '지금 활동'으로 본다.
      const moved = a.status !== "idle" ? a.status !== old.st || a.status === "working" : old.st === "working";
      next[a.address] = { ...old, at: moved ? Date.now() : old.at, seq: a.seq, st: a.status, seqAt: Date.now() };
      changed = true;
    } else next[a.address] = old;
    // 대기 중이면 지금까지의 대화는 본 것이다.
    const rec = next[a.address];
    if (a.status === "idle" && rec.at != null && !(rec.seenTo >= rec.at)) { next[a.address] = { ...rec, seenTo: rec.at }; changed = true; }
  }
  // 사라진 에이전트는 지운다.
  if (Object.keys(saved).length !== live.length) changed = true;
  if (changed) setShared(ACTIVITY_KEY, next);
}

export const activityAt = (a) => (shared(ACTIVITY_KEY) ?? {})[a.address]?.at ?? null;
// '끝남'은 Herdr 가 '안 본 채 끝났다'고 알린 것이다. 그런데 일하지 않은 세션도 다시 연결되면서 끝남으로
// 다시 알릴 때가 있다(도미니언처럼 며칠 전에 끝난 세션). 이미 본 데(seenTo) 뒤로 대화가 없으면 읽은 것으로 본다.
export const isUnread = (a) => {
  if (a.status === "blocked") return true;
  if (a.status !== "done") return false;
  const rec = (shared(ACTIVITY_KEY) ?? {})[a.address];
  return !(rec?.seenTo != null && rec.at != null && rec.at <= rec.seenTo);
};

// 날짜 머리: 오늘 · 어제 · 11월 23일 일요일 (올해가 아니면 연도도).
export function dayLabel(ms, now = Date.now()) {
  if (ms == null) return "날짜 모름";
  const d = new Date(ms);
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date(now)) - start(d)) / 86400000);
  if (days === 0) return "오늘";
  if (days === 1) return "어제";
  const week = "일월화수목금토"[d.getDay()];
  const year = d.getFullYear() !== new Date(now).getFullYear() ? `${d.getFullYear()}년 ` : "";
  return `${year}${d.getMonth() + 1}월 ${d.getDate()}일 ${week}요일`;
}

// 시각: 오후 2:13
export function timeLabel(ms) {
  if (ms == null) return "";
  const d = new Date(ms);
  const h = d.getHours();
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// [{ label, items }] 최근 날짜 먼저, 날짜 안에서도 최근 먼저. 날짜 모름은 맨 아래.
export function groupByDay(list, now = Date.now()) {
  const sorted = [...list].sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || (b.agent?.seq ?? 0) - (a.agent?.seq ?? 0));
  const groups = [];
  for (const item of sorted) {
    const label = dayLabel(item.at, now);
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

// 대화 로그에서 두 가지를 읽는다. Flockbook 사이드카(slack-chat/bin)가 터미널의 로그를 찾아 요약 행을 준다.
//   시각을 모르는 세션: 행의 ts(ms) 중 가장 늦은 것을 마지막 시각으로 (세션마다 한 번만)
//   마지막 대화: 가장 늦은 user · assistant 행의 글 → shared "slack.activityLast" { [address]: { text, seq, v } }
//     내 말이면 "나: " 를 붙인다(슬랙 DM 미리보기처럼). seq 가 그대로면 다시 묻지 않는다
//     (말을 보내거나 답이 끝나면 에이전트 상태가 바뀌어 seq 가 오른다). v 는 저장 형식이 바뀌면 다시 읽게 한다.
export const LAST_PROMPT_KEY = "slack.activityLast";
const LAST_VERSION = 5;
const SETTLE_MS = 5000;
const WORKING_READ_MS = 30000;
const asked = new Set();
let busy = false;

// 한 줄로: 붙인 그림 경로는 [이미지], 마크다운 기호(링크 [글](주소)는 글만, 제목 #, 굵게 *, 코드 `)는 빼고, 공백은 하나로, 200자까지.
function promptLine(text) {
  return String(text ?? "").replace(/\S+\.(png|jpe?g|gif|webp|heic)\b/gi, "[이미지]")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*#{1,6}\s+/gm, "").replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ").trim().slice(0, 200);
}

export const lastPrompt = (a) => (shared(LAST_PROMPT_KEY) ?? {})[a.address]?.text ?? "";

// 채팅(slack-chat)이 Codex 세션마다 찾아 둔 로그 파일: shared "chat.bindings" { ["[tab, pane, address]"]: { file } }.
function codexLogOf(address) {
  for (const [key, b] of Object.entries(shared("chat.bindings") ?? {})) {
    let parts; try { parts = JSON.parse(key); } catch { continue; }
    if (parts?.[2] === address && b?.file) return b.file;
  }
  return null;
}

// Codex 로그(rollout-*.jsonl)의 끝 256KB에서 마지막 user · assistant 메시지의 시각과 글. 로그는 수백 MB가 되므로 끝만 읽는다.
async function codexTail(address) {
  const file = codexLogOf(address);
  if (!file) return null;
  const r = await exec("tail", ["-c", "262144", file], { timeout: 5000 }).catch(() => null);
  if (r?.code !== 0) return null;
  const lines = String(r.stdout ?? "").split("\n").slice(1); // 첫 줄은 잘렸을 수 있다
  for (let i = lines.length - 1; i >= 0; i--) {
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    const p = o?.payload;
    if (o?.type !== "response_item" || p?.type !== "message" || !["user", "assistant"].includes(p.role)) continue;
    const text = (p.content ?? []).map((c) => c?.text ?? "").join(" ").trim();
    // Codex 가 user 로 넣는 환경 · 지시 블록은 내 말이 아니다.
    if (!text || (p.role === "user" && /^<(environment_context|user_instructions|turn_aborted)/.test(text))) continue;
    const at = Date.parse(o.timestamp);
    return { at: Number.isFinite(at) ? at : null, text: p.role === "user" ? `나: ${promptLine(text)}` : promptLine(text) };
  }
  return null;
}

export async function fillFromLogs() {
  if (busy) return;
  fillStopped();
  const bin = `${appHome()}/mods/slack-chat/bin/flockbook-modfeed`;
  if (!(await fs.exists(bin).catch(() => false))) return;
  busy = true;
  try {
    const live = agents().filter((a) => !a.address.includes("/"));
    const needsAt = (a) => !asked.has(a.address) && (shared(ACTIVITY_KEY) ?? {})[a.address]
      && (shared(ACTIVITY_KEY) ?? {})[a.address].at == null;
    // 상태가 바뀐 바로 그 순간에는 에이전트가 새 메시지를 아직 로그에 쓰기 전일 수 있다. 그래서 바뀐 뒤
    // SETTLE_MS 가 지나서 한 번 더 읽고, 일하는 동안에는 WORKING_READ_MS 마다 다시 읽는다.
    const needsPrompt = (a) => {
      const saved = (shared(LAST_PROMPT_KEY) ?? {})[a.address];
      if (saved?.seq !== a.seq || saved?.v !== LAST_VERSION) return true;
      const readAt = saved?.readAt ?? 0;
      const seqAt = (shared(ACTIVITY_KEY) ?? {})[a.address]?.seqAt ?? 0;
      return readAt < seqAt + SETTLE_MS || (a.status === "working" && Date.now() - readAt > WORKING_READ_MS);
    };
    for (const a of live.filter((x) => needsAt(x) || needsPrompt(x))) {
      const wantAt = needsAt(a);
      if (wantAt) asked.add(a.address);
      // 채팅 미리보기(slack-chat)와 캐시를 나눠 쓴다: 사이드카는 캐시에 적힌 위치를 기준으로 답하므로,
      // 같은 파일을 쓰면 이쪽이 읽을 때마다 채팅의 첫 화면이 일부 행만 받게 된다.
      const r = await exec(bin, ["feed", "--terminal", a.address, "--cache", `${appHome()}/data/slack/flockbook-activity-cache.json`,
        "--home", appHome()], { timeout: 5000 }).catch(() => null);
      let last = null;
      let prompt = null;
      for (const line of String(r?.code === 0 ? r.stdout ?? "" : "").split("\n")) {
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.type !== "row") continue;
        if (Number.isFinite(o.ts) && (last == null || o.ts > last)) last = o.ts;
        if ((o.k === "user" || o.k === "assistant") && String(o.text ?? "").trim()) {
          prompt = o.k === "user" ? `나: ${promptLine(o.text)}` : promptLine(o.text);
        }
      }
      // 사이드카가 로그를 못 찾았으면(Codex 세션 일부) 채팅이 찾아 둔 로그 파일 끝을 직접 읽는다.
      if (last == null && prompt == null) {
        const tail = await codexTail(a.address);
        if (tail) { last = tail.at; prompt = tail.text; }
      }
      const saved = shared(ACTIVITY_KEY) ?? {};
      // 시각은 대화 로그의 마지막 행으로 맞춘다: 재시작 뒤 이어 붙인 순간이 '방금 활동'으로 찍히지 않게.
      // 일하는 중이면 로그가 아직 따라오지 못했을 수 있으니 시각을 뒤로 돌리지 않는다.
      const at = last == null || !saved[a.address] ? null
        : a.status === "working" ? Math.max(saved[a.address].at ?? 0, last) : last;
      if (at != null && saved[a.address].at !== at) {
        setShared(ACTIVITY_KEY, { ...saved, [a.address]: { ...saved[a.address], at } });
      }
      // 사라진 에이전트의 것은 지우고, 이 에이전트의 것을 적는다(로그를 못 읽어도 seq 는 적어 다시 묻지 않게).
      const alive = new Set(agents().map((x) => x.address));
      const prompts = Object.fromEntries(Object.entries(shared(LAST_PROMPT_KEY) ?? {}).filter(([k]) => alive.has(k)));
      const text = prompt ?? (prompts[a.address]?.text ?? "");
      setShared(LAST_PROMPT_KEY, { ...prompts, [a.address]: { text, seq: a.seq, v: LAST_VERSION, readAt: Date.now() } });
    }
  } finally {
    busy = false;
  }
}

// 멈춘 대화: Herdr 재시작으로 셸만 남은 탭(slack/resume.js 의 기록이 있는 것). 누르면 그 탭이 열리며 이어 붙는다.
//   shared "slack.activityStopped"  { [address]: { session, at, text } }  기록 파일 끝에서 읽은 마지막 대화
export const STOPPED_KEY = "slack.activityStopped";
const STOPPED_VERSION = 2; // 읽는 방식이 바뀌면 올려서 다시 읽게 한다.

export function stoppedSessions() {
  const records = shared("slack.resume") ?? {};
  const info = shared(STOPPED_KEY) ?? {};
  const terms = new Map(terminals().map((t) => [t.address, t]));
  const live = new Set(agents().map((a) => a.address));
  const tabs = new Map(spaces().flatMap((s) => s.tabs.map((t) => [t.id, { tab: t, space: s }])));
  return Object.entries(records).flatMap(([address, rec]) => {
    const term = terms.get(address);
    if (!term || term.state !== "live" || live.has(address) || address.includes("/")) return [];
    const where = tabs.get(term.labels?.["herdr.tab"] ?? rec.tab);
    if (!where) return [];
    const got = info[address]?.session === rec.session ? info[address] : null;
    return [{ address, rec, tab: where.tab, space: where.space, at: got?.at ?? null, said: got?.text ?? "" }];
  });
}

// 기록 파일 끝(2MB)에서 마지막 user/assistant 메시지의 시각과 글을 읽는다. Claude 와 Codex 형식 둘 다.
const LOG_PY = String.raw`
import glob, json, os, sys
from datetime import datetime
kind, sid = sys.argv[1], sys.argv[2]
home = os.path.expanduser("~")
pat = home + "/.codex/sessions/**/rollout-*" + sid + ".jsonl" if kind == "codex" else home + "/.claude/projects/*/" + sid + ".jsonl"
files = glob.glob(pat, recursive=True)
if not files: print("{}"); sys.exit(0)
with open(files[0], "rb") as f:
    f.seek(0, 2); size = f.tell(); f.seek(max(0, size - 2 * 1024 * 1024)); data = f.read()
def ms(ts):
    try: return int(datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp() * 1000)
    except Exception: return None
def texts(content, kinds):
    if isinstance(content, str): return content
    return "\n".join(c.get("text", "") for c in content or [] if isinstance(c, dict) and c.get("type") in kinds)
at = text = None
for line in reversed(data.split(b"\n")):
    try: o = json.loads(line)
    except Exception: continue
    if kind == "codex":
        p = o.get("payload") or {}
        if o.get("type") != "response_item" or p.get("type") != "message" or p.get("role") not in ("user", "assistant"): continue
        role, body = p["role"], texts(p.get("content"), ("input_text", "output_text"))
    else:
        if o.get("type") not in ("user", "assistant") or o.get("isMeta") or o.get("isCompactSummary"): continue
        role, body = o["type"], texts((o.get("message") or {}).get("content"), ("text",))
    if at is None: at = ms(o.get("timestamp") or "")
    body = (body or "").strip()
    if not body or body.startswith("<") or body.startswith("# AGENTS.md"): continue
    text = ("나: " if role == "user" else "") + body
    break
print(json.dumps({"at": at, "text": text}))
`;
const stoppedAsked = new Set();
let stoppedBusy = false;

async function fillStopped() {
  if (stoppedBusy) return;
  const todo = stoppedSessions().filter((s) => !stoppedAsked.has(`${s.address}:${s.rec.session}`)
    && ((shared(STOPPED_KEY) ?? {})[s.address]?.session !== s.rec.session
      || (shared(STOPPED_KEY) ?? {})[s.address]?.v !== STOPPED_VERSION));
  if (!todo.length) return;
  stoppedBusy = true;
  try {
    for (const s of todo) {
      stoppedAsked.add(`${s.address}:${s.rec.session}`);
      const r = await exec("python3", ["-c", LOG_PY, s.rec.kind ?? "claude", s.rec.session], { timeout: 5000 }).catch(() => null);
      let got = {};
      try { got = JSON.parse(r?.stdout ?? "{}"); } catch {}
      setShared(STOPPED_KEY, { ...(shared(STOPPED_KEY) ?? {}),
        [s.address]: { session: s.rec.session, v: STOPPED_VERSION, at: got.at ?? null, text: promptLine(got.text ?? "") } });
    }
  } finally { stoppedBusy = false; }
}
