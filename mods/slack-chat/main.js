// A chat view of an agent terminal (Claude Code or Codex): its session log
// rendered as markdown with images, and a composer that types into it.
// Opened as a dialog (mod.open:chat, Cmd+N) it is the New chat form: it starts
// the agent in a new space and opens its client-local conversation view.
import { View, div, image, svg, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, TextView, TextareaState, Textarea, Popover, HoverCard, InputState, Input } from "gpui-base";
import {
  exec, hc, run, props, terminals, panes, spaces, theme, settings, appHome, home,
  watchFolder, nextCommand, pickFolder, shared, setShared, closeOverlay, machines, openOverlay, notify,
  layout, keys, window as appWindow, agents,
} from "herdr";
import * as fs from "fs/promises";
import { watchRender, reloadChat, markBooted } from "./recover.js";
import { keepFocus, noteClick } from "./focuskeep.js";
import { Buffer } from "buffer";
import { createHash } from "crypto";
import { Transcript, parseAgyModel } from "./parse.js";
import { inheritedHistory, rebaseHistory } from "./history.js";
import { folderPoll } from "./poll.js";
import { ownerPane, qualifyAddress, chatProps } from "./identity.js";
import { openChat as openConversation, showTerminal, presentationPane, presentationVisible, presentationLayoutReady } from "./presentation.js";
import { resolveSession } from "./session.js";
import { codexTitleIdentity, titleMatchesFile } from "./title.js";
import { bindingKey, chooseBinding } from "./binding.js";
import { Tail, locate, agentKind, machineOf } from "./source.js";
import { catalog, launchArgv, modelName, switchModel, CLAUDE_EFFORTS } from "./models.js";
import { emojify, emojiMatches } from "./emoji.js";
import { parsePrompt, choose, toggleChoice, menuAtBottom } from "./prompt.js";
import { loadCommands, matchCommands } from "./commands.js";
import { askSide, sessionOf, control, listSessions, listAgySessions, askCodexSide, codexCalls } from "./sdk.js";
import { copyText, pasteImage, pickFiles, imageSize } from "./platform.js";
import { linksIn } from "./links.js";
import { live, liveSnapshot } from "./stream.js";
import { CodexHandoff } from "./handoff.js";
import { HandoffTracer } from "./trace.js";
import { BindDiag } from "./diag.js";
import { withPending } from "./timeline.js";
import { renderTable } from "./table-view.js";
import { splitMarkdownTables } from "./table.js";
import { sidebarVisible, hoverGeometry } from "./hover-diff.js";
const SAVED_KEY = "slack.saved"; // the Slack layout's 저장됨 (mods/slack/saved.js)
const JUMP_KEY = "slack.chatJump"; // 저장됨 → 채널로 이동: { file, at, head, req }
const FLASH_MS = 2500; // the jumped-to message's highlight, then FADE_MS to a darker one
const FADE_MS = 600;
const rgbHex = (c) => [0, 2, 4].map((i) => parseInt(String(c ?? "#000000").replace(/^#/, "").slice(i, i + 2), 16) || 0);
const mixRgb = (a, b, k) => `#${rgbHex(a).map((x, i) => Math.round(x + (rgbHex(b)[i] - x) * k).toString(16).padStart(2, "0")).join("")}`;
// The theme's selection color with less saturation: pulled toward the gray of the same brightness.
const softSelected = (t) => {
  const [r, g, b] = rgbHex(t.selected);
  const y = Math.round(0.299 * r + 0.587 * g + 0.114 * b).toString(16).padStart(2, "0");
  return mixRgb(t.selected, `#${y}${y}${y}`, 0.45);
};
// The Slack layout's sidebar hover (mods/slack/parts.js glass hover: white 9% on dark, #1d1c1d 6% on
// light) laid over the chat background.
const sidebarHover = (t) => {
  const [r, g, b] = rgbHex(t.background);
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 128;
  return light ? mixRgb(t.background, "#1d1c1d", 0x0f / 255) : mixRgb(t.background, "#ffffff", 0x17 / 255);
};
import { fileLink, previewKey, previewLayout } from "./preview.js";
import { diffLines, diffGroups } from "./diff.js";
import { compactSettings, toolSummary, summaryLine, commandPreview } from "./display.js";
import { toolDetails, withChanges, changeOverview } from "./activity.js";
import { ChatAttention } from "./attention.js";
import { IdentifyFeedback, identifyKey } from "./identify.js";
import { Outbox, outboxScope } from "./outbox.js";
import { herdr, chatTab, away, hide, show, switchView } from "./backstage.js";
import { messageRow, authorOf, typingLine, slackTyping, dateDivider, dayKey, clock, dayLabel, programFace, userFace, shimmerText, SHIMMER_SWEEP_MS, strong, nameColor } from "./look.js";
import { threadify, lastAt, replyQuestion, mainStart, mainCount } from "./threads.js";
import { quickFeed } from "./flockfeed.js";
import { withoutEnter } from "./enter.js";

const ASK_FIRST = "Answer the question above first.";
// After Escape closes the agent's question, how long to wait before typing the message (ms).
const ASK_DISMISS_MS = 500;

const CACHE = "data/chat";
const LOADING_H = 24; // the "Loading earlier history…" line
// The chat draws a window of two pages of PAGE messages (Slack-style virtual paging). Pages count from the
// newest: page 0 is the newest PAGE, page 1 the PAGE before it, and so on. At the bottom the window is
// pages 1+0. Scrolling into the top page loads the page above it and drops the bottom one (CD → BC → AB);
// scrolling back down to the bottom page loads the page below it and drops the top one (AB → BC).
const PAGE = 12; // 12 + 12 drawn at once (fewer = lighter redraws while typing)
// How far back a first look may read for two pages. Codex's reader shrinks megabyte records (history.js),
// so a whole long log costs about a second; other logs come in whole, so they stop sooner.
const INITIAL_MAX_BYTES = { codex: 256 * 1024 * 1024, other: 16 * 1024 * 1024 };
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i;
const AGENTS = { claude: "Claude Code", codex: "Codex", agy: "Antigravity" };

const sleep = (cx, ms) => new Promise((r) => cx.timer.after(ms, () => r()));
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const shellEscape = (p) => p.replace(/([ \\'"()&;$`!*?[\]{}<>|#~])/g, "\\$1");
const localId = (id) => id?.split("/").pop();
const tilde = (p) => (p?.startsWith(home()) ? "~" + p.slice(home().length) : p);

// What you typed keeps its line breaks: Markdown joins single newlines into one
// line, so outside ``` blocks each newline becomes a hard break ("  \n").
// After the loading glow is put back at its start, when to send it off toward the end (ms).
const SHIMMER_KICK_MS = 50;

// The Slack thread pane's width range when dragged (px).
const THREAD_MIN_W = 300;
const THREAD_MAX_W = 900;

// Claude Code logs pasted text inside <pasted_content id="…">…</pasted_content id="…">, and a paste
// inside a paste as <\pasted_content id="…"> … <\/pasted_content id="…">. Those wrappers aren't the
// person's words: show and copy only what was pasted. Tags the person typed themselves stay.
const PASTE_TAG = /\n?<\\?\/?pasted_content\b[^>\n]*>\n?/g;
const unwrapPasted = (text) => String(text ?? "").replace(PASTE_TAG, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Markdown drops a line's leading spaces (or turns 4+ into a code block), so a typed indent becomes
// no-break spaces. Blank lines and indented list markers keep theirs: paragraphs and nested lists still work.
const keepIndent = (line) => {
  const ws = /^[ \t]*/.exec(line)[0];
  if (!ws || ws.length === line.length || /^([-*+]|\d+[.)])\s/.test(line.slice(ws.length))) return line;
  return ws.replace(/\t/g, "    ").replace(/ /g, " ") + line.slice(ws.length);
};
const keepBreaks = (text) => String(text ?? "").split(/(```[\s\S]*?```)/g)
  .map((part, i) => (i % 2 ? part : part.split("\n").map(keepIndent).join("  \n"))).join("");

// The shown space: where a new chat starts by default.
const activeSpace = () => spaces().find((s) => s.active) ?? null;

// Runs independently of the dialog after space.new changes the current space.
const NEW_SPACE = `
json, os, shutil, subprocess, sys, time = map(__import__, ("json", "os", "shutil", "subprocess", "sys", "time"))
spec, tree, extra = map(json.loads, sys.argv[1:4])
cli = next((c for c in (
    shutil.which("herdr-app"),
    os.path.expanduser("~/.local/bin/herdr-app"),
    "/Applications/Herdr.app/Contents/MacOS/Herdr",
    "/Applications/Agents/Herdr.app/Contents/MacOS/Herdr",
) if c and os.access(c, os.X_OK)), "herdr-app")
def call(command, args):
    result = subprocess.run([cli, "do", command, json.dumps(args)], capture_output=True, text=True, check=True)
    reply = json.loads(result.stdout)
    if reply.get("error"): raise RuntimeError(reply["error"])
    return reply
def find(node, id):
    if node.get("id") == id: return node
    for child in node.get("children", []):
        found = find(child, id)
        if found is not None: return found
opened = call("space.new", spec)
for attempt in range(40):
    listing = json.loads(subprocess.check_output([cli, "ls"], text=True))
    targets = [p for s in listing["spaces"] for t in s["tabs"] if t["id"] == opened["tab"]
               for p in t.get("terminals", []) if p["terminal"] == opened["terminal"]]
    if len(targets) == 1: break
    time.sleep(.1)
else: raise RuntimeError("The new terminal pane did not appear")
local = lambda value: value.rsplit("/", 1)[-1]
meta = {**extra, "presentation": True, "terminal": local(opened["terminal"]),
        "owner_tab": local(opened["tab"]), "owner_pane": local(targets[0]["pane"])}
stack = find(tree, "conversation-view")
page = json.loads(json.dumps(find(tree, "conversation-page")))
pane_bg = ((find(tree, "main") or {}).get("content", {}).get("pane", {}) or {}).get("background")
if pane_bg: page["background"] = pane_bg
key = meta["owner_tab"] + "-" + meta["owner_pane"] + "-" + meta["terminal"]
def rename(node):
    node["id"] += "-" + key
    for child in node.get("children", []): rename(child)
rename(page)
for child in page["children"]:
    if child.get("content", {}).get("mod") in ("slack-chat", "chat-pane"):
        child["content"]["props"] = meta
stack["children"].append(page)
stack["active"] = page["id"]
call("layout.set", {"layout": tree})
call("slack-chat.focus", {})
print(json.dumps(opened))
`;


// Claude Code's permission modes, in its shift+tab order, and how its footer names them.
const MODES = [
  { id: "default", label: "Ask before edits", desc: "Claude asks before changing files or running commands" },
  { id: "acceptEdits", label: "Accept edits", desc: "Edits go through; other actions still ask" },
  { id: "plan", label: "Plan mode", desc: "Claude plans and reads, and changes nothing" },
  { id: "auto", label: "Auto mode", desc: "Claude decides what's safe to run without asking" },
  { id: "bypassPermissions", label: "Bypass permissions", desc: "Nothing asks first" },
];
// Codex's /permissions presets, with the names older versions gave them.
const CODEX_MODES = [
  { id: "ask", label: "Ask for approval", desc: "Works in this folder; asks for the internet or anything outside it", match: /^(Ask for approval|Default|Auto)\b/ },
  { id: "auto", label: "Approve for me", desc: "Only asks for actions that look unsafe", match: /^Approve for me\b/ },
  { id: "full", label: "Full Access", desc: "Edits anywhere and uses the internet without asking", match: /^Full Access\b/ },
  { id: "read", label: "Read Only", desc: "Reads files; asks before any edit or the internet", match: /^Read Only\b/ },
];
const AGY_MODES = [
  { id: "auto", label: "Auto mode", desc: "Antigravity decides what's safe to run without asking" },
  { id: "default", label: "Ask before edits", desc: "Antigravity asks before changing files or running commands" },
  { id: "accept-edits", label: "Accept edits", desc: "Edits go through; other actions still ask" },
  { id: "plan", label: "Plan mode", desc: "Antigravity plans and reads, and changes nothing" },
];
const modesOf = (kind) => (kind === "codex" ? CODEX_MODES : kind === "agy" ? AGY_MODES : MODES);
// Shortcuts: ⌘ on macOS, Ctrl on Linux and Windows.
const MAC = (() => { try { return appWindow().platform === "macos"; } catch { return true; } })();
const shortcut = (key) => (MAC ? `⌘${key}` : `Ctrl+${key}`);
const modeOf = (screen) => /accept edits on/i.test(screen) ? "acceptEdits" : /plan mode on/i.test(screen) ? "plan"
  : /auto mode on/i.test(screen) ? "auto" : /bypass permissions on/i.test(screen) ? "bypassPermissions" : "default";
const agyFooterStatus = (screen) => {
  const m = /(?:^|\s{2,})(auto|accept-edits|plan|default|yolo)\s+·\s+([^\n·]+?)(?:\s+·\s+(low|medium|high|xhigh|max))?\s*$/im.exec(screen ?? "");
  if (!m) return null;
  const mode = m[1].toLowerCase() === "yolo" ? "auto" : m[1].toLowerCase();
  const rawLabel = m[2].trim();
  const parsed = parseAgyModel(rawLabel);
  const effort = m[3]?.toLowerCase() ?? parsed.effort ?? null;
  return { mode, model: parsed.model, effort, label: rawLabel };
};
const agyModeOf = (screen) => agyFooterStatus(screen)?.mode ?? "auto";

// Normalizes Codex (primary/secondary) and Claude (five_hour/seven_day) rate-limit snapshots.
function normalizeRateLimits(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pick = (w, ...pctKeys) => {
    if (!w || typeof w !== "object") return null;
    let pct = null;
    for (const k of pctKeys) {
      if (typeof w[k] === "number" && Number.isFinite(w[k])) { pct = w[k]; break; }
    }
    if (pct == null) return null;
    const resetsAt = w.resetsAt ?? w.resets_at ?? null;
    return { pct: Math.max(0, Math.min(100, Math.round(pct))), resetsAt: resetsAt ?? null };
  };
  const fiveHour = pick(raw.fiveHour ?? raw.five_hour ?? raw.primary, "pct", "utilization", "usedPercent", "used_percent");
  const sevenDay = pick(raw.sevenDay ?? raw.seven_day ?? raw.secondary, "pct", "utilization", "usedPercent", "used_percent");
  return fiveHour || sevenDay ? { fiveHour, sevenDay } : null;
}

function usageSnapshot(raw, fetchedAt = 0, source = "cache") {
  const limits = normalizeRateLimits(raw?.limits ?? raw);
  if (!limits) return null;
  const at = raw?.limits ? raw.fetchedAt : fetchedAt;
  return {limits, fetchedAt: Number.isFinite(at) && at <= Date.now() ? Math.max(0, at) : 0,
    source: raw?.limits ? raw.source ?? source : source};
}

function latestUsageSnapshot(first, second) {
  if (!first) return second;
  if (!second) return first;
  if (second.fetchedAt !== first.fetchedAt) return second.fetchedAt > first.fetchedAt ? second : first;
  const priority = {cache:0, log:1, api:2};
  if ((priority[second.source] ?? 0) !== (priority[first.source] ?? 0))
    return (priority[second.source] ?? 0) > (priority[first.source] ?? 0) ? second : first;
  return JSON.stringify(first.limits) !== JSON.stringify(second.limits) ? second : first;
}

const RING_SIZE = 13;
const RING_STROKE = 1.65;
const RING_PATHS = new Map();
function ringArcPath(pct) {
  const key = Math.max(0, Math.min(100, Math.round(pct)));
  let cached = RING_PATHS.get(key);
  if (cached !== undefined) return cached;
  const c = RING_SIZE / 2;
  const r = c - RING_STROKE / 2 - 0.9;
  const top = c - r;
  if (key === 100) {
    cached = PathBuilder.stroke(RING_STROKE)
      .move_to(c, top)
      .arc_to(r, r, 0, false, true, c, c + r)
      .arc_to(r, r, 0, false, true, c, top)
      .build();
  } else if (key === 0) {
    cached = null;
  } else {
    // The missing (used) segment advances clockwise from twelve o'clock.
    // Paint the remaining segment from its moving start back to twelve.
    const a = ((100 - key) / 100) * 2 * Math.PI - Math.PI / 2;
    const sx = Number((c + r * Math.cos(a)).toFixed(3));
    const sy = Number((c + r * Math.sin(a)).toFixed(3));
    cached = PathBuilder.stroke(RING_STROKE)
      .move_to(sx, sy)
      .arc_to(r, r, 0, key > 50, true, c, top)
      .build();
  }
  RING_PATHS.set(key, cached);
  return cached;
}

function ringIcon(pct, color, trackColor) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if (typeof PathBuilder === "undefined" || typeof window === "undefined" || typeof window?.paint_path !== "function") {
    return div().size(RING_SIZE).flex_none().rounded_full().border_1().border_color(color);
  }
  const track = ringArcPath(100);
  const arc = clamped > 0 ? ringArcPath(clamped) : null;
  return div().relative().size(RING_SIZE).flex_none()
    .child(window.paint_path(track, trackColor).absolute().left(0).top(0).size(RING_SIZE))
    .when(Boolean(arc), (el) => el.child(window.paint_path(arc, color).absolute().left(0).top(0).size(RING_SIZE)));
}

// Hints a terminal shows while one of its pickers or panels is open.
const DIALOG = /(esc to (cancel|close|exit|go back|dismiss)|enter to (select|confirm|continue|save|apply)|to navigate|↑\/↓|↑↓|(?<!shift\+)tab to switch|space to (toggle|select)|press esc|esc back|enter continue|\besc close\b)/i;

// Code blocks a shell can run as they are: ▶ runs these in a console beside the chat.
const SHELL_LANGS = new Set(["", "sh", "bash", "zsh", "fish", "shell", "console", "shell-session", "terminal", "powershell", "pwsh", "ps1", "ps", "cmd", "bat", "batch", "nu"]);

// The commands in a shell block, without the "$ " prompts a session transcript shows.
function shellCommands(code) {
  const lines = code.split("\n");
  const prompted = lines.filter((l) => /^\s*[$%>]\s/.test(l));
  // A transcript (prompts and output): only the prompted lines are commands.
  return (prompted.length ? prompted.map((l) => l.replace(/^\s*[$%>]\s/, "")) : lines).join("\n").trim();
}

// A reply cut into markdown and fenced code blocks: [{ md } | { code, lang, fence }].
// Fences may be indented (a block inside a list item); its lines lose that indent.
function splitCode(text) {
  const lines = text.split("\n");
  const out = [];
  let md = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s{0,6})(`{3,}|~{3,})\s*([\w+.-]*)\s*$/.exec(lines[i]);
    if (!open) { md.push(lines[i]); continue; }
    const [, indent, fence, lang] = open;
    let j = i + 1;
    while (j < lines.length && !new RegExp(`^\\s{0,6}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`).test(lines[j])) j++;
    if (j >= lines.length) { md.push(lines[i]); continue; }
    if (md.join("").trim()) out.push({ md: md.join("\n") });
    md = [];
    const code = lines.slice(i + 1, j).map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart())).join("\n");
    out.push({ code, lang, fence });
    i = j;
  }
  if (md.join("").trim() || !out.length) out.push({ md: md.join("\n") });
  return out;
}

// A Codex rollout file's thread id.
const threadOf = (file) => /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(file ?? "")?.[1] ?? null;

const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

function findLayoutNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findLayoutNode(child, id);
    if (found) return found;
  }
  return null;
}

export default class Chat extends View {
  init(_props, cx) {
    // The agent comes in props; localStorage is shared by copies with equal props.
    const p = props() ?? {};
    this.dialog = Boolean(p.overlay);
    this.presentation = Boolean(p.presentation);
    this.terminalId = this.dialog ? null : localId(p.terminal);
    this.owner = { terminal: p.terminal, owner_tab: p.owner_tab, owner_pane: p.owner_pane };
    this.started = Boolean(p.started);
    // What the New chat form launched with; Claude doesn't log its effort.
    if (p.model || p.effort) this.chosen = { model: p.model, effort: p.effort, logged: null };
    if (shared("chat.bind")) setShared("chat.bind", null); // left by an earlier version
    this.gen = 0;
    this.t = null;
    this.activeTail = null;
    this.codexHandoff = new CodexHandoff();
    this.tracer = new HandoffTracer({
      dir: () => `${appHome()}/traces`,
      getId: () => this.terminalId || localId(this.term) || "chat",
      isEnabled: () => Boolean(shared("chat.trace")) || localStorage.getItem("chat.trace") === "1",
    });
    this.diag = new BindDiag(() => this.terminalId || localId(this.term) || "chat");
    this.resetPaging();
    this.open = new Set();
    this.images = {};
    this.attach = [];
    this.loadOutbox();
    this.tuiQueued = [];
    this.tuiQueueBusy = false;
    this.pending = []; // sent, not yet in the log: { text, files, users } (users: user messages the log had then)
    this.off = 0;
    this.viewH = 0;
    this.contentH = 0;
    this.width = 600;
    this.ticks = 0;
    this.screenSeq = 0;
    this.catalogs = {};
    this.cmds = null; // the / menu's commands for this agent and folder
    // The side chat (/btw): questions about the conversation, answered by a
    // read-only fork of it, so the agent is never interrupted.
    this.side = { open: false, items: [], off: 0, viewH: 0, contentH: 0 };
    // Slack threads (threads.js): the open one { kind: "work", turn } | { kind: "reply", key, text },
    // the work grouped per turn on the last draw, and each reply's side questions.
    this.thread = null;
    this.workThreads = new Map();
    this.replyThreads = new Map();
    // The thread pane's width, dragged at its left edge and kept for next time.
    this.threadW = Number(localStorage.getItem("threadW")) || null;
    this.threadDrag = null;
    // The loading glow sweeps one way: start it again each sweep, only while the agent works and
    // the chat shows (look.js shimmerBox).
    this.shimmerGen = 0;
    this.shimmerRunning = false;
    cx.timer.every(SHIMMER_SWEEP_MS, (cx) => {
      if (!this.slackLook || this.terminal()?.status !== "working" || !this.chatVisible()) return;
      // New ids at the start (drawn there without animating), then the far end as the new target.
      this.shimmerGen = (this.shimmerGen + 1) % 1000;
      this.shimmerRunning = false;
      cx.notify();
      cx.timer.after(SHIMMER_KICK_MS, (cx) => { this.shimmerRunning = true; cx.notify(); });
    });
    this.menuSel = 0;
    const machine = p.machine !== undefined ? p.machine || null : this.dialog ? activeSpace()?.machine || null : null;
    this.cfg = { kind: shared("chat.kind") ?? "claude", machine,
      folder: this.dialog ? p.folder ?? this.defaultFolder(machine) : null, model: null, effort: null };

    this.drafts = {};
    this.historyIdx = null;
    this.historyDraft = "";
    this.slackLook = !this.dialog && shared("layout") === "slack";
    // Slack: the box's own placeholder "#채널에 메시지 보내기" (the channel as it is when the chat
    // opens). A drawn overlay can't see IME composition and overlapped Korean being typed.
    this.input = TextareaState.new({ placeholder: this.dialog ? "What should the agent do? (optional)"
      : this.slackLook ? `#${this.slackChannel()}에 메시지 보내기` : "메시지 보내기 · / 로 명령" });
    this.input.set_auto_grow(1, 10);
    // What you were typing survives this copy starting over (a reload while the agent works, the chat
    // page rebuilt): it's kept per conversation in this view's localStorage and put back here.
    this.draftKey = this.dialog ? null : `draft:${this.terminalId ?? "chat"}`;
    // Code that clears or fills the box (after sending, picking a command) may not fire "change":
    // keep the saved draft in step with every set_value too.
    const setValue = this.input.set_value.bind(this.input);
    this.input.set_value = (next) => { setValue(next); this.typed = [String(next ?? ""), String(next ?? "")]; this.saveDraft?.(); };
    // The last two texts the box reported, so a send knows the text before Enter's new line (enter.js).
    this.typed = ["", ""];
    try {
      const saved = this.draftKey ? localStorage.getItem(this.draftKey) : null;
      if (saved) {
        this.input.set_value(saved);
        this.input.set_selected_range({ start: saved.length, end: saved.length }); // carry on typing at the end
      }
    } catch {}
    this.input.on("submit", (e, cx) => { if (!e?.shift) this.send(cx); });
    this.input.on("paste_other", (_e, cx) => this.pasteImage(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; keepFocus(this, cx); cx.notify(); });
    this.input.on("change", (_e, cx) => {
      this.typedAt = Date.now();
      const typedNow = this.input.value();
      if (typedNow !== this.typed[1]) this.typed = [this.typed[1], typedNow];
      if (!this.settingHistory) this.historyIdx = null;
      this.emojifyInput();
      this.updateEmoji(cx);
      this.updateMention(cx);
      // Typing redraws only the text box (it draws itself). Redraw the whole
      // chat only when something outside the box depends on what's typed:
      // the send button, the / @ : menus, a chosen command, line count.
      const sig = this.composerSig();
      if (sig !== this.lastComposerSig) { this.lastComposerSig = sig; cx.notify(); }
      this.saveDraft();
    });
    if (!this.presentation || this.chatVisible()) this.input.focus();
    this.promptInput = InputState.new({ placeholder: "Type a custom reply and press Enter…" });
    this.promptInput.on("submit", (_e, cx) => {
      const value = this.promptInput.value().trim();
      if (!value) return;
      this.promptInput.set_value("");
      this.submitCustomPrompt(value, cx);
    });
    this.search = InputState.new({ placeholder: "Search this conversation" });
    this.search.on("change", (_e, cx) => { this.off = 0; cx.notify(); });
    // 이 채팅의 다른 입력칸으로 옮긴 포커스는 focuskeep.js 가 되돌리지 않는다.
    for (const state of [this.search, this.promptInput]) state.on("focus", () => { this.otherFocusAt = Date.now(); });
    this.sideInput = TextareaState.new({ placeholder: "Ask about this conversation…" });
    this.sideInput.set_auto_grow(1, 6);
    this.sideInput.on("focus", () => { this.otherFocusAt = Date.now(); });
    this.sideInput.on("submit", (e, cx) => {
      if (e?.shift) return;
      const q = this.sideInput.value().trim();
      this.sideInput.set_value("");
      if (this.thread?.kind === "reply") this.askThread(q, cx);
      else this.askSideQ(q, cx);
    });
    // The message box keeps ↑/↓ for itself; while the / menu is open (its
    // wrapper is then "ChatMenu") they move the menu's highlight instead.
    try {
      if (this.presentation) {
        const blocked = keys().filter((binding) =>
          /^(pane\.(split|close|zoom|go|swap)|terminal\.(open|keep|park))(?::|$)/.test(binding.action));
        cx.bind_keys(blocked.map((binding) => ({ keystroke: binding.keys, action: "chat_no_split", context: "ChatPresentation" })));
      }
      cx.bind_keys([
        { keystroke: "up", action: "chat_menu_up", context: "ChatMenu > Input" },
        { keystroke: "down", action: "chat_menu_down", context: "ChatMenu > Input" },
        { keystroke: "up", action: "chat_menu_up", context: "ChatMenuNav > Input" },
        { keystroke: "down", action: "chat_menu_down", context: "ChatMenuNav > Input" },
        { keystroke: "left", action: "chat_menu_left", context: "ChatMenuNav > Input" },
        { keystroke: "right", action: "chat_menu_right", context: "ChatMenuNav > Input" },
        { keystroke: MAC ? "cmd-;" : "ctrl-;", action: "chat_side_toggle", context: "ChatRoot" },
        { keystroke: MAC ? "cmd-f" : "ctrl-f", action: "chat_search", context: "ChatRoot" },
        { keystroke: "escape", action: "chat_search_close", context: "ChatSearch" },
        // Escape anywhere else in the chat stops the agent's turn, as in its terminal. The menu,
        // search and panel bindings (deeper contexts) still take Escape first.
        { keystroke: "escape", action: "chat_interrupt", context: "ChatRoot" },
        { keystroke: "escape", action: "chat_menu_escape", context: "ChatPanel > Input" },
        { keystroke: "escape", action: "chat_menu_escape", context: "ChatMenu > Input" },
        { keystroke: "escape", action: "chat_menu_escape", context: "ChatMenuNav > Input" },
        { keystroke: "up", action: "chat_menu_up", context: "ChatPanel > Input" },
        { keystroke: "down", action: "chat_menu_down", context: "ChatPanel > Input" },
        { keystroke: "left", action: "chat_menu_left", context: "ChatPanel > Input" },
        { keystroke: "right", action: "chat_menu_right", context: "ChatPanel > Input" },
      ]);
    } catch {}

    cx.spawn(async (cx) => {
      await fs.mkdir(`${appHome()}/${CACHE}`, { recursive: true }).catch(() => {});
      await exec("find", [`${appHome()}/${CACHE}`, "-mtime", "+7", "-type", "f", "-delete"]).catch(() => {});
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "reload") { reloadChat(true); continue; }
        if (!this.chatVisible()) continue;
        if (c === "focus") this.input.focus();
        if (c === "search") this.openSearch(cx);
        cx.notify();
      }
    });
    if (this.dialog) this.loadCatalog(this.cfg.kind, this.cfg.machine, cx);
    if (!this.askPreview(cx)) {
      let tries = 0;
      const retry = (cx) => { if (!this.askPreview(cx) && !this.t?.entries?.length && ++tries < 15) cx.timer.after(100, retry); };
      cx.timer.after(100, retry);
    }
    cx.timer.every(2000, (cx) => this.check(cx));
    cx.timer.every(250, (cx) => this.checkJump(cx));
    this.check(cx);
    markBooted();
    watchRender(this, cx);
  }

  get term() {
    return qualifyAddress(this.terminalId, this.myPane()?.tab);
  }

  terminal() {
    const address = this.term;
    return address ? terminals().find((x) => x.address === address) ?? null : null;
  }

  label(name) {
    return qualifyAddress(this.terminal()?.labels?.[`herdr.${name}`], this.myPane()?.tab);
  }

  myPane() {
    return this.presentation ? presentationPane(this.owner ?? {}, panes()) : ownerPane(this.owner ?? {}, panes());
  }

  // Hidden copies stay alive in Herdr. Do not rebuild their transcript or
  // scrape a terminal while its TUI (or another tab) is on screen.
  chatVisible() {
    if (this.dialog) return true;
    const mine = this.myPane();
    if (!mine) return false;
    if (this.presentation && !presentationVisible(layout(), this.owner)) return false;
    const active = spaces().find((space) => space.active)?.tabs?.find((tab) => tab.active);
    if (active?.id !== mine.tab) return false;
    if (this.presentation) return true;
    return !panes().some((pane) => pane.tab === mine.tab && pane.zoomed && pane.pane !== mine.pane);
  }

  // Whether the agent's terminal is out of sight: in a tab of its own, or behind the zoomed chat.
  termHidden(mine) {
    return away(this.terminal()) || (mine.zoomed && panes().some((p) => p.terminal === this.term && p.tab === mine.tab));
  }

  // The agent's terminal has ended (its pane was closed, or it was killed).
  // Nothing closes by itself: the chat says so and offers Close chat, since
  // terminals() can briefly miss a terminal that's still running.
  ended(term) {
    if (this.dialog || !this.term || term?.state === "live") return false;
    const m = machineOf(this.term);
    return terminals().length > 0 && (!m || machines().find((x) => x.name === m)?.layout === "ready");
  }

  closeChat() {
    if (this.presentation) return showTerminal(this.myPane());
    const own = panes().find((p) => p.pane === this.pane && p.mod === "slack-chat") ?? panes().find((p) => p.mod === "slack-chat" && p.focused);
    if (!own) return;
    if (panes().some((p) => p.tab === own.tab && p.pane !== own.pane)) run("pane.close", { pane: own.pane });
    else run("tab.close", { id: own.tab, confirmed: true });
  }

  // The agent's commands, once per agent and folder; the last list shows at
  // once while Claude is asked again (it takes a few seconds).
  loadCmds(term, kind, cx) {
    const folder = term?.foreground?.cwd ?? term?.cwd ?? null;
    const key = kind && folder ? `${kind}|${machineOf(this.term) ?? ""}|${folder}` : null;
    if (!key || key === this.cmdKey) return;
    this.cmdKey = key;
    try { ({ list: this.cmds, models: this.models, account: this.account, version: this.version } = JSON.parse(localStorage.getItem(`cmds2:${key}`) ?? "{}")); } catch { this.cmds = null; }
    cx.spawn(async (cx) => {
      try {
        const got = await loadCommands(kind, folder, machineOf(this.term));
        if (this.cmdKey !== key || !got.list.length) return;
        this.cmds = got.list;
        this.models = got.models;
        this.account = got.account;
        this.version = got.version;
        try { localStorage.setItem(`cmds2:${key}`, JSON.stringify(got)); } catch {}
        cx.notify();
      } catch {}
    });
  }

  sharedUsageSnapshot(key = this.limitsKey) {
    if (!key || typeof shared !== "function") return null;
    try { return usageSnapshot((shared("chat.usageLimits") ?? {})[key]); }
    catch { return null; }
  }

  currentUsageSnapshot() {
    return latestUsageSnapshot(
      latestUsageSnapshot(this.rateLimitsSnapshot ?? usageSnapshot(this.rateLimits), this.sharedUsageSnapshot()),
      usageSnapshot(this.t?.limits, this.t?.limitsTimestamp ?? 0, "log")
    );
  }

  saveUsageSnapshot(snapshot, key = this.limitsKey) {
    if (!snapshot || !key || (this.limitsKey && key !== this.limitsKey)) return false;
    const before = this.rateLimitsSnapshot;
    const base = latestUsageSnapshot(before, this.sharedUsageSnapshot(key));
    const next = latestUsageSnapshot(base, snapshot);
    if (next === before && JSON.stringify(before?.limits ?? null) === JSON.stringify(next?.limits ?? null)
      && before?.fetchedAt === next?.fetchedAt && before?.source === next?.source) return false;
    this.rateLimitsSnapshot = next;
    this.rateLimits = next.limits;
    if (snapshot.source === "api") { this.limitsAt = Date.now(); this.limitsRetryAt = 0; }
    try { localStorage.setItem(`limits1:${key}`, JSON.stringify(next)); } catch {}
    if (typeof shared === "function" && typeof setShared === "function") {
      try {
        const all = shared("chat.usageLimits") ?? {};
        if (JSON.stringify(all[key] ?? null) !== JSON.stringify(next)) {
          setShared("chat.usageLimits", { ...all, [key]: next });
        }
      } catch {}
    }
    return true;
  }

  // Historical transcript limits are a timestamped fallback, never a reason
  // to stop account queries. Capture routing before awaiting remote calls.
  loadUsageLimits(term, kind, cx, force = false) {
    const folder = term?.foreground?.cwd ?? term?.cwd ?? null;
    const target = term?.address ?? this.term;
    const on = machineOf(target);
    const key = ["codex", "claude"].includes(kind) ? `${kind}|${on ?? ""}` : null;
    const context = key ? JSON.stringify([key,target]) : null;
    if (context !== this.limitsContext) {
      this.limitsContext = context;
      this.limitsKey = key;
      this.limitsGeneration = (this.limitsGeneration ?? 0) + 1;
      this.limitsAt = 0; this.limitsRetryAt = 0; this.limitsEpoch = 0;
      this.limitsLoading = false; this.limitsForceQueued = false;
      let localSnapshot = null;
      try { localSnapshot = usageSnapshot(JSON.parse(localStorage.getItem(`limits1:${key}`) ?? "null")); }
      catch { localSnapshot = null; }
      this.rateLimitsSnapshot = latestUsageSnapshot(localSnapshot, this.sharedUsageSnapshot(key));
      this.rateLimits = this.rateLimitsSnapshot?.limits ?? null;
    }
    if (!key) return;
    if (this.saveUsageSnapshot(usageSnapshot(this.t?.limits, this.t?.limitsTimestamp ?? 0, "log"))) cx.notify();
    const st = this.t?.turnState ?? this.t?.codexTurn;
    const doneEpoch = (st?.stage === "completed" || st?.stage === "idle") ? (st.epoch ?? 0) : 0;
    const now = Date.now();
    const stale = !this.limitsAt || now - this.limitsAt >= 180000 || (this.limitsRetryAt && now >= this.limitsRetryAt);
    const turnDone = doneEpoch > 0 && doneEpoch !== this.limitsEpoch;
    if (this.limitsLoading) { if (force) this.limitsForceQueued = true; return; }
    if (!force && !stale && !turnDone) return;
    this.limitsLoading = true;
    this.limitsAt = now;
    if (doneEpoch > 0) this.limitsEpoch = doneEpoch;
    const generation = this.limitsGeneration;
    cx.spawn(async (cx) => {
      try {
        let raw = null;
        if (kind === "codex") {
          const [limits] = await codexCalls(folder, [["account/rateLimits/read", null]], on).catch(() => [null]);
          raw = limits?.rateLimits ?? null;
        } else {
          const [usage] = await control(folder, null, [{ subtype: "get_usage" }], { on, timeout: 25 }).catch(() => [null]);
          raw = usage?.rate_limits ?? null;
        }
        if (generation !== this.limitsGeneration || this.limitsKey !== key || this.term !== target) return;
        const snapshot = usageSnapshot(raw, Date.now(), "api");
        this.limitsRetryAt = snapshot ? 0 : Date.now() + 30000;
        if (this.saveUsageSnapshot(snapshot)) cx.notify();
      } catch {
        if (generation === this.limitsGeneration) this.limitsRetryAt = Date.now() + 30000;
      } finally {
        if (generation === this.limitsGeneration) {
          this.limitsLoading = false;
          if (this.limitsForceQueued) {
            this.limitsForceQueued = false;
            if (this.term === target && this.limitsKey === key) this.loadUsageLimits(this.terminal(), kind, cx, true);
          }
        }
      }
    });
  }

  refreshUsageBinding(term, kind, file, waitingTitle, cx) {
    const binding = file || waitingTitle ? JSON.stringify([term.address,term.foreground?.pid,file ?? `waiting:${waitingTitle}`]) : null;
    if (!binding || binding === this.usageBinding) return;
    this.usageBinding = binding;
    this.loadUsageLimits(term, kind, cx, true);
  }

  ensureFollow(kind, cx, graceMs = 1500) {
    if (!kind || !this.chatVisible() || !this.term) return;
    if (kind !== "codex" && kind !== "claude") {
      if (!this.streamLoop && this.terminal()?.status === "working") this.follow(kind, cx);
      return;
    }
    if (this.streamLoop) {
      if (!this.streamLoop.exiting) {
        if (this.streamLoop.kind === kind && graceMs > 0) {
          const until = Date.now() + graceMs;
          if (until > (this.streamLoop.graceUntil ?? 0)) this.streamLoop.graceUntil = until;
        }
        return;
      }
      if (this.codexHandoff?.draining) this.codexHandoff.endDrain();
    }
    this.follow(kind, cx, graceMs);
  }

  codexMinCompletedEpoch() {
    const st = this.t?.turnState ?? this.t?.codexTurn;
    if (!st) return 1;
    const epoch = st.epoch ?? 0;
    if (st.stage === "completed" || st.stage === "idle") return epoch + 1;
    return Math.max(1, epoch);
  }

  beforeCodexPending() {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    if (kind !== "codex" && kind !== "claude") return;
    (this.codexHandoff ??= typeof CodexHandoff === "function" ? new CodexHandoff() : null)?.noteUserSend(this.t?.turnState ?? this.t?.codexTurn ?? null);
    this.stream = null;
    this.running = null;
  }

  afterCodexPending(cx, context, item) {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    if (kind !== "codex" && kind !== "claude") return;
    this.tracer?.record("outbox_claim", {
      id: item?.id ?? null,
      direct: Boolean(item?.direct),
      status: context?.status ?? null,
      len: item?.text?.length ?? 0,
    });
    if ((Object.hasOwn(this, "chatVisible") || typeof ownerPane === "function") && this.chatVisible()) {
      this.ensureFollow(kind, cx, 1800);
    }
  }

  beforeCodexDirectSend(text) {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    if (kind !== "codex" && kind !== "claude") return;
    if (!/^[\/!]/.test(text)) (this.codexHandoff ??= typeof CodexHandoff === "function" ? new CodexHandoff() : null)?.noteUserSend(this.t?.turnState ?? this.t?.codexTurn ?? null);
    this.tracer?.record("send", { direct: true, command: /^[\/!]/.test(text), len: text.length });
  }

  afterCodexDirectSend(text, cx) {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    if (kind !== "codex" && kind !== "claude") return;
    if (!/^[\/!]/.test(text) && (Object.hasOwn(this, "chatVisible") || typeof ownerPane === "function") && this.chatVisible()) {
      this.ensureFollow(kind, cx, 1800);
    }
  }

  // While the agent works: the reply it's writing, read off its terminal a few
  // times a second, until the log has it.
  follow(kind, cx, graceMs = 0) {
    if (kind !== "codex" && kind !== "claude") {
      const loop = (this.streamLoop = {});
      cx.spawn(async (cx) => {
        while (this.streamLoop === loop && this.terminal()?.status === "working" && this.chatVisible()) {
          const r = await hc(["read", this.term, "--lines", "80"]).catch(() => null);
          if (this.streamLoop !== loop || !this.chatVisible()) break;
          const now = r ? live(r.stdout, kind) : null;
          const text = now?.kind === "text" ? now.text : null;
          const fresh = text && !this.logged(text);
          const run = now?.kind === "run" ? now : fresh ? null : this.running;
          if (text !== this.stream || JSON.stringify(run) !== JSON.stringify(this.running)) { this.stream = text; this.running = run; cx.notify(); }
          await sleep(cx, 350);
        }
        if (this.streamLoop === loop) {
          await this.flushTail(cx);
          this.streamLoop = null;
          this.stream = null;
          this.running = null;
          if (this.chatVisible()) cx.notify();
        }
      });
      return;
    }

    const turnState = () => this.t?.turnState ?? this.t?.codexTurn ?? null;
    const loop = (this.streamLoop = { kind, exiting: false, graceUntil: graceMs > 0 ? Date.now() + graceMs : 0 });
    cx.spawn(async (cx) => {
      if (this.chatVisible()) {
        this.tracer?.record("follow_start", {
          graceMs,
          status: this.terminal()?.status ?? null,
          stage: turnState()?.stage ?? null,
        });
      }
      const handoffOpts = () => ({
        codexTurn: turnState(),
        pendingCount: this.pending?.length ?? 0,
        termStatus: this.terminal()?.status ?? null,
        hasPriorAssistant: (this.t?.entries ?? []).some((e) => e.kind === "assistant"),
      });
      let lastTailPokeAt = 0;
      while (
        this.streamLoop === loop &&
        this.chatVisible() &&
        (this.terminal()?.status === "working" || Date.now() < loop.graceUntil)
      ) {
        if (this.terminal()?.status === "working") loop.graceUntil = 0;
        if (this.pending?.length > 0 && Date.now() - lastTailPokeAt >= 900) {
          lastTailPokeAt = Date.now();
          await this.readTailOnce(cx);
          if (this.streamLoop !== loop || !this.chatVisible()) break;
        }
        const r = await hc(["read", this.term, "--lines", "80"]).catch(() => null);
        if (this.streamLoop !== loop || !this.chatVisible()) break;
        const handoff = (this.codexHandoff ??= typeof CodexHandoff === "function" ? new CodexHandoff() : null);
        const snap = r ? liveSnapshot(r.stdout, kind) : null;
        if (!handoff) { await sleep(cx, 350); continue; }
        let res = handoff.update(snap, handoffOpts());
        this.tracer?.record("follow_frame", {
          sig: `${res.reason}|${res.shouldDrainBeforeDrop}|${snap?.item?.kind ?? "none"}|${snap?.blockOrdinal ?? 0}|${snap?.workedAfterAt ?? false}|${snap?.statusAfterAt ?? false}|${turnState()?.stage ?? "none"}|${res.streamText?.length ?? 0}`,
          reason: res.reason,
          shouldDrain: res.shouldDrainBeforeDrop,
          itemKind: snap?.item?.kind ?? null,
          blockOrdinal: snap?.blockOrdinal ?? 0,
          workedAfterAt: Boolean(snap?.workedAfterAt),
          statusAfterAt: Boolean(snap?.statusAfterAt),
          stage: turnState()?.stage ?? null,
          streamLen: res.streamText?.length ?? 0,
        });
        if (res.shouldDrainBeforeDrop) {
          this.tracer?.record("follow_drain", { phase: "mid_turn", stage: turnState()?.stage ?? null });
          handoff.beginDrain();
          await this.flushTail(cx);
          if (snap?.workedAfterAt && !machineOf(this.term) && this.streamLoop === loop && this.chatVisible() && handoff.visibleStream(turnState())) {
            await sleep(cx, 100);
            if (this.streamLoop === loop && this.chatVisible()) await this.flushTail(cx);
          }
          if (this.streamLoop !== loop || !this.chatVisible()) {
            handoff.endDrain();
            break;
          }
          handoff.endDrain({ keepRun: true });
          res = handoff.update(snap, handoffOpts());
        }
        const nextStream = handoff.visibleStream(turnState());
        const nextRun = res.running;
        let tuiQueuedChanged = false;
        if (kind === "agy" && snap && !this.tuiQueueBusy) {
          const nextQueued = snap.queued ?? [];
          if (JSON.stringify(nextQueued) !== JSON.stringify(this.tuiQueued ?? [])) {
            if (nextQueued.length > (this.tuiQueued?.length ?? 0) && this.outboxExpanded == null) {
              this.outboxExpanded = true;
            }
            this.tuiQueued = nextQueued;
            tuiQueuedChanged = true;
          }
        }
        if (tuiQueuedChanged || nextStream !== this.stream || JSON.stringify(nextRun) !== JSON.stringify(this.running)) {
          this.stream = nextStream;
          this.running = nextRun;
          cx.notify();
        }
        await sleep(cx, 350);
      }
      if (this.streamLoop === loop) {
        loop.exiting = true;
        const st = turnState();
        const stillVisible = this.codexHandoff?.visibleStream(st);
        const needsTailDrain =
          Boolean(stillVisible) ||
          Boolean(this.pending?.length) ||
          st?.stage === "awaiting_text";
        if (needsTailDrain) {
          this.tracer?.record("follow_drain", { phase: "exit", stage: turnState()?.stage ?? null });
          this.codexHandoff?.beginDrain();
          await this.flushTail(cx);
          if (!machineOf(this.term) && (this.pending?.length || turnState()?.stage === "awaiting_text")) {
            await sleep(cx, 120);
            if (this.streamLoop === loop) await this.flushTail(cx);
          }
        }
        if (this.streamLoop === loop) {
          this.codexHandoff?.finishFollow();
          this.tracer?.record("follow_exit", {
            stage: turnState()?.stage ?? null,
            hadStream: Boolean(stillVisible),
          });
          this.streamLoop = null;
          this.stream = null;
          this.running = null;
          if (!this.tuiQueueBusy) this.tuiQueued = [];
          if (this.chatVisible()) cx.notify();
        }
      }
    });
  }

  // Copies text and shows a ✓ on the button `id` for a moment.
  copyOut(text, id, cx) {
    cx.spawn(async (cx) => {
      if (!(await copyText(text))) return notify({ title: "No clipboard tool", body: "Install wl-clipboard or xclip to copy", level: "warning", timeout: 4000 });
      this.copied = id;
      cx.notify();
      await exec("sh", ["-c", "sleep 1.5"]);
      if (this.copied === id) { this.copied = null; cx.notify(); }
    });
  }

  hover(key) {
    return (on, cx) => {
      if (on && this.hovered !== key) { this.hovered = key; cx.notify(); }
      else if (!on && this.hovered === key) { this.hovered = null; cx.notify(); }
    };
  }

  tinyButton(id, icon, tip, action, t) {
    return div().id(id).flex_none().size(24).flex().items_center().justify_center().rounded(6).cursor_pointer()
      .bg(t.background).border_1().border_color(t.border).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(svg(`mods/slack-chat/icons/${icon}.svg`).size(12));
  }

  // A terminal beside the chat that isn't its agent (a shell split next to it):
  // the one focused last, else the first. Shell code blocks run there.
  shellPane() {
    const mine = this.myPane();
    if (!mine) return null;
    const shells = panes().filter((p) => p.tab === mine.tab && p.terminal && p.terminal !== this.term && !p.program?.agent && !p.status);
    const focused = shells.find((p) => p.focused);
    if (focused) this.lastConsole = focused.terminal;
    return shells.find((p) => p.terminal === this.lastConsole) ?? shells[0] ?? null;
  }

  // Runs a code block in the console: pasted and entered, like typing it there.
  runInConsole(con, code, id, cx) {
    this.ran = id;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await hc(["send", con.terminal, shellCommands(code)]);
      if (r.code !== 0) this.error = `Couldn't run it in ${con.terminal}: ${r.stderr.trim() || "hc send failed"}`;
      await exec("sh", ["-c", "sleep 1.5"]);
      if (this.ran === id) this.ran = null;
      cx.notify();
    });
  }

  // A reply: its markdown, with each code block drawn on its own so it gets
  // a Copy button and a Play button: shell code runs in a console beside the
  // chat when one is open; otherwise Play puts the code in the message box.
  reply(e, t) {
    const parts = splitCode(e.text ?? "").flatMap(part => part.md != null ? splitMarkdownTables(part.md) : [part]);
    if (parts.length === 1 && parts[0].md != null) return div().w_full().child(this.markdown(e.key, e.text));
    return v_flex().w_full().gap(8).children(parts.map((p, n) => {
      if (p.md != null) return div().w_full().child(this.markdown(`${e.key}-${n}`, p.md));
      if (p.table) return this.markdownTable(`${e.key}-${n}`, p.table, t);
      const id = `${e.key}-${n}`;
      const done = this.copied === id;
      const con = SHELL_LANGS.has(p.lang.toLowerCase()) ? this.shellPane() : null;
      const conName = con && ((con.program?.shell && con.program.name) || con.title || con.terminal);
      const btn = (name, icon, tip, action) => div().id(`${name}-${id}`).size(26).flex().items_center().justify_center().rounded(6)
        .cursor_pointer().bg(t.background).border_1().border_color(t.border).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
        .child(svg(`mods/slack-chat/icons/${icon}.svg`).size(13));
      return div().w_full().relative()
        .child(this.markdown(id, `${p.fence}\n${p.code}\n${p.fence}`))
        .child(h_flex().absolute().top(5).right(6).gap(4).items_center().px(6).py(2).rounded(6).bg(t.popover).border(0.5).border_color(t.border)
          .when(Boolean(p.lang), (el) => el.child(div().pr(4).text_size(11).text_color(t.dim).child(p.lang)))
          .child(btn("copy", done ? "check" : "copy", done ? "Copied" : "Copy", (_e, cx) => this.copyOut(p.code, id, cx)))
          .child(con
            ? btn("play", this.ran === id ? "check" : "play", this.ran === id ? `Sent to ${conName}` : `Run in ${conName} (${con.terminal})`, (_e, cx) => this.runInConsole(con, p.code, id, cx))
            : btn("play", "play", "Put in the message box", (_e, cx) => {
              this.input.set_value("");
              this.input.replace(p.code);
              this.input.focus();
              cx.notify();
            })));
    }));
  }

  markdownTable(id, table, t) {
    return renderTable(id, table, t, settings().dark, (key, text) => this.markdown(key, text));
  }

  // The command or tool running now, with its output so far, as the terminal
  // shows it.
  runningView(t) {
    const r = this.running;
    const mono = settings().font_family;
    // Always bounded height so long output never shifts the page.
    const LINES = 6, LH = 17;
    const out = (r.out ?? []).filter((l) => l != null).slice(-LINES);
    return v_flex().w_full().gap(6).px(12).py(9).rounded(10).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().h(20).gap(8).items_center()
        .child(div().flex_none().text_color(t.working).frames(SPINNER, 90))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().when(Boolean(mono), (d) => d.font_family(mono)).child(r.title))
        .when(Boolean(r.time), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(r.time))))
      .when(out.length > 0, (el) => el.child(v_flex().h(Math.min(LINES, out.length) * LH + 12).px(10).py(6).rounded(6).bg(t.background).overflow_hidden().justify_end()
        .text_size(11.5).text_color(t.muted).when(Boolean(mono), (d) => d.font_family(mono))
        .children(out.map((l) => div().h(LH).flex_none().truncate().child(l || " ")))));
  }

  // Whether the log already has this reply text (in this turn).
  logged(text) {
    const norm = (x) => (x ?? "").replace(/[\s*_`#>]+/g, " ").trim();
    // The start or the end: a long reply can be partly off the terminal's screen.
    const n = norm(text), head = n.slice(0, 80), tail = n.slice(-80);
    const ents = this.t?.entries ?? [];
    for (let i = ents.length - 1; i >= 0 && ents[i].kind !== "user"; i--) {
      if (ents[i].kind !== "assistant") continue;
      const e = norm(ents[i].text);
      if (e.includes(head) || e.includes(tail)) return true;
    }
    return false;
  }

  // The streamed reply, unless the log already has it.
  streamShown() {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    if ((kind === "codex" || kind === "claude") && this.codexHandoff) {
      return this.codexHandoff.visibleStream(this.t?.turnState ?? this.t?.codexTurn) ?? null;
    }
    return this.stream && !this.logged(this.stream) ? this.stream : null;
  }

  // How often each command was sent here: the menu puts those first.
  get usage() {
    if (!this._usage) { try { this._usage = JSON.parse(localStorage.getItem("cmdUsage") ?? "{}"); } catch { this._usage = {}; } }
    return this._usage;
  }

  used(name) {
    this.usage[name] = (this.usage[name] ?? 0) + 1;
    try { localStorage.setItem("cmdUsage", JSON.stringify(this.usage)); } catch {}
  }

  // The / menu while a command is typed, as the Claude app draws it. With
  // nothing typed after the /: your top skills, then submenus for all skills,
  // the model and all commands. With a word: every command that matches.
  slash() {
    if (this.dialog || !this.cmds) return null;
    // Enter's line break lands in the box (where the cursor is) before the
    // submit that reads it; a command name has none.
    const v = this.input.value().replace(/\n/g, "");
    const m = /^\/(\S*)$/.exec(v);
    if (!m || this.menuClosed === v) return null;
    if (v !== this.menuFor) { this.menuFor = v; this.menuSel = 0; if (m[1]) this.menuSub = null; }
    const cmd = (c) => ({ type: "cmd", c });
    let rows;
    if (m[1]) rows = matchCommands(this.cmds, m[1], this.usage).map(cmd);
    else {
      const skills = this.cmds.filter((c) => c.kind === "skill" || c.kind === "plugin");
      const others = this.cmds.filter((c) => c.kind !== "skill" && c.kind !== "plugin");
      if (this.menuSub === "skills") rows = [{ type: "back", label: "All skills" }, ...skills.map(cmd)];
      else if (this.menuSub === "commands") rows = [{ type: "back", label: "All commands" }, ...others.map(cmd)];
      else if (this.menuSub === "model") rows = [{ type: "back", label: "Model" }, ...(this.models ?? []).map((md) => ({ type: "model", m: md }))];
      else if (this.menuSub === "resume") rows = [{ type: "back", label: "Resume a conversation" },
        ...(this.sessions ?? []).map((x) => ({ type: "session", s: x }))];
      else if (this.menuSub === "permissions") rows = [{ type: "back", label: "Permission mode" }, ...modesOf(this.current().kind).map((x) => ({ type: "mode", mode: x }))];
      else {
        const top = [...skills].sort((x, y) => (this.usage[y.name] ?? 0) - (this.usage[x.name] ?? 0)).slice(0, 3);
        rows = [
          ...(skills.length ? [{ type: "header", label: "Skills" }, ...top.map(cmd)] : []),
          ...(skills.length > 3 ? [{ type: "sub", id: "skills", label: "All skills", icon: "scroll" }] : []),
          { type: "sep" },
          ...(this.models?.length ? [{ type: "sub", id: "model", label: "Model", icon: "model", detail: modelName(this.current().cat?.models, this.current().model) }] : []),
          { type: "sep" },
          { type: "sub", id: "commands", label: "All commands", icon: "terminal" },
        ];
      }
    }
    const pickable = rows.filter((r) => r.type !== "header" && r.type !== "sep" && r.type !== "back");
    if (!pickable.length && this.menuSub !== "resume") return null;
    this.menuSel = Math.min(this.menuSel, pickable.length - 1);
    return { rows, pickable, sel: this.menuSel, nav: !m[1] };
  }

  // Slack's formatting bar: wrap the selection in Markdown (or insert an empty pair at the cursor).
  formatInput(kind) {
    const v = this.input.value();
    const { start, end } = this.input.selected_range();
    const sel = v.slice(start, end);
    const lineStart = start === 0 || v[start - 1] === "\n";
    const wrap = { bold: ["**", "**"], italic: ["_", "_"], strike: ["~~", "~~"], code: ["`", "`"],
      link: ["[", "](https://)"], codeblock: ["```\n", "\n```"] }[kind];
    const prefix = { list: "- ", ordered: "1. ", quote: "> " }[kind];
    if (wrap) {
      this.input.replace(wrap[0] + sel + wrap[1]);
      if (!sel) this.input.set_selected_range({ start: start + wrap[0].length, end: start + wrap[0].length });
    } else if (prefix) {
      this.input.replace((lineStart ? "" : "\n") + prefix + sel);
    } else if (kind === "emoji" || kind === "mention") {
      this.input.replace(`${start > 0 && !/\s/.test(v[start - 1]) ? " " : ""}${kind === "emoji" ? ":" : "@"}`);
    } else if (kind === "slash") {
      if (!v.trim()) this.input.set_value("/");
    }
    this.input.focus();
  }

  fmtButton(kind, tip, t, iconName = null) {
    const name = iconName ?? ({ ordered: "fmt-list-ordered", codeblock: "fmt-codeblock" }[kind] ?? `fmt-${kind}`);
    return div().id(`fmt-${kind}`).size(28).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .text_color(t.dim).tooltip(tip).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.formatInput(kind); cx.notify(); })
      .child(svg(`mods/slack-chat/icons/${name}.svg`).size(16));
  }

  // Same rule as the Slack sidebar (mods/slack/look.js channelLabel): a name you gave the
  // tab, else its working folder ("~" at home) when the tab only carries the program's name.
  slackChannel() {
    const mine = this.myPane();
    const tab = spaces().flatMap((s) => s.tabs ?? []).find((x) => x.id === mine?.tab);
    const inTab = panes().filter((p) => p.tab === mine?.tab);
    if (tab?.named && !inTab.some((p) => p.program?.name === tab.name)) return tab.name;
    const cwd = mine?.cwd, homeDir = home();
    if (!cwd) return tab?.name ?? "채널";
    return cwd === homeDir ? "~" : cwd.split("/").filter(Boolean).pop();
  }

  saveDraft() {
    if (!this.draftKey) return;
    try {
      const v = this.input.value();
      if (v) localStorage.setItem(this.draftKey, v); else localStorage.removeItem(this.draftKey);
    } catch {}
  }

  composerSig() {
    const v = this.input.value();
    const tokens = this.input.content?.().tokens?.length ?? 0;
    const menus = v.trimStart().startsWith("/") || Boolean(this.mention) || Boolean(this.emoji) || /(^|\s)[@:]\S*$/.test(v);
    return `${Boolean(v.trim())}|${tokens}|${(v.match(/\n/g) ?? []).length}|${menus ? v : ""}`;
  }

  emojifyInput() {
    const v = this.input.value();
    if (emojify(v) === v) return;
    if (typeof this.input.set_selected_range === "function" && typeof this.input.replace === "function") {
      const tokenRanges = typeof this.input.tokens === "function" ? this.input.tokens().map((t) => t.range) : [];
      const hits = [];
      const re = /:([a-z0-9_+-]+):/g;
      let m;
      while ((m = re.exec(v))) {
        const next = emojify(m[0]);
        const start = m.index, end = start + m[0].length;
        if (next !== m[0] && !tokenRanges.some((r) => start < r.end && end > r.start)) hits.push({ start, end, next });
      }
      for (let i = hits.length - 1; i >= 0; i--) {
        this.input.set_selected_range({ start: hits[i].start, end: hits[i].end });
        this.input.replace(hits[i].next);
      }
    } else {
      this.input.set_value(emojify(v));
    }
  }

  replaceComposerTail(start, inserted) {
    if (typeof this.input.set_selected_range === "function" && typeof this.input.replace === "function") {
      this.input.set_selected_range({ start, end: this.input.value().length });
      this.input.replace(inserted);
    } else {
      const cur = this.input.value();
      this.input.set_value(cur.slice(0, start) + inserted);
    }
  }

  // The : menu, as in Slack: after a colon and two letters, the emoji whose
  // names match, to pick one in place of what's typed.
  updateEmoji(cx) {
    const v = this.input.value().replace(/\r?\n$/, "");
    const m = !this.dialog && !this.slash() && this.emojiClosed !== v ? /(^|\s):([a-z0-9_+\-]{2,})$/i.exec(v) : null;
    if (!m) { this.emoji = null; return; }
    if (this.emoji?.v === v) return;
    const start = m.index + m[1].length;
    cx.spawn(async (cx) => {
      const items = await emojiMatches(m[2], this.emojiUsage);
      if (this.input.value().replace(/\r?\n$/, "") !== v) return;
      this.emoji = items.length ? { v, start, query: m[2], items, sel: 0 } : null;
      cx.notify();
    });
  }

  emojiMenu() {
    const e = this.emoji;
    return e && e.v === this.input.value().replace(/\r?\n$/, "") ? e : null;
  }

  get emojiUsage() {
    if (!this._emojiUsage) { try { this._emojiUsage = JSON.parse(localStorage.getItem("emojiUsage") ?? "{}"); } catch { this._emojiUsage = {}; } }
    return this._emojiUsage;
  }

  pickEmoji(x, cx) {
    const e = this.emojiMenu();
    if (!e || !x) return;
    this.emojiUsage[x.char] = (this.emojiUsage[x.char] ?? 0) + 1;
    try { localStorage.setItem("emojiUsage", JSON.stringify(this.emojiUsage)); } catch {}
    this.emoji = null;
    this.replaceComposerTail(e.start, x.char + " ");
    this.input.focus();
    cx.notify();
  }

  // The @ menu, as in Claude and ChatGPT: after an @, the files and folders
  // of the agent's project whose paths match, to mention one by its path.
  updateMention(cx) {
    const v = this.input.value().replace(/\r?\n$/, "");
    const m = !this.dialog && !this.slash() && this.mentionClosed !== v ? /(^|\s)@([^\s@]*)$/.exec(v) : null;
    if (!m) { this.mention = null; return; }
    const term = this.terminal();
    const folder = term?.foreground?.cwd ?? term?.cwd;
    if (!folder) return;
    const start = m.index + m[1].length;
    const show = () => {
      const q = m[2].toLowerCase();
      const files = this.fileList?.paths ?? [];
      const score = (p) => {
        const l = p.toLowerCase(), base = l.split("/").filter(Boolean).pop() ?? l;
        return !q ? 0 : base.startsWith(q) ? 0 : base.includes(q) ? 1 : l.includes(q) ? 2 : 9;
      };
      const items = files.map((p) => [score(p), p]).filter(([sc]) => sc < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1])).slice(0, 50).map(([, p]) => p);
      this.mention = { v, start, query: m[2], items, sel: 0, loading: !this.fileList };
    };
    show();
    // The project's files: git's list (or a walk outside git), every 30 s at most.
    if (this.fileList?.folder !== folder || Date.now() - this.fileList.at > 30000) {
      if (this.listing) return;
      this.listing = true;
      cx.spawn(async (cx) => {
        const r = await exec("sh", ["-c", `cd "$1" 2>/dev/null || exit 0
          { git ls-files -co --exclude-standard 2>/dev/null || find . -type f -not -path '*/node_modules/*' -not -path '*/.git/*' 2>/dev/null | sed 's|^./||'; } | head -20000`, "sh", folder], { on: machineOf(this.term) }).catch(() => ({ stdout: "" }));
        const files = r.stdout.split("\n").filter(Boolean);
        const dirs = new Set();
        for (const f of files) { const parts = f.split("/"); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/") + "/"); }
        this.fileList = { folder, at: Date.now(), paths: [...dirs, ...files] };
        this.listing = false;
        if (this.mention) this.updateMention(cx);
        cx.notify();
      });
    }
  }

  mentionMenu() {
    const e = this.mention;
    return e && e.v === this.input.value().replace(/\r?\n$/, "") && (e.items.length || e.loading) ? e : null;
  }

  pickMention(path, cx) {
    const e = this.mentionMenu();
    if (!e || !path) return;
    this.mention = null;
    this.replaceComposerTail(e.start, "@" + path + (path.endsWith("/") ? "" : " "));
    this.input.focus();
    cx.notify();
  }

  mentionView(t) {
    const e = this.mentionMenu();
    const ROWS = 8;
    const start = Math.max(0, Math.min(e.sel - Math.floor(ROWS / 2), e.items.length - ROWS));
    return h_flex().w_full().max_w(900).child(v_flex().id("mention-menu").w(520).p(6).gap(1).rounded(14).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .child(div().px(10).pt(4).pb(4).text_size(11).font_semibold().text_color(t.dim).child(e.loading && !e.items.length ? "Looking for files…" : e.query ? `Files matching "${e.query}"` : "Files in this project"))
      .children(e.items.slice(start, start + ROWS).map((p, n) => {
        const i = start + n, dir = p.endsWith("/");
        const parts = p.replace(/\/$/, "").split("/"), base = parts.pop(), where = parts.join("/");
        return h_flex().id(`men-${i}`).px(10).py(5).gap(8).rounded(8).items_center().cursor_pointer()
          .bg(i === e.sel ? t.selected : t.popover)
          .on_hover((on, cx) => { if (on && e.sel !== i) { e.sel = i; cx.notify(); } })
          .on_mouse_down("left", (_ev, cx) => cx.stop_propagation())
          .on_click((_ev, cx) => this.pickMention(p, cx))
          .child(svg(`mods/files/${dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.dim))
          .child(div().flex_none().text_size(13).text_color(t.foreground).child(base + (dir ? "/" : "")))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(where));
      }))
      .child(div().px(10).pt(4).pb(2).text_size(11).text_color(t.dim).child("↑↓ choose · Tab or Enter pick · Esc close")));
  }

  emojiView(t) {
    const e = this.emojiMenu();
    const ROWS = 8;
    const start = Math.max(0, Math.min(e.sel - Math.floor(ROWS / 2), e.items.length - ROWS));
    return h_flex().w_full().max_w(900).child(v_flex().id("emoji-menu").w(380).p(6).gap(1).rounded(14).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .child(div().px(10).pt(4).pb(4).text_size(11).font_semibold().text_color(t.dim).child(`Emoji matching ":${e.query}"`))
      .children(e.items.slice(start, start + ROWS).map((x, n) => {
        const i = start + n;
        return h_flex().id(`emo-${i}`).px(10).py(5).gap(10).rounded(8).items_center().cursor_pointer()
          .bg(i === e.sel ? t.selected : t.popover)
          .on_hover((on, cx) => { if (on && e.sel !== i) { e.sel = i; cx.notify(); } })
          .on_mouse_down("left", (_ev, cx) => cx.stop_propagation())
          .on_click((_ev, cx) => this.pickEmoji(x, cx))
          .child(div().w(24).flex_none().text_size(18).child(x.char))
          .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(i === e.sel ? t.foreground : t.muted).child(`:${x.name}:`));
      }))
      .child(div().px(10).pt(4).pb(2).text_size(11).text_color(t.dim).child("↑↓ choose · Tab or Enter pick · Esc close")));
  }

  // The panel takes the keys while the message box is empty.
  panelLive() {
    return Boolean(this.panel?.seen) && !this.input.value().replace(/\n/g, "").trim();
  }

  menuKey(e, cx) {
    const mm = this.mentionMenu();
    if (mm) {
      const k = e.keystroke;
      if ((k === "up" || k === "down" || k === "ctrl-p" || k === "ctrl-n") && mm.items.length) mm.sel = (mm.sel + (k === "up" || k === "ctrl-p" ? -1 : 1) + mm.items.length) % mm.items.length;
      else if (k === "tab" || k === "enter") return this.pickMention(mm.items[mm.sel], cx);
      else if (k === "escape") { this.mentionClosed = mm.v; this.mention = null; }
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    const em = this.emojiMenu();
    if (em) {
      const k = e.keystroke;
      if (k === "up" || k === "down" || k === "ctrl-p" || k === "ctrl-n") em.sel = (em.sel + (k === "up" || k === "ctrl-p" ? -1 : 1) + em.items.length) % em.items.length;
      else if (k === "tab" || k === "enter") return this.pickEmoji(em.items[em.sel], cx);
      else if (k === "escape") { this.emojiClosed = em.v; this.emoji = null; }
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (!this.slash() && this.panelLive()) {
      const map = { up: "up", down: "down", left: "left", right: "right", tab: "tab", escape: "esc" };
      if (map[e.keystroke]) { this.panelKeys(map[e.keystroke]); cx.stop_propagation(); return cx.notify(); }
    }
    const m = this.slash();
    if (!m) {
      const k = e.keystroke;
      if (!this.dialog && (k === "up" || k === "down")) {
        const val = this.input.value();
        if (!val.includes("\n")) {
          const hist = [];
          for (const en of this.t?.entries ?? []) {
            if (en.kind === "user" && !en.command && en.text?.trim() && hist.at(-1) !== en.text) hist.push(en.text);
          }
          if (k === "up" && hist.length) {
            if (this.historyIdx == null) { this.historyDraft = val; this.historyIdx = hist.length - 1; }
            else if (this.historyIdx > 0) this.historyIdx--;
            this.settingHistory = true;
            this.input.set_value(hist[this.historyIdx]);
            this.settingHistory = false;
            cx.stop_propagation();
            return cx.notify();
          }
          if (k === "down" && this.historyIdx != null) {
            this.settingHistory = true;
            if (this.historyIdx + 1 < hist.length) {
              this.historyIdx++;
              this.input.set_value(hist[this.historyIdx]);
            } else {
              this.historyIdx = null;
              this.input.set_value(this.historyDraft ?? "");
            }
            this.settingHistory = false;
            cx.stop_propagation();
            return cx.notify();
          }
        }
      }
      return;
    }
    const k = e.keystroke;
    if (k === "up" || k === "down" || k === "ctrl-p" || k === "ctrl-n") {
      const d = k === "up" || k === "ctrl-p" ? -1 : 1;
      this.menuSel = (m.sel + d + m.pickable.length) % m.pickable.length;
    } else if (k === "tab" || k === "enter") this.choose(m.pickable[m.sel], cx);
    else if (k === "right" && m.pickable[m.sel]?.type === "sub") this.choose(m.pickable[m.sel], cx);
    else if ((k === "left" || k === "escape") && this.menuSub) { this.menuSub = null; this.menuSel = 0; }
    else if (k === "escape") this.menuClosed = this.input.value().replace(/\n/g, "");
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // A pick from the menu. A command goes into the message box as a chip, to
  // add what it takes and send; it isn't sent yet, as in the Claude app.
  choose(row, cx) {
    if (!row) return;
    if (row.type === "sub") { this.menuSub = row.id; this.menuSel = 0; return cx.notify(); }
    if (row.type === "model") { this.input.set_value(""); this.menuSub = null; this.applyModel(row.m.id, null, cx); return cx.notify(); }
    if (row.type === "session") { this.input.set_value(""); this.menuSub = null; this.deliverCommand(`/resume ${row.s.id}`, cx); return cx.notify(); }
    if (row.type === "mode") { this.input.set_value(""); this.menuSub = null; this.setMode(row.mode, cx); return cx.notify(); }
    const c = row.c;
    this.menuSub = null;
    this.input.set_value("");
    this.input.replace_with_token({ id: `cmd:${c.name}`, text: `/${c.name}`, label: `/${c.label ?? c.name}` });
    this.input.replace(" ");
    this.input.focus();
    cx.notify();
  }

  // Commands the chat answers itself, as the Claude app does; false sends it on.
  hostCommand(cmd, args, cx) {
    const clear = () => { this.input.set_value(""); return true; };
    if (cmd.action === "model" && !args && this.models?.length) return this.openSub("model");
    if ((cmd.action === "model" || cmd.action === "effort") && !args) { this.showModels = true; return clear(); }
    if (cmd.action === "status" || cmd.action === "usage") { this.hostCard(cmd.action, cx); return clear(); }
    if (["memory", "hooks", "mcp", "skills", "plugins", "config"].includes(cmd.action) && !args) { this.infoCard(cmd.action, cx, cmd.name); return clear(); }
    if (cmd.action === "help") { this.openSub("commands"); return true; }
    if (cmd.action === "diff") {
      run("layout.select", { stack: "panel-body", child: "changes" });
      run("layout.show", { id: "panel" });
      return clear();
    }
    if (cmd.action === "copy") {
      const n = Number(args) || 1;
      const said = (this.t?.entries ?? []).filter((x) => x.kind === "assistant");
      const text = said[said.length - n]?.text;
      if (text) copyText(text).then((ok) => notify(ok ? { title: "Copied", body: n > 1 ? `Response ${n} from the end` : "Last response", timeout: 2000 }
        : { title: "No clipboard tool", body: "Install wl-clipboard or xclip to copy", level: "warning", timeout: 4000 }));
      else notify({ title: "Nothing to copy yet", timeout: 2000 });
      return clear();
    }
    if (cmd.action === "permissions" && !args && this.current().kind) {
      this.readMode(cx);
      return this.openSub("permissions");
    }
    if (cmd.action === "resume" && !args && this.current().kind) {
      this.sessions = null;
      const term = this.terminal(), mine = sessionOf(this.file) ?? threadOf(this.file);
      const folder = term?.foreground?.cwd ?? term?.cwd ?? "";
      cx.spawn(async (cx) => {
        const curKind = this.current().kind;
        const list = curKind === "codex"
          ? ((await codexCalls(folder, [["thread/list", { cwd: folder, limit: 40, sourceKinds: ["cli", "vscode", "exec", "appServer"] }]], machineOf(this.term)).catch(() => [null]))[0]?.data ?? [])
            .map((x) => ({ id: x.id, title: (x.name ?? x.preview ?? "").split("\n")[0], at: (x.updatedAt ?? 0) * 1000 }))
          : curKind === "agy"
            ? await listAgySessions(folder, machineOf(this.term)).catch(() => [])
            : await listSessions(folder, machineOf(this.term)).catch(() => []);
        this.sessions = list.filter((x) => x.id !== mine).map((x) => ({ ...x, when: ago(x.at) }));
        cx.notify();
      });
      return this.openSub("resume");
    }
    return false;
  }

  // Opens one of the / menu's submenus on its own: /model, /resume, /permissions.
  openSub(id) {
    this.input.set_value("/");
    this.input.set_selected_range({ start: 1, end: 1 });
    this.menuFor = "/";
    this.menuClosed = null;
    this.menuSub = id;
    this.menuSel = 0;
    this.input.focus();
    return true;
  }

  // A command typed for the agent on the user's behalf.
  deliverCommand(text, cx) {
    cx.spawn(async (cx) => this.deliver(text, [], cx));
  }

  // Claude Code and Antigravity show their permission mode in their footer;
  // Codex's is what the log last said.
  readMode(cx) {
    const kind = this.current().kind;
    if (kind !== "claude" && kind !== "agy") return;
    const target = this.term;
    cx.spawn(async (cx) => {
      const r = await hc(["read", target, "--lines", kind === "agy" ? "24" : "4"]).catch(() => null);
      if (!r || this.term !== target) return;
      if (kind === "agy") {
        const footer = agyFooterStatus(r.stdout);
        const id = footer?.mode ?? "auto";
        let changed = this.mode?.id !== id;
        this.mode = { id, logged: this.t?.mode };
        if (footer?.model) {
          const prev = this.liveAgyStatus;
          if (prev?.model !== footer.model || prev?.effort !== footer.effort) {
            this.liveAgyStatus = footer;
            if (this.chosen && (this.chosen.model !== footer.model || this.chosen.effort !== footer.effort)) {
              if (!this.switching) this.chosen = null;
            }
            changed = true;
          }
        }
        if (!this.tuiQueueBusy) {
          const nextQueued = liveSnapshot(r.stdout, "agy")?.queued ?? [];
          if (JSON.stringify(nextQueued) !== JSON.stringify(this.tuiQueued ?? [])) {
            if (nextQueued.length > (this.tuiQueued?.length ?? 0) && this.outboxExpanded == null) {
              this.outboxExpanded = true;
            }
            this.tuiQueued = nextQueued;
            changed = true;
          }
        }
        if (changed) cx.notify();
      } else {
        this.mode = { id: modeOf(r.stdout), logged: this.t?.mode };
        cx.notify();
      }
    });
  }

  // Claude Code and Antigravity switch permission mode with shift+tab, in a
  // cycle: press it until the terminal's footer shows the mode picked. Codex
  // picks one from its /permissions list, by the number in front of it.
  setMode(mode, cx) {
    const kind = this.current().kind;
    this.mode = { id: mode.id, logged: this.t?.mode };
    cx.spawn(async (cx) => {
      if (kind === "codex") {
        await hc(["send", this.term, "/permissions"]);
        for (let i = 0; i < 15; i++) {
          await sleep(cx, 300);
          const lines = (await hc(["read", this.term, "--lines", "20"])).stdout.split("\n");
          const row = lines.map((l) => /^\s*(?:›\s*)?(\d)\.\s+(.*)$/.exec(l)).find((m) => m && mode.match.test(m[2]));
          if (row) { await hc(["keys", this.term, row[1]]); return cx.notify(); }
        }
        await hc(["keys", this.term, "esc"]);
        this.mode = null;
        notify({ title: `Codex didn't offer ${mode.label}`, body: "Pick it with /permissions in its terminal", level: "warning", timeout: 5000 });
        return cx.notify();
      }
      const detect = kind === "agy" ? agyModeOf : modeOf;
      for (let i = 0; i < 6; i++) {
        const screen = (await hc(["read", this.term, "--lines", "4"])).stdout;
        if (detect(screen) === mode.id) break;
        await hc(["keys", this.term, "shift+tab"]);
        await sleep(cx, 350);
      }
      // Not every mode is in the cycle (bypass needs a flag at launch): say where it ended up.
      this.readMode(cx);
    });
  }

  // Opens a file to edit in a dialog (memory files, settings).
  editFile(file, title, on = null) {
    openOverlay({ mod: "slack-chat-file", kind: "dialog", width: 820, height: 600, props: { file, title, on } });
  }

  // The cards for /memory, /hooks, /mcp, /skills, /plugin and /config: what
  // Claude or Codex reports, with what can be done about each.
  infoCard(what, cx, name = what) {
    if (!this.t) return;
    const { kind } = this.current();
    const TITLES = { memory: "Memory", hooks: "Hooks", mcp: "MCP servers", skills: "Skills", plugins: "Plugins", config: "Settings" };
    this.t.push({ kind: "user", command: true, ephemeral: true, text: `/${name}`, images: [] });
    const e = this.t.push({ kind: "card", card: "info", ephemeral: true, title: TITLES[what], loading: true, sections: [], buttons: [] });
    this.off = 0;
    const term = this.terminal();
    const folder = term?.foreground?.cwd ?? term?.cwd ?? "";
    const on = machineOf(this.term);
    const say = (text) => (_e, cx) => { this.deliverCommand(text, cx); this.openPanel(text, cx, true); cx.notify(); };
    const edit = (file, title) => () => this.editFile(file, title, on);
    const sizes = async (files) => {
      const r = await exec("sh", ["-c", 'for f; do [ -f "$f" ] && printf "%s\\t%s\\n" "$f" "$(wc -c < "$f" | tr -d " ")"; done; true', "sh", ...files], { on });
      return Object.fromEntries(r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t")));
    };
    const kb = (n) => (n > 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} bytes`);
    cx.spawn(async (cx) => {
      try {
        const H = on ? ((await exec("sh", ["-c", 'printf "%s" "$HOME"'], { on }).catch(() => null))?.stdout || home()) : home();
        const ancestors = (f) => { const out = []; let d = f; while (d && d !== "/" && d.startsWith(H) && d !== H) { out.push(d); d = d.replace(/\/[^/]+$/, ""); } return out.reverse(); };
        if (what === "memory") {
          const files = kind === "codex"
            ? [[`${H}/.codex/AGENTS.md`, "Global"], ...ancestors(folder).flatMap((d) => [[`${d}/AGENTS.md`, d === folder ? "This project" : "Parent folder"], [`${d}/AGENTS.override.md`, "Override"]])]
            : kind === "agy"
              ? [[`${H}/.gemini/GEMINI.md`, "Global GEMINI.md"], [`${H}/.gemini/AGENTS.md`, "Global AGENTS.md"], ...ancestors(folder).flatMap((d) => [[`${d}/GEMINI.md`, d === folder ? "This project" : "Parent folder"], [`${d}/AGENTS.md`, d === folder ? "This project (AGENTS.md)" : "Parent folder (AGENTS.md)"]])]
              : [[`${H}/.claude/CLAUDE.md`, "Your memory"], ...ancestors(folder).flatMap((d) => [[`${d}/CLAUDE.md`, d === folder ? "This project" : "Parent folder"], [`${d}/.claude/CLAUDE.md`, "This project"], [`${d}/CLAUDE.local.md`, "Local (not shared)"]]),
                [`${H}/.claude/projects/${folder.replace(/[^A-Za-z0-9-]/g, "-")}/memory/MEMORY.md`, "Auto memory"]];
          const have = await sizes(files.map(([f]) => f));
          e.sections = [{ rows: files.filter(([f]) => have[f]).map(([f, label]) => ({ label, detail: f.replace(H, "~"), status: kb(Number(have[f])), actions: [["Open", edit(f, label)]] })) }];
          if (!e.sections[0].rows.length) e.note = "No memory files yet.";
          const main = `${folder}/${kind === "codex" ? "AGENTS.md" : kind === "agy" ? "GEMINI.md" : "CLAUDE.md"}`;
          if (!have[main]) e.buttons.push(["New project memory", edit(main, "This project")]);
          if (kind === "codex") e.buttons.push(["Memory settings", say("/memories")]);
        } else if (what === "hooks") {
          let hooks = [];
          if (kind === "codex") hooks = ((await codexCalls(folder, [["hooks/list", {}]], on))[0]?.data ?? []).flatMap((x) => x.hooks ?? []);
          else if (kind === "agy") {
            const raw = await exec("sh", ["-c", 'cat "$HOME/.gemini/config/hooks.json" 2>/dev/null'], { on });
            try {
              const parsed = JSON.parse(raw.stdout);
              for (const [ev, list] of Object.entries(parsed?.hooks ?? parsed ?? {})) {
                if (Array.isArray(list)) for (const h of list) hooks.push({ event: ev, ...h });
              }
            } catch {}
          } else hooks = (await control(folder, null, [{ subtype: "get_hooks_listing" }], { on }))[0]?.hooks ?? [];
          e.sections = [{ rows: hooks.map((h) => ({ label: [h.event ?? h.eventName ?? h.hookEventName, h.matcher].filter(Boolean).join(" · ") || "Hook",
            detail: h.command ?? h.hook?.command ?? h.prompt ?? JSON.stringify(h.hooks ?? h), status: h.source ?? h.scope ?? "" })) }];
          if (!hooks.length) e.note = "No hooks set up.";
          e.buttons.push(kind === "codex" ? ["Edit config.toml", edit(`${H}/.codex/config.toml`, "Codex settings")]
            : kind === "agy" ? ["Edit hooks.json", edit(`${H}/.gemini/config/hooks.json`, "Antigravity hooks")]
            : ["Edit your settings", edit(`${H}/.claude/settings.json`, "Claude Code settings")]);
          if (kind === "claude") e.buttons.push(["Edit project settings", edit(`${folder}/.claude/settings.json`, "Project settings")]);
        } else if (what === "mcp") {
          if (kind === "codex") {
            const list = (await codexCalls(folder, [["mcpServerStatus/list", {}]], on))[0]?.data ?? [];
            e.sections = [{ rows: list.map((m) => ({ label: m.name, detail: `${Object.keys(m.tools ?? {}).length} tools${m.toolsError ? ` · ${m.toolsError}` : ""}`,
              status: m.authStatus === "notLoggedIn" ? "needs login" : m.runtimeStatus ?? "",
              actions: m.authStatus === "notLoggedIn" ? [["Log in", say(`/mcp login ${m.name}`)]] : [] })) }];
          } else if (kind === "agy") {
            const raw = await exec("sh", ["-c", 'cat "$HOME/.gemini/config/mcp_config.json" 2>/dev/null'], { on });
            let servers = {};
            try { servers = JSON.parse(raw.stdout)?.mcpServers ?? {}; } catch {}
            e.sections = [{ rows: Object.entries(servers).map(([k, v]) => ({
              label: k,
              detail: [v?.command, ...(v?.args ?? []), v?.url ?? v?.httpUrl].filter(Boolean).join(" "),
              status: v?.disabled ? "disabled" : "on",
            })) }];
            e.buttons.push(["Edit mcp_config.json", edit(`${H}/.gemini/config/mcp_config.json`, "Antigravity MCP config")]);
          } else {
            const list = (await control(folder, null, [{ subtype: "mcp_status" }], { on, delay: 5, timeout: 30 }))[0]?.mcpServers ?? [];
            e.sections = [{ rows: list.map((m) => ({ label: m.name, detail: [m.transport, m.scope, m.urlHost ?? m.config?.command].filter(Boolean).join(" · "),
              status: m.status, actions: [["Reconnect", say(`/mcp reconnect ${m.name}`)], m.status === "disabled" ? ["Enable", say(`/mcp enable ${m.name}`)] : ["Disable", say(`/mcp disable ${m.name}`)]] })) }];
          }
          if (!e.sections[0].rows.length) e.note = "No MCP servers.";
          e.buttons.push(["Open in terminal", say("/mcp")]);
        } else if (what === "skills") {
          const pick = (text) => (_e, cx) => { this.input.set_value(""); this.input.replace(text); this.input.focus(); cx.notify(); };
          if (kind === "codex") {
            const list = ((await codexCalls(folder, [["skills/list", {}]], on))[0]?.data ?? []).flatMap((x) => x.skills ?? []);
            e.sections = [{ rows: list.map((k) => ({ label: k.interface?.displayName ?? k.name, detail: k.interface?.shortDescription ?? k.description, run: pick(`$${k.name} `) })) }];
          } else {
            const list = (this.cmds ?? []).filter((c) => c.kind === "skill" || c.kind === "plugin");
            e.sections = [{ rows: list.map((c) => ({ label: `/${c.name}`, detail: c.desc, run: (_e, cx) => this.choose({ type: "cmd", c }, cx) })) }];
          }
          e.note = "Click one to start a message with it.";
        } else if (what === "plugins") {
          if (kind === "codex") {
            const m = (await codexCalls(folder, [["plugin/list", {}]], on))[0]?.marketplaces ?? [];
            e.sections = m.map((x) => ({ title: x.name, rows: (x.plugins ?? []).filter((q) => q.installed).map((q) => ({ label: q.interface?.displayName ?? q.name,
              detail: q.interface?.shortDescription ?? "", status: q.enabled ? "on" : "off" })) })).filter((x) => x.rows.length);
            e.buttons.push(["Browse plugins", say("/plugins")]);
          } else if (kind === "agy") {
            e.sections = [{ rows: [] }];
            e.buttons.push(["Browse plugins", say("/plugins")]);
          } else {
            const [st] = await control(folder, null, [{ subtype: "get_settings" }], { on });
            const raw = await exec("sh", ["-c", 'cat "$HOME/.claude/plugins/installed_plugins.json" 2>/dev/null'], { on });
            let installed = {};
            try { installed = JSON.parse(raw.stdout).plugins ?? {}; } catch {}
            const enabled = st?.effective?.enabledPlugins ?? {};
            e.sections = [{ rows: Object.entries(installed).map(([id, v]) => ({ label: id.split("@")[0], detail: `${id.split("@")[1] ?? ""}${v?.[0]?.version ? ` · ${v[0].version}` : ""}`,
              status: enabled[id] === false ? "off" : "on" })) }];
            e.buttons.push(["Browse plugins", say("/plugin")]);
          }
          if (!e.sections.some((x) => x.rows.length)) e.note = "No plugins installed.";
        } else if (what === "config") {
          const show = (v) => (typeof v === "object" ? JSON.stringify(v) : String(v));
          if (kind === "codex") {
            const c = (await codexCalls(folder, [["config/read", {}]], on))[0]?.config ?? {};
            e.sections = [{ rows: Object.entries(c).filter(([, v]) => v != null && !(typeof v === "object" && !Object.keys(v).length)).map(([k, v]) => ({ label: k, detail: show(v) })) }];
            e.buttons.push(["Edit config.toml", edit(`${H}/.codex/config.toml`, "Codex settings")], ["Open in terminal", say("/settings")]);
          } else if (kind === "agy") {
            const raw = await exec("sh", ["-c", 'cat "$HOME/.gemini/antigravity-cli/settings.json" 2>/dev/null'], { on });
            let c = {};
            try { c = JSON.parse(raw.stdout); } catch {}
            e.sections = [{ rows: Object.entries(c).filter(([, v]) => v != null).map(([k, v]) => ({ label: k, detail: show(v) })) }];
            e.buttons.push(["Edit settings.json", edit(`${H}/.gemini/antigravity-cli/settings.json`, "Antigravity settings")], ["Open in terminal", say("/config")]);
          } else {
            const [st] = await control(folder, null, [{ subtype: "get_settings" }], { on });
            e.sections = [{ rows: Object.entries(st?.effective ?? {}).map(([k, v]) => ({ label: k, detail: show(v) })) },
              ...(st?.sources ?? []).length ? [{ title: "From", rows: st.sources.map((x) => ({ label: x.source.replace(/Settings$/, ""), detail: Object.keys(x.settings ?? {}).join(", ") })) }] : []];
            e.buttons.push(["Edit your settings", edit(`${H}/.claude/settings.json`, "Claude Code settings")],
              ["Edit project settings", edit(`${folder}/.claude/settings.json`, "Project settings")], ["Open in terminal", say("/config")]);
          }
        }
      } catch (err) {
        e.error = String(err?.message ?? err);
      }
      e.loading = false;
      cx.notify();
    });
    cx.notify();
  }

  // A card the chat makes itself, shown in the conversation as the command and
  // its answer (not sent to the agent, and gone when the chat reloads).
  hostCard(card, cx) {
    if (!this.t) return;
    this.t.push({ kind: "user", command: true, ephemeral: true, text: `/${card}`, images: [] });
    const e = this.t.push({ kind: "card", card, ephemeral: true, loading: true });
    this.off = 0;
    const term = this.terminal();
    const folder = term?.foreground?.cwd ?? term?.cwd ?? null;
    const usageTarget = this.term;
    cx.spawn(async (cx) => {
      const { kind } = this.current();
      if (kind === "codex") {
        const [limits, account] = await codexCalls(folder, [["account/rateLimits/read", null], ["account/read", {}]], machineOf(usageTarget)).catch(() => [null, null]);
        if (this.term === usageTarget && limits?.rateLimits) {
          this.saveUsageSnapshot(usageSnapshot(limits.rateLimits, Date.now(), "api"), `${kind}|${machineOf(usageTarget) ?? ""}`);
        }
        const { cat, model, effort } = this.current();
        const ctx = this.t?.context;
        if (card === "status") Object.assign(e, { rows: [
          ["Model", [modelName(cat?.models, model), effort].filter(Boolean).join(" · ")],
          ["Folder", folder],
          ["Session", threadOf(this.file)],
          ["Context", ctx?.window ? `${Math.round(100 * ctx.used / ctx.window)}% full · ${ctx.used.toLocaleString()} of ${ctx.window.toLocaleString()} tokens` : null],
          ["Account", [account?.account?.email, limits?.rateLimits?.planType].filter(Boolean).join(" · ")],
        ].filter(([, v]) => v) });
        else {
          const codex = limits?.rateLimits ?? this.t?.limits ?? null;
          Object.assign(e, { codex });

        }
        e.loading = false;
        return cx.notify();
      }
      if (kind === "agy") {
        const screen = (await hc(["read", this.term, "--lines", "4"]).catch(() => ({ stdout: "" }))).stdout;
        const { cat, model, effort } = this.current();
        const ctx = this.t?.context;
        if (card === "status") {
          Object.assign(e, {
            rows: [
              ["Model", [modelName(cat?.models, model), effort].filter(Boolean).join(" · ")],
              ["Mode", agyModeOf(screen)],
              ["Folder", folder],
              ["Session", sessionOf(this.file)],
              ["Context", ctx?.window ? `${Math.round(100 * ctx.used / ctx.window)}% full · ${ctx.used.toLocaleString()} of ${ctx.window.toLocaleString()} tokens` : null],
            ].filter(([, v]) => v),
          });
        } else {
          Object.assign(e, { usage: {} });
        }
        e.loading = false;
        return cx.notify();
      }
      if (card === "status") {
        const screen = (await hc(["read", this.term, "--lines", "4"])).stdout;
        const { cat, model, effort } = this.current();
        Object.assign(e, {
          rows: [
            ["Model", [modelName(cat?.models, model), effort].filter(Boolean).join(" · ")],
            ["Mode", /⏵⏵\s*([^(·\n]+?)\s*(?:on)?\s*(?:\(|·|$)/m.exec(screen)?.[1]?.trim() ?? (/plan mode/i.test(screen) ? "plan mode" : "default")],
            ["Folder", folder],
            ["Session", sessionOf(this.file)],
            ["Account", [this.account?.email, this.account?.organization, this.account?.subscriptionType].filter(Boolean).join(" · ")],
            ["Claude Code", this.version],
          ].filter(([, v]) => v),
        });
      } else {
        const [u] = await control(folder, sessionOf(this.file), [{ subtype: "get_usage" }], { on: machineOf(usageTarget) });
        if (!u || u.error) e.error = u?.error ?? "No answer";
        else {
          Object.assign(e, { usage: u });
          if (this.term === usageTarget) {
            this.saveUsageSnapshot(usageSnapshot(u.rate_limits, Date.now(), "api"), `${kind}|${machineOf(usageTarget) ?? ""}`);
          }
        }
      }
      e.loading = false;
      cx.notify();
    });
    cx.notify();
  }

  // The command at the start of the message: a chip, or typed out.
  typedCommand() {
    const name = /^\/(\S+)/.exec(this.input.value().trim())?.[1];
    return name ? (this.cmds ?? []).find((c) => c.name === name || c.aliases.includes(name)) ?? null : null;
  }

  openSide(question, cx) {
    this.side.open = true;
    if (question) this.askSideQ(question, cx);
    this.sideInput.focus();
    cx.notify();
  }

  // target: where the question and answer go (the side chat, or a reply thread's list);
  // prompt: what is sent (a reply thread quotes its reply), while q shows what was typed.
  askSideQ(question, cx, target = this.side.items, prompt = question) {
    if (!question) return;
    const item = { q: question, a: null, error: null, pending: true, at: Date.now() };
    const history = target.filter((x) => x.a).map((x) => ({ question: x.prompt ?? x.q, response: x.a }));
    item.prompt = prompt;
    target.push(item);
    this.side.off = 0;
    const term = this.terminal();
    const kind = this.current().kind;
    const session = kind === "claude" ? sessionOf(this.file) : kind === "codex" ? this.file : null;
    cx.spawn(async (cx) => {
      if (!session) item.error = kind ? "Send a message in the main chat first: the side chat answers from its conversation." : "Side questions work with Claude Code and Codex agents.";
      else {
        const ask = kind === "codex" ? askCodexSide : askSide;
        const r = await ask(term?.foreground?.cwd ?? term?.cwd ?? null, session, prompt, history, machineOf(this.term)).catch((e) => ({ error: String(e?.message ?? e) }));
        item.a = r.text ?? null;
        item.error = r.error ?? null;
      }
      item.pending = false;
      cx.notify();
    });
    cx.notify();
  }

  // ---- Slack threads (threads.js) ----

  openWorkThread(turn, cx) {
    this.thread = this.thread?.kind === "work" && this.thread.turn === turn ? null : { kind: "work", turn };
    if (this.thread) this.hidePanelForThread();
    cx.notify();
  }

  openReplyThread(e, cx) {
    if (!this.replyThreads.has(e.key)) this.replyThreads.set(e.key, []);
    this.thread = { kind: "reply", key: e.key, text: e.text, at: e.sentAt };
    this.hidePanelForThread();
    this.sideInput.focus();
    cx.notify();
  }

  askThread(question, cx) {
    const th = this.thread;
    if (!question || th?.kind !== "reply") return;
    this.askSideQ(question, cx, this.replyThreads.get(th.key), replyQuestion(th.text, question));
  }

  // Slack '저장됨': the bookmark in the hover toolbar keeps a copy of the message in shared slack.saved
  // (newest first, at most 200); the Slack layout's sidebar lists them and shows one in its right panel.
  savedId(e) {
    return `${this.file ?? this.term}#${e.key}`;
  }

  toggleSaved(e, text) {
    const id = this.savedId(e);
    const list = shared(SAVED_KEY) ?? [];
    if (list.some((s) => s.id === id)) return setShared(SAVED_KEY, list.filter((s) => s.id !== id));
    const agent = agents().find((a) => a.address === this.term) ?? null;
    const p = this.terminal()?.program ?? agent?.program ?? null;
    const mine = e.kind === "user";
    setShared(SAVED_KEY, [{
      id, kind: mine ? "user" : "assistant", text: String(text ?? "").slice(0, 20000),
      author: mine ? this.discordUser() : p?.name ?? "에이전트",
      program: p ? { name: p.name, icon: p.icon ?? null, tint: Boolean(p.tint), tile: p.tile ?? null, color: p.color ?? null } : null,
      space: agent?.space ?? null, spaceName: agent?.space_name ?? null, tab: agent?.tab ?? null, tabName: agent?.tab_name ?? null,
      at: e.sentAt ?? null, savedAt: Date.now(),
    }, ...list].slice(0, 200));
  }

  // 저장됨 → 채널로 이동 (shared slack.chatJump): the copy showing that log scrolls to the saved message.
  // It is found by its time and the start of its text (keys shift when earlier log is read); if it isn't
  // loaded yet, earlier log is read until it is. The window is widened to include it, its rows are
  // measured (body() records their heights while jumpTo is set), then `off` puts its top near the top
  // of the chat and the message is highlighted (flashColor). A request lapses after 15 s.
  checkJump(cx) {
    if (this.jumpTo) return this.settleJump(cx);
    if (this.jumpFlash && Date.now() - this.jumpFlash.at > FLASH_MS + FADE_MS && !this.savedPaneOpen()) {
      this.jumpFlash = null;
      cx.notify();
    }
    const j = shared(JUMP_KEY);
    if (!j || j.req === this.jumpSeen || !this.slackLook || !this.file || j.file !== this.file) return;
    if (Date.now() - j.req > 15000) { this.jumpSeen = j.req; return; }
    if (!this.chatVisible() || this.searching) return;
    this.shown();
    const list = this.displayEntries ?? [];
    const textOf = (e) => String((e.kind === "user" ? unwrapPasted(e.text) : e.text) ?? "");
    const same = (e) => (e.kind === "assistant" || e.kind === "user") && textOf(e).startsWith(j.head ?? "");
    let idx = list.findIndex((e) => same(e) && e.sentAt === j.at);
    if (idx < 0) idx = list.findLastIndex(same);
    if (idx < 0) {
      if (this.truncated && !this.historyLoading) this.loadEarlier(cx);
      return;
    }
    this.jumpSeen = j.req;
    // The page holding it (counted from the end), with one page on each side: drawing everything from
    // it down to the newest message would be too much at once (the render is interrupted).
    const after = mainCount(list, list.length) - mainCount(list, idx); // main-column items from it to the end
    const page = Math.max(0, Math.floor((after - 1) / PAGE));
    this.pg = { lo: Math.max(0, page - 1), hi: page + 1, base: null, step: null };
    this.jumpTo = { key: list[idx].key, heights: new Map(), since: Date.now() };
    this.off = Math.max(this.off, 25); // off the bottom: the column is placed from its measured top
    cx.notify();
  }

  settleJump(cx) {
    const J = this.jumpTo;
    const order = this.jumpOrder ?? [];
    const at = order.indexOf(J.key);
    const late = Date.now() - J.since > 1500;
    if (Date.now() - J.since > 5000) { this.jumpTo = null; return; }
    if (at < 0 || this.contentH <= 0 || this.viewH <= 0 || this.pg.step) return;
    let d = 24; // the content's bottom padding
    for (let i = at; i < order.length; i++) {
      const m = J.heights.get(order[i]);
      if (!m && !late) return; // wait for every row below it to be measured
      d += (m?.h ?? 60) + (i > at ? m?.gap ?? 10 : 0);
    }
    this.off = Math.max(0, Math.min(d + 16 - this.viewH, this.contentH - this.viewH));
    this.jumpTo = null;
    this.jumpFlash = { key: J.key, at: Date.now() };
    // After FLASH_MS the highlight darkens over FADE_MS (a few redraws, then it stays).
    const fade = (cx) => {
      const f = this.jumpFlash;
      if (f?.key !== J.key) return;
      cx.notify();
      if (Date.now() - f.at < FLASH_MS + FADE_MS) cx.timer.after(100, fade);
    };
    cx.timer.after(FLASH_MS, fade);
    cx.notify();
  }

  // The darker highlight stays while the Slack layout's 저장됨 pane is open, and goes with it.
  savedPaneOpen() {
    const tree = layout();
    const panel = findLayoutNode(tree, "panel");
    return Boolean(panel) && !panel.hidden && findLayoutNode(tree, "panel-body")?.active === "panel-saved";
  }

  flashColor(t) {
    const f = this.jumpFlash;
    if (!f) return null;
    // First the softened selection color darkened toward the background, then the sidebar's hover color.
    const bright = mixRgb(softSelected(t), t.background, 0.6);
    const dim = sidebarHover(t);
    const k = Math.min(1, Math.max(0, (Date.now() - f.at - FLASH_MS) / FADE_MS));
    return mixRgb(bright, dim, k);
  }

  // Slack: hovering a message darkens its row and floats a small icon toolbar at its top right.
  slackHoverRow(e, row, t) {
    const key = `msg-${e.key}`;
    const on = this.rowHover === key;
    const text = e.kind === "user" ? unwrapPasted(e.text) : e.text;
    const copied = this.copied === key;
    const btn = (id, icon, tip, action) => div().id(`${id}-${e.key}`).size(32).flex().items_center().justify_center().rounded(6)
      .cursor_pointer().text_color(t.muted).tooltip(tip).hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_ev, cx) => cx.stop_propagation())
      .on_click((_ev, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`mods/slack-chat/icons/${icon}.svg`).size(17));
    const saved = (shared(SAVED_KEY) ?? []).some((s) => s.id === this.savedId(e));
    const buttons = [
      btn("copy", copied ? "check" : "copy", copied ? "복사했어요" : "복사", (cx) => this.copyOut(text, key, cx)),
      btn("save", saved ? "bookmark-fill" : "bookmark", saved ? "저장 취소" : "나중을 위해 저장", (cx) => { this.toggleSaved(e, text); cx.notify(); }),
      e.kind === "assistant"
        ? btn("thread", "thread", "스레드에 댓글 달기", (cx) => this.openReplyThread(e, cx))
        : btn("edit", "edit", "수정해서 다시 보내기", (cx) => { this.input.set_value(""); this.input.replace(unwrapPasted(e.text)); this.input.focus(); cx.notify(); }),
    ];
    return div().id(`hover-${e.key}`).relative().ml(-16).mr(-16).px(16).py(2)
      .on_hover((hovering, cx) => {
        if (hovering && this.rowHover !== key) { this.rowHover = key; this.rowBox = null; cx.notify(); }
        else if (!hovering && this.rowHover === key) { this.rowHover = null; this.rowBox = null; cx.notify(); }
      })
      // Where the row is on screen, for keeping the toolbar in view (below).
      .on_mouse_move((ev, cx) => {
        if (this.rowHover !== key || !ev.bounds) return;
        const before = this.toolbarTop(key);
        this.rowBox = { key, y: ev.bounds.y, height: ev.bounds.height, off: this.off };
        if (this.toolbarTop(key) !== before) cx.notify();
      })
      // 채널로 이동으로 온 메시지는 잠시 강조색: 마우스를 올려도 그 색을 지킨다.
      .when(on || this.jumpFlash?.key === e.key, (el) => el.bg(this.jumpFlash?.key === e.key ? this.flashColor(t) : t.surface))
      .child(row)
      .when(on, (el) => el.child(h_flex().absolute().top(this.toolbarTop(key)).right(20).p(2).gap(2).rounded(8)
        .border_1().border_color(t.border).bg(t.background).shadow_md().children(buttons)));
  }

  // The hover toolbar sits just above a message's top right. A message taller than the chat, scrolled
  // so its top is out of view, would take it out of view too: then it stays at the top of the chat,
  // inside the message, until the message's bottom comes up to it.
  toolbarTop(key) {
    const box = this.rowBox, view = this.chatBounds;
    if (box?.key !== key || !view) return -16;
    const zoom = settings().zoom || 1;
    // The row moved by however much the chat scrolled since the pointer last moved.
    const rowTop = box.y / zoom + (this.off - box.off);
    const want = view.y / zoom + 8 - rowTop;
    return Math.round(Math.max(-16, Math.min(want, box.height / zoom - 44)));
  }

  shimmer(text, t, key = "glow-text") {
    return shimmerText(t, text, this.shimmerGen, key, this.shimmerRunning);
  }

  // Slack's thread link: participants' avatars, "N개의 …" in blue; on hover a box and when the last one came.
  slackThreadLink(t, { id, faces, label, last, lastWord, live, open, onClick }) {
    const hovered = this.hovered === id;
    const when = Number.isFinite(last) ? `${dayLabel(last)} 마지막 ${lastWord}: ${clock(last)}` : "";
    // While running, the line takes the message's whole width so what the agent is doing isn't cut at 640px.
    return h_flex().id(id).w_full().when(!live, (el) => el.max_w(640)).ml(-6).px(6).py(3).gap(8).items_center().rounded(6).cursor_pointer()
      .border_1().border_color(open || hovered ? t.border : "#00000000").when(open || hovered, (el) => el.bg(t.surface))
      .on_hover(this.hover(id))
      .on_click((_e, cx) => onClick(cx))
      .child(h_flex().flex_none().gap(4).children(faces))
      .child(div().flex_none().text_size(13).font_bold().text_color(t.accent).child(label))
      // No truncate here: its ellipsis carried into the glow's clipped bright copy and drew "…" where
      // the glow was. The text is clipped at the edge instead (shimmerBox).
      .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_size(12).text_color(t.dim)
        // While running: what the agent is doing now, or "진행 중…" when it doesn't say, with a light sweeping over it.
        .when(Boolean(live), (el) => el.child(this.shimmer(typeof live === "string" ? live : "진행 중…", t, `glow-${id}`)))
        .when(!live, (el) => el.child(hovered ? when : "")))
      .when(hovered, (el) => el.child(svg("mods/slack-chat/icons/chevron.svg").size(12).flex_none().text_color(t.dim)));
  }

  // Under a turn's replies: the turn's tool runs and thinking (a work thread). While the turn runs,
  // what the agent is doing now (the typing line's detail in Discord) shows after "진행 중…".
  threadLink(link, t, live) {
    // The terminal's own line is the last resort, and not when the screen cut it with "…".
    const screen = [this.running?.title, this.terminal()?.report?.msg].find((x) => x && !x.includes("…"));
    const doing = live ? (this.currentWork(link.items) || screen || true) : false;
    return this.slackThreadLink(t, {
      id: link.key, label: `${link.items.length}개의 댓글`, last: lastAt(link.items), lastWord: "댓글", live: doing,
      faces: [programFace(t, this.terminal()?.program, 24, 6)],
      open: this.thread?.kind === "work" && this.thread.turn === link.turn,
      onClick: (cx) => this.openWorkThread(link.turn, cx),
    });
  }

  // What the agent is doing now, from the log (the terminal's own line is cut to its width with "…"):
  // the running tool's description, else the latest tool's; "생각하는 중…" while it thinks.
  currentWork(items) {
    const last = items[items.length - 1];
    if (!last) return null;
    if (last.kind === "thinking") return "생각하는 중…";
    // The newest tool run, looking back past edited-files and output entries (they say nothing).
    const group = [...items].reverse().find((e) => e.kind === "tools" && e.items?.length);
    const tools = group?.items ?? [];
    const item = tools.find((i) => i.result === null) ?? tools[tools.length - 1];
    if (!item) return null;
    const described = typeof item.input?.description === "string" ? item.input.description.trim() : "";
    return described || summaryLine(item.summary) || item.name;
  }

  // Under a reply that has side questions (a reply thread).
  replyLink(e, t) {
    const items = this.replyThreads.get(e.key) ?? [];
    if (!items.length) return null;
    return this.slackThreadLink(t, {
      id: `rl-${e.key}`, label: `${items.length}개의 댓글`, last: Math.max(...items.map((x) => x.at)), lastWord: "댓글",
      live: items.some((x) => x.pending),
      faces: [userFace(t, this.discordUser(), 24, 6, this.discordUserImage()), programFace(t, this.terminal()?.program, 24, 6)],
      open: this.thread?.kind === "reply" && this.thread.key === e.key,
      onClick: (cx) => this.openReplyThread(e, cx),
    });
  }

  // The thread pane on the right (Slack): the work of one turn, or one reply and its side questions.
  threadPane(t) {
    const th = this.thread;
    const w = this.threadWidth();
    const close = (_e, cx) => { this.thread = null; this.input.focus(); cx.notify(); };
    const head = h_flex().h(49).flex_none().px(16).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(18).font_bold().text_color(strong(t)).child("스레드"))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.dim).child(`#${this.slackChannel()}`))
      .child(div().id("thread-close").size(28).flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_size(18).text_color(t.muted).hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click(close).child("×"));
    const divider = (label) => h_flex().gap(10).items_center().py(4)
      .child(div().flex_none().text_size(13).text_color(t.dim).child(label)).child(div().flex_1().h(1).bg(t.border));
    const program = this.terminal()?.program;
    let body;
    if (th.kind === "work") {
      const items = this.workThreads.get(th.turn) ?? [];
      const prompt = (this.t?.entries ?? []).find((e) => e.key === th.turn);
      const working = this.terminal()?.status === "working";
      body = v_flex().gap(10)
        .when(Boolean(prompt?.text), (el) => el.child(messageRow(t, { author: "user", head: true, at: prompt.sentAt,
          userName: this.discordUser(), userImage: this.discordUserImage(),
          body: div().text_size(14).line_height("21px").child(this.markdown(`th-q-${th.turn}`, keepBreaks(unwrapPasted(prompt.text)).slice(0, 1200), true)) })))
        .child(divider(`${items.length}개의 댓글`))
        .when(items.length === 0, (el) => el.child(div().text_size(13).text_color(t.dim).child("아직 댓글이 없어요.")))
        .children(items.map((e, i) => this.entry(e, t, working && i === items.length - 1, items[i + 1]?.kind)));
    } else {
      const items = this.replyThreads.get(th.key) ?? [];
      const answer = (x, i) => v_flex().gap(10)
        .child(messageRow(t, { author: "user", head: true, at: x.at, userName: this.discordUser(), userImage: this.discordUserImage(),
          body: div().text_size(14).line_height("21px").child(x.q) }))
        .child(messageRow(t, { author: "agent", head: true, program, body: x.pending
          ? h_flex().gap(8).items_center().text_size(13).text_color(t.muted).child(div().text_color(t.working).frames(SPINNER, 90)).child("생각하는 중…")
          : x.error ? div().text_size(13).text_color(t.blocked).child(x.error)
          : div().text_size(14).line_height("22px").child(this.markdown(`th-a-${th.key}-${i}`, x.a)) }));
      body = v_flex().gap(10)
        .child(messageRow(t, { author: "agent", head: true, at: th.at, program,
          body: div().text_size(14).line_height("22px").child(this.markdown(`th-r-${th.key}`, String(th.text ?? "").slice(0, 3000))) }))
        .child(divider(items.length ? `답글 ${items.length}개` : "이 답변에 대해 물어보세요. 에이전트는 하던 일을 계속해요."))
        .children(items.map(answer));
    }
    return v_flex().id("thread").relative().flex_none().w(w).h_full().border_l(1).border_color(t.border).bg(t.background)
      // Left edge: drag to resize (the move and release are followed on the chat's root).
      .child(div().id("thread-resize").absolute().left(-3).top(0).bottom(0).w(6).cursor_col_resize()
        .hover((s) => s.bg(t.accent).opacity(0.5))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.threadDrag = { x: e.position.x, w }; }))
      .child(head)
      .child(v_flex().id("thread-scroll").flex_1().min_h(0).px(16).py(14).overflow_y_scroll().child(body))
      .when(th.kind === "reply", (el) => el.child(div().p(12).child(v_flex().rounded(8).border_1().border_color(t.input).bg(t.background)
        .child(Textarea.new(this.sideInput).w_full().px(12).py(9).border_0().bg(t.background).text_size(14).text_color(t.foreground)))));
  }

  // The Slack layout shows one thing on the right at a time: the thread pane or the file panel
  // (preview, files, terminal). Opening a thread hides the panel; the panel appearing closes the thread.
  hidePanelForThread() {
    const panel = findLayoutNode(layout(), "panel");
    if (panel && !panel.hidden) run("layout.hide", { id: "panel" });
  }

  closeThreadForPanel() {
    const panel = findLayoutNode(layout(), "panel");
    const shown = Boolean(panel) && !panel.hidden;
    if (shown && this.panelShown === false && this.thread) this.thread = null;
    this.panelShown = shown;
  }

  threadWidth() {
    const fallback = Math.round(Math.min(460, Math.max(320, (this.width + 400) * 0.38)));
    return Math.round(Math.max(THREAD_MIN_W, Math.min(THREAD_MAX_W, this.threadW ?? fallback)));
  }

  // While the thread pane's edge is held: follow the pointer, then keep the width.
  dragThread(e, cx) {
    const drag = this.threadDrag;
    if (!drag) return;
    const w = Math.round(Math.max(THREAD_MIN_W, Math.min(THREAD_MAX_W, drag.w + (drag.x - e.position.x))));
    if (w !== this.threadW) { this.threadW = w; cx.notify(); }
  }

  endThreadDrag() {
    if (!this.threadDrag) return;
    this.threadDrag = null;
    try { localStorage.setItem("threadW", String(this.threadW)); } catch {}
  }

  // The side chat pane, beside the conversation.
  sidePane(t) {
    const S = this.side;
    const w = Math.round(Math.min(420, Math.max(300, (this.width + 360) * 0.36)));
    const bubble = (x, i) => v_flex().gap(8)
      .child(h_flex().w_full().justify_end().child(div().max_w(w - 70).px(12).py(8).rounded(14).bg(t.raised).text_size(12.5).child(x.q)))
      .child(x.pending
        ? h_flex().gap(8).items_center().text_size(12).text_color(t.muted).child(div().text_color(t.working).frames(SPINNER, 90)).child("Thinking…")
        : x.error ? div().text_size(12).text_color(t.blocked).child(x.error)
        : div().text_size(12.5).child(this.markdown(`side-${i}`, x.a)));
    const content = v_flex().id("side-content").absolute().left(0).right(0).bottom(-S.off).px(14).py(14).gap(18)
      .on_size_change((size, cx) => { S.contentH = size.height; S.off = Math.max(0, Math.min(S.off, S.contentH - S.viewH)); cx.notify(); })
      .when(S.items.length === 0, (el) => el.child(v_flex().gap(6).py(20).items_center().text_size(12).text_color(t.dim)
        .child("Ask a quick question about this conversation.")
        .child("The agent keeps working; nothing here is added to its chat.")))
      .children(S.items.map(bubble));
    return v_flex().id("side").flex_none().w(w).h_full().border_l(1).border_color(t.border).bg(t.background)
      .child(h_flex().h(34).px(12).gap(8).items_center().border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
        .child(div().font_semibold().child("Side chat"))
        .child(div().flex_1().text_color(t.dim).child(shortcut(";")))
        .when(S.items.length > 0, (el) => el.child(div().id("side-clear").px(6).py(2).rounded(5).cursor_pointer().text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { S.items = []; S.off = 0; cx.notify(); }).child("Clear")))
        .child(div().id("side-close").px(6).py(2).rounded(5).cursor_pointer().text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { S.open = false; this.input.focus(); cx.notify(); }).child("×")))
      .child(div().id("side-scroll").relative().flex_1().min_h(0).overflow_hidden()
        .on_size_change((size, cx) => { S.viewH = size.height; cx.notify(); })
        .on_scroll_wheel((e, cx) => { S.off = Math.max(0, Math.min(S.off + e.delta.y, S.contentH - S.viewH)); cx.notify(); })
        .child(content))
      .child(div().p(10).child(v_flex().rounded(14).border_1().border_color(t.border).bg(t.background)
        .child(Textarea.new(this.sideInput).w_full().px(12).py(9).border_0().bg(t.background).text_size(12.5).text_color(t.foreground))));
  }

  // The terminal's own picker or panel, shown in the chat while it's open: its
  // choices to click, or its screen, with the keys it takes. `maybe`: a command
  // that may only print; the panel shows only if a picker turns up.
  openPanel(command, cx, maybe = false) {
    const panel = { command, screen: "", q: null, seen: false, gone: 0, maybe, at: Date.now() };
    this.panel = panel;
    cx.spawn(async (cx) => {
      while (this.panel === panel) {
        await sleep(cx, 400);
        if (this.panel !== panel) break;
        const r = await hc(["read", this.term, "--lines", "40"]).catch(() => null);
        const screen = r?.stdout ?? "";
        const tail = screen.split("\n").slice(-30).join("\n");
        const open = DIALOG.test(tail);
        if (open) { panel.seen = true; panel.gone = 0; if (panel.closing && Date.now() - panel.closing > 1500) panel.closing = null; }
        else panel.gone++;
        // Closed once its hints go away, or never opened (the command just ran).
        if ((panel.seen && panel.gone >= (panel.closing ? 1 : 2)) || (!panel.seen && Date.now() - panel.at > (maybe ? 2500 : 6000))) { this.panel = null; cx.notify(); break; }
        panel.screen = screen;
        panel.q = open ? parsePrompt(tail) : null;
        cx.notify();
      }
    });
  }

  panelKeys(...keys) {
    if (this.panel) {
      this.panel.gone = 0; this.panel.at = Date.now();
      this.panel.closing = keys.includes("esc") ? Date.now() : null;
    }
    hc(["keys", this.term, ...keys]);
  }

  submitCustomPrompt(text, cx) {
    const P = this.panel;
    const q = P?.q ?? (this.screen ? parsePrompt(this.screen) : null);
    const customIdx = q?.options?.findIndex((o) => /^(?:type something|other)\b/i.test(o)) ?? -1;
    cx.spawn(async (cx) => {
      // A multi-select takes the text on its custom row as it is (Enter there would leave it
      // empty); a single choice opens the row with Enter first.
      if (customIdx >= 0) {
        const keys = choose(q.selected, customIdx);
        if (q.multi) keys.pop();
        if (keys.length) this.panelKeys(...keys);
        await sleep(cx, 80);
      }
      // --force: the agent is blocked on this very question, and hc send refuses a blocked terminal
      // without it, so the reply was never typed and the question stayed put.
      await hc(["send", "--force", this.term, text]);
      // In a multi-select that ticks the row and moves to "Next"; Enter there goes on to the next question.
      if (customIdx >= 0 && q.multi) { await sleep(cx, 150); this.panelKeys("enter"); }
      if (!P) { this.screen = this.idleAsk = null; this.syncAsking?.(); this.rereadScreen(cx, 350); }
      cx.notify();
    });
  }

  // The panel over the message box.
  panelView(t) {
    const P = this.panel;
    // Gone at once on Esc; back if the picker only stepped back a level.
    if (!P || (!P.seen && P.maybe) || (P.closing && Date.now() - P.closing < 1500)) return null;
    const mono = settings().font_family;
    const key = (k, label) => div().id(`pk-${k}`).px(9).py(4).rounded(6).cursor_pointer().bg(t.raised).text_size(12)
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { this.panelKeys(k); cx.notify(); }).child(label);
    // The dialog's own lines: from the last rule above the bottom of the screen.
    const lines = P.screen.split("\n");
    let end = lines.length;
    while (end > 0 && !lines[end - 1].trim()) end--;
    let top = Math.max(0, end - 26);
    for (let i = end - 2; i > end - 30 && i > 0; i--) if (/^\s*[─━▔▁═]{8,}\s*$/.test(lines[i])) { top = i + 1; break; }
    const shown = lines.slice(top, end).filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim()));
    const q = P.q;
    const hasCustom = Boolean(q?.options?.some((o) => /^(?:type something|other)\b/i.test(o)));
    return h_flex().w_full().justify_center().child(v_flex().id("term-panel").w_full().max_w(900).p(12).gap(10).rounded(14)
      .border_1().border_color(t.accent).bg(t.popover).shadow_md()
      .child(h_flex().gap(8).items_center()
        .child(svg("mods/slack-chat/icons/terminal.svg").size(14).text_color(t.dim))
        .child(div().flex_1().text_size(12.5).font_semibold().child(P.seen ? `${P.command} · in the terminal` : `${P.command} · opening…`))
        .child(this.button("panel-term", "Show terminal", (_e, cx) => this.showTerminal(cx), t))
        .child(this.button("panel-close", "Close", (_e, cx) => { this.panelKeys("esc"); this.panel = null; cx.notify(); }, t)))
      .when(Boolean(q), (el) => el
        .when(Boolean(q.question), (d) => d.child(this.promptQuestion("panel-q", q.question, t)))
        .child(v_flex().w_full().min_w(0).gap(5).children(q.options.map((o, n) =>
          h_flex().id(`po-${n}`).w_full().min_w(0).px(12).py(7).gap(10).rounded(8).cursor_pointer().border_1()
            .border_color(n === q.selected ? t.accent : t.border).bg(n === q.selected ? t.selected : t.surface)
            .hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              if (q.multi && q.boxes?.[n]) {
                this.panelKeys(...toggleChoice(q.selected, n));
                q.selected = n;
                q.checked[n] = !q.checked[n];
              } else {
                this.panelKeys(...choose(q.selected, n));
              }
              cx.notify();
            })
            .when(Boolean(q.multi && q.boxes?.[n]), (row) => row.child(div().flex_none().text_size(13)
              .text_color(q.checked?.[n] ? t.accent : t.dim).child(q.checked?.[n] ? "☑" : "☐")))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(o)))))
        .when(hasCustom && Boolean(this.promptInput), (row) => row.child(h_flex().gap(6).items_center()
          .child(div().flex_1().child(Input.new(this.promptInput).text_size(12.5)))
          .child(this.button("po-custom-send", "Send", (_e, cx) => {
            const v = this.promptInput.value().trim();
            if (!v) return;
            this.promptInput.set_value("");
            this.submitCustomPrompt(v, cx);
          }, t)))))
      .when(!q && shown.length > 0, (el) => el.child(div().id("panel-screen").max_h(360).overflow_y_scrollbar().text_size(11.5).text_color(t.foreground)
        .when(Boolean(mono), (d) => d.font_family(mono))
        .child(this.markdown("panel-screen", "~~~~text\n" + shown.join("\n") + "\n~~~~"))))
      .child(h_flex().gap(6).flex_wrap().items_center()
        .child(key("up", "↑")).child(key("down", "↓")).child(key("left", "←")).child(key("right", "→"))
        .child(key("tab", "Tab")).child(key("space", "Space")).child(key("enter", "Enter")).child(key("esc", "Esc"))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).child("With the message box empty, arrows, Tab, Enter and Esc go to it"))));
  }

  setTerm(address, cx) {
    const nextId = localId(address);
    const changed = nextId !== this.terminalId;
    if (changed && this.terminalId && this.input) {
      this.drafts ??= {};
      this.drafts[this.terminalId] = { text: this.input.value(), attach: [...(this.attach ?? [])] };
    }
    this.terminalId = nextId;
    if (changed) {
      const saved = (this.drafts ?? {})[nextId];
      if (this.input) {
        this.settingHistory = true;
        this.input.set_value(saved?.text ?? "");
        this.settingHistory = false;
      }
      this.attach = saved?.attach ? [...saved.attach] : [];
      this.historyIdx = null;
      this.historyDraft = "";
      this.resetPaging();
      this.loadOutbox();
    }
    this.sig = null;
    this.file = null;
    this.t = null;
    this.activeTail = null;
    this.codexHandoff?.reset();
    this.chosen = null;
    this.liveAgyStatus = null;
    this.tuiQueued = [];
    this.tuiQueueBusy = false;
    this.side = { open: false, items: [], off: 0, viewH: 0, contentH: 0 }; this.thread = null; this.replyThreads = new Map();
    this.gen++;
    this.check(cx);
    cx.notify();
  }

  loadCatalog(kind, machine, cx) {
    const key = `${kind}@${machine ?? ""}`;
    if (this.catalogs[key]) return this.catalogs[key];
    this.catalogs[key] = { models: [], loading: true };
    cx.spawn(async (cx) => {
      try { this.catalogs[key] = await catalog(kind, machine); } catch { this.catalogs[key] = { models: [] }; }
      cx.notify();
    });
    return this.catalogs[key];
  }

  // Follows the terminal: which agent runs there, which log it writes, and
  // what it shows while waiting for the person.
  // Until the log is parsed, show Flockbook's quick rows (flockfeed.js); asked once per chat, as soon
  // as the chat knows its terminal (init tries at once, then every 100 ms, then the regular check).
  askPreview(cx) {
    // The parser makes its (empty) transcript as soon as it starts reading, so "nothing parsed yet" is
    // an empty transcript, not a missing one.
    if (this.dialog || this.t?.entries?.length || this.preview || this.previewAsked || !this.term) return false;
    this.previewAsked = true;
    cx.spawn(async (cx) => {
      const preview = await quickFeed(this.term).catch(() => null);
      if (preview && !this.t?.entries?.length) { this.preview = preview; cx.notify(); }
    });
    return true;
  }

  // A throw here used to end the tick before the session lookup below, so a chat could sit on its
  // quick preview for good. Record it and let the next tick try again.
  check(cx) {
    try { this.checkBody(cx); }
    catch (e) {
      const msg = String(e?.message ?? e);
      this.diag?.record("check_error", { msg, stack: String(e?.stack ?? "").split("\n").slice(0, 5).join(" | ") }, msg);
    }
  }

  // Why chatVisible() is false (diagnostics only).
  hiddenReason() {
    const mine = this.myPane();
    if (!mine) return "no-pane";
    if (this.presentation && !presentationVisible(layout(), this.owner)) return "page-not-shown";
    const active = spaces().find((space) => space.active)?.tabs?.find((tab) => tab.active);
    if (active?.id !== mine.tab) return "tab-not-active";
    return "zoomed-other";
  }

  checkBody(cx) {
    const term = this.terminal();
    const mine = this.myPane();
    this.askPreview(cx);
    if (mine && !this.presentation) {
      this.pane = mine.pane;
      const links = shared("chat.panes") ?? {};
      if (links[mine.pane] !== this.terminalId) {
        const live = new Set(panes().filter((p) => p.mod === "slack-chat").map((p) => p.pane));
        setShared("chat.panes", { ...Object.fromEntries(Object.entries(links).filter(([id]) => live.has(id))), [mine.pane]: this.terminalId });
      }
    }
    // The agent's own tab, while it's away from the chat: showing it (from the
    // Agents list) or the agent needing you brings it back; put it away again after.
    const own = !this.presentation && away(term) && spaces().flatMap((s) => s.tabs).find((x) => x.id === this.label("tab"));
    if (own && !own.settled && !own.active && term.status !== "blocked") run("tab.settle", { id: own.id });
    for (const item of this.outbox?.items ?? []) {
      for (const file of item.attachments) if (file.image) this.cache(file.image, cx, null);
    }
    this.pumpOutbox(cx);
    const visible = this.chatVisible();
    {
      const why = visible ? "" : this.hiddenReason();
      const st = { visible, why, file: sessionOf(this.file)?.slice(0, 8) ?? null, entries: this.t?.entries?.length ?? null,
        preview: Boolean(this.preview), locating: Boolean(this.locating), status: term?.status ?? null,
        pid: term?.foreground?.pid ?? null, tail: this.activeTail ? `${this.activeTail.gen === this.gen}/${this.activeTail.ready}` : null };
      this.diag?.record("state", st, JSON.stringify({ ...st, entries: st.entries == null ? null : st.entries > 0 }));
    }
    if (!visible) {
      this.attention?.update(term, { visible: false }, () => {});
      return;
    }
    this.attention ??= new ChatAttention();
    const identitySource = `${this.term}:${term?.foreground?.pid}`;
    if (this.sourceAddress !== identitySource) {
      const prevAddress = this.sourceAddress;
      this.diag?.record("rebind", { from: prevAddress ?? null, to: identitySource });
      this.sourceAddress = identitySource;
      this.sessionResolved = false;
      this.waitingForLog = false;
      this.binding = null;
      this.bindingEpoch = (this.bindingEpoch ?? 0) + 1;
      this.gen++;
      this.file = null;
      this.t = null;
      this.sig = null;
      this.activeTail = null;
      this.streamLoop = null;
      this.stream = null;
      this.running = null;
      this.liveAgyStatus = null;
      this.tuiQueued = [];
      this.tuiQueueBusy = false;
      this.codexHandoff?.reset();
      if (prevAddress !== undefined) { this.side = { open: false, items: [], off: 0, viewH: 0, contentH: 0 }; this.thread = null; this.replyThreads = new Map(); }
    }
    const kind = agentKind(term);
    if (kind === "codex" || kind === "claude") {
      if (this.pending?.length && ["working", "blocked"].includes(term?.status)) {
        for (const p of this.pending) if (!p.delivering) p.seenWorking = true;
      }
      if (this.tracer?.isEnabled()) {
        const st = this.t?.turnState ?? this.t?.codexTurn;
        const sig = `${term?.status ?? ""}|${st?.stage ?? ""}|${st?.epoch ?? 0}|${this.pending?.length ?? 0}|${Boolean(this.streamLoop)}|${Boolean(this.file)}`;
        this.tracer.record("check_state", {
          sig,
          status: term?.status ?? null,
          stage: st?.stage ?? null,
          epoch: st?.epoch ?? 0,
          pending: this.pending?.length ?? 0,
          following: Boolean(this.streamLoop),
          hasFile: Boolean(this.file),
        });
      }
    }
    const titleIdentity = kind === "codex" && codexTitleIdentity(term);
    this.identifyFeedback ??= new IdentifyFeedback();
    this.identifyFeedback.begin(identifyKey(term, titleIdentity));
    const seen = this.attention.update(term, { visible, active: appWindow().active,
      ready: Boolean(this.t?.entries.length) && (kind !== "codex" || this.sessionResolved)
        && (!titleIdentity || titleMatchesFile(titleIdentity, this.file)) }, async (address, turn) => {
      const result = await hc(["label", address, `herdr.seen=${turn}`]);
      if (result.code !== 0) throw new Error(result.stderr || "Could not mark the conversation read");
    });
    if (seen) cx.spawn(async cx => { await seen; cx.notify(); });
    this.loadCmds(term, kind, cx);
    this.loadUsageLimits(term, kind, cx);
    if (kind === "agy" && term?.state === "live") this.readMode(cx);
    if (kind && term?.status === "working") {
      if (kind === "codex" || kind === "claude") this.ensureFollow(kind, cx, 0);
      else if (!this.streamLoop) this.follow(kind, cx);
    }
    const sig = term && kind ? `${kind}:${term.address}:${term.foreground?.pid}` : null;
    this.ticks++;
    const titleChanged = titleIdentity && !titleMatchesFile(titleIdentity, this.file);
    if (sig && !this.locating && (sig !== this.sig || titleChanged || this.ticks % 3 === 0 || !this.file)) {
      this.locating = true;
      const epoch = this.bindingEpoch;
      cx.spawn(async (cx) => {
        const capturedTitle = kind === "codex" ? codexTitleIdentity(term)?.prefix ?? null : null;
        const stillCurrent = () => epoch === this.bindingEpoch
          && `${this.term}:${this.terminal()?.foreground?.pid}` === identitySource
          && (kind !== "codex" || (codexTitleIdentity(this.terminal())?.prefix ?? null) === capturedTitle);
        try {
          let file = null;
          let waitingForLog = false;
          if (kind !== "codex" || !capturedTitle) {
            try { file = await locate(term, kind); }
            catch (error) { if (kind !== "codex") throw error; }
            {
              const found = { file: sessionOf(file)?.slice(0, 8) ?? null, have: sessionOf(this.file)?.slice(0, 8) ?? null, current: stillCurrent() };
              this.diag?.record("locate", found, JSON.stringify(found));
            }
          }
          if (kind === "codex") {
            // PID alone can be reused after an exit/reboot. Match its start
            // time too before restoring a binding after mod/app reload.
            const started = await exec("ps", ["-p", String(term.foreground.pid), "-o", "lstart="], { on: machineOf(term.address) });
            if (started.code !== 0 || !started.stdout.trim()) throw new Error("Could not verify the Codex process");
            const process = `${term.foreground.pid}:${started.stdout.trim()}`;
            const key = bindingKey(this.owner, this.terminalId);
            const saved = key ? (shared("chat.bindings") ?? {})[key] : null;
            const titleIdentity = codexTitleIdentity(term);
            let previous = this.binding?.process === process ? this.binding : saved?.process === process ? saved : null;
            if (titleIdentity && previous && !titleMatchesFile(titleIdentity, previous.file)) previous = null;
            if (!stillCurrent()) return;
            if (titleIdentity && this.file && !titleMatchesFile(titleIdentity, this.file)) {
              this.gen++; this.file = null; this.t = null; this.sessionResolved = false;
              this.activeTail = null; this.streamLoop = null; this.stream = null; this.running = null;
              this.codexHandoff?.reset();
              cx.notify();
            }
            this.binding = previous;
            // Back in a tab whose session this same process already proved by its title: the title still
            // names that log, so skip searching again (the slack layout restarts the chat on every tab visit).
            const proven = titleIdentity && previous?.file && previous.evidence === "title";
            const screen = titleIdentity || proven ? { stdout: "" } : await hc(["read", term.address]);
            const result = proven ? { file: previous.file, evidence: "title", matchCount: 1 }
              : await resolveSession(term, screen.stdout, file, previous?.file);
            if (!stillCurrent()) return;
            // No log yet: the title names one that isn't written, or none was written since the process started.
            waitingForLog = (result.evidence === "title" && result.matchCount === 0 && !result.subagent) || result.evidence === "no-log-yet";
            const next = chooseBinding(previous, result, process);
            this.binding = next;
            file = next?.file ?? null;
            if (key && JSON.stringify(saved ?? null) !== JSON.stringify(next)) {
              const records = { ...(shared("chat.bindings") ?? {}) };
              if (next) records[key] = next; else delete records[key];
              setShared("chat.bindings", records);
            }
          }
          if (!stillCurrent()) return;
          this.sig = sig;
          this.waitingForLog = waitingForLog;
          this.sessionResolved = Boolean(file) || waitingForLog;
          this.error = null;
          if (!file && kind === "codex") {
            this.gen++; this.file = null; this.t = null;
            this.activeTail = null; this.streamLoop = null; this.stream = null; this.running = null;
            this.codexHandoff?.reset();
          }
          if (file && file !== this.file) this.start(file, machineOf(this.term), kind, cx);
          this.refreshUsageBinding(term, kind, file, waitingForLog ? capturedTitle : null, cx);
          this.missing = !file && !this.file;
        } catch (e) {
          if (!stillCurrent()) return;
          // A transient read/probe failure does not invalidate a verified
          // binding in this live process. New instances wait for verification.
          if (kind === "codex" && !this.binding) {
            this.sessionResolved = false;
            this.gen++; this.file = null; this.t = null;
            this.activeTail = null; this.streamLoop = null; this.stream = null; this.running = null;
            this.codexHandoff?.reset();
          }
          this.error = String(e?.message ?? e);
          this.diag?.record("locate_error", { msg: this.error });
        }
        finally {
          if (stillCurrent()) this.identifyFeedback.finish(this.sessionResolved);
          this.locating = false; cx.notify();
        }
      });
    }
    if (kind) this.loadCatalog(kind, machineOf(this.term), cx);

    // Questions only the terminal shows: a permission prompt, or one asked
    // before the agent reports anything (trusting a new folder). An agent that
    // already reports a status has started: until its log loads, its screen
    // is the conversation, and a numbered list there isn't a question.
    const started = ["working", "idle", "done"].includes(term?.status);
    if (term?.status === "blocked" || (term && !this.t && term.state === "live" && !started)) {
      this.idleAsk = null;
      this.syncAsking?.();
      const seq = ++this.screenSeq;
      cx.spawn(async (cx) => {
        const r = await hc(["read", this.term, "--lines", "60"]);
        if (seq !== this.screenSeq) return;
        this.screen = r.stdout.replace(/\s+$/, "");
        this.trustFolder();
        cx.notify();
      });
    } else if (this.t && ["idle", "done", "error"].includes(term?.status) && !this.panelLive()) {
      // A menu the agent opens on its own once a turn ends (an offer, a setup
      // form) doesn't report "blocked": only the screen shows it.
      const seq = ++this.screenSeq;
      cx.spawn(async (cx) => {
        const r = await hc(["read", this.term, "--lines", "40"]);
        if (seq !== this.screenSeq) return;
        const screen = r.stdout.replace(/\s+$/, "");
        const ask = menuAtBottom(screen);
        if (!ask && !this.idleAsk) return;
        if (!ask && this.error === ASK_FIRST) this.error = null;
        this.idleAsk = ask;
        this.screen = ask ? screen : null;
        this.syncAsking?.();
        cx.notify();
      });
    } else if (this.screen) {
      this.screenSeq++;
      this.screen = null;
      this.idleAsk = null;
      this.syncAsking?.();
      cx.notify();
    }
  }

  // The folder was picked in the New chat form, so trusting it is already
  // decided: answer the agent's trust question for it, once, before it starts.
  // Only a "Yes ... trust" choice; permission prompts are left to the person.
  trustFolder() {
    if (!this.started || this.trusted || this.t) return;
    const q = parsePrompt(this.screen);
    const yes = q ? q.options.findIndex((o) => /^(yes\b.*\btrust|trust and continue)/i.test(o)) : -1;
    if (yes < 0) return;
    this.trusted = true;
    this.screenSeq++;
    this.screen = null;
    hc(["keys", this.term, ...choose(q.selected, yes)]);
  }

  loadEarlier(cx) {
    if (this.historyLoading || !this.file || !this.t) return;
    this.start(this.file, machineOf(this.term), this.t.kind, cx, (this.historyBytes ?? 4 * 1024 * 1024) + 4 * 1024 * 1024);
    cx.notify();
  }

  readTailOnce(cx, state = this.activeTail) {
    if (!state || state.gen !== this.gen || !state.ready) return Promise.resolve(0);
    const run = async () => {
      if (state.gen !== this.gen || !state.ready) return 0;
      try {
        const lines = await state.tail.read();
        if (state.gen !== this.gen) return 0;
        this.truncated = state.tail.truncated;
        if (lines.length) {
          for (const l of lines) this.t.feed(l);
          this.grew = true;
          if (this.chatVisible()) this.cacheShown(cx);
          this.nameSpace();
          if (this.t?.pendingQuestion && this.outbox?.items.length) this.pumpOutbox(cx);
          this.syncAsking?.();
          if (state.kind === "codex" || state.kind === "claude") {
            const st = this.t?.turnState ?? this.t?.codexTurn;
            this.tracer?.record("tail_batch", {
              count: lines.length,
              stage: st?.stage ?? null,
              epoch: st?.epoch ?? 0,
              assistantCount: st?.assistantCount ?? 0,
              toolCount: st?.toolCount ?? 0,
            });
            if (st?.stage === "awaiting_text" && this.chatVisible()) {
              this.ensureFollow(state.kind, cx, 1800);
            }
          }
          if (this.chatVisible()) cx.notify();
        }
        if (this.error) { this.error = null; cx.notify(); }
        return lines.length;
      } catch (e) {
        if (state.gen === this.gen) {
          this.error = String(e?.message ?? e);
          this.diag?.record("tail_error", { gen: state.gen, msg: this.error }, this.error);
          cx.notify();
        }
        return 0;
      }
    };
    state.chain = state.chain.then(run, run);
    return state.chain;
  }

  async flushTail(cx) {
    const state = this.activeTail;
    if (!state || state.gen !== this.gen || !state.ready) return 0;
    await state.chain;
    if (state.gen !== this.gen || !state.ready) return 0;
    return this.readTailOnce(cx, state);
  }

  start(file, on, kind, cx, moreBytes = null) {
    const gen = ++this.gen;
    this.diag?.record("start", { gen, file: sessionOf(file)?.slice(0, 8) ?? null, kind, moreBytes });
    const previous = moreBytes ? this.t : null;
    const previousTail = moreBytes && this.historyTail ? new Tail(file, on, this.historyBytes) : null;
    if (previousTail) {
      previousTail.offset = this.historyTail.offset;
      previousTail.truncated = this.historyTail.truncated;
    }
    this.historyLoading = Boolean(moreBytes);
    this.file = file;
    if (!previous) {
      this.t = new Transcript(kind);
      this.codexHandoff?.reset();
      this.resetPaging();
      this.off = 0;
      this.historyBytes = 4 * 1024 * 1024;
      this.truncated = false;
    }
    this.error = null;
    let tail = new Tail(file, on, moreBytes ?? this.historyBytes);
    tail.onRead = (ev, data) => this.diag?.record(ev, { gen, ...data });
    this.historyTail = tail;
    const tailState = { gen, tail, kind, ready: false, chain: Promise.resolve() };
    this.activeTail = tailState;
    const dir = file.slice(0, file.lastIndexOf("/"));
    cx.spawn(async (cx) => {
      // The wait's fallback timer must belong to this task's cx: a cx kept from the caller (a check tick)
      // is stale once that callback returns, and its timer never fires. Then a folder watch that stops
      // answering left the chat stuck short of the log's end (a Codex reply after its work went missing).
      const waitForChange = folderPoll(watchFolder, cx.timer, dir);
      try {
        const prevVisible = previous ? withChanges(compactSettings(previous.entries)).length : 0;
        let targetBytes = moreBytes ?? this.historyBytes;
        let lines, transcript;
        // A first look reads the log's last bytes. Tool outputs can be megabytes per record, so those
        // bytes may hold only the last reply: read further back (doubling, up to INITIAL_MAX_BYTES) until
        // the chat has its two pages. Loading earlier history (previous) grows 4 MB a step as before.
        const maxBytes = INITIAL_MAX_BYTES[kind === "codex" ? "codex" : "other"];
        const enough = (entries) => {
          const shownEntries = withChanges(compactSettings(entries));
          return (this.slackLook ? mainCount(shownEntries, shownEntries.length) : shownEntries.length) >= PAGE * 2;
        };
        for (let attempt = 0; attempt < 8; attempt++) {
          if (kind === "codex") {
            const initial = await inheritedHistory(file, on, targetBytes);
            if (gen !== this.gen) return;
            tail.offset = initial.offset;
            tail.truncated = initial.truncated;
            lines = initial.lines;
          } else {
            if (attempt > 0) {
              tail = new Tail(file, on, targetBytes);
              tail.onRead = (ev, data) => this.diag?.record(ev, { gen, ...data });
              this.historyTail = tail;
              tailState.tail = tail;
            }
            const t0 = Date.now();
            this.diag?.record("read_begin", { gen, attempt, targetBytes });
            lines = await tail.read();
            this.diag?.record("read_end", { gen, attempt, ms: Date.now() - t0, lines: lines.length, offset: tail.offset, truncated: tail.truncated });
            if (gen !== this.gen) return;
          }
          transcript = previous || attempt > 0 ? new Transcript(kind) : this.t;
          const p0 = Date.now();
          for (const line of lines) transcript.feed(line);
          this.diag?.record("parsed", { gen, attempt, ms: Date.now() - p0, entries: transcript.entries.length });
          if (!tail.truncated) break;
          if (!previous) {
            if (enough(transcript.entries) || targetBytes >= maxBytes) break;
            targetBytes = Math.min(targetBytes * 2, maxBytes);
            continue;
          }
          if (attempt >= 3) break;
          if (withChanges(compactSettings(transcript.entries)).length > prevVisible) break;
          targetBytes += 4 * 1024 * 1024;
        }
        if (!previous && transcript !== this.t) {
          this.t = transcript;
          this.historyBytes = targetBytes; // "load earlier" continues from here
        }
        if (previous) {
          rebaseHistory(previous, transcript, this.pending, gen);
          this.t = transcript;
          this.earlier = true; // older history lands above the window; the user pages up into it
          this.historyBytes = targetBytes;
        }
        this.truncated = tail.truncated;
        this.historyLoading = false;
        this.grew = true;
        this.syncAsking?.();
        if (this.chatVisible()) { this.cacheShown(cx); cx.notify(); }
        this.loadUsageLimits(this.terminal(), kind, cx);
        if (!previous && (kind === "codex" || kind === "claude") && this.term && this.terminal()?.status !== "working" && !this.codexHandoff?.seeded) {
          const term = this.term;
          cx.spawn(async () => {
            try {
              const r = await hc(["read", term, "--lines", "80"]);
              if (gen !== this.gen || this.term !== term || this.terminal()?.status === "working" || this.codexHandoff?.seeded) return;
              if (r?.stdout != null) this.codexHandoff?.seedIdleScreen(liveSnapshot(r.stdout, kind));
            } catch {}
          });
        }
      } catch (error) {
        if (gen !== this.gen) return;
        this.historyLoading = false;
        this.error = String(error?.message ?? error);
        this.diag?.record("start_error", { gen, msg: this.error, recover: Boolean(previousTail) });
        cx.notify();
        if (!previousTail) return;
        tail = previousTail;
        this.historyTail = tail;
        tailState.tail = tail;
      }
      tailState.ready = true;
      this.diag?.record("tail_ready", { gen, entries: this.t?.entries?.length ?? null, truncated: tail.truncated });
      while (gen === this.gen) {
        if (!this.chatVisible()) { await sleep(cx, 1000); continue; }
        await this.readTailOnce(cx, tailState);
        if (gen !== this.gen) return;
        if (on) await sleep(cx, 1500);
        else await waitForChange();
      }
    });
  }

  // A space this chat started is named after the conversation.
  nameSpace() {
    if (!this.started || this.named || !this.t?.title) return;
    const id = this.label("space");
    if (!id) return;
    this.named = true;
    if (!spaces().find((s) => s.id === id)?.named) run("space.rename", { id, name: this.t.title.slice(0, 40) });
  }

  syncAsking() {
    if (this.dialog || typeof shared !== "function" || typeof setShared !== "function" || typeof terminals !== "function") return;
    let addr = null;
    try { addr = this.term; } catch { return; }
    if (!addr) return;
    const list = terminals();
    const term = list.find((x) => x.address === addr) ?? null;
    const kind = term?.state === "live"
      ? (this.idleAsk ? "blocked" : this.t?.hasOpenQuestion?.() ? "question" : null)
      : null;
    const cur = shared("chat.asking");
    const map = cur && typeof cur === "object" ? cur : {};
    const live = new Set(list.filter((x) => x.state === "live").map((x) => x.address));
    const pruned = Object.entries(map).filter(([k]) => k !== addr && live.has(k));
    const samePruned = pruned.length === Object.keys(map).filter((k) => k !== addr).length;
    if ((map[addr] ?? null) === kind && samePruned) return;
    const next = Object.fromEntries(pruned);
    if (kind) next[addr] = kind;
    setShared("chat.asking", next);
  }

  queueContext() {
    const term = this.terminal();
    const title = codexTitleIdentity(term);
    const session = title?.prefix ?? sessionOf(this.file);
    const kind = agentKind(term);
    const verified = ["codex", "claude", "agy"].includes(kind) && (kind !== "codex" || (this.sessionResolved
      && (!title || !this.file || titleMatchesFile(title, this.file))));
    return {
      scope: verified ? outboxScope(term, session) : null,
      status: this.idleAsk ? "blocked" : term?.status,
      turn: term?.turn,
      answering: Boolean(this.t?.pendingQuestion),
    };
  }

  loadOutbox() {
    if (this.dialog) { this.outbox = new Outbox(); this.outboxKey = null; return; }
    const key = this.terminalId ? `outbox-v1:${this.terminalId}` : "outbox-v1";
    this.outboxKey = key;
    this.savedOutbox = null;
    try {
      let raw = localStorage.getItem(key);
      if (raw == null && this.terminalId) {
        const legacy = JSON.parse(localStorage.getItem("outbox-v1") ?? "{}");
        const items = (legacy.items ?? []).filter((x) => x.scope?.split(":")[0] === this.terminalId);
        const gate = legacy.gate?.scope?.split(":")[0] === this.terminalId ? legacy.gate : null;
        if (items.length || gate) raw = JSON.stringify({ items, gate });
      }
      this.outbox = new Outbox(JSON.parse(raw ?? "{}"));
    } catch { this.outbox = new Outbox(); }
  }

  saveOutbox() {
    if (!this.outbox.items.length) {
      this.outboxExpanded = null; this.outboxHovered = null; this.outboxHeight = null; this.outboxOffset = 0;
    }
    if (!this.outboxKey) return;
    const value = JSON.stringify(this.outbox);
    if (value !== this.savedOutbox) {
      localStorage.setItem(this.outboxKey, value);
      this.savedOutbox = value;
    }
  }

  pumpOutbox(cx, id = null) {
    if (this.dialog || !this.outbox) return;
    const context = this.queueContext();
    if (!id && this.t?.issue?.usage) return;
    if (id) {
      const reason = this.outbox.retryReason(context, id);
      if (reason) { notify({ title: "Cannot send yet", body: reason, level: "warning" }); return; }
    }
    const item = this.outbox.claim(context, id);
    this.saveOutbox();
    if (!item) return;
    if (context.answering) {
      this.t?.answerQuestion?.(item.text);
      this.syncAsking?.();
    }
    const target = this.term;
    if (["idle", "done"].includes(context.status)) { this.stream = null; this.running = null; }
    this.beforeCodexPending?.(context, item);
    const pending = { ...item, fromQueue: !item.direct, files: item.paths.length, users: this.userCount(),
      afterKey: this.t?.entries.findLast((e) => !e.ephemeral)?.key ?? null, at: Date.now(), delivering: true,
      minCompletedEpoch: this.codexMinCompletedEpoch?.() ?? 1, idleSince: null };
    this.pending.push(pending);
    this.t?.markInput();
    this.afterCodexPending?.(cx, context, item);
    cx.notify();
    cx.spawn(async cx => {
      let error = null, paused = false;
      try {
        const ok = await this.deliver(item.text, item.paths, cx, {
          target, valid: () => this.term === target && this.queueContext().scope === item.scope,
          idleOnly: !id && context.status === "idle", steer: Boolean(id),
        });
        if (!ok) error = this.error || "Message was not sent.";
      } catch (e) { error = String(e?.message ?? e); paused = Boolean(e?.queuePaused); }
      pending.delivering = false;
      pending.at = Date.now();
      this.outbox.finish(item.id, error, paused);
      this.tracer?.record("deliver_done", { id: item.id, error: error ?? null, paused });
      if (error) {
        this.pending = this.pending.filter(message => message !== pending);
        if (!this.pending.length) this.codexHandoff?.cancelUserSend();
        if (!paused && !item.direct) this.outboxExpanded = true;
      }
      this.saveOutbox();
      cx.notify();
    });
  }

  failedSendsView(t) {
    const items = this.outbox.failedItems;
    if (!items.length) return null;
    const context = this.queueContext();
    return h_flex().w_full().justify_center().child(v_flex().w_full().max_w(900).gap(6)
      .children(items.map(item => v_flex().id(`failed-send-${item.id}`).w_full().gap(5).px(12).py(9)
        .rounded(10).border_1().border_color(t.blocked).bg(t.background)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().text_size(12).text_color(t.blocked).child("Failed to send"))
          .child(this.button(`retry-send-${item.id}`, "Retry", (_e, cx) => this.pumpOutbox(cx, item.id), t)
            .when(Boolean(this.outbox.retryReason(context, item.id)), button => button.opacity(0.4)))
          .child(this.button(`remove-failed-${item.id}`, "Remove", (_e, cx) => { this.outbox.remove(item.id); this.saveOutbox(); cx.notify(); }, t)))
        .child(div().truncate().text_size(12.5).text_color(t.foreground).tooltip(item.text).child(summaryLine(item.text)))
        .when(item.attachments.length > 0, row => row.child(div().text_size(11).text_color(t.muted)
          .child(`${item.attachments.length} ${item.attachments.length === 1 ? "attachment" : "attachments"}`)))
        .child(div().text_size(11).text_color(t.muted).child(this.outbox.retryReason(context, item.id) ?? item.error)))));
  }

  visibleTuiQueued() {
    if (!this.tuiQueued?.length) return [];
    const norm = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const outboxSet = new Set(
      [...(this.outbox?.visibleItems ?? []), ...(this.pending ?? [])]
        .map((item) => norm(item.text))
        .filter(Boolean),
    );
    const scope = this.queueContext().scope;
    const result = [];
    for (let i = 0; i < this.tuiQueued.length; i++) {
      const text = this.tuiQueued[i];
      const key = norm(text);
      if (!key || outboxSet.has(key)) continue;
      result.push({
        id: `tui-${i}`,
        tuiIndex: i,
        source: "tui",
        text,
        attachments: [],
        state: this.tuiQueueBusy ? "sending" : "queued",
        scope,
      });
    }
    return result;
  }

  agyComposerHasText(screen) {
    const lines = (screen ?? "").split("\n").filter((l) => !l.startsWith("[hc]"));
    let start = -1;
    for (let i = lines.length - 1; i > 0; i--) {
      if (/^─{10,}/.test(lines[i]) && /^>(?:\s|$)/.test(lines[i + 1] ?? "")) {
        start = i + 1;
        break;
      }
    }
    if (start < 0) return false;
    for (let i = start; i < lines.length; i++) {
      if (/^─{10,}/.test(lines[i])) break;
      const cleaned = i === start ? lines[i].replace(/^>\s*/, "") : lines[i];
      if (cleaned.trim()) return true;
    }
    return false;
  }

  async clearAgyComposer(target, cx) {
    for (let attempt = 0; attempt < 8; attempt++) {
      await hc(["keys", target, "ctrl+e", "ctrl+u"]).catch(() => null);
      await sleep(cx, 60);
      const r = await hc(["read", target, "--lines", "12"]).catch(() => null);
      if (!r || !this.agyComposerHasText(r.stdout)) return;
      await hc(["keys", target, "backspace"]).catch(() => null);
      await sleep(cx, 50);
    }
  }

  async clearAgyTuiQueue(target, maxCount, cx) {
    await this.clearAgyComposer(target, cx);
    const limit = Math.max(1, maxCount) + 2;
    for (let i = 0; i < limit; i++) {
      const before = await hc(["read", target, "--lines", "30"]).catch(() => null);
      if (!before) break;
      const queued = liveSnapshot(before.stdout, "agy")?.queued ?? [];
      if (!queued.length) break;
      await hc(["keys", target, "up"]).catch(() => null);
      await sleep(cx, 120);
      await this.clearAgyComposer(target, cx);
    }
  }

  removeTuiQueued(index, cx) {
    if (this.tuiQueueBusy || !this.term) return;
    const snapshot = [...(this.tuiQueued ?? [])];
    if (index < 0 || index >= snapshot.length) return;
    const target = this.term;
    const remaining = snapshot.filter((_, i) => i !== index);
    this.tuiQueueBusy = true;
    this.tuiQueued = remaining;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.clearAgyTuiQueue(target, snapshot.length, cx);
        for (const msg of remaining) {
          if (this.term !== target) break;
          await hc(["send", target, msg]).catch(() => null);
          await sleep(cx, 140);
        }
      } finally {
        this.tuiQueueBusy = false;
        if (this.term === target) {
          const r = await hc(["read", target, "--lines", "30"]).catch(() => null);
          if (r && this.term === target) this.tuiQueued = liveSnapshot(r.stdout, "agy")?.queued ?? [];
        }
        cx.notify();
      }
    });
  }

  instantTuiQueued(index, cx) {
    if (this.tuiQueueBusy || !this.term) return;
    const snapshot = [...(this.tuiQueued ?? [])];
    if (index < 0 || index >= snapshot.length) return;
    const target = this.term;
    const chosen = snapshot[index];
    const remaining = snapshot.filter((_, i) => i !== index);
    this.tuiQueueBusy = true;
    this.tuiQueued = remaining;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (snapshot.length === 1) {
          await hc(["keys", target, "alt+m"]).catch(() => null);
          await sleep(cx, 180);
        } else {
          await this.clearAgyTuiQueue(target, snapshot.length, cx);
          if (this.term !== target) return;
          await hc(["send", target, chosen]).catch(() => null);
          await sleep(cx, 120);
          if (this.term !== target) return;
          await hc(["keys", target, "alt+m"]).catch(() => null);
          if (remaining.length > 0 && this.term === target) {
            await sleep(cx, 280);
            for (const msg of remaining) {
              if (this.term !== target) break;
              await hc(["send", target, msg]).catch(() => null);
              await sleep(cx, 140);
            }
          }
        }
      } finally {
        this.tuiQueueBusy = false;
        if (this.term === target) {
          const r = await hc(["read", target, "--lines", "30"]).catch(() => null);
          if (r && this.term === target) this.tuiQueued = liveSnapshot(r.stdout, "agy")?.queued ?? [];
        }
        cx.notify();
      }
    });
  }

  outboxView(t, inline = false) {
    const outboxItems = this.outbox.visibleItems;
    const tuiItems = this.visibleTuiQueued();
    const items = [...outboxItems, ...tuiItems];
    if (!items.length) return null;
    const context = this.queueContext();
    const hasError = outboxItems.some((item) => item.state === "error");
    const expanded = Boolean(this.outboxExpanded ?? (hasError || tuiItems.length > 0));
    const height = Math.min(240, this.outboxHeight ?? items.length * 80);
    const offset = Math.max(0, Math.min(this.outboxOffset ?? 0, (this.outboxHeight ?? height) - height));
    const headerLabel = hasError
      ? `${items.length} queued · delivery failed`
      : outboxItems.length === 0 && tuiItems.length > 0
        ? `${items.length} queued in TUI`
        : `${items.length} queued`;
    const toggle = h_flex().id("outbox-toggle").px(12).py(inline ? 2 : 9).gap(8).items_center().justify_end()
      .cursor_pointer().text_size(12).text_color(hasError ? t.blocked : t.muted).hover(style => style.text_color(t.foreground))
      .on_click((_e, cx) => { this.outboxExpanded = !expanded; this.outboxHovered = null; cx.notify(); })
      .child(headerLabel)
      .child(div().text_size(11).child(expanded ? "▴" : "▾"));
    if (inline && !expanded) return toggle.flex_none();
    return h_flex().w_full().justify_center().child(v_flex().id("outbox").w_full().max_w(900)
      .rounded(18).overflow_hidden()
      .child(toggle.w_full())
      .when(expanded, el => el.border_1().border_color(hasError ? t.blocked : t.input).child(div().id("outbox-scroll").w_full()
        .h(height).flex_none().relative().overflow_hidden().border_t(1).border_color(t.border)
        .on_scroll_wheel((e, cx) => {
          this.outboxOffset = Math.max(0, Math.min(offset - e.delta.y, (this.outboxHeight ?? height) - height));
          cx.stop_propagation(); cx.notify();
        })
        .child(v_flex().absolute().left(0).right(0).top(-offset)
          .on_size_change((size, cx) => {
            if (Math.abs(size.height - (this.outboxHeight ?? 0)) > 0.5) {
              this.outboxHeight = size.height; cx.notify();
            }
          })
          .children(items.map((item) => {
            const isTui = item.source === "tui";
            const paused = !isTui && context.scope !== item.scope;
            const unavailable = isTui
              ? (this.tuiQueueBusy || !this.term)
              : (paused || !["idle", "done", "working", "error"].includes(context.status));
            const hovered = this.outboxHovered === item.id || item.state === "error";
            return h_flex().id(`outbox-${item.id}`).w_full().min_h(44).flex_none().relative().px(12).py(10).gap(10).items_center()
              .on_hover((on, cx) => {
                if (on) this.outboxHovered = item.id;
                else if (this.outboxHovered === item.id) this.outboxHovered = null;
                cx.notify();
              })
              .child(v_flex().flex_1().min_w(0).items_start().gap(4)
                .when(Boolean(item.text), row => row.child(div().w_full().text_size(13).child(item.text)))
                .when(item.attachments.length > 0, row => row.child(h_flex().gap(6).flex_wrap()
                  .children(item.attachments.map(file => file.image ? this.img(file.image.ref, t, 96, 64)
                    : div().text_size(11).text_color(t.muted).child(file.name)))))
                .when(paused || item.state === "sending" || (isTui && outboxItems.length > 0), row => row.child(div().text_size(11).text_color(t.dim)
                  .child(paused ? "Paused · different session" : item.state === "sending" ? "Sending…" : "Queued in TUI")))
                .when(Boolean(item.error), row => row.child(div().text_size(11).text_color(t.blocked).child(item.error))))
              // Reserve the action gutter so hover never reflows the message.
              .child(h_flex().w(90).h(18).flex_none().gap(4).items_center().justify_end()
                .when(hovered && item.state !== "sending", row => row
                  .child(div().id(`outbox-send-${item.id}`).flex_none().h(18).px(8).rounded_full().border_1().border_color(item.state === "error" ? t.blocked : t.input)
                    .flex().items_center().justify_center().cursor_pointer().text_size(10).text_color(t.foreground)
                    .hover(style => style.border_color(t.accent).text_color(t.accent))
                    .on_click((_e, cx) => isTui ? this.instantTuiQueued(item.tuiIndex, cx) : this.pumpOutbox(cx, item.id))
                    .child(item.state === "error" ? "Retry" : "Instant")
                    .when(unavailable, button => button.opacity(0.4)))
                  .child(div().id(`outbox-remove-${item.id}`).cursor_pointer().px(4).text_color(t.muted)
                    .on_click((_e, cx) => {
                      if (isTui) this.removeTuiQueued(item.tuiIndex, cx);
                      else { this.outbox.remove(item.id); this.saveOutbox(); cx.notify(); }
                    }).child("×"))));
          }))))));
  }

  userCount() {
    return (this.t?.entries ?? []).filter((e) => e.kind === "user" && !e.command).length;
  }

  // Sent messages leave the queue once the log records them: a user message
  // added since, with the same text (files only: any new one).
  settle() {
    const users = (this.t?.entries ?? []).filter((e) => e.kind === "user" && !e.command);
    // One the log never matched goes once the agent has been idle a while.
    const status = this.terminal()?.status;
    const busy = ["working", "blocked"].includes(status);
    const draining = Boolean(this.codexHandoff?.draining || this.streamLoop?.exiting);
    const managed = ["codex", "claude", "agy"].includes(this.t?.kind ?? agentKind(this.terminal()));
    const now = Date.now();
    for (const p of this.pending) {
      if (!p.delivering && busy) {
        p.seenWorking = true;
        p.idleSince = null;
      } else if (!p.delivering && !busy) {
        p.idleSince ??= now;
      }
    }
    const turn = this.t?.turnState ?? this.t?.codexTurn;
    const turnEpoch = turn?.epoch ?? 0;
    const completed = managed && turn?.stage === "completed";
    this.pending = this.pending.filter((p) => {
      if (draining && !p.delivering) return true;
      if (!p.delivering && !busy && completed && p.seenWorking && turnEpoch >= (p.minCompletedEpoch ?? 1)) return false;
      return p.delivering || busy || draining || now - (p.idleSince ?? p.at) < 15000;
    });
    const norm = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const used = new Set();
    this.pending = this.pending.filter((p) => {
      const needle = p.text ? norm(p.text.slice(0, 60)) : "";
      const i = users.findIndex((u, n) => n >= p.users && !used.has(n) && (needle ? norm(u.text).includes(needle) : true));
      if (i < 0) return true;
      used.add(i);
      return false;
    });
  }

  // Whether Claude Code still holds this message in its queue (its log says).
  inQueue(p) {
    return (this.t?.queue ?? []).some((q) => (p.text ? q.includes(p.text.slice(0, 60)) : q !== ""));
  }

  // Claude Code's own queue keys. A queued message steers by itself: Claude
  // reads it at its next step. ctrl+enter stops the turn and sends it now; up
  // takes every queued message back into its input, which is cleared line by
  // line here, and they come back to the message bar to edit.
  sendNow() {
    hc(["keys", this.term, "ctrl+enter"]);
  }

  editQueued() {
    const taken = (this.t?.queue ?? []).filter(Boolean);
    const lines = taken.join("\n").split("\n").length;
    hc(["keys", this.term, "up", ...Array(lines).fill(["ctrl+u", "backspace"]).flat()]);
    this.pending = this.pending.filter((x) => !this.inQueue(x));
    if (this.t) this.t.queue = [];
    const draft = this.input.value().trim();
    this.input.set_value([...taken, draft].filter(Boolean).join("\n"));
    this.input.focus();
  }

  queued(p, i, t) {
    const status = this.terminal()?.status;
    const claude = (this.t?.kind ?? agentKind(this.terminal())) === "claude";
    const waiting = (status === "working" || status === "blocked") && this.inQueue(p);
    const act = (id, label, fn) => div().id(id).px(8).py(2).rounded(6).cursor_pointer().text_color(t.foreground)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { fn(); cx.notify(); }).child(label);
    const attachments = p.attachments ?? [];
    return v_flex().w_full().items_end().gap(4)
      .child(this.entry({ kind: "user", key: `pending-${p.at}-${i}`, text: p.text,
        images: attachments.filter(file => file.image).map(file => file.image),
        files: attachments.filter(file => !file.image).map(file => ({ path: file.path, name: file.name, bytes: null })) }, t, false))
      .child(h_flex().gap(4).items_center().text_size(11.5).text_color(t.dim)
        // Codex doesn't queue: a message sent while it works goes straight into
        // the running turn as guidance, so there's nothing to send now or edit.
        .child(div().pr(4).child(p.delivering
          ? Date.now() - p.at > 3000 ? "Waiting for terminal input…"
          : p.fromQueue ? "Sending queued message…" : "Sending to terminal…"
          : waiting && claude ? "Steering · read at its next step"
          : !claude && (status === "working" || status === "blocked") ? "Steering · added to the running turn"
          : !claude && p.seenWorking ? "Sent" : "Sending…"))
        .when(waiting && claude, (el) => el
          .child(act(`send-now-${i}`, "Send now", () => this.sendNow()))
          .when(Boolean(p.text), (el) => el.child(act(`edit-q-${i}`, "Edit", () => this.editQueued())))));
  }

  shown() {
    // The parsed log once there is one; until then the quick preview (flockfeed.js), if any.
    const entries = (this.t?.entries?.length ? this.t.entries : this.preview?.entries) ?? [];
    // Streaming replies/tools mutate in place; only new entries change the
    // settings projection. Avoid walking the full history on hover or resize.
    if (this.displaySource !== entries || this.displayCount !== entries.length || this.displayRevision !== this.t?.revision) {
      this.displaySource = entries;
      this.displayCount = entries.length;
      this.displayRevision = this.t?.revision;
      this.displayEntries = withChanges(compactSettings(entries));
    }
    let ents = this.displayEntries;
    // Searching: only what matches, the newest 200.
    const q = this.searching ? this.search.value().trim().toLowerCase() : "";
    if (q) {
      const text = (e) => [e.text, e.title, e.detail, ...(e.items ?? []).flatMap((i) => [i.name, i.summary, i.result])].filter(Boolean).join("\n").toLowerCase();
      ents = ents.filter((e) => text(e).includes(q));
      this.matches = ents.length;
      return { start: Math.max(0, ents.length - 200), ents };
    }
    // Slack folds work into thread links, so count what the main column draws, not raw entries.
    const fromEnd = (n) => (this.slackLook ? mainStart(ents, n) : Math.max(0, ents.length - n));
    const total = this.slackLook ? mainCount(ents, ents.length) : ents.length;
    const pg = this.pg;
    // Pages are counted from `base` (the message count when the reader left the bottom), so messages
    // that arrive while reading earlier ones don't shift the window; they show once it reaches page 0.
    if (pg.lo === 0 && pg.hi === 1 && this.off <= 24 && !pg.step) pg.base = null;
    else pg.base ??= total;
    const extra = total - (pg.base ?? total);
    const start = fromEnd(extra + PAGE * (pg.hi + 1));
    const end = pg.lo === 0 ? ents.length : fromEnd(extra + PAGE * pg.lo);
    // Where the upper page ends and the lower one begins (mainStart never splits a work run).
    const mid = Math.min(Math.max(fromEnd(extra + PAGE * pg.hi), start), end);
    // Where the bottom page (lo) begins: the rows a page-up step would drop.
    const loMid = Math.min(Math.max(fromEnd(extra + PAGE * (pg.lo + 1)), start), end);
    return { start, mid, loMid, end, ents };
  }

  openSearch(cx) {
    this.searching = true;
    this.search.focus();
    cx.notify();
  }

  closeSearch(cx) {
    this.searching = false;
    this.search.set_value("");
    this.off = 0;
    this.input.focus();
    cx.notify();
  }

  // Images are drawn from Herdr's folder, so the shown ones are copied there first.
  cacheShown(cx) {
    const { start, end, ents } = this.shown();
    for (const e of ents.slice(start, end)) {
      for (const img of [...(e.images ?? []), ...(e.items ?? []).flatMap((i) => i.images)]) this.cache(img, cx);
    }
  }

  cache(img, cx, on = machineOf(this.term)) {
    img.ref ??= img.data ? hash(img.data.slice(0, 8192) + img.data.length) : hash(img.path);
    if (this.images[img.ref]) return;
    this.images[img.ref] = "pending";
    cx.spawn(async (cx) => {
      try {
        const base = (img.path ?? "").split(/[\\/]/).pop() ?? "";
        const ext = img.ext ?? (base.includes(".") ? base.split(".").pop().toLowerCase() : "png");
        const rel = `${CACHE}/${img.ref}.${ext}`, abs = `${appHome()}/${rel}`;
        if (img.data) await fs.writeFile(abs, Buffer.from(img.data, "base64"));
        else if (on) {
          const result = await exec("sh", ["-c", 'base64 < "$1"', "sh", img.path], { on });
          if (result.code !== 0) throw new Error("copy failed");
          await fs.writeFile(abs, Buffer.from(result.stdout, "base64"));
        } else if ((await exec("cp", [img.path, abs])).code !== 0) throw new Error("copy failed");
        const { w, h } = (await imageSize(abs)) ?? { w: 320, h: 240 };
        this.images[img.ref] = { rel, abs, w, h };
      } catch {
        this.images[img.ref] = "failed";
      }
      cx.notify();
    });
  }

  send(cx) {
    if (agentKind(this.terminal()) === "codex") {
      const identity = codexTitleIdentity(this.terminal());
      if (!this.sessionResolved || (identity && this.file && !titleMatchesFile(identity, this.file))) return;
    }
    const menu = this.slash();
    if (menu) return this.choose(menu.pickable[menu.sel], cx);
    const mm = this.mentionMenu();
    if (mm?.items.length) return this.pickMention(mm.items[mm.sel], cx);
    const em = this.emojiMenu();
    if (em) return this.pickEmoji(em.items[em.sel], cx);
    if (this.panelLive()) { this.input.set_value(""); this.panelKeys("enter"); return cx.notify(); }
    // Enter with the cursor inside the text put a line break there before this send: drop it (enter.js).
    const now = this.input.value();
    const text = emojify(withoutEnter(now, now === this.typed[1] ? this.typed[0] : this.typed[1]).trim());
    const cmd = this.dialog ? null : this.typedCommand();
    if (cmd) this.used(cmd.name);
    // /btw and /side never reach the agent: they open the side chat.
    const aside = !this.dialog && /^\/(?:btw|side)(?:\s+([\s\S]*))?$/.exec(text);
    if (aside) {
      this.input.set_value("");
      this.openSide(aside[1]?.trim() ?? "", cx);
      return cx.notify();
    }
    if (cmd?.action && this.hostCommand(cmd, text.replace(/^\/\S+\s*/, ""), cx)) return cx.notify();
    const files = this.attach.map((a) => a.path);
    if (this.dialog) return this.startChat(text, files, cx);
    // The agent is asking and you sent a message anyway: close the question with Escape, as in the
    // terminal, then send the message once the menu has gone. Asking is either a menu it opened on its
    // own after a turn (idleAsk) or a question or permission request mid-turn ("blocked", the same
    // "The agent is asking:" box). Right after an Escape the status can still say "blocked" for a
    // moment: the resend skips this once (askDismissed) and the outbox checks the screen itself.
    const asking = this.idleAsk || (Boolean(this.t) && this.terminal()?.status === "blocked");
    if (asking && !this.askDismissed) {
      if (!text && !files.length) { this.error = ASK_FIRST; return cx.notify(); }
      if (this.dismissingAsk) return;
      // Escape didn't close it twice in a row: leave it to the person.
      if ((this.dismissTries ?? 0) >= 2) { this.dismissTries = 0; this.error = ASK_FIRST; return cx.notify(); }
      this.dismissTries = (this.dismissTries ?? 0) + 1;
      this.dismissingAsk = true;
      hc(["keys", this.term, "escape"]).catch(() => {});
      this.screenSeq++; this.screen = this.idleAsk = null; this.syncAsking?.();
      cx.spawn(async (cx) => {
        await sleep(cx, ASK_DISMISS_MS);
        this.dismissingAsk = false;
        this.askDismissed = true;
        try { this.send(cx); } finally { this.askDismissed = false; }
        cx.notify();
      });
      return cx.notify();
    }
    this.dismissTries = 0;
    // A lone "/" would open the terminal's own menu and run its first command.
    if (!this.term || ((!text || text === "/") && !files.length)) { if (!files.length) this.input.set_value(""); return; }
    const context = this.queueContext();
    if (!/^[\/!]/.test(text) && !context.scope && ["working", "blocked"].includes(this.terminal()?.status)) {
      this.error = "Wait for the conversation to be identified before queueing a message.";
      return cx.notify();
    }
    if (!/^[\/!]/.test(text) && this.t?.issue?.usage) {
      this.error = "Usage limit reached. Your draft has been kept; retry after the limit resets or choose another model.";
      return cx.notify();
    }
    const attachments = this.attach.map(attachment => ({ ...attachment }));
    this.input.set_value("");
    try { if (this.draftKey) localStorage.removeItem(this.draftKey); } catch {} // sent: nothing to restore
    this.attach = [];
    this.toLatest(); // what you send shows at the bottom, even when you were reading further up
    // Regular messages wait for a free turn; commands retain their immediate behavior.
    if (!/^[\/!]/.test(text) && context.scope) {
      const direct = this.outbox.canSendDirect(context);
      this.tracer?.record("send", { queued: true, direct, len: text.length });
      this.outbox.enqueue({ text, paths: files, attachments, direct }, context.scope);
      this.saveOutbox();
      this.pumpOutbox(cx);
      return cx.notify();
    }
    // Slash commands and ! lines are logged as notes, not messages: no bubble for them.
    let directPending = null;
    if (!/^[\/!]/.test(text)) {
      directPending = { text, files: files.length, attachments, users: this.userCount(),
        afterKey: this.t?.entries.findLast((e) => !e.ephemeral)?.key ?? null, at: Date.now(), delivering: true,
        minCompletedEpoch: this.codexMinCompletedEpoch?.() ?? 1, idleSince: null };
      this.pending.push(directPending);
      this.t?.markInput();
    }
    this.beforeCodexDirectSend?.(text);
    this.stream = null; this.running = null;
    this.afterCodexDirectSend?.(text, cx);
    cx.spawn(async (cx) => {
      try {
        const ok = await this.deliver(text, files, cx);
        if (directPending) {
          directPending.delivering = false;
          directPending.at = Date.now();
          if (ok === false) {
            this.pending = this.pending.filter((p) => p !== directPending);
            if (!this.pending.length) this.codexHandoff?.cancelUserSend();
          }
        }
      } catch {
        if (directPending) {
          this.pending = this.pending.filter((p) => p !== directPending);
          if (!this.pending.length) this.codexHandoff?.cancelUserSend();
        }
      }
      cx.notify();
    });
    // A command that opens a picker or panel there: show it here, live.
    if (cmd?.picker || /^\/\S+/.test(text)) this.openPanel(text, cx, !cmd?.picker);
    cx.notify();
  }

  async deliver(text, files, cx, options = {}) {
    const target = options.target ?? this.term;
    if (options.valid && !options.valid()) throw new Error("The conversation changed; message remains queued.");
    if (/^\/(?:resume|fork|new|clear|reset)(?:\s|$)/.test(text)) {
      this.side = { open: false, items: [], off: 0, viewH: 0, contentH: 0 }; this.thread = null; this.replyThreads = new Map();
      if (agentKind(this.terminal()) === "codex") {
        const key = bindingKey(this.owner, this.terminalId);
        const records = { ...(shared("chat.bindings") ?? {}) };
        if (key) { delete records[key]; setShared("chat.bindings", records); }
        this.binding = null; this.sessionResolved = false;
        this.bindingEpoch = (this.bindingEpoch ?? 0) + 1;
        this.gen++; this.file = null; this.t = null; this.sig = null;
        this.activeTail = null; this.streamLoop = null; this.stream = null; this.running = null;
        this.codexHandoff?.reset();
      }
    }
    const paths = [];
    for (const f of files) {
      // An agent on another machine needs the file there.
      if (machineOf(target)) {
        const r = await exec("hc", ["put", target, f], { timeout: 180000 });
        if (options.valid && r.code !== 0) throw new Error(r.stderr.trim() || "Could not upload the attachment.");
        paths.push(r.code === 0 ? r.stdout.trim() : f);
      } else paths.push(f);
    }
    const message = [...paths.map(shellEscape), text].filter(Boolean).join(" ");
    if (!message) return;
    if (options.valid && !options.valid()) throw new Error("The conversation changed; message remains queued.");
    // terminal.send may protect an unfinished TUI draft for 60 seconds.
    // herdr.hc() has a fixed 30-second ceiling; use the configurable exec path.
    if (options.valid) {
      let screen;
      try { screen = await exec("hc", ["read", target, "--lines", "0"], { timeout: 90000 }); }
      catch (error) { throw new Error(`Could not check terminal input before sending: ${error?.message ?? error}`); }
      if (screen.code !== 0) throw new Error(screen.stderr?.trim() || "Could not check terminal input");
      const menu = menuAtBottom(screen.stdout);
      if (menu) {
        this.idleAsk = menu; this.screen = screen.stdout;
        this.syncAsking?.();
        const error = new Error("Waiting for your selection in the terminal prompt.");
        error.queuePaused = true;
        throw error;
      }
      if (!options.valid()) throw new Error("The conversation changed; message remains queued.");
    }
    const r = await exec("hc", ["send", ...(options.idleOnly ? ["--if", "idle"] : []), target, message], { timeout: 180000 });
    this.error = r.code === 0 ? null : r.stderr.trim() || "send failed";
    const kind = agentKind(this.terminal());
    if (r.code === 0 && options.steer && (kind === "claude" || kind === "agy")
      && this.terminal()?.status === "working" && options.valid?.()) {
      if (kind === "agy") await sleep(cx, 100);
      const now = await hc(["keys", target, kind === "agy" ? "alt+m" : "ctrl+enter"]);
      if (now.code !== 0) this.error = `Message reached ${kind === "agy" ? "Antigravity" : "Claude"}, but could not be sent immediately. Check TUI.`;
      // The text was accepted already. Never duplicate it when the shortcut fails.
    }
    cx.notify();
    return r.code === 0;
  }

  // Starts one terminal in a new space and selects its local Chat view.
  startChat(text, files, cx) {
    const { kind, machine } = this.cfg;
    const cat = this.loadCatalog(kind, machine, cx);
    const model = this.cfg.model ?? cat.model, effort = this.cfg.effort ?? cat.effort;
    const folder = this.cfg.folder || this.defaultFolder(machine);
    if (this.starting) return;
    if (machine && files.length) { this.error = "Attach files once the chat has started"; return cx.notify(); }
    this.starting = true;
    this.error = null;
    cx.spawn(async (cx) => {
      try {
        const task = [...files.map(shellEscape), text].filter(Boolean).join(" ");
        const recent = (shared("chat.recent") ?? []).filter((x) => !(x.folder === folder && x.machine === machine));
        setShared("chat.recent", [{ folder, machine }, ...recent].slice(0, 6));
        setShared("chat.kind", kind);
        const spec = { folder, machine: machine ?? "", argv: launchArgv(kind, model, effort), ...(task ? { task } : {}) };
        const extra = { started: true, model, effort };
        if (!presentationLayoutReady(layout())) throw new Error("Select the slack layout first");
        const r = await exec("python3", ["-c", NEW_SPACE, JSON.stringify(spec), JSON.stringify(layout()), JSON.stringify(extra)]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Couldn't start the chat");
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = String(e?.message ?? e);
        this.starting = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  // The shown space's folder when it's on that machine, else the home folder there.
  defaultFolder(machine) {
    const s = activeSpace();
    if (s && (s.machine || null) === (machine || null)) {
      // Match the Spaces sidebar: the first terminal's current directory,
      // falling back to the directory where the space was created.
      const tabs = new Set((s.tabs ?? []).map(tab => tab.id));
      const folder = panes().find(pane => tabs.has(pane.tab) && pane.terminal && pane.cwd)?.cwd || s.folder;
      if (folder) return folder;
    }
    return machine ? "" : home();
  }

  // Opens a local conversation view for an agent already running.
  openBeside(address, cx) {
    cx.spawn(async (cx) => {
      try {
        const target = panes().find((p) => p.terminal === address);
        const pane = target?.pane;
        if (!pane) throw new Error("That agent has no terminal pane");
        run("pane.focus", { pane });
        await openConversation({ pane, tab: target.tab, terminal: address });
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  // Switches the running session's model or effort.
  applyModel(model, effort, cx, term = null) {
    const live = term ?? (() => { try { return this.terminal?.(); } catch { return null; } })();
    const kind = this.t?.kind ?? agentKind(live);
    if (!kind || this.switching) return;
    if (kind === "claude" && ["working", "blocked"].includes(live?.status)) {
      this.error = "Wait for Claude to finish the current turn before switching model or effort.";
      return cx.notify();
    }
    const cur = this.current();
    this.switching = true;
    cx.spawn(async (cx) => {
      try {
        // Claude resets effort to the new model's default; send it too.
        const m = model && model !== cur.model ? model : kind === "codex" ? cur.model : null;
        const e = effort ?? cur.effort;
        await switchModel(this.term, kind, m, e, machineOf(this.term), (ms) => sleep(cx, ms));
        this.chosen = { model: model ?? cur.model, effort: e ?? cur.effort, logged: this.t?.model };
        this.error = null;
      } catch (err) {
        this.error = String(err?.message ?? err);
      }
      this.switching = false;
      cx.notify();
    });
    cx.notify();
  }

  // The running session's model and effort: what was picked here, else what the log says.
  current() {
    const kind = this.t?.kind ?? agentKind(this.terminal());
    const cat = kind ? this.loadCatalogCached(kind, machineOf(this.term)) : null;
    // A model change in the terminal itself shows up in the log and wins.
    if (this.chosen?.logged !== undefined && this.t?.model && this.chosen.logged !== this.t.model
      && !this.t.model.startsWith(this.chosen.model)) this.chosen = null;
    const liveAgy = kind === "agy" ? this.liveAgyStatus : null;
    const rawModel = liveAgy?.model ?? this.t?.model ?? null;
    const logged = rawModel ? cat?.models.find((m) => rawModel === m.id || rawModel.startsWith(m.id))?.id ?? rawModel : null;
    return {
      kind, cat,
      model: this.chosen?.model ?? logged ?? cat?.model,
      effort: this.chosen?.effort ?? liveAgy?.effort ?? this.t?.effort ?? cat?.effort,
      // A pick here holds until the log reports a mode of its own.
      mode: (this.mode && this.mode.logged === this.t?.mode ? this.mode.id : null) ?? liveAgy?.mode ?? this.t?.mode ?? cat?.mode ?? (kind === "claude" ? "default" : kind === "agy" ? "auto" : null),
    };
  }

  loadCatalogCached(kind, machine) {
    return this.catalogs[`${kind}@${machine ?? ""}`] ?? null;
  }

  // Show the existing terminal in the conversation's area, never beside it.
  showTerminal(cx) {
    const mine = this.myPane();
    if (!mine || this.moving) return;
    this.moving = true;
    cx.spawn(async (cx) => {
      try { if (this.presentation) await showTerminal(mine); else await switchView(mine.pane, this.terminal(), "terminal"); }
      catch (e) { this.error = `Couldn't switch to terminal: ${e?.message ?? e}`; }
      this.moving = false;
      cx.notify();
    });
  }

  // Dropped files are copied first: a screenshot dragged from its corner
  // thumbnail is a temporary file macOS deletes moments later.
  addFiles(paths, cx) {
    this.input.focus();
    cx.spawn(async (cx) => {
      for (const src of paths) {
        const name = src.split("/").pop();
        const path = `${appHome()}/${CACHE}/files/${Date.now()}-${name}`;
        await fs.mkdir(`${appHome()}/${CACHE}/files`, { recursive: true }).catch(() => {});
        if ((await exec("cp", ["-R", src, path])).code !== 0) { this.error = `Couldn't attach ${name}`; continue; }
        const a = { path, name, image: IMAGE_EXT.test(name) ? { path } : null };
        if (a.image) this.cache(a.image, cx, null);
        this.attach.push(a);
      }
      cx.notify();
    });
  }

  // A pasted screenshot: save the clipboard image and attach it.
  pasteImage(cx) {
    cx.spawn(async (cx) => {
      const path = `${appHome()}/${CACHE}/paste-${Date.now()}.png`;
      const got = await pasteImage(path);
      if (got === "missing") notify({ title: "Can't paste images here", body: "Install wl-clipboard (or xclip), or drop the image on the chat", level: "warning", timeout: 5000 });
      else if (got) this.addFiles([path], cx);
    });
  }

  resetPaging() {
    this.pg = { lo: 0, hi: 1, base: null, step: null };
  }

  // Moving the window takes two frames so the page being read never jumps. The window is positioned
  // from the bottom (`off`), so a change at the top never moves it and a change at the bottom moves
  // it by exactly the height that changed. Each step changes one side only; the content's size
  // callback measures it and then runs the next step (pagingMeasured).
  //   up:   1) add the page above (top)        2) drop the bottom page (off shrinks by its height)
  //   down: 1) add the page below (bottom, off grows by its height)   2) drop the top page
  pageUp(cx) {
    const pg = this.pg;
    if (pg.step || this.hiddenEarlier <= 0) return;
    pg.hi += 1;
    pg.step = "up-drop";
    this.earlier = true; // top change: keep off
    this.cacheShown(cx);
    this.pagingFallback(cx);
  }

  // A tall window can hold more than the two pages: while the content is shorter than the view and
  // earlier messages are hidden, add the page above without dropping one (reading up would do the
  // same, but the reader shouldn't see an empty top first). At the top of what the log gave, read
  // further back.
  fillView(cx) {
    const pg = this.pg;
    if (pg.step || pg.lo !== 0 || this.searching || this.contentH <= 0 || this.viewH <= 0 || this.contentH >= this.viewH) return;
    if (this.hiddenEarlier > 0) {
      pg.hi += 1;
      pg.step = "fill";
      this.earlier = true; // top change: keep off
      this.cacheShown(cx);
      this.pagingFallback(cx);
      cx.notify();
    } else if (this.truncated && !this.historyLoading) this.loadEarlier(cx);
  }

  pageDown(cx) {
    const pg = this.pg;
    if (pg.step || pg.lo <= 0) return;
    pg.lo -= 1;
    pg.step = "down-drop";
    this.pgAdjust = true; // bottom change: off follows it
    this.cacheShown(cx);
    this.pagingFallback(cx);
  }

  // The size callback only runs when the height changes; a step that changes nothing (an empty page)
  // would wait forever, so each step also moves on by itself after a moment.
  pagingFallback(cx) {
    const step = this.pg.step;
    cx.timer.after(400, (cx2) => { if (this.pg.step === step) { this.pagingMeasured(cx2); cx2.notify(); } });
  }

  // Called from the content's size callback after a step's change is measured.
  pagingMeasured(cx) {
    const pg = this.pg;
    // A page is dropped only once the view has left it. A short page above (a few rows, or rows not
    // laid out yet) left the view still partly in the bottom page; dropping it then pulled `off` below
    // zero and the view jumped a page. Keeping one more page instead costs only a few rows.
    if (pg.step === "up-drop") {
      if (this.viewInRows(this.loRows, Infinity)) { pg.step = null; this.fillView(cx); cx.notify(); return; }
      pg.lo += 1; pg.step = "settle"; this.pgAdjust = true; this.pagingFallback(cx); cx.notify();
    }
    else if (pg.step === "down-drop") {
      if (this.viewInRows(0, this.upperRows)) { pg.step = null; this.fillView(cx); cx.notify(); return; }
      pg.hi -= 1; pg.step = "settle"; this.earlier = true; this.pagingFallback(cx); cx.notify();
    }
    else if (pg.step === "settle" || pg.step === "fill") { pg.step = null; if (cx) this.fillView(cx); }
  }

  // Whether the view shows any of the drawn rows [from, to) (indexes into the last frame's rows), from
  // their measured heights. Unmeasured rows count as in view, so nothing is dropped on a guess.
  viewInRows(from, to) {
    const order = this.rowOrder ?? [];
    if (!this.contentH || !this.viewH || !order.length) return false;
    let y = 24 + (this.rowLoading ? LOADING_H : 0); // content padding and the loading line above the rows
    let top = null, bottom = null;
    for (let i = 0; i < order.length; i++) {
      const h = this.rowH?.get(order[i]);
      if (h == null) { if (i >= from && i < to) return true; continue; }
      y += this.rowGap?.get(order[i]) ?? 0;
      if (i === from) top = y;
      y += h;
      if (i < to) bottom = y;
    }
    if (top == null || bottom == null || bottom <= top) return false;
    // Rows are measured from the content's top; the view shows [contentH - off - viewH, contentH - off].
    const viewTop = this.contentH - this.off - this.viewH, viewBottom = this.contentH - this.off;
    return top < viewBottom && bottom > viewTop;
  }

  // The drawn rows in two groups, one per page; the lower one's height tells where the boundary is.
  pageGroups(split, rows) {
    return [
      v_flex().id("page-upper").w_full().children(rows.slice(0, split)),
      v_flex().id("page-lower").w_full().children(rows.slice(split))
        .on_size_change((size) => { this.lowerH = size.height; }),
    ];
  }

  // Paging follows the reader into a page: once the whole view is inside the upper page while
  // scrolling up (the bottom page is out of sight), page up (CD → BC); once it is inside the lower page
  // while scrolling down, page down (AB → BC). Nothing visible disappears, and right after a move the
  // view sits in the other page, so it can't bounce back. The very top or bottom of the window also
  // pages, for pages shorter than the view. dy > 0 scrolls up (toward older messages).
  pageByScroll(cx, dy) {
    if (this.pg.step || this.contentH <= 0 || !dy) return;
    const boundary = (this.lowerH ?? 0) + 24; // content padding below the lower page
    const top = Math.max(0, this.contentH - this.viewH);
    if (dy > 0 && this.hiddenEarlier > 0 && (this.off > boundary || this.off >= top - 40)) this.pageUp(cx);
    // At the top of what the log has given so far: read further back in the log.
    else if (dy > 0 && this.hiddenEarlier === 0 && this.truncated && this.off >= top - 40) this.loadEarlier(cx);
    else if (dy < 0 && this.pg.lo > 0 && (this.off + this.viewH < boundary || this.off <= 40)) this.pageDown(cx);
  }

  // "↓ Latest": straight back to the newest two pages.
  // Back to the newest message: the last pages, scrolled to the bottom, with no jump or page step pending.
  toLatest() {
    this.resetPaging();
    this.jumpTo = null;
    this.anchorCard = false;
    this.pgAdjust = false;
    this.earlier = false;
    this.off = 0;
  }

  jumpToLatest(cx) {
    this.toLatest();
    cx.notify();
  }

  clamp() {
    this.off = Math.max(0, Math.min(this.off, Math.max(0, this.contentH - this.viewH)));
  }

  // Reading earlier messages, what the reader sees must stay put whatever changes around it: a row
  // growing late (its Markdown or an image laid out a frame after it appeared), a page added or
  // dropped, a gap changed, the reply streaming in below. The anchor is the first row in view, found
  // from the last frame's measured rows whenever the reader moved. The content hangs from its bottom,
  // so a change above the anchor moves nothing; one in the anchor or below it moves `off` with it
  // (here for rows removed, in rowSized for rows that grew). Without an anchor (a row not measured
  // yet) the content's size callback keeps the old rule.
  anchorRows(order, gaps, loading) {
    const prev = this.rowOrder ?? [];
    this.rowH ??= new Map();
    if (this.off !== this.anchorOff || !prev.includes(this.anchorKey)) {
      this.anchorOff = this.off;
      this.anchorKey = null;
      const viewTop = this.contentH - this.off - this.viewH;
      let y = 24 + (this.rowLoading ? LOADING_H : 0);
      for (const k of prev) {
        const h = this.rowH.get(k);
        if (h == null) { this.anchorKey = null; break; }
        y += (this.rowGap?.get(k) ?? 0) + h;
        this.anchorKey = k;
        if (y > viewTop) break;
      }
    }
    const anchored = (this.off > 0 || this.anchorCard || this.pgAdjust) && this.contentH > 0 && this.viewH > 0;
    const before = prev.indexOf(this.anchorKey);
    const now = order.indexOf(this.anchorKey);
    this.ledger = anchored && before >= 0 && now >= 0;
    if (this.ledger) {
      const kept = new Set(order);
      // The content hangs from its bottom, so only what changes below the anchor's top moves `off`:
      // rows removed after it, gaps changed after it (a change above it, the loading line included, doesn't).
      prev.forEach((k, i) => { if (i > before && !kept.has(k)) this.off -= (this.rowH.get(k) ?? 0) + (this.rowGap?.get(k) ?? 0); });
      order.forEach((k, i) => { if (i > now && this.rowGap?.has(k)) this.off += gaps.get(k) - this.rowGap.get(k); });
      this.off = Math.max(0, this.off);
      this.anchorOff = this.off;
    }
    const kept = new Set(order);
    for (const k of prev) if (!kept.has(k)) this.rowH.delete(k);
    this.rowOrder = order;
    this.rowGap = gaps;
    this.rowIndex = new Map(order.map((k, i) => [k, i]));
    this.anchorIdx = now;
    this.rowLoading = loading;
  }

  // A row's measured height. A change in the anchor or below it moves `off` with it.
  rowSized(key, h, cx) {
    this.rowH ??= new Map();
    const old = this.rowH.get(key) ?? 0;
    this.rowH.set(key, h);
    if (!this.ledger || h === old) return;
    const i = this.rowIndex?.get(key);
    if (i != null && i >= this.anchorIdx) { this.off = Math.max(0, this.off + h - old); this.anchorOff = this.off; cx.notify(); }
  }

  // ---- drawing ----

  chip(id, label, selected, action, t) {
    return div().id(id).px(10).py(5).rounded(8).cursor_pointer().text_size(12).border_1()
      .border_color(selected ? t.accent : t.border).bg(selected ? t.selected : t.surface)
      .text_color(selected ? t.foreground : t.muted).hover((s) => s.bg(t.hover)).on_click(action).child(label);
  }

  button(id, text, action, t, primary) {
    return div().id(id).flex_none().px(10).py(5).rounded(8).cursor_pointer().text_size(12)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.opacity(0.85)).on_click(action).child(text);
  }

  img(ref, t, maxW = 540, maxH = 390) {
    const c = this.images[ref];
    if (!c || typeof c === "string") {
      return div().w(120).h(80).rounded(8).bg(t.raised).flex().items_center().justify_center()
        .text_size(11).text_color(t.dim).child(c === "failed" ? "image" : "…");
    }
    const k = Math.min(1, maxW / c.w, maxH / c.h);
    const width = Math.round(c.w * k), height = Math.round(c.h * k);
    return div().id(`img-${ref}`).w(width + 2).h(height + 2).flex_none().cursor_pointer().rounded(8).overflow_hidden().border_1().border_color(t.border)
      .on_click(() => openOverlay({ mod: "slack-chat-file", kind: "window",
        key: `chat-image-${ref}`, width: 900, height: 680, frame: "none",
        props: { image: c.rel, imagePath: c.abs, imageWidth: c.w, imageHeight: c.h, title: c.abs.split("/").pop() } }))
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        const at = e?.position ? { x: Math.round(e.position.x), y: Math.round(e.position.y) } : undefined;
        openOverlay({ mod: "slack-chat-file", kind: "popup", width: 46, height: 46, frame: "none", at,
          props: { imageMenu: true, image: c.rel, imagePath: c.abs } });
      })
      .child(image(c.rel).w(width).h(height).rounded(7));
  }

  openFilePreview(url, cx, change = null, changes = null, collapseOthers = false) {
    const pane = this.myPane(), term = this.terminal();
    const key = previewKey(pane);
    const target = fileLink(url, term?.foreground?.cwd ?? term?.cwd ?? pane?.cwd, Boolean(change));
    if (!target || !key) { if (!change) cx.open_url(url); return; }
    const pages = shared("chat.preview") ?? {};
    setShared("chat.preview", {...pages, [key]: {...target, on: machineOf(pane.terminal), change,
      changes: changes?.map(file => ({...file, file: fileLink(file.path, term?.foreground?.cwd ?? term?.cwd ?? pane?.cwd, true)?.file ?? file.path})) ?? null,
      mode: change ? "diff" : /\.(md|markdown|mdown)$/i.test(target.file) ? "preview" : "source",
      collapseOthers, revision: Date.now()}});
    cx.spawn(async () => {
      try {
        const current = layout();
        const find = (node, id) => node?.id === id ? node : (node?.children ?? []).map(child => find(child, id)).find(Boolean);
        if (!find(current, "chat-preview")) await herdr("layout.set", {layout: previewLayout(current)});
        else {
          await herdr("layout.select", {stack: "panel-body", child: "chat-preview"});
          await herdr("layout.show", {id: "panel"});
        }
      }
      catch(error) { notify({title:"Could not open file preview",body:String(error?.message ?? error),level:"error"}); }
    });
  }

  // literal: HTML tags in the text show as typed (the person's messages) instead of being taken as HTML,
  // which hid a tag someone typed.
  markdown(id, text, literal = false) {
    const view = this.markdownView(id, text, literal);
    const links = linksIn(text);
    if (!links.length) return view;
    // The root opens the menu where the pointer is (it knows the chat's own coordinates); this
    // press only says which links. TextView doesn't tell which link is under the pointer.
    return div().id(`${id}-links`).w_full().min_w(0)
      .on_mouse_down("right", () => { this.linkMenuPending = { links, at: Date.now() }; this.rightPressAt = Date.now(); })
      .on_mouse_down("left", () => { this.leftPressAt = Date.now(); })
      .child(view);
  }

  // TextView reports a right-click on a link as a link click too: that one opens the menu, not the link.
  linkClick(url, cx) {
    const right = this.rightPressAt ?? 0;
    if (Date.now() - right < 1500 && right > (this.leftPressAt ?? 0)) { this.rightPressAt = 0; return; }
    this.openFilePreview(url, cx);
  }

  markdownView(id, text, literal) {
    const raw = (key, value) => TextView.markdown(key, value).selectable(true).when(literal, (v) => v.raw_html(false))
      .on_link_click((url, cx) => this.linkClick(url, cx));
    if (!text.includes("|")) return raw(id, text);
    const parts = splitMarkdownTables(text);
    if (!parts.some(part => part.table)) return raw(id, text);
    const t = theme();
    return v_flex().w_full().gap(8).children(parts.map((part, index) => part.table
      ? renderTable(`${id}-${index}`, part.table, t, settings().dark, raw)
      : raw(`${id}-${index}`, part.md)));
  }

  // Right-click on a message with links: open one (as a click does) or copy it.
  openLinkMenu(e, cx) {
    const p = this.linkMenuPending;
    this.linkMenuPending = null;
    if (p && Date.now() - p.at < 1000) {
      const at = e.local_position ?? e.position;
      this.linkMenu = { links: p.links.slice(0, 8), x: at.x, y: at.y, w: e.bounds?.width ?? null, h: e.bounds?.height ?? null };
      cx.stop_propagation();
      cx.notify();
    } else if (this.linkMenu) { this.linkMenu = null; cx.notify(); }
  }

  linkMenuView(t) {
    const m = this.linkMenu;
    const W = 300, PAD = 5, ROW = 28, HEAD = 24;
    const act = (link, open, cx) => {
      this.linkMenu = null;
      if (open) this.openFilePreview(link.url, cx);
      else copyText(link.url).then((ok) => notify(ok ? { title: "링크를 복사했어요", body: link.url, timeout: 1800 }
        : { title: "No clipboard tool", body: "Install wl-clipboard or xclip to copy", level: "warning", timeout: 4000 }));
      cx.notify();
    };
    const press = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const item = (id, text, action) => press(h_flex().id(id).h(ROW).flex_none().px(10).items_center().rounded(5).cursor_pointer()
      .text_size(13).text_color(t.foreground).hover((s) => s.bg(t.accent).text_color(t.accent_foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text));
    const pill = (id, text, action) => press(div().id(id).flex_none().px(8).py(2).rounded(4).cursor_pointer()
      .text_size(12).text_color(t.foreground).bg(t.raised).hover((s) => s.bg(t.accent).text_color(t.accent_foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text));
    const one = m.links.length === 1;
    const height = PAD * 2 + (one ? HEAD + ROW * 2 : ROW * m.links.length);
    const x = Math.max(4, m.w ? Math.min(m.x, m.w - W - 4) : m.x);
    const y = Math.max(4, m.h && m.y + height > m.h - 4 ? m.y - height : m.y);
    const body = one
      ? [div().h(HEAD).flex_none().px(10).flex().items_center().text_size(11.5).text_color(t.dim).truncate().child(m.links[0].url),
        item("link-open", "링크 열기", (cx) => act(m.links[0], true, cx)),
        item("link-copy", "링크 복사", (cx) => act(m.links[0], false, cx))]
      : m.links.map((link, i) => h_flex().id(`link-${i}`).h(ROW).flex_none().px(10).gap(6).items_center().rounded(5)
        .hover((s) => s.bg(t.hover)).tooltip(link.url)
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(link.label))
        .child(pill(`link-open-${i}`, "열기", (cx) => act(link, true, cx)))
        .child(pill(`link-copy-${i}`, "복사", (cx) => act(link, false, cx))));
    return v_flex().id("link-menu").absolute().left(x).top(y).w(W).p(PAD).rounded(8)
      .bg(t.popover).border_1().border_color(t.border).shadow_lg()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_down_out((e, cx) => { if (e.button !== "right" && this.linkMenu) { this.linkMenu = null; cx.notify(); } })
      .children(body);
  }

  attachmentPreview(attachment, index, t) {
    return div().relative()
      .child(attachment.image ? this.img(attachment.image.ref, t, 144, 108)
        : div().px(10).py(8).rounded(8).bg(t.raised).text_size(11.5).child(attachment.name))
      .child(div().id(`rm-${index}`).absolute().top(-6).right(-6).size(18).rounded_full().flex().items_center().justify_center()
        .bg(t.foreground).text_color(t.background).text_size(11).cursor_pointer().hover(style => style.opacity(0.8))
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((_event, cx) => {
          cx.stop_propagation();
          this.attach = this.attach.filter(file => file !== attachment);
          cx.notify();
        }).child("×"));
  }

  entry(e, t, last, nextKind = null) {
    if (e.kind === "error") return v_flex().w_full().gap(6).px(12).py(10).rounded(10)
      .border_1().border_color(t.blocked).bg(t.surface)
      .child(div().text_size(12.5).font_semibold().text_color(t.blocked).child(e.usage ? "Usage limit reached" : "Agent error"))
      .child(div().text_size(13).child(this.markdown(`error-${e.key}`, e.text)));
    if (e.kind === "changes") return this.changeBlock(e, t);
    if (e.kind === "user") {
      // Let actual text layout size the bubble, capped by the panel width.
      const side = Math.max(18, Math.round((this.width - 900) / 2) + 16);
      const max = Math.max(120, Math.floor((this.width - 2 * side) * 0.70));
      // On hover, Copy and Edit (back into the message box to change and send
      // again) under the bubble, in a row that's always there.
      const on = this.hovered === e.key && Boolean(e.text);
      return v_flex().id(`row-${e.key}`).w_full().items_start().gap(4).on_hover(this.hover(e.key))
        .when(Boolean(e.from), (el) => el.child(div().text_size(11).text_color(t.dim).child(`hc · ${e.from}`)))
        .when(e.images.length > 0, el => el.child(h_flex().max_w(max).flex_wrap().justify_start().gap(6)
          .children(e.images.map(i => this.img(i.ref, t, Math.min(160, max), 112)))))
        .when(Boolean(e.files?.length), el => el.child(h_flex().max_w(max).flex_wrap().justify_start().gap(6)
          .children(e.files.map(file => h_flex().max_w(max).min_w(0).gap(8).px(12).py(8).rounded(8).bg(t.raised).tooltip(file.path)
            .child(svg("mods/slack-chat/icons/attachment.svg").size(16).flex_none().text_color(t.muted))
            .child(v_flex().min_w(0).gap(2)
              .child(div().truncate().text_size(12).child(file.name))
              .when(Number.isFinite(file.bytes), el => el.child(div().text_size(10.5).text_color(t.dim)
                .child(file.bytes < 1024 ? `${file.bytes} B` : `${Math.round(file.bytes / 1024)} KB`))))))))
        .when(Boolean(e.text), el => el.child(v_flex().w_full().min_w(0).text_size(15).line_height("22px").text_color(t.foreground)
          .child(this.markdown(e.key, keepBreaks(emojify(unwrapPasted(e.text))), true))))
        .when(!this.slackLook, (col) => col.child(h_flex().h(20).gap(4).when(on, (el) => el
          .child(this.tinyButton(`copyu-${e.key}`, this.copied === `u-${e.key}` ? "check" : "copy", "Copy", (_e, cx) => this.copyOut(unwrapPasted(e.text), `u-${e.key}`, cx), t))
          .child(this.tinyButton(`edit-${e.key}`, "edit", "Edit and send again", (_e, cx) => { this.input.set_value(""); this.input.replace(unwrapPasted(e.text)); this.input.focus(); cx.notify(); }, t)))));
    }
    if (e.kind === "assistant") {
      // On hover, Copy for the whole reply, in a row under it that's always there.
      return v_flex().id(`row-${e.key}`).w_full().relative().gap(6).text_size(14.5).line_height("24px").on_hover(this.hover(e.key))
        .child(this.reply(e, t))
        .when(this.slackLook && Boolean(this.replyLink(e, t)), (row) => row.child(this.replyLink(e, t)))
        .when(!this.slackLook && nextKind !== "tools" && nextKind !== "changes", row => row.child(this.replyCopy(e, t)));
    }
    if (e.kind === "thinking") return this.thinkingView(e, t, last);
    if (e.kind === "notice") {
      const at = new Date(e.timestamp);
      const time = Number.isFinite(at.getTime()) ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : null;
      return h_flex().w_full().gap(5).py(2).items_center().text_size(11.5).text_color(t.dim)
        .child(div().min_w(0).truncate().tooltip(e.detail ?? e.text).child(e.text))
        .when(Boolean(time), el => el.child(div().flex_none().child(`· ${time}`)));
    }
    if (e.kind === "question") return this.questionCard(e, t);
    if (e.kind === "card") return this.card(e, t);
    if (e.kind === "output") return this.plainOutput(`out-${e.key}`, e.text, t, Boolean(e.error));
    if (e.kind === "note") {
      const text = e.text.length > 400 ? e.text.slice(0, 400) + "…" : e.text;
      const note = h_flex().w_full().justify_center().child(
        h_flex().gap(8).px(10).py(3).rounded(8).bg(t.surface).text_size(11.5).text_color(t.dim).child(text)
          .when(Boolean(e.summary), (el) => el.child(div().id(`sum-${e.key}`).cursor_pointer().text_color(t.accent)
            .hover((s) => s.underline())
            .on_click((_e, cx) => { this.summaryOpen = this.summaryOpen === e.key ? null : e.key; cx.notify(); })
            .child(this.summaryOpen === e.key ? "Hide summary" : "Show summary"))));
      if (!e.summary || this.summaryOpen !== e.key) return note;
      return v_flex().w_full().gap(8).child(note).child(div().w_full().px(16).py(12).rounded(12).border_1()
        .border_color(t.border).bg(t.surface).text_size(13).child(this.markdown(`summary-${e.key}`, e.summary)));
    }
    return this.tools(e, t, last);
  }

  // My name in messages; the Slack layout's profile (slack.profile) can change it.
  discordUser() {
    const mine = shared("slack.demo")?.profile ?? (shared("layout") === "slack" ? shared("slack.profile")?.name : null);
    return mine || String(home() ?? "").split("/").pop() || "me";
  }

  discordUserImage() {
    if (shared("slack.demo")) return null; // demo mode (mods/slack/demo.js): no picture
    return shared("layout") === "slack" ? shared("slack.profile")?.image ?? null : null;
  }

  replyCopy(e, t) {
    return h_flex().h(18).gap(4).when(this.hovered === e.key && e.key !== "streaming", (el) => el
      .child(this.tinyButton(`copya-${e.key}`, this.copied === `a-${e.key}` ? "check" : "copy", "Copy reply", (_e, cx) => this.copyOut(e.text, `a-${e.key}`, cx), t).size(18))
      .when(this.slackLook, (row) => row.child(div().id(`thread-${e.key}`).h(18).px(6).flex().items_center().gap(4).rounded(4).cursor_pointer()
        .text_size(12).text_color(t.dim).hover((s) => s.bg(t.raised).text_color(t.foreground))
        .on_click((_ev, cx) => this.openReplyThread(e, cx)).child("🧵 스레드에서 답장"))));
  }

  thinkingView(e, t, last) {
    const id = `think-${e.key}`, open = this.open.has(id);
    const working = last && this.terminal()?.status === "working";
    return v_flex().w_full().min_w(0)
      .child(h_flex().id(id).px(4).py(3).gap(8).items_center().cursor_pointer().text_color(t.dim)
        .hover(s => s.text_color(t.muted))
        .on_click((_e, cx) => this.toggleCard(id, cx, open))
        .child(svg(`mods/slack-chat/icons/${open ? "chevron-down" : "chevron"}.svg`).size(12).flex_none())
        .child(div().flex_none().text_size(12).child(working ? "Thinking…" : "Thought process"))
        .when(!open, el => el.child(div().flex_1().min_w(0).truncate().text_size(12).child(summaryLine(e.text)))))
      .when(open, el => el.child(div().mt(4).pl(12).border_l(2).border_color(t.border).text_size(12.5).line_height("20px").text_color(t.muted)
        .child(this.markdown(`think-md-${e.key}`, e.text))));
  }

  // Render terminal output as selectable literal text, without Markdown's
  // fenced-code frame/language badge. Long output expands explicitly.
  toggleCard(key, cx, open = this.open.has(key)) {
    open ? this.open.delete(key) : this.open.add(key);
    this.anchorCard = true;
    cx.notify();
  }

  plainOutput(id, text, t, error = false, framed = true) {
    const lines = text.split("\n"), long = lines.length > 12 || text.length > 900;
    const open = this.open.has(`output-${id}`);
    const shown = long && !open ? lines.slice(0, 12).join("\n").slice(0, 900) : text;
    const escaped = shown.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/\t/g, "    ");
    const short = !long && lines.length <= 2;
    return v_flex().w_full().min_w(0).gap(4)
      .child(div().w_full().min_w(0)
        .text_size(!framed ? 12 : short ? 12.5 : 11.5).text_color(error ? t.blocked : t.muted)
        .when(error || (!short && framed), el => el.px(12).py(8).rounded(8).bg(t.surface).border_1().border_color(error ? t.blocked : t.border))
        .when((!short || !framed) && Boolean(settings().font_family), el => el.font_family(settings().font_family))
        .child(TextView.html(id, `<pre>${escaped}</pre>`).selectable(true).text_color(error ? t.blocked : t.muted)
          .when((!short || !framed) && Boolean(settings().font_family), el => el.font_family(settings().font_family))
          .when(!framed, el => el.text_size(12).line_height("18px"))))
      .when(long, el => el.child(div().id(`expand-${id}`).w_auto().flex_none().text_size(11.5).text_color(t.dim).cursor_pointer()
        .hover(style => style.text_color(t.foreground))
        .on_click((_event, cx) => { this.toggleCard(`output-${id}`, cx, open); })
        .child(open ? "Show less" : "Show more")));
  }

  // The context, status and usage cards, as the Claude app draws them.
  card(e, t) {
    const box = (title, sub) => v_flex().w_full().max_w(620).p(14).gap(10).rounded(12).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(8).items_baseline().child(div().text_size(13).font_semibold().child(title))
        .when(Boolean(sub), (el) => el.child(div().text_size(12).text_color(t.dim).child(sub))));
    const bar = (pct, color) => div().w_full().h(6).rounded(3).bg(t.raised)
      .child(div().h_full().rounded(3).bg(color).w(`${Math.max(0, Math.min(100, pct))}%`));
    const row = (k, v) => h_flex().gap(12).text_size(12.5).child(div().w(110).flex_none().text_color(t.muted).child(k)).child(div().flex_1().min_w(0).child(String(v)));
    if (e.loading) return box(e.title ?? (e.card === "usage" ? "Usage" : e.card === "status" ? "Status" : "Context"))
      .child(h_flex().gap(8).text_size(12).text_color(t.muted).child(div().text_color(t.working).frames(SPINNER, 90)).child("Asking Claude…"));
    if (e.error) return box(e.title ?? "Usage").child(div().text_size(12).text_color(t.blocked).child(e.error));
    if (e.card === "context") {
      const COLORS = { "System prompt": t.dim, "System tools": t.muted, "MCP tools": t.ansi2, "MCP server instructions": t.ansi2, "Memory files": t.ansi3,
        "Skills": t.ansi5, "Messages": t.accent, "Custom agents": t.ansi6, "Free space": t.raised, "Autocompact buffer": t.border };
      const used = e.cats.filter((c) => !/deferred|free space|autocompact/i.test(c.name));
      const rest = e.cats.filter((c) => /free space|autocompact/i.test(c.name));
      const line = (c) => h_flex().gap(10).items_center().text_size(12.5)
        .child(div().size(9).rounded(3).flex_none().bg(COLORS[c.name] ?? t.ansi4))
        .child(div().flex_1().text_color(/free|autocompact/i.test(c.name) ? t.muted : t.foreground).child(c.name))
        .child(div().w(60).flex_none().text_color(t.muted).child(c.tokens))
        .child(div().w(48).flex_none().text_color(t.dim).child(`${c.pct}%`));
      return box("Context", e.model)
        .child(h_flex().gap(8).items_baseline().child(div().text_size(20).font_semibold().child(`${e.pct ?? 0}%`))
          .child(div().text_size(12).text_color(t.muted).child(`${e.used ?? "?"} of ${e.max ?? "?"} tokens used`)))
        .child(h_flex().w_full().h(8).rounded(4).overflow_hidden().bg(t.raised)
          .children(used.filter((c) => c.pct > 0).map((c) => div().h_full().bg(COLORS[c.name] ?? t.ansi4).w(`${Math.max(0.6, c.pct)}%`))))
        .child(v_flex().gap(5).children([...used, ...rest].map(line)));
    }
    if (e.card === "info") return this.infoView(e, box, t);
    if (e.card === "status") return box("Status").child(v_flex().gap(6).children(e.rows.map(([k, v]) => row(k, v))));
    if (e.codex !== undefined) return this.codexUsage(e.codex, box, bar, row, t);
    const u = e.usage, rl = u.rate_limits ?? {};
    const money = (m) => m ? `${m.currency === "USD" ? "$" : ""}${(m.amount_minor / 10 ** (m.exponent ?? 2)).toFixed(2)}` : "";
    // The terminal keeps the session's cost to itself; its log has the tokens.
    const models = Object.entries(this.t?.tokens ?? {});
    const k = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n ?? 0);
    const limits = [["Current session", rl.five_hour], ["This week", rl.seven_day], ["This week, Opus", rl.seven_day_opus], ["This week, Sonnet", rl.seven_day_sonnet]]
      .filter(([, v]) => v && typeof v.utilization === "number");
    const tips = u.behaviors?.day?.recommendations ?? [];
    return box("Usage", u.subscription_type ? `${u.subscription_type} plan` : null)
      .child(v_flex().gap(6)
        .when(!models.length, (el) => el.child(row("This session", "nothing yet")))
        .children(models.map(([m, x]) => row(modelName(this.current().cat?.models, m) || m, `${k(x.input)} tokens in · ${k(x.output)} out`))))
      .children(limits.map(([name, v]) => {
        const used = Math.max(0, Math.min(100, Math.round(v.utilization))), left = 100 - used;
        return v_flex().gap(4)
          .child(h_flex().text_size(12.5).child(div().flex_1().child(name)).child(div().text_color(t.muted).child(`${left}% left${v.resets_at ? ` · resets ${new Date(v.resets_at * (v.resets_at < 1e12 ? 1000 : 1)).toLocaleString()}` : ""}`)))
          .child(bar(left, used >= 90 ? t.blocked : t.accent));
      }))
      .when(Boolean(rl.spend?.enabled), (el) => el.child(v_flex().gap(4)
        .child(h_flex().text_size(12.5).child(div().flex_1().child("Usage credits")).child(div().text_color(t.muted).child(`${money(rl.spend.used)} of ${money(rl.spend.limit)} · ${rl.spend.percent}%`)))
        .child(bar(rl.spend.percent, rl.spend.severity === "normal" ? t.accent : t.blocked))))
      .when(tips.length > 0, (el) => el.child(v_flex().gap(4).pt(2)
        .child(div().text_size(11.5).font_semibold().text_color(t.dim).child("Today's tips"))
        .children(tips.map((r) => div().text_size(12).text_color(t.muted).child(`${r.title}${r.detail ? ` — ${r.detail}` : ""}`)))));
  }

  infoView(e, box, t) {
    const small = (id, label, action) => div().id(id).flex_none().px(8).py(3).rounded(6).cursor_pointer().bg(t.raised).text_size(11.5)
      .hover((s) => s.bg(t.hover)).on_click(action).child(label);
    const STATUS = { connected: t.done, on: t.done, failed: t.blocked, "needs login": t.blocked, disabled: t.dim, off: t.dim, pending: t.working };
    return box(e.title)
      .when(Boolean(e.note), (el) => el.child(div().text_size(12).text_color(t.muted).child(e.note)))
      .children(e.sections.filter((x) => x.rows.length).map((sec, si) => v_flex().gap(2)
        .when(Boolean(sec.title), (el) => el.child(div().pt(4).text_size(11).font_semibold().text_color(t.dim).child(sec.title)))
        .children(sec.rows.slice(0, 80).map((r, ri) => h_flex().id(`info-${e.key}-${si}-${ri}`).px(8).py(6).gap(10).items_center().rounded(8)
          .when(Boolean(r.run), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(r.run))
          .child(v_flex().flex_1().min_w(0)
            .child(div().text_size(12.5).font_medium().truncate().child(r.label))
            .when(Boolean(r.detail), (el) => el.child(div().text_size(11.5).text_color(t.muted).truncate().child(r.detail))))
          .when(Boolean(r.status), (el) => el.child(h_flex().flex_none().gap(5).items_center().text_size(11.5).text_color(t.muted)
            .child(div().size(7).rounded_full().bg(STATUS[r.status] ?? t.dim)).child(r.status)))
          .children((r.actions ?? []).map(([label, run], ai) => small(`ia-${e.key}-${si}-${ri}-${ai}`, label, run)))))))
      .when(e.buttons.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().pt(2)
        .children(e.buttons.map(([label, run], i) => this.button(`ib-${e.key}-${i}`, label, run, t)))));
  }

  // Codex's usage: its spend limit and rate-limit windows, and this session's tokens.
  codexUsage(l, box, bar, row, t) {
    const k = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n ?? 0);
    const when = (s) => s ? ` · resets ${new Date(s * 1000).toLocaleDateString()}` : "";
    const ind = l?.individualLimit ?? l?.individual_limit;
    const windows = [["Short window", l?.primary], ["Weekly", l?.secondary]].filter(([, w]) => w && typeof (w.usedPercent ?? w.used_percent) === "number");
    const models = Object.entries(this.t?.tokens ?? {});
    return box("Usage", l?.planType ?? l?.plan_type ? `${l.planType ?? l.plan_type} plan` : null)
      .child(v_flex().gap(6)
        .when(!models.length, (el) => el.child(row("This session", "nothing yet")))
        .children(models.map(([m, x]) => row(modelName(this.current().cat?.models, m) || m, `${k(x.input)} tokens in · ${k(x.output)} out`))))
      .when(Boolean(ind), (el) => {
        const used = Number(ind.used), limit = Number(ind.limit), pct = limit ? Math.round(100 * used / limit) : 100 - (ind.remainingPercent ?? 0);
        return el.child(v_flex().gap(4)
          .child(h_flex().text_size(12.5).child(div().flex_1().child("Spend limit"))
            .child(div().text_color(t.muted).child(`$${used.toFixed(2)} of $${limit.toFixed(2)} · ${pct}%${when(ind.resetsAt)}`)))
          .child(bar(pct, pct >= 90 ? t.blocked : t.accent)));
      })
      .children(windows.map(([name, w]) => {
        const used = Math.max(0, Math.min(100, Math.round(w.usedPercent ?? w.used_percent))), left = 100 - used;
        return v_flex().gap(4)
          .child(h_flex().text_size(12.5).child(div().flex_1().child(name)).child(div().text_color(t.muted).child(`${left}% left${when(w.resetsAt ?? w.resets_at)}`)))
          .child(bar(left, used >= 90 ? t.blocked : t.accent));
      }))
      .when(!l, (el) => el.child(div().text_size(12).text_color(t.muted).child("Codex didn't report its limits.")));
  }

  tools(e, t, last) {
    const open = this.open.has(e.key);
    const running = last && e.items.some((i) => i.result === null) && this.terminal()?.status === "working";
    const described = e.items.map(toolDetails);
    const visible = described.filter(item => item.name !== "Wait" || item.error || item.result === null);
    const items = visible.length ? visible : described;
    if (items.length === 1) return this.tool(e.key, items[0].id ?? 0, items[0], t);
    const commands = items.every(item => item.name === "Bash" || item.name === "Wait");
    const label = commands ? running ? "Running commands" : "Ran commands" : toolSummary(items, running);
    const thumbs = e.items.flatMap((i) => i.images);
    return v_flex().w_full().gap(6)
      .child(h_flex().id(`tg-${e.key}`).gap(6).items_center().cursor_pointer().text_size(13).text_color(t.dim)
        .hover((s) => s.text_color(t.muted))
        .on_click((_ev, cx) => { this.toggleCard(e.key, cx, open); })
        .child(svg(`mods/slack-chat/icons/${commands ? "terminal" : "edit"}.svg`).size(14).flex_none())
        .child(div().min_w(0).truncate().child(label))
        .child(svg(`mods/slack-chat/icons/${open ? "chevron-down" : "chevron"}.svg`).size(12).flex_none())
        .when(running, (el) => el.child(div().flex_none().text_color(t.working).frames(SPINNER, 90))))
      .when(!open && thumbs.length > 0, (el) => el.child(h_flex().w_full().min_w(0).flex_wrap().pl(16).gap(6).children(thumbs.map((i) => this.img(i.ref, t, 312, 215)))))
      .when(open, (el) => el.children((visible.length ? visible : described).map((i, n) => this.tool(e.key, i.id ?? n, i, t))));
  }

  diffView(id, file, t) {
    const lines = diffLines(file), expanded = this.open.has(`diff-more-${id}`);
    const shown = expanded ? lines : lines.slice(0, 80);
    const colors = { added: t.ansi2, removed: t.ansi1, hunk: t.ansi6, header: t.muted, context: t.foreground };
    const escape = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\t/g, "    ");
    return v_flex().w_full().min_w(0).gap(0).py(6).rounded(8).border_1().border_color(t.border).bg(t.background)
      .children(diffGroups(shown).map((group, index) => div().w_full().min_w(0).px(10)
        .child(TextView.html(`diff-${id}-${index}`, `<pre>${escape(group.text)}</pre>`).selectable(true)
          .text_size(12).line_height("18px").text_color(colors[group.kind])
          .when(Boolean(settings().font_family), el => el.font_family(settings().font_family)))))
      .when(lines.length > 80, el => el.child(div().id(`diff-expand-${id}`).px(10).py(5).text_size(11.5).text_color(t.muted).cursor_pointer()
        .hover(style => style.text_color(t.foreground)).on_click((_event, cx) => this.toggleCard(`diff-more-${id}`, cx))
        .child(expanded ? "Show less" : `Show more (${lines.length - 80} lines)`)));
  }

  openChanges(entry, cx, index = 0) {
    const file = entry.files[index];
    this.openFilePreview(file.path, cx, file, entry.files, !sidebarVisible(layout()));
  }

  changeHover(id, trigger, file, entryKey, t) {
    if (sidebarVisible(layout())) return trigger;
    this.diffHoverGeometry ??= {};
    const side = Math.max(18, Math.round((this.width - 900) / 2) + 16);
    const width = this.changeWidths?.[entryKey] ?? Math.max(200, this.width - 2 * side);
    const geometry = this.diffHoverGeometry[id] ?? {anchor:"top_left", width:width-24, height:320};
    trigger.on_mouse_move((event, cx) => {
      const viewport = this.chatBounds ?? {y:0,height:this.viewH || 600};
      const next = hoverGeometry(event.bounds, viewport, width);
      if (JSON.stringify(next) !== JSON.stringify(this.diffHoverGeometry[id])) { this.diffHoverGeometry[id] = next; cx.notify(); }
    });
    const colors = {added:t.ansi2,removed:t.ansi1,hunk:t.ansi6,header:t.muted,context:t.foreground};
    const escape = text => text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const lines = diffLines(file), groups = diffGroups(lines);
    const content = v_flex().w(geometry.width).max_h(geometry.height).rounded(10).border_1().border_color(t.input).bg(t.popover).shadow_lg().overflow_hidden()
      .on_scroll_wheel((_event,cx) => cx.stop_propagation())
      .child(div().h(36).flex_none().px(12).flex().items_center().text_size(12).font_semibold().child(file.path.split(/[\\/]/).at(-1)))
      .child(v_flex().id(`hover-scroll-${id}`).h(Math.min(Math.max(64,geometry.height-38),Math.max(80,lines.length*18+16))).flex_none().overflow_y_scrollbar().py(8)
        .children(groups.map((group,index) => div().px(10).w_full().min_w(0).flex_none()
          .child(TextView.html(`hover-diff-${id}-${index}`,`<pre>${escape(group.text)}</pre>`).selectable(true).text_size(12).line_height("18px").text_color(colors[group.kind])
            .when(Boolean(settings().font_family),el=>el.font_family(settings().font_family))))));
    return HoverCard.new(`diff-hover-${id}`).w_auto().self_start().flex_none()
      .open_delay(250).close_delay(250).anchor(geometry.anchor).trigger(trigger).content(content);
  }

  changeBlock(entry, t) {
    const overview = changeOverview(entry.files), listKey = `file-list-${entry.key}`;
    const expanded = this.open.has(listKey), files = expanded ? entry.files : entry.files.slice(0,3);
    const stats = (added,removed) => h_flex().gap(6).flex_none().text_size(12.5)
      .when(added!=null,el=>el.child(div().text_color(t.done).child(`+${added}`)))
      .when(removed!=null,el=>el.child(div().text_color(t.ansi1).child(`−${removed}`)));
    const title = div().id(`preview-change-${entry.key}`).w_auto().self_start().flex_none().truncate().text_size(14).font_semibold().cursor_pointer()
      .when(entry.files.length===1,el=>el.hover(style=>style.text_color(t.accent)))
      .on_click((_event,cx)=>this.openChanges(entry,cx))
      .child(entry.files.length===1?`${entry.files[0].operation==='delete'?'Deleted':entry.files[0].operation==='add'?'Added':'Edited'} ${overview.labels[0]}`:`Edited ${entry.files.length} files`);
    const chrome = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(t.chrome) ? `${t.chrome.slice(0,7)}99` : t.chrome;
    let heading = h_flex().id(`change-heading-${entry.key}`).w_full().px(12).py(12).gap(10).items_center()
      .bg(chrome).rounded_t(11).when(entry.files.length===1,el=>el.rounded_b(11))
      .child(div().size(36).flex_none().rounded(10).when(settings().dark,el=>el.bg(t.chrome)).flex().items_center().justify_center()
        .child(svg("mods/slack-chat/icons/edit.svg").size(20).text_color(t.muted)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().w_full()
          .child(entry.files.length===1?this.changeHover(`heading-${entry.key}`,title,entry.files[0],entry.key,t):title)
          .child(div().flex_1()))
        .child(stats(overview.added,overview.removed)))
      .child(div().id(`diff-toggle-${entry.key}`).flex_none().h(28).px(12).rounded_full().border(0.5)
        .border_color(settings().dark?t.input:t.border).flex().items_center().justify_center()
        .cursor_pointer().text_size(12).text_color(t.foreground)
        .hover(style=>style.text_color(t.accent)).on_click((_event,cx)=>this.openChanges(entry,cx)).child("View changes"));
    return v_flex().w_full().min_w(0).rounded(12).border(0.5).border_color(t.border).overflow_hidden()
      .on_size_change((size,cx)=>{this.changeWidths??={};if(this.changeWidths[entry.key]!==size.width){this.changeWidths[entry.key]=size.width;cx.notify();}})
      .child(heading)
      .when(entry.files.length>1,el=>el.child(v_flex().border_t(settings().dark ? 1 : 0.5).border_color(t.border)
        .children(files.map((file,index)=>{
          const id=`${entry.key}-${index}`;
          const row=h_flex().id(`file-${id}`).px(12).py(8).gap(8).items_center()
            .when(index===files.length-1&&(entry.files.length<=3||expanded),el=>el.rounded_b(11))
            .child(this.changeHover(id,div().w_auto().min_w(0).flex_none().truncate().text_size(13).cursor_pointer()
              .hover(style=>style.text_color(t.accent)).on_click((_event,cx)=>this.openChanges(entry,cx,index))
              .child(overview.labels[index]),file,entry.key,t))
            .child(div().flex_1())
            .child(stats(file.added,file.removed));
          return row;
        }))))
      .when(entry.files.length>3,el=>el.child(h_flex().id(`more-${entry.key}`).px(12).py(9).gap(8).items_center().border_t(settings().dark ? 1 : 0.5).border_color(t.border).rounded_b(11).cursor_pointer()
        .hover(style=>style.bg(t.hover)).text_size(12.5).on_click((_event,cx)=>this.toggleCard(listKey,cx))
        .child(expanded?"Show fewer files":`Show ${entry.files.length-3} more files`).child(div().child(expanded?"▴":"▾"))));
  }

  shellDetails(id, item, t, running) {
    const command = typeof item.displayInput === "string" ? item.displayInput : item.input?.cmd ?? item.input?.command ?? item.summary;
    const pendingOutput = item.sessionId != null && item.exitCode == null;
    return v_flex().w_full().min_w(0).mt(6).px(12).py(10).gap(8).rounded(12)
      .border(0.5).border_color(t.input).bg(t.surface)
      .child(div().text_size(12).text_color(t.muted).child("Shell"))
      .child(this.plainOutput(`${id}-command`, `$ ${command ?? ""}`, { ...t, muted: t.foreground }, false, false))
      .when(Boolean(item.result?.trim()), el => el.child(div().w_full().min_w(0).pt(8).border_t(1).border_color(t.border)
        .child(this.plainOutput(`${id}-shell-output`, item.result, t, false, false))))
      .child(h_flex().justify_end().text_size(11.5).text_color(t.dim)
        .child(item.error ? `Finished${item.exitCode != null ? ` · exit ${item.exitCode}` : ""}`
          : running ? "Running…" : pendingOutput ? "Output pending" : item.result === null ? "Pending" : "✓ Success"));
  }

  planView(id, i, t) {
    return v_flex().id(`${id}-plan`).w_full().min_w(0).mt(6).px(12).py(10).gap(6).rounded(12).border(0.5).border_color(t.input).bg(t.surface)
      .when(Boolean(i.planExplanation), el => el.child(div().text_size(12).text_color(t.muted).child(i.planExplanation)))
      .children(i.todos.map(todo => {
        const done = todo.status === "completed";
        const active = todo.status === "in_progress";
        return h_flex().gap(8).items_center().text_size(12.5)
          .child(div().flex_none().w(14).text_color(done ? t.done : active ? t.accent : t.dim)
            .child(done ? "✓" : active ? "▸" : "○"))
          .child(div().flex_1().min_w(0)
            .when(done, d => d.text_color(t.dim).line_through())
            .when(active, d => d.font_medium().text_color(t.foreground))
            .when(!done && !active, d => d.text_color(t.muted))
            .child(active && todo.activeForm ? todo.activeForm : todo.text));
      }));
  }

  tool(key, n, i, t) {
    i = i.changes ? i : toolDetails(i);
    const id = `tool-${key}-${n}`, open = this.open.has(id);
    const running = i.result === null && this.terminal()?.status === "working";
    const isPlan = i.name === "Plan" && Boolean(i.todos?.length);
    return v_flex().w_full().min_w(0)
      .child(h_flex().id(id).px(4).py(3).gap(8).items_center().cursor_pointer().text_color(t.muted)
        .hover(style => i.name === "Bash" ? style.text_color(t.foreground) : style.bg(t.hover))
        .on_click((_event, cx) => { this.toggleCard(id, cx, open); })
        .child(svg(`mods/slack-chat/icons/${i.name === "Edit" ? "edit" : i.name === "Bash" || i.name === "Wait" ? "terminal" : i.name === "Plan" ? "scroll" : /search|grep|glob/i.test(i.name) ? "search" : "plug"}.svg`).size(14).flex_none())
        .child(div().flex_none().text_size(12.5).child(i.name === "Edit" ? i.error ? "Edit" : i.result === null ? "Editing" : "Edited" : i.name === "Bash" ? i.result === null ? "Running" : "Ran" : i.name))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(i.name === "Bash" ? commandPreview(i.displayInput ?? i.summary) : summaryLine(i.summary)))
        .when(i.changes?.length === 1 && i.changes[0].added != null && !i.error, el => el
          .child(div().text_size(11.5).text_color(t.done).child(`+${i.changes[0].added}`))
          .child(div().text_size(11.5).text_color(t.ansi1).child(`−${i.changes[0].removed ?? 0}`)))
        .when(running, el => el.child(div().text_size(12).text_color(t.dim).frames(SPINNER, 90)))
        .when(!running && i.result === null, el => el.child(div().text_size(11).text_color(t.dim).child("Pending")))
        .child(svg(`mods/slack-chat/icons/${open ? "chevron-down" : "chevron"}.svg`).size(12).flex_none()))
      .when(open && isPlan, el => el.child(this.planView(id, i, t)))
      .when(open && i.name === "Bash", el => el.child(this.shellDetails(id, i, t, running)))
      .when(open && !isPlan && i.name !== "Bash", el => el.child(v_flex().w_full().min_w(0).mt(6).px(12).py(10).gap(8)
        .rounded(12).border(0.5).border_color(t.input).bg(t.surface)
        .when(i.input != null, row => row.child(v_flex().gap(4)
          .child(div().text_size(11).text_color(t.dim).child("Input"))
          .child(this.plainOutput(`${id}-input`, typeof i.displayInput === "string" ? i.displayInput
            : i.displayInput?.command ?? i.displayInput?.cmd ?? JSON.stringify(i.displayInput, null, 2), t, false, false))))
        .when(Boolean(i.result?.trim()), row => row.child(v_flex().gap(4)
          .child(div().text_size(11).text_color(t.dim).child("Output"))
          .child(this.plainOutput(`${id}-result`, i.result, t, false, false))))
        .when(i.images.length > 0, row => row.child(h_flex().flex_wrap().gap(6)
          .children(i.images.map(image => this.img(image.ref, t, 420, 300)))))))
      .when(open && i.displayInput !== i.input, el => el.child(v_flex().px(12).pb(8).gap(4)
        .child(this.button(`raw-${id}`, this.open.has(`raw-${id}`) ? "Hide raw details" : "Raw details", (_e, cx) => {
          this.toggleCard(`raw-${id}`, cx);
        }, t).w_auto().self_start().bg(t.background).text_color(t.dim).px(0).py(2))
        .when(this.open.has(`raw-${id}`), row => row.child(this.plainOutput(`${id}-raw`,
          typeof i.input === "string" ? i.input : JSON.stringify(i.input, null, 2), t, false, false)))))
      .when(i.images.length > 0 && (!open || i.name === "Bash"), el => el.child(h_flex().px(12).pb(10).flex_wrap().gap(6)
        .children(i.images.map(image => this.img(image.ref, t, 420, 300)))));
  }

  // Model and effort picks, for a new chat or the running one.
  modelChips(prefix, cat, model, effort, pick, t) {
    const efforts = cat?.models.find((m) => m.id === model)?.efforts ?? [];
    const label = (text) => div().w(52).flex_none().pt(5).text_size(12).text_color(t.dim).child(text);
    return v_flex().gap(8)
      .child(h_flex().gap(8).items_start().child(label("Model"))
        .child(h_flex().flex_1().gap(6).flex_wrap()
          .when(Boolean(cat?.loading), (el) => el.child(div().text_size(12).text_color(t.dim).child("…")))
          .children((cat?.models ?? []).map((m) => this.chip(`${prefix}-m-${m.id}`, m.name, m.id === model, (_e, cx) => pick(m.id, null, cx), t)))))
      .when(efforts.length > 0, (el) => el.child(h_flex().gap(8).items_start().child(label("Effort"))
        .child(h_flex().flex_1().gap(6).flex_wrap()
          .children(efforts.map((e) => this.chip(`${prefix}-e-${e}`, e, e === effort, (_ev, cx) => pick(null, e, cx), t))))));
  }

  newChat(t) {
    const { kind, machine } = this.cfg;
    const cat = this.loadCatalogCached(kind, machine);
    const model = this.cfg.model ?? cat?.model, effort = this.cfg.effort ?? cat?.effort;
    const folder = this.cfg.folder || this.defaultFolder(machine) || "~";
    const others = machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name);
    const recent = (shared("chat.recent") ?? []).filter((r) => r.machine === machine && r.folder && r.folder !== folder);
    const running = terminals().filter((x) => agentKind(x) && x.state === "live");
    const label = (text) => div().pt(6).text_size(12).font_semibold().text_color(t.muted).child(text);
    const form = v_flex().w_full().max_w(640).gap(10)
      .child(div().text_size(18).font_semibold().child(this.starting ? "Starting…" : "New chat"))
      .child(label("Agent"))
      .child(h_flex().gap(6).children(Object.entries(AGENTS).map(([k, name]) => this.chip(`agent-${k}`, name, k === kind, (_e, cx) => {
        this.cfg = { ...this.cfg, kind: k, model: null, effort: null };
        this.loadCatalog(k, machine, cx);
        cx.notify();
      }, t))))
      .when(others.length > 0, (el) => el.child(label("Machine")).child(h_flex().gap(6).flex_wrap()
        .children([null, ...others].map((m) => this.chip(`machine-${m ?? "here"}`, m ?? "This computer", m === machine, (_e, cx) => {
          this.cfg = { ...this.cfg, machine: m, folder: null, model: null, effort: null };
          this.loadCatalog(this.cfg.kind, m, cx);
          cx.notify();
        }, t)))))
      .child(label("Folder"))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().px(10).py(6).rounded(8).bg(t.surface).border_1().border_color(t.border).text_size(12.5).child(tilde(folder)))
        .when(!machine, (el) => el.child(this.button("pick-folder", "Choose…", (_e, cx) => cx.spawn(async (cx) => {
          const f = await pickFolder({ prompt: "Where should the agent work?" });
          if (f) { this.cfg = { ...this.cfg, folder: f }; cx.notify(); }
        }), t))))
      .when(recent.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(recent.map((r, n) =>
        this.chip(`recent-${n}`, tilde(r.folder) || "~", false, (_e, cx) => { this.cfg = { ...this.cfg, folder: r.folder }; cx.notify(); }, t)))))
      .child(label("Model and effort"))
      .child(this.modelChips("new", cat, model, effort, (m, e, cx) => {
        if (m) this.cfg = { ...this.cfg, model: m };
        if (e) this.cfg = { ...this.cfg, effort: e };
        cx.notify();
      }, t))
      .child(div().pt(4).text_size(12).text_color(t.dim).child("Type your first message below, or press Start to begin without one."))
      .when(running.length > 0, (el) => el.child(label("Or continue a running agent")).children(running.map((a) =>
        h_flex().id(`pick-${a.address}`).gap(8).px(10).py(7).rounded(8).cursor_pointer().bg(t.surface).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.openBeside(a.address, cx))
          .child(div().flex_none().font_semibold().text_size(12.5).child(AGENTS[agentKind(a)]))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${a.title || a.address} · ${tilde(a.foreground?.cwd ?? a.cwd ?? "")}`)))));
    return div().id("new-scroll").flex_1().min_h(0).overflow_y_scrollbar()
      .child(h_flex().w_full().justify_center().px(24).py(24).child(form));
  }

  header(term, t) {
    return v_flex().flex_none()
      .when(Boolean(this.searching) && (this.shown(), true), (el) => el.child(h_flex().id("search-bar").key_context("ChatSearch")
        .on_action("chat_search_close", (_e, cx) => this.closeSearch(cx))
        .h(38).px(12).gap(8).items_center().border_t(1).border_color(t.border).bg(t.background)
        .child(div().flex_1().child(Input.new(this.search).w_full().h(28).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5)))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(this.search.value().trim() ? `${this.matches ?? 0} match${this.matches === 1 ? "" : "es"}` : ""))
        .child(div().id("search-close").flex_none().px(6).py(2).rounded(5).cursor_pointer().text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.closeSearch(cx)).child("×"))));
  }

  // The permission mode, left of the model: a button whose menu
  // opens upward. The riskier modes show in the warning color.
  modeMenu(term, t) {
    const { kind, mode } = this.current();
    if (!kind) return div();
    const modes = modesOf(kind);
    const now = modes.find((m) => m.id === mode);
    const risky = mode === "bypassPermissions" || mode === "full";
    const busy = kind === "codex" && term?.status === "working";
    const item = (m) => h_flex().id(`pm-${m.id}`).px(10).py(5).gap(8).rounded(6).text_size(12.5).text_color(busy ? t.dim : t.foreground)
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.showModes = false; this.setMode(m, cx); cx.notify(); }))
      .child(div().w(12).flex_none().text_color(t.accent).child(m.id === mode ? "✓" : ""))
      .child(v_flex().flex_1().min_w(0).child(div().child(m.label)).child(div().text_size(11).text_color(t.dim).child(m.desc)));
    const menu = v_flex().w(300).p(4).rounded(10).border_1().border_color(t.border).bg(t.popover).shadow_lg()
      .child(div().px(10).pt(8).pb(4).text_size(11).font_semibold().text_color(t.dim).child("Permissions"))
      .children(modes.map(item))
      .when(busy, (el) => el.child(div().px(10).py(6).text_size(11).text_color(t.dim).child("Codex can switch once it stops working.")));
    return Popover.new("mode-menu").anchor("bottom_right").open(Boolean(this.showModes))
      .on_open_change((open, cx) => { this.showModes = open; if (open) this.readMode(cx); cx.notify(); })
      .trigger(div().id("mode").flex_none().h(30).px(10).flex().items_center().gap(5).rounded_full().cursor_pointer().text_size(12.5)
        .when(Boolean(this.showModes), (el) => el.bg(t.hover))
        .text_color(risky ? t.blocked : this.showModes ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover).text_color(risky ? t.blocked : t.foreground))
        .child(div().child(now?.label ?? "Permissions")).child(svg("mods/slack-chat/icons/chevron-down.svg").size(12).flex_none().self_center().text_color(t.muted)))
      .content(menu);
  }

  // The model and effort of the running session: a button in the message bar
  // whose menu opens upward.
  modelMenu(term, t) {
    const { kind, cat, model, effort } = this.current();
    const name = [modelName(cat?.models, model), effort].filter(Boolean).join(" · ");
    if (!name) return div();
    const label = h_flex().w_auto().flex_none().gap(5).items_center()
      .child(div().max_w(180).truncate().text_color(t.foreground).child(modelName(cat?.models, model)))
      .when(Boolean(effort), el => el.child(div().w_auto().flex_none().text_color(t.dim).child(effort)))
      .child(div().size(12).flex_none().flex().items_center().justify_center().text_color(t.muted)
        .child(this.switching ? div().frames(SPINNER, 90)
          : svg("mods/slack-chat/icons/chevron-down.svg").size(12)));
    const efforts = cat?.models.find((m) => m.id === model)?.efforts
      ?? (kind === "claude" ? CLAUDE_EFFORTS : []);
    const pick = (m, e) => (_ev, cx) => { this.showModels = false; this.applyModel(m, e, cx, term); };
    const heading = (text) => div().px(10).pt(8).pb(4).text_size(11).font_semibold().text_color(t.dim).child(text);
    const item = (id, text, selected, action) => h_flex().id(id).px(10).py(5).gap(8).rounded(6).cursor_pointer().text_size(12.5)
      .text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(action)
      .child(div().w(12).flex_none().text_color(t.accent).child(selected ? "✓" : ""))
      .child(div().flex_1().child(text));
    const menu = v_flex().w(240).p(4).rounded(10).border_1().border_color(t.border).bg(t.popover).shadow_lg()
      .child(heading("Model"))
      .children((cat?.models ?? []).map((m) => item(`mm-${m.id}`, m.name, m.id === model, pick(m.id, null))))
      .when(efforts.length > 0, (el) => el.child(div().h(1).mx(6).my(4).bg(t.border)).child(heading("Effort"))
        .children(efforts.map((e) => item(`me-${e}`, e, e === effort, pick(null, e)))))
      .when(term?.status === "working", (el) => el.child(div().px(10).py(6).text_size(11).text_color(t.dim).child("The agent is busy; a switch waits in its queue.")));
    return Popover.new("model-menu").anchor("bottom_right").open(Boolean(this.showModels))
      .on_open_change((open, cx) => { this.showModels = open; cx.notify(); })
      .trigger(div().id("model").w_auto().flex_none().h(30).px(10).flex().items_center().rounded_full().cursor_pointer().text_size(12.5)
        .when(Boolean(this.showModels), (el) => el.bg(t.hover)).text_color(this.showModels ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(this.switching ? "Applying model settings…" : name).child(label))
      .content(menu);
  }

  body(t) {
    this.settle();
    const { start, mid, loMid, end, ents } = this.shown();
    this.hiddenEarlier = start;
    const all = ents.slice(start, end);
    // Slack: each turn's tool runs and thinking fold into a thread link (threads.js).
    const folded = this.slackLook ? threadify(all) : null;
    if (folded) this.workThreads = folded.threads;
    const shown = folded ? folded.main : all;
    // How many drawn rows belong to the upper page (the rest, and anything queued, is the lower page).
    const split = mid == null ? shown.length : this.slackLook ? threadify(ents.slice(start, mid)).main.length : mid - start;
    // The same for the bottom page: rows from here on (and anything queued or streaming) are page lo.
    this.upperRows = split;
    this.loRows = loMid == null ? shown.length : this.slackLook ? threadify(ents.slice(start, loMid)).main.length : loMid - start;
    const streamText = this.streamShown();
    if (this.tracer?.isEnabled() && (this.t?.kind ?? agentKind(this.terminal())) === "codex") {
      const tail = shown.slice(-3).map((e) => `${e.key}:${e.kind}:${e.text?.length ?? e.items?.length ?? 0}`).join(",");
      const pendingSig = this.pending.map((p) => `${p.delivering ? 1 : 0}:${p.seenWorking ? 1 : 0}:${p.text?.length ?? 0}`).join(",");
      const sig = `${tail}|s:${streamText?.length ?? 0}|r:${this.running?.title ?? ""}|p:${pendingSig}|st:${this.t?.codexTurn?.stage ?? ""}:${this.t?.codexTurn?.epoch ?? 0}`;
      this.tracer.record("render_sig", {
        sig,
        streamLen: streamText?.length ?? 0,
        hasRun: Boolean(this.running),
        pending: this.pending.length,
        stage: this.t?.codexTurn?.stage ?? null,
      });
    }
    const copyAtChange = new Map(), deferCopy = new Set();
    for (let index = 0; index < shown.length; index++) {
      if (shown[index].kind !== "changes") continue;
      const reply = shown.slice(0, index).reverse().find(entry => entry.kind === "assistant" || entry.kind === "user");
      if (reply?.kind === "assistant") { copyAtChange.set(shown[index].key, reply); deferCopy.add(reply.key); }
    }
    const rendered = withPending(shown, this.pending);
    if (this.jumpTo) this.jumpOrder = rendered.map((e) => e.key);
    const lastRendered = rendered.at(-1);
    const streamMt = !lastRendered ? 0 : ["assistant", "tools", "thinking"].includes(lastRendered.kind) ? 8 : 18;
    // The conversation sits in a centered column as wide as the message card.
    const side = 16;
    let lastDay = null; // the day of the last message drawn, for date dividers
    // At the newest message (off 0) the column hangs from the bottom edge, so a taller composer or a line
    // added at the end stays in view in the same frame, without waiting for the measured heights. Reading
    // further up (or while a toggle or page step is being corrected) it is placed from the measured top.
    // Rows drawn now, in order, with the gap above each: the reading anchor (anchorRows) works from these.
    const order = [], gaps = new Map();
    const rows = this.pageGroups(split, rendered.map((entry, index, entries) => {
        const previous = entries[index - 1];
        const tight = previous && ((["assistant", "tools", "thinking"].includes(previous.kind) && ["assistant", "tools", "thinking"].includes(entry.kind)) || entry.kind === "changes");
        const completed = entry.kind === "notice" && entry.event === "completed";
        const copyReply = copyAtChange.get(entry.key);
        const author = authorOf(entry);
        const day = dayKey(entry.sentAt);
        const newDay = day != null && lastDay != null && day !== lastDay;
        const divider = day != null && day !== lastDay ? dateDivider(t, entry.sentAt, `day-${entry.key}`) : null;
        if (day != null) lastDay = day;
        const head = Boolean(author) && (author !== authorOf(previous) || newDay);
        const body = entry.kind === "threadlink"
          ? this.threadLink(entry, t, index === entries.length - 1 && this.terminal()?.status === "working")
          : entry.kind === "pending"
          ? this.queued(entry.message, entry.index, t) : copyReply
            ? v_flex().id(`copy-after-${entry.key}`).w_full().on_hover(this.hover(copyReply.key))
              .child(this.entry(entry, t, index === entries.length - 1, entries[index + 1]?.kind))
              .child(this.replyCopy(copyReply, t))
            : this.entry(entry, t, index === entries.length - 1,
              deferCopy.has(entry.key) ? "changes" : entries[index + 1]?.kind);
        const row = messageRow(t, { author, head, at: entry.sentAt, userName: this.discordUser(), userImage: this.discordUserImage(), program: this.terminal()?.program, body });
        // A thread link hugs the message above it (Slack).
        // A new author's first row keeps the usual gap even when it is a thread link (an answer still being worked on).
        const gap = head ? 18 : entry.kind === "threadlink" ? 0 : completed ? 0 : tight ? 6 : 10;
        order.push(entry.key); gaps.set(entry.key, index ? gap : 0);
        return v_flex().id(`mrow-${entry.key}`).w_full().mt(index ? gap : 0)
          .on_size_change((size, cx) => {
            this.jumpTo?.heights.set(entry.key, { h: size.height, gap: index ? gap : 0 });
            this.rowSized(entry.key, size.height, cx);
          })
          .when(Boolean(divider), (el) => el.child(divider))
          .child(this.slackLook && (entry.kind === "assistant" || entry.kind === "user") && entry.text ? this.slackHoverRow(entry, row, t) : row);
      }));
    const streamGap = authorOf(lastRendered) === "agent" ? 6 : 18;
    if (streamText) { order.push("streaming"); gaps.set("streaming", streamGap); }
    const loading = start === 0 && Boolean(this.historyLoading);
    this.anchorRows(order, gaps, loading);
    const atBottom = this.off <= 0 && !this.anchorCard && !this.pgAdjust && !this.pg.step;
    const content = v_flex().id("content").absolute().left(0).right(0)
      // Always placed from the bottom: placed from the top (viewH - contentH + off), long text drew about
      // a thousand px off from where its measured height put it, so one wheel step jumped a long answer.
      .bottom(atBottom ? 0 : -this.off).px(side).py(24).gap(0)
      .on_size_change((size, cx) => {
        if (size.height === this.contentH) { this.anchorCard = false; if (this.pg.step) this.pagingMeasured(cx); return; }
        // Reading earlier (ledger): each row moves `off` by its own change below the reader (rowSized,
        // anchorRows). Otherwise keep the top where it was, unless the change was at the top.
        if (this.ledger) {}
        else if ((this.off > 0 || this.anchorCard || this.pgAdjust) && this.contentH > 0 && !this.earlier) this.off += size.height - this.contentH;
        this.anchorCard = false;
        this.pgAdjust = false;
        this.earlier = false;
        this.grew = false;
        this.contentH = size.height;
        this.clamp();
        if (this.pg.step) this.pagingMeasured(cx);
        else this.fillView(cx);
        cx.notify();
      })
      // Earlier pages and earlier log history load by themselves when the reader reaches the top
      // (pageByScroll), so the top only says when that is under way.
      .when(loading, (el) => el.child(h_flex().w_full().h(LOADING_H).items_center().justify_center()
        .child(div().px(10).text_size(12).text_color(t.muted).child("Loading earlier history…"))))
      .children(rows)
      .when(Boolean(streamText), (el) => el.child(v_flex().id("mrow-streaming").w_full().mt(streamGap)
        .on_size_change((size, cx) => this.rowSized("streaming", size.height, cx))
        .child(messageRow(t, { author: "agent", head: authorOf(lastRendered) !== "agent", program: this.terminal()?.program,
          body: this.entry({ kind: "assistant", text: streamText, key: "streaming" }, t, true) }))))

;

    const scroll = div().id("scroll").relative().flex_1().min_h(0).overflow_hidden()
      .on_size_change((size, cx) => {
        if (this.viewH === size.height && this.width === size.width) return;
        this.viewH = size.height; this.width = size.width; this.clamp(); this.fillView(cx); cx.notify();
      })
      .on_mouse_move(event => { this.chatBounds = event.bounds; })
      .on_scroll_wheel((e, cx) => { this.off += e.delta.y; this.clamp(); this.pageByScroll(cx, e.delta.y); cx.notify(); })
      .child(content);

    // A thin scroll thumb, and a way back to the newest message.
    const max = this.contentH - this.viewH;
    if (max > 4 && this.viewH > 0) {
      const thumb = Math.max(24, this.viewH * this.viewH / this.contentH);
      const top = (1 - this.off / max) * (this.viewH - thumb);
      scroll.child(div().absolute().right(3).top(top).w(4).h(thumb).rounded(2).bg(t.border));
    }
    if (this.off > 40) {
      scroll.child(div().id("latest").absolute().bottom(12).right(16).px(10).py(5).rounded(12).cursor_pointer()
        .bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.foreground)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.jumpToLatest(cx)).child("↓ Latest"));
    }
    if (!this.t && !this.pending.length && !this.preview?.entries?.length) {
      const term = this.terminal(), name = AGENTS[agentKind(term)] ?? "The agent";
      const asking = Boolean(this.screen) && (term?.status === "blocked" || Boolean(parsePrompt(this.screen)));
      const msg = this.error
        ?? (this.waitingForLog ? "Waiting for the session log. You can send a message below."
          : !term ? "This chat's agent has ended." : asking ? `${name} needs an answer before it starts:`
          : term.status === "working" ? `${name} is working…`
          : this.missing ? `${name} is ready. Type your first message below.` : "Loading…");
      scroll.child(v_flex().absolute().inset_0().items_center().justify_center().gap(14).p(24)
        .child(div().text_color(t.dim).child(msg))
        .when(asking, (el) => el.child(div().w_full().max_w(720)
          .child(this.promptBox("The agent is asking:", t)))));
    }
    const panel = typeof this.panelView === "function" ? this.panelView(t) : null;
    const slash = typeof this.slash === "function" ? this.slash() : null;
    const emoji = !panel && !slash && typeof this.emojiMenu === "function" ? this.emojiMenu() : null;
    const mention = !panel && !slash && !emoji && typeof this.mentionMenu === "function" ? this.mentionMenu() : null;
    const overlay = panel ?? (slash ? h_flex().w_full().justify_center().child(this.commandMenu(t))
      : emoji ? h_flex().w_full().justify_center().child(this.emojiView(t))
      : mention ? h_flex().w_full().justify_center().child(this.mentionView(t))
      : null);
    if (overlay) {
      scroll.child(div().absolute().left(16).right(16).bottom(8)
        .on_scroll_wheel((_e, cx) => cx.stop_propagation())
        .child(overlay));
    }
    return scroll;
  }

  answerQuestionCard(entry, text, cx) {
    const reply = String(text ?? "").trim();
    if (!reply) return;
    const context = this.queueContext();
    if (!context.scope && ["working", "blocked"].includes(this.terminal()?.status)) {
      this.error = "Wait for the conversation to be identified before replying.";
      cx.notify();
      return;
    }
    entry.answered = true;
    entry.answer = reply;
    this.t?.answerQuestion?.(reply, entry.id ?? null);
    this.syncAsking?.();
    this.off = 0;
    if (context.scope) {
      const item = this.outbox.enqueue({ text: reply, paths: [], attachments: [], direct: true }, context.scope);
      this.saveOutbox();
      if (item) this.pumpOutbox(cx, item.id);
    } else {
      cx.spawn(async (cx) => this.deliver(reply, [], cx));
    }
    cx.notify();
  }

  // The agent's question in the conversation, as a Slack attachment: a bar in the agent's color.
  // While the box over the message box asks it, the card only names it (the box has the question
  // and its choices); otherwise it shows the question, its choices to click, and once answered, the answer.
  questionCard(e, t) {
    const active = !e.answered && !e.closed;
    const questions = e.questions ?? [];
    const program = this.terminal()?.program;
    const inBox = active && this.t?.pendingQuestion === e && this.askShown();
    const bar = active ? nameColor(t, program) : t.border;
    const card = (body) => h_flex().w_full().min_w(0).max_w(760).gap(12).py(2)
      .child(div().flex_none().w(4).rounded(2).bg(bar)).child(body);
    if (inBox) {
      const names = questions.map((q, i) => q.header || q.question || `질문 ${i + 1}`).join(" · ");
      return card(h_flex().flex_1().min_w(0).gap(8).items_center().py(4)
        .child(div().flex_none().text_size(13).font_semibold().text_color(strong(t)).child("질문"))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(names))
        .child(div().flex_none().text_size(12).text_color(t.dim).child("아래에서 답해 주세요")));
    }
    const multiQ = questions.length > 1;
    const body = v_flex().flex_1().min_w(0).gap(8).py(2);
    for (let qi = 0; qi < questions.length; qi++) {
      const q = questions[qi];
      if (q.header && q.header !== q.question) body.child(div().text_size(12).font_semibold().text_color(t.muted).child(q.header));
      const text = q.question || q.title;
      if (text) body.child(div().w_full().min_w(0).text_size(15).line_height("23px").text_color(t.foreground).child(this.markdown(`qc-${e.key}-${qi}`, text)));
      if (active && q.options?.length) {
        body.child(v_flex().w_full().min_w(0).gap(2).children(q.options.map((opt, oi) => {
          const reply = multiQ ? `${q.header || `Q${qi + 1}`}: ${opt.label}` : opt.label;
          return this.askOption(`qc-${e.key}-${qi}-${oi}`, { label: opt.label, detail: opt.description, chosen: false, inBox: false },
            (_, cx) => this.answerQuestionCard(e, reply, cx), t);
        })));
      }
    }
    if (e.answered) {
      body.child(h_flex().gap(6).items_center().text_size(13)
        .child(div().flex_none().text_color(t.done ?? t.accent).child("✓"))
        .child(div().flex_none().text_color(t.muted).child("답"))
        .child(div().flex_1().min_w(0).font_semibold().text_color(strong(t)).child(e.answer || "답했어요")));
    } else if (e.closed) {
      body.child(div().text_size(12).text_color(t.dim).child("답하지 않고 닫았어요"));
    }
    return card(body);
  }

  promptQuestion(id, question, t) {
    const mono = settings().font_family;
    const blocks = (question ?? "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    return v_flex().id(`${id}-scroll`).w_full().min_w(0).max_h(320).overflow_y_scrollbar().gap(6)
      .children(blocks.map((b, i) => {
        if (/^\$\s+/.test(b)) {
          const escaped = b.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          return div().w_full().min_w(0).px(10).py(8).rounded(8).bg(t.surface).border_1().border_color(t.border)
            .when(Boolean(mono), (el) => el.font_family(mono))
            .child(TextView.html(`${id}-cmd-${i}`, `<pre>${escaped}</pre>`).selectable(true).text_size(12).line_height("18px").text_color(t.foreground)
              .when(Boolean(mono), (el) => el.font_family(mono)));
        }
        const field = /^(Environment|Reason|Command|Directory|Working directory|Path|File|Host|Tool):\s+([\s\S]+)$/i.exec(b);
        if (field) {
          return div().w_full().min_w(0).text_size(12.5).child(this.markdown(`${id}-${i}`, `**${field[1]}:** ${field[2]}`));
        }
        return div().w_full().min_w(0).text_size(12.5).child(this.markdown(`${id}-${i}`, b));
      }));
  }

  // Slack's buttons: the primary one green (the theme's solid), the others outlined.
  slackButton(id, text, action, t, primary = false) {
    return div().id(id).flex_none().h(30).px(12).flex().items_center().rounded(6).cursor_pointer()
      .text_size(13).font_semibold()
      .when(primary, (b) => b.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (b) => b.border_1().border_color(t.input ?? t.border).bg(t.background).text_color(strong(t)))
      .hover((s) => s.opacity(0.85)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action).child(text);
  }

  // A radio button (or a checkbox, `box`), filled when chosen.
  radioMark(chosen, box, t) {
    return div().flex_none().mt(2).size(16).flex().items_center().justify_center()
      .when(box, (d) => d.rounded(4)).when(!box, (d) => d.rounded_full())
      .border_1().border_color(chosen ? t.accent : t.input ?? t.dim).bg(chosen ? t.accent : t.background)
      .when(chosen && box, (d) => d.text_size(11).font_bold().text_color(t.accent_foreground).child("✓"))
      .when(chosen && !box, (d) => d.child(div().size(6).rounded_full().bg(t.accent_foreground)));
  }

  // One choice: its radio button, its label, its description under it. Both wrap, never cut off.
  // `on`: the terminal's cursor is on it.
  // `inBox`: drawn on the question box's raised background, where a highlight goes darker.
  askOption(id, { label, detail, on = false, box = false, chosen = on, inBox = true }, onClick, t) {
    return h_flex().id(id).w_full().min_w(0).items_start().px(10).py(7).gap(10).rounded(6).cursor_pointer()
      .when(on, (r) => r.bg(inBox ? t.background : t.raised)).hover((s) => s.bg(inBox ? t.background : t.raised))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(onClick)
      .child(this.radioMark(chosen, box, t))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().w_full().min_w(0).text_size(14).line_height("20px").font_semibold().text_color(strong(t)).child(label))
        .when(Boolean(detail), (c) => c.child(div().w_full().min_w(0).text_size(13).line_height("19px").text_color(t.muted).child(detail))));
  }

  // The box over the message box is up: the agent is waiting on a question or a menu.
  askShown() {
    return Boolean(this.t) && (this.terminal()?.status === "blocked" || Boolean(this.idleAsk));
  }

  // The question the agent is asking now, from its log (the whole question, headers, option
  // descriptions) with the terminal's menu for where the selection is. null when no logged
  // question matches the screen (a permission prompt, the review before submitting answers).
  liveQuestion() {
    if (this.idleAsk === "form") return null;
    const entry = this.t?.pendingQuestion;
    if (!entry || entry.answered || entry.closed || !entry.questions?.length) return null;
    const menu = this.screen ? parsePrompt(this.screen) : null;
    if (this.screen && !menu) return null;
    const norm = (s) => String(s ?? "").replace(/\s+/g, "").replace(/✓$/, "");
    // The screen can cut a long question's top: its end is what's sure to be there.
    const tail = norm(menu?.question).slice(-30);
    const fits = (q) => (q.options?.length ?? 0) > 0 && (!menu || (menu.options.length >= q.options.length
      && q.options.every((o, i) => norm(menu.options[i]).startsWith(norm(o.label)))
      && (!tail || norm(q.question).includes(tail))));
    let qi = entry.questions.findIndex(fits);
    // Right after an answer the screen is read again; until then every question "fits", so stay on
    // the one just answered instead of showing the first (3 → 1 → 3).
    if (!menu && this.lastAsk?.key === entry.key) qi = this.lastAsk.qi;
    else if (menu && qi >= 0) this.lastAsk = { key: entry.key, qi };
    return qi < 0 ? null : { entry, qi, q: entry.questions[qi], menu };
  }

  // Read the screen again soon: a selection moved in the terminal shows there, not in the log.
  rereadScreen(cx, ms = 150) {
    const seq = ++this.screenSeq;
    cx.spawn(async (cx) => {
      await sleep(cx, ms);
      const r = await hc(["read", this.term, "--lines", "60"]).catch(() => null);
      if (seq !== this.screenSeq || !r) return;
      this.screen = r.stdout.replace(/\s+$/, "");
      cx.notify();
    });
  }

  // What the agent asks, drawn like a Slack app's message with interactive blocks: a bar in the
  // agent's color, its face and name, the question, radio buttons, then Send and the other actions.
  // Clicking a choice moves the terminal's selection there; Send (or Enter) answers.
  //   spec: { id, steps: [{label, state}], question, choices: [{label, detail}], menu, multi }
  //   menu: the terminal's menu (parsePrompt), or null before its screen is read.
  askCard(spec, t) {
    const term = this.terminal();
    const program = term?.program;
    const { id, menu, multi } = spec;
    const all = [...spec.choices];
    // What the terminal adds after the asked choices: "Type something." and "Chat about this".
    for (let n = all.length; n < (menu?.options.length ?? 0); n++) all.push({ label: menu.options[n], detail: menu.details?.[n] });
    const isCustom = (c) => /^(?:type something|other)\b/i.test(c.label);
    const isChat = (c) => /^chat about this\b/i.test(c.label);
    const custom = this.promptInput ? all.findIndex(isCustom) : -1;
    const chat = all.findIndex(isChat);
    const picked = this.askPick?.id === id && Date.now() - this.askPick.at < 1500 ? this.askPick.n : null;
    const sel = picked ?? menu?.selected ?? 0;
    const move = (n, cx) => {
      const keys = multi && menu?.boxes?.[n] ? toggleChoice(menu?.selected ?? 0, n) : choose(menu?.selected ?? 0, n).slice(0, -1);
      if (keys.length) hc(["keys", this.term, ...keys]);
      this.askPick = { id, n, at: Date.now() };
      this.rereadScreen(cx);
      cx.notify();
    };
    // The next question shows in a moment, not at the next 2 s check.
    const answered = (cx) => { this.askPick = null; this.screen = this.idleAsk = null; this.syncAsking?.(); this.rereadScreen(cx, 350); cx.notify(); };
    const send = (_e, cx) => {
      const typed = custom >= 0 ? this.promptInput.value().trim() : "";
      if (typed) { this.promptInput.set_value(""); this.submitCustomPrompt(typed, cx); return answered(cx); }
      // In a multi-select Enter on a choice only ticks it: done is Enter on its "Next" row.
      hc(["keys", this.term, ...(multi && menu?.next != null ? choose(sel, menu.next) : ["enter"])]);
      answered(cx);
    };
    const rows = all.map((c, n) => {
      if (n === chat || n === menu?.next) return null; // "Next" is the Send button
      if (n === custom) {
        return h_flex().w_full().min_w(0).items_center().px(10).py(5).gap(10).rounded(6).when(n === sel, (r) => r.bg(t.background))
          .child(div().id(`${id}-r-${n}`).cursor_pointer().on_click((_e, cx) => move(n, cx)).child(this.radioMark(n === sel, false, t)))
          .child(div().flex_1().min_w(0).px(8).py(4).rounded(6).border_1().border_color(n === sel ? t.accent : t.input ?? t.border).bg(t.background)
            .child(Input.new(this.promptInput).text_size(13.5)));
      }
      const box = Boolean(multi && (menu?.boxes?.[n] ?? n < spec.choices.length));
      return this.askOption(`${id}-o-${n}`, { label: c.label, detail: c.detail, on: n === sel, box,
        chosen: box ? Boolean(menu?.checked?.[n]) : n === sel }, (_e, cx) => move(n, cx), t);
    }).filter(Boolean);
    const step = (s) => div().flex_none().px(7).py(1).rounded(10).text_size(11.5)
      .when(s.state === "on", (c) => c.bg(t.selected).text_color(strong(t)).font_semibold())
      .when(s.state === "done", (c) => c.text_color(t.muted))
      .when(s.state === "next", (c) => c.text_color(t.dim))
      .child(s.state === "done" ? `✓ ${s.label}` : s.label);
    const head = h_flex().w_full().min_w(0).gap(6).items_center()
      .child(programFace(t, program, 20, 4))
      .child(div().flex_none().text_size(14).font_semibold().text_color(nameColor(t, program)).child(program?.name ?? "에이전트"))
      .child(div().flex_none().px(4).h(15).flex().items_center().rounded(3).bg(t.raised).text_size(10).font_semibold().text_color(t.muted).child("APP"))
      .child(div().flex_none().text_size(13).text_color(t.muted).child(spec.title ?? "님이 답을 기다리고 있어요"))
      .children((spec.steps ?? []).map(step))
      .child(div().flex_1())
      .child(div().id(`${id}-term`).flex_none().text_size(12).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.showTerminal(cx)).child("터미널 보기"));
    const actions = h_flex().w_full().gap(8).items_center().flex_wrap()
      .when(Boolean(menu) || !spec.screen, (h) => h.child(this.slackButton(`${id}-send`, multi ? "선택 완료" : "보내기", send, t, true)))
      .when(chat >= 0, (h) => h.child(this.slackButton(`${id}-chat`, "대화로 이야기하기",
        (_e, cx) => { hc(["keys", this.term, ...choose(menu?.selected ?? 0, chat)]); answered(cx); }, t)))
      .when(Boolean(spec.keys), (h) => h.children(spec.keys))
      .child(this.slackButton(`${id}-esc`, "건너뛰기", (_e, cx) => { hc(["keys", this.term, "esc"]); answered(cx); }, t))
      .child(div().flex_1())
      .when(Boolean(menu), (h) => h.child(div().flex_none().text_size(11.5).text_color(t.dim)
        .child(multi ? "눌러서 고르고 Space로 바꿀 수 있어요" : "고른 뒤 보내기 · ↑↓ Enter로도 돼요")));
    const body = v_flex().flex_1().min_w(0).gap(10)
      .child(head)
      .when(Boolean(spec.question), (b) => b.child(div().id(`${id}-q`).w_full().min_w(0).max_h(280).overflow_y_scrollbar()
        .text_size(15).line_height("23px").text_color(t.foreground)
        .child(spec.questionView ?? this.markdown(`${id}-q`, spec.question))))
      .when(rows.length > 0, (b) => b.child(v_flex().w_full().min_w(0).gap(2).children(rows)))
      .when(Boolean(spec.screen), (b) => b.child(spec.screen))
      .child(div().w_full().h(1).bg(t.border))
      .child(actions);
    // Two shades off the chat's background (raised), so the box stands apart from the messages.
    return h_flex().w_full().min_w(0).gap(12).pl(10).pr(14).py(12).rounded(8).border_1().border_color(t.input ?? t.border).bg(t.raised).shadow_md()
      .child(div().flex_none().w(4).rounded(2).bg(nameColor(t, program)))
      .child(body);
  }

  // The agent's question over the message box (from its log), or, for a question only its screen
  // shows (a permission prompt, a setup form), what the screen says.
  promptBox(title, t) {
    const live = this.liveQuestion();
    if (live) {
      const { entry, qi, q, menu } = live;
      const qs = entry.questions;
      const steps = qs.length > 1
        ? qs.map((x, i) => ({ label: x.header || `질문 ${i + 1}`, state: i === qi ? "on" : i < qi ? "done" : "next" }))
        : q.header ? [{ label: q.header, state: "done" }] : [];
      return this.askCard({ id: `ask-${entry.key}-${qi}`, steps, question: q.question, choices: q.options,
        menu, multi: Boolean(menu?.multi ?? q.multi) }, t);
    }
    const form = this.idleAsk === "form";
    const q = form ? null : parsePrompt(this.screen);
    if (q) {
      return this.askCard({ id: "ask-screen", title: "님이 확인을 기다리고 있어요", question: q.question,
        questionView: this.promptQuestion("question", q.question, t),
        choices: [], menu: q, multi: Boolean(q.multi) }, t); // its choices all come from the menu
    }
    const key = (k, label) => this.slackButton(`key-${k}`, label, () => hc(["keys", this.term, k]), t);
    const mono = settings().font_family;
    const lines = (this.screen ?? "").split("\n").filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim()));
    const screen = lines.length ? div().w_full().min_w(0).text_size(11.5).text_color(t.muted).when(Boolean(mono), (d) => d.font_family(mono))
      .child(this.markdown("screen", "~~~~text\n" + lines.slice(-24).join("\n") + "\n~~~~")) : null;
    return this.askCard({ id: "ask-form", title: "님이 터미널에서 기다리고 있어요", choices: [], menu: null, screen: screen ?? div(),
      keys: [key("up", "↑"), key("down", "↓"), ...(form ? [key("left", "←"), key("right", "→")] : []), key("enter", "Enter")] }, t);
  }

  contextBadge(t) {
    const snapshot = this.currentUsageSnapshot();
    const limits = snapshot?.limits;
    if (!limits) return null;
    const resetText = (at) => {
      if (!at) return "";
      const ms = typeof at === "number" ? at * (at < 1e12 ? 1000 : 1) : Date.parse(at);
      return Number.isFinite(ms) ? ` · resets ${new Date(ms).toLocaleString()}` : "";
    };
    const ringColor = (pct, normal) => pct >= 90 ? t.blocked : pct >= 75 ? t.working : normal;
    const badge = (id, pct, normal, tip, onClick) => {
      const color = ringColor(pct, normal);
      return h_flex().id(id).flex_none().px(3).py(3).items_center().rounded(6)
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .on_click(onClick)
        .child(div().id(`${id}-ring-${pct}`).flex_none().child(ringIcon(100 - pct, color, t.input)));
    };
    const items = [];
    if (limits.fiveHour) {
      const { pct, resetsAt } = limits.fiveHour;
      items.push(badge("limit-5h-badge", pct, t.muted,
        `5h limit: ${100 - pct}% remaining${resetText(resetsAt)}`,
        (_e, cx) => this.hostCard("usage", cx)));
    }
    if (limits.sevenDay) {
      const { pct, resetsAt } = limits.sevenDay;
      items.push(badge("limit-7d-badge", pct, t.muted,
        `7d limit: ${100 - pct}% remaining${resetText(resetsAt)}`,
        (_e, cx) => this.hostCard("usage", cx)));
    }
    return items.length ? h_flex().id("usage-badges").gap(2).items_center().children(items) : null;
  }

  // The message box: one card with the text on top and its controls under it.
  footer(term, t) {
    const status = term?.status;
    const working = status === "working";
    const tuiQueued = this.visibleTuiQueued();
    const totalQueued = this.outbox.visibleItems.length + tuiQueued.length;
    const hasQueueError = this.outbox.visibleItems.some(item => item.state === "error");
    const inlineQueue = working && !this.dialog && totalQueued > 0
      && !Boolean(this.outboxExpanded ?? (hasQueueError || tuiQueued.length > 0));
    const typed = Boolean(this.input.value().trim()) || this.attach.length > 0;
    // A command chosen from the menu: what it takes, under the message box.
    const chosen = !this.dialog && !this.slash() && this.input.content().tokens.length > 0 ? this.typedCommand() : null;
    const stop = working && !typed && !this.dialog;
    const ctxBadge = !this.dialog ? this.contextBadge(t) : null;
    const waitingReply = Boolean(this.t?.hasOpenQuestion?.());
    const reportMsg = this.current().kind === "agy" ? null : term.report?.msg;
    const icon = (id, text, action, on) => div().id(id).flex_none().size(30).rounded_full().flex().items_center().justify_center()
      .cursor_pointer().text_size(16).text_color(t.muted).when(Boolean(on), (el) => el.bg(t.hover))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((event, cx) => { cx.stop_propagation(); action(event, cx); }).child(text);
    const focusComposer = (_event, cx) => { cx.stop_propagation(); this.input.focus(); cx.notify(); };
    const card = v_flex().id("composer-card").w_full().rounded(shared("layout") === "slack" ? 8 : 18).border(0.5).border_color(settings().dark || this.inputFocused ? t.input : t.border)
      .on_click(focusComposer)
      .bg(settings().dark ? t.background : "#00000000").when(settings().dark, el => el.shadow_sm())
      .when(this.attach.length > 0, (el) => el.child(h_flex().px(12).pt(12).gap(8).flex_wrap()
        .on_click((_event, cx) => cx.stop_propagation())
        .children(this.attach.map((attachment, index) => this.attachmentPreview(attachment, index, t)))))
      .when(this.slackLook, (el) => el.child(h_flex().px(8).pt(6).gap(2).items_center()
        .on_click((_event, cx) => cx.stop_propagation())
        .children([["bold", "굵게"], ["italic", "기울임꼴"], ["strike", "취소선"], null, ["link", "링크"], null,
          ["ordered", "번호 목록"], ["list", "글머리 기호 목록"], null, ["quote", "인용"], ["code", "코드"], ["codeblock", "코드 블록"]]
          .map((b, i) => b ? this.fmtButton(b[0], b[1], t) : div().id(`fmt-sep-${i}`).w(1).h(18).mx(4).bg(t.border)))))
      .child(div().id("composer").w_full().relative()
        .when(Boolean(this.slash()), (el) => el.key_context(this.slash().nav ? "ChatMenuNav" : "ChatMenu"))
        .when(!this.slash() && (Boolean(this.emojiMenu()) || Boolean(this.mentionMenu())), (el) => el.key_context("ChatMenu"))
        .when(!this.slash() && this.panelLive(), (el) => el.key_context("ChatPanel"))
        .on_action("chat_menu_up", (_e, cx) => this.menuKey({ keystroke: "up" }, cx))
        .on_action("chat_menu_down", (_e, cx) => this.menuKey({ keystroke: "down" }, cx))
        .on_action("chat_menu_left", (_e, cx) => this.menuKey({ keystroke: "left" }, cx))
        .on_action("chat_menu_escape", (_e, cx) => this.menuKey({ keystroke: "escape" }, cx))
        .on_action("chat_menu_right", (_e, cx) => this.menuKey({ keystroke: "right" }, cx))
        .on_key_down((e, cx) => this.menuKey(e, cx))
        // 눌렀는데 포커스가 안 잡히면 focus-lost.log 에 남긴다(focuskeep.js).
        .on_mouse_down("left", (_e, cx) => noteClick(this, cx))
        .child(Textarea.new(this.input).w_full().px(16).pt(this.slackLook ? 10 : 14).pb(6).border_0().bg(settings().dark ? t.background : "#00000000").text_size(14).line_height("21px").text_color(t.foreground)
          .token((tk) => div().px(6).rounded(6).bg(t.selected).text_color(t.accent).font_medium().child(tk.token.label ?? tk.token.text)))
        )
      .when(Boolean(chosen), (el) => el.child(h_flex().px(16).pb(2).gap(8).text_size(11.5).text_color(t.dim)
        .when(Boolean(chosen?.hint), (r) => r.child(div().flex_none().child(chosen.hint)))
        .child(div().flex_1().min_w(0).truncate().child(chosen?.desc ?? ""))))
      .child(h_flex().px(8).pb(8).gap(4).items_center()
        .when(!this.slackLook, (el) => el.child(icon("attach", svg("mods/slack-chat/icons/attachment.svg").size(14), (_e, cx) => this.pickFiles(cx)).size(26).tooltip("Attach files")))
        .when(this.slackLook, (el) => el
          .child(icon("attach", svg("mods/slack-chat/icons/fmt-plus.svg").size(16), (_e, cx) => this.pickFiles(cx)).size(28).bg(t.raised).tooltip("파일 첨부"))
          .child(div().w(1).h(18).mx(4).bg(t.border))
          .child(this.fmtButton("emoji", "이모지", t, "fmt-smile"))
          .child(this.fmtButton("mention", "파일 언급", t, "fmt-at"))
          .child(div().w(1).h(18).mx(4).bg(t.border))
          .child(this.fmtButton("slash", "명령", t, "fmt-slash")))
        .child(div().flex_1())
        .when(!this.dialog && Boolean(this.term), (el) => el.child(h_flex().flex_none().gap(4).items_center()
          .on_click((_event, cx) => cx.stop_propagation()).child(this.modeMenu(term, t)).child(this.modelMenu(term, t))))
        .when(Boolean(ctxBadge), (el) => el.child(div().flex_none().on_click((_event, cx) => cx.stop_propagation()).child(ctxBadge)))
        .child(div().id("send").flex_none().size(28).when(!this.slackLook, (el) => el.rounded_full()).when(this.slackLook, (el) => el.rounded(4).w(34))
          .flex().items_center().justify_center().cursor_pointer()
          .text_size(stop ? 12 : 16).font_semibold()
          .bg(stop ? t.accent : typed || this.dialog ? t.solid : t.raised)
          .text_color(stop ? t.accent_foreground : typed || this.dialog ? t.solid_foreground : t.dim)
          .hover((s) => s.opacity(0.85))
          .when(!working || stop || this.dialog, el => el.tooltip(stop ? "Stop" : this.dialog ? "Start" : "Send"))
          .on_click((_e, cx) => { cx.stop_propagation(); return stop ? hc(["interrupt", this.term]) : this.send(cx); })
          .child(stop ? div().size(12).flex_none().rounded(2).bg(t.accent_foreground)
            : this.slackLook ? svg("mods/slack-chat/icons/fmt-send.svg").size(16) : "↑")));
    const typingProps = {
      program: term?.program,
      detail: waitingReply ? "답을 기다리고 있어요 · 지금 보내면 바로 전달돼요" : (this.running?.title || reportMsg || null),
      waiting: waitingReply,
      open: Boolean(this.runOpen && this.running),
      canOpen: Boolean(this.running),
      onToggle: (_e, cx) => { this.runOpen = !this.runOpen; cx.notify(); },
    };
    return v_flex().flex_none().bg(t.background).rounded_b(9).overflow_hidden().px(16).pb(this.slackLook ? 2 : 14).gap(8)
      .when(Boolean(this.t?.issue?.usage), el => el.child(h_flex().w_full().justify_center().child(
        h_flex().w_full().max_w(900).px(10).py(8).gap(8).items_center().rounded(8).border_1().border_color(t.blocked)
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked)
            .tooltip(this.t.issue.message).child("Usage limit reached · queued messages are paused"))
          .child(this.button("usage-terminal", "Show TUI", (_e, cx) => this.showTerminal(cx), t)))))
      // Discord: the typing line sits above the message box. Slack: under it (see the end).
      .when(!this.slackLook && (working || waitingReply), (el) => el.child(v_flex().w_full().gap(6)
        .child(typingLine(t, { ...typingProps, extra: inlineQueue ? this.outboxView(t, true) : null }))
        .when(Boolean(this.runOpen && this.running), (col) => col.child(this.runningView(t)))))
      .when(this.slackLook && (working || waitingReply), (el) => el
        .when(inlineQueue, (col) => col.child(this.outboxView(t, true)))
        .when(Boolean(this.runOpen && this.running), (col) => col.child(this.runningView(t))))
      .when((status === "blocked" || Boolean(this.idleAsk)) && Boolean(this.t), (el) => el.child(h_flex().w_full().justify_center()
        .child(div().w_full().max_w(900).child(this.promptBox("The agent is asking:", t)))))
      .when(Boolean(this.error), (el) => el.child(h_flex().w_full().justify_center()
        .child(div().w_full().max_w(900).px(6).text_size(11.5).text_color(t.blocked).child(this.error))))
      .when(!this.dialog && this.outbox.failedItems.length > 0, el => el.child(this.failedSendsView(t)))
      .when(!this.dialog && totalQueued > 0 && !inlineQueue, el => el.child(this.outboxView(t)))
      .child(h_flex().w_full().justify_center().child(card))
      // Slack keeps one short line under the box for "… 님이 입력 중", so the box never jumps.
      .when(this.slackLook, (el) => el.child(slackTyping(t, { ...typingProps, detail: null, active: working || waitingReply, gen: this.shimmerGen, running: this.shimmerRunning })));
  }

  // The / menu over the message box: the commands that match what's typed,
  // a window of them around the highlighted one.
  commandMenu(t) {
    const { rows, pickable, sel, nav } = this.slash();
    const KICON = { app: "settings", harness: "terminal", skill: "scroll", plugin: "plugin", mcp: "plug" };
    const icon = (name, on) => svg(`mods/slack-chat/icons/${name}.svg`).size(15).flex_none().text_color(on ? t.foreground : t.dim);
    const hover = (i) => (on, cx) => { if (on && this.menuSel !== i) { this.menuSel = i; cx.notify(); } };
    const shell = (id, i) => h_flex().id(id).px(10).py(6).gap(10).rounded(8).items_center().cursor_pointer()
      .bg(i === sel ? t.selected : t.popover).on_hover(hover(i)).on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const draw = (r, i) => {
      if (r.type === "header") return div().px(10).pt(6).pb(3).text_size(11).font_semibold().text_color(t.dim).child(r.label);
      if (r.type === "sep") return div().h(1).mx(6).my(4).bg(t.border);
      if (r.type === "back") return h_flex().id("menu-back").px(8).py(5).gap(6).items_center().rounded(8).cursor_pointer().text_size(12).font_semibold().text_color(t.muted)
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.menuSub = null; this.menuSel = 0; this.input.focus(); cx.notify(); })
        .child(svg("mods/slack-chat/icons/back.svg").size(14).text_color(t.dim)).child(r.label);
      const on = i === sel;
      if (r.type === "sub" || r.type === "action") return shell(`menu-${r.id}`, i).on_click((_e, cx) => { this.choose(r, cx); this.input.focus(); })
        .child(icon(r.icon, on)).child(div().flex_1().text_size(13).child(r.label))
        .when(Boolean(r.detail), (el) => el.child(div().text_size(12).text_color(t.dim).child(r.detail)))
        .when(r.type === "sub", (el) => el.child(svg("mods/slack-chat/icons/chevron.svg").size(13).text_color(t.dim)));
      if (r.type === "model") {
        const current = this.current().model;
        const here = r.m.id !== "default" && (r.m.id === current || r.m.resolved === current);
        return shell(`menu-m-${r.m.id}`, i).on_click((_e, cx) => this.choose(r, cx))
          .child(div().w(14).flex_none().text_color(t.accent).child(here ? "✓" : ""))
          .child(div().flex_none().text_size(13).child(r.m.name))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(r.m.desc ?? ""));
      }
      if (r.type === "session") return shell(`menu-s-${r.s.id}`, i).on_click((_e, cx) => this.choose(r, cx))
        .child(div().flex_1().min_w(0).truncate().text_size(13).child(r.s.title))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(r.s.when));
      if (r.type === "mode") {
        const now = this.current().mode;
        return shell(`menu-p-${r.mode.id}`, i).on_click((_e, cx) => this.choose(r, cx))
          .child(div().w(14).flex_none().text_color(t.accent).child(now === r.mode.id ? "✓" : ""))
          .child(div().flex_none().text_size(13).child(r.mode.label))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(r.mode.desc));
      }
      const c = r.c;
      return shell(`cmd-${i}`, i).on_click((_e, cx) => this.choose(r, cx))
        .child(icon(KICON[c.kind] ?? "terminal", on))
        .child(h_flex().flex_none().max_w(nav ? 250 : Math.min(320, Math.max(160, this.width * 0.32))).gap(6).items_baseline().overflow_hidden()
          .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child(`/${c.label ?? c.name}`))
          .when(!nav && Boolean(c.hint), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(c.hint))))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(on ? t.foreground : t.muted).child(c.desc))
        .when(!nav && c.aliases.length > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(c.aliases.map((a) => `/${a}`).join(" "))))
        .when(!nav && Boolean(c.picker) && !c.action, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("picker")));
    };
    // Long lists show a window around the highlighted row.
    const MAX = 9;
    const idx = new Map(pickable.map((r, i) => [r, i]));
    const head = rows.filter((r) => r.type === "back");
    const body = rows.filter((r) => r.type !== "back");
    let shown = body;
    if (pickable.length > MAX + 1 && body.every((r) => idx.has(r))) {
      const start = Math.max(0, Math.min(sel - Math.floor(MAX / 2), body.length - MAX));
      shown = body.slice(start, start + MAX);
    }
    const empty = this.menuSub === "resume" && !pickable.length
      ? div().px(10).py(8).text_size(12.5).text_color(t.muted).child(this.sessions ? "No earlier conversations in this folder." : "Looking for conversations…") : null;
    const card = v_flex().id("cmd-menu").p(6).gap(1).rounded(14).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .when(nav && !this.menuSub, (el) => el.w(420)).when(!nav || Boolean(this.menuSub), (el) => el.w_full())
      .children([...head, ...shown].map((r) => draw(r, idx.get(r) ?? -1)))
      .when(Boolean(empty), (el) => el.child(empty))
      .when(!nav || Boolean(this.menuSub), (el) => el.child(h_flex().px(10).pt(6).pb(2).gap(12).text_size(11).text_color(t.dim)
        .child(div().flex_1().child(pickable.length > MAX + 1 ? `${sel + 1} of ${pickable.length}` : ""))
        .child(nav ? "↑↓ choose · ← back · Enter pick · Esc close" : "↑↓ choose · Tab or Enter pick · Esc close")));
    return h_flex().w_full().max_w(900).child(card);
  }


  // The + button: the system's file picker.
  pickFiles(cx) {
    cx.spawn(async (cx) => {
      const paths = await pickFiles();
      if (paths === null) notify({ title: "No file picker", body: "Install zenity or kdialog, or drop files on the chat", level: "warning", timeout: 5000 });
      else if (paths.length) this.addFiles(paths, cx);
    });
  }

  // 시작·끝 시각: 그리기가 중간에 끊기면 끝 시각이 남지 않는다. recover.js 가 이것으로 다시 불러온다.
  render() {
    // 앞 그리기가 끝나지 않았는데 다시 그린다: Herdr 가 실패한 화면을 다시 시도하는 중. 첫 실패 시각을 남긴다.
    if ((this.renderStart ?? 0) > (this.renderEnd ?? 0)) this.brokenSince ??= this.renderStart;
    this.renderStart = Date.now();
    const view = this.renderView();
    this.renderEnd = Date.now();
    this.brokenSince = null;
    return view;
  }

  renderView() {
    if (!this.dialog && !this.myPane()) return v_flex().id("root").size_full().p(20)
      .child("Chat owner context is missing or ambiguous. Open a new chat from its agent terminal; no terminal has been selected.");
    if (!this.dialog && !this.chatVisible()) return div().id("root").size_full();
    // slack-toast puts notifications at the chat column's top right, left of an open thread pane.
    if (!this.dialog && this.slackLook) {
      this.closeThreadForPanel();
      const threadW = this.thread ? this.threadWidth() : 0;
      if (shared("slack.threadW") !== threadW) setShared("slack.threadW", threadW);
    }
    const t = theme();
    const term = this.term ? this.terminal() : null;
    this.syncAsking?.();
    if (!this.dialog && !this.term) {
      return v_flex().id("root").size_full().bg(t.background).items_center().justify_center().text_color(t.dim)
        .child(`No agent here. Press ${shortcut("⇧N")} for a new chat.`);
    }
    // slack 이 Herdr 재시작 뒤 셸에 지난 Claude 대화를 이어 붙이는 동안: 셸 대신 이 문구만 보인다.
    if (!this.dialog && Date.now() - (shared("slack.resuming")?.[this.term] ?? 0) < 60000 && !this.t?.entries?.length) {
      return v_flex().id("root").size_full().bg(t.background).items_center().justify_center().gap(6)
        .child(div().text_size(15).text_color(t.foreground).child("지난 대화를 불러오는 중…"))
        .child(div().text_size(12).text_color(t.dim).child("Herdr 를 다시 켜서 멈췄던 대화를 이어 붙이고 있어요."));
    }
    const titleIdentity = codexTitleIdentity(term);
    const changedTitle = titleIdentity && this.file && !titleMatchesFile(titleIdentity, this.file);
    // While a Codex session is being identified, Flockbook's quick rows (if any) stand in, as for Claude.
    if (!this.dialog && agentKind(term) === "codex" && (!this.sessionResolved || changedTitle) && !this.preview?.entries?.length) {
      if (!this.identifyFeedback?.needsAction(identifyKey(term, titleIdentity))) {
        return v_flex().id("root").size_full().bg(t.background).text_color(t.dim).p(24)
          .child("Loading conversation…");
      }
      return v_flex().id("root").size_full().bg(t.background).text_color(t.foreground)
        .p(24).gap(12).items_center().justify_center().text_center()
        .child(h_flex().flex_none().gap(8).items_center().justify_center()
          .child(this.button("identify-tui", "Show TUI", (_e, cx) => this.showTerminal(cx), t, true).w_auto().px(16).py(9).text_size(14))
          .child(this.button("identify-retry", "Check again", (_e, cx) => { this.sig = null; this.check(cx); cx.notify(); }, t).w_auto().px(16).py(9).text_size(14)))
        .child(v_flex().gap(4).items_center().text_center().text_size(12).text_color(t.muted)
          .child("We couldn’t identify this conversation automatically.")
          .child("Run /status in TUI, leave the result visible, then return and check again."))
        .when(Boolean(this.error), el => el.child(div().text_size(12).text_color(t.dim).child(String(this.error))));
    }
    return v_flex().id("root").size_full().bg(t.background).rounded_b(9).overflow_hidden().text_color(t.foreground).text_size(14)
      // 창 어디든 마우스를 뗀 때: 사람이 직접 다른 곳을 눌렀으면 focuskeep.js 가 포커스를 되돌리지 않는다.
      .on_window_mouse_up("left", () => { this.pointerAt = Date.now(); this.leftPressAt = Date.now(); })
      .on_window_mouse_up("right", () => { this.pointerAt = Date.now(); })
      .on_mouse_down("right", (e, cx) => this.openLinkMenu(e, cx))
      .key_context(this.presentation ? "ChatRoot ChatPresentation" : "ChatRoot")
      .on_action("chat_no_split", (_e, cx) => cx.stop_propagation())
      .on_action("chat_search", (_e, cx) => (this.searching ? this.closeSearch(cx) : this.openSearch(cx)))
      .on_action("chat_interrupt", (_e, cx) => {
        if (this.linkMenu) { this.linkMenu = null; return cx.notify(); }
        if (this.dialog || !this.term) return;
        if (this.thread && this.slackLook) { this.thread = null; return cx.notify(); } // first Escape closes an open thread
        if (this.terminal()?.status !== "working") return;
        hc(["interrupt", this.term]).catch(() => {});
        notify({ title: "작업을 멈췄어요", body: "Esc 로 에이전트의 이번 작업을 취소했어요.", level: "info", timeout: 2500 });
        cx.notify();
      })
      .on_action("chat_side_toggle", (_e, cx) => { this.side.open = !this.side.open; (this.side.open ? this.sideInput : this.input).focus(); cx.notify(); })
      .on_drop((e, cx) => this.addFiles(e.paths, cx))
      .on_mouse_move((e, cx) => this.dragThread(e, cx))
      .on_mouse_up("left", () => this.endThreadDrag())
      .on_hover((on) => { if (!on) this.endThreadDrag(); })
      .when(this.ended(term), (el) => el.child(v_flex().id("ended").flex_none().items_center().gap(8).py(10).border_b(1).border_color(t.border).bg(t.chrome)
        .child(div().text_color(t.muted).child("This agent's terminal has ended."))
        .child(div().id("close-chat").px(12).py(5).rounded(6).cursor_pointer().bg(t.solid).text_color(t.solid_foreground)
          .hover((s) => s.opacity(0.88)).on_click(() => this.closeChat()).child("Close chat"))))
      .when(!this.dialog, (el) => el.child(this.header(term, t))
        .child(h_flex().flex_1().min_h(0)
          .child(v_flex().flex_1().min_w(0).h_full().child(this.body(t)).child(this.footer(term, t)))
          .when(this.slackLook && Boolean(this.thread), (el) => el.child(this.threadPane(t)))
          .when(this.side.open && !(this.slackLook && this.thread), (el) => el.child(this.sidePane(t)))))
      .when(this.dialog, (el) => el.child(this.newChat(t)).child(this.footer(term, t)))
      .when(Boolean(this.linkMenu), (el) => el.child(this.linkMenuView(t)));
  }
}
