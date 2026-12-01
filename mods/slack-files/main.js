// Slack 레이아웃 오른쪽 패널의 "파일" 탭: 키보드가 있는 창의 폴더를 보이는 파일 트리.
// 기본 files 모드를 바탕으로, 파일을 누르면 패널의 미리보기 탭(chat-preview)에서 연다.
// "바뀐 파일만" 을 켜면 git 으로 바뀐 파일만 한 줄씩 모아 보인다.
// 줄을 오른쪽 클릭하면 메뉴(props.view === "menu" 인 팝업): Finder에서 보기.
// 파일을 열 때 패널이 좁으면 미리보기 폭으로 넓힌다(바이너리는 조금만). 넓히기 전 폭은 shared slack.panelW 에
// 적어 두고, 미리보기의 ← 와 Slack 레이아웃의 패널 동기화가 되돌린다.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, window, layout, shared, setShared, run, props, openOverlay, closeOverlay, notify } from "herdr";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

// 오른쪽 클릭 메뉴. 다른 컴퓨터의 폴더는 이 Mac 의 Finder 로 열 수 없어 빠진다.
const MENU_ITEM = 30;
const PREVIEW_PX = 760;
const BINARY_PX = 480;
const WIDTH_KEY = "slack.panelW";
const BINARY = /\.(zip|gz|tgz|bz2|xz|7z|rar|tar|dmg|pkg|iso|exe|dll|so|dylib|bin|o|a|class|jar|war|wasm|pyc|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|mkv|wav|flac|ogg|webm|pdf|psd|ai|sketch|fig|sqlite3?|db|xlsx?|docx?|pptx?|hwpx?|keynote|numbers|pages)$/i;

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// 미리보기를 고르기 바로 전에 같은 틱에서 폭을 바꾼다(고른 뒤에 넓히면 한 번 그려진 뒤 커져서 끊겨 보인다).
function widenFor(file) {
  const want = BINARY.test(file) ? BINARY_PX : PREVIEW_PX;
  const width = findNode(layout(), "panel")?.size?.px ?? 0;
  if (width >= want) return;
  if (shared(WIDTH_KEY) == null && width) setShared(WIDTH_KEY, width);
  run("layout.resize", { id: "panel", px: want });
}
function openMenu(abs, on) {
  openOverlay({ mod: "slack-files", kind: "popup", width: 200, height: 12 + MENU_ITEM, props: { view: "menu", path: abs, on } });
}

async function revealInFinder(abs) {
  const mac = window()?.platform === "macos";
  const r = mac ? await exec("open", ["-R", abs]) : await exec("xdg-open", [abs.replace(/\/[^/]*$/, "") || "/"]);
  if (r.code !== 0) notify({ title: "Finder에서 열지 못했어요", body: (r.stderr || abs).trim(), level: "error", timeout: 5000 });
}

function renderMenu(t) {
  const p = props() ?? {};
  const close = () => closeOverlay(p.overlay);
  const item = (id, text, enabled, action) => h_flex().id(id).h(MENU_ITEM).flex_none().px(10).items_center().rounded(4)
    .text_size(14).text_color(enabled ? t.foreground : t.dim)
    .when(enabled, el => el.cursor_pointer().hover(s => s.bg(t.accent).text_color(t.ansi15))
      .on_click((_e, cx) => { cx.spawn(async () => { try { await action(); } finally { close(); } }); }))  // 닫으면 이 팝업의 일도 끊기므로 끝난 뒤에 닫는다
    .child(text);
  return v_flex().id("files-menu").size_full().p(6).bg(t.popover)
    .child(item("reveal", p.on ? "Finder에서 보기 (다른 컴퓨터라 안 돼요)" : "Finder에서 보기", !p.on, () => revealInFinder(p.path)));
}

export default class Files extends View {
  init(_props, cx) {
    this.menu = props()?.view === "menu";
    if (this.menu) return;
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path) { this.file = path; }

  // 미리보기 탭에 연다. 미리보기는 지금 탭에서 키보드가 있는 창(없으면 그 탭의 첫 창)에 묶여 있다.
  open(path, cx) {
    this.file = path;
    const tab = spaces().find(s => s.active)?.tabs?.find(x => x.active)?.id;
    const all = panes();
    const pane = all.find(p => p.tab === tab && p.pane === focused()?.pane && p.terminal)
      ?? all.find(p => p.tab === tab && p.focused && p.terminal) ?? all.find(p => p.tab === tab && p.terminal);
    if (!pane) { this.error = "미리보기를 붙일 창이 이 탭에 없어요"; cx.notify(); return; }
    const key = JSON.stringify([pane.tab, pane.pane, pane.terminal]);
    const file = path.startsWith("/") ? path : `${this.root}/${path}`;
    setShared("chat.preview", { ...(shared("chat.preview") ?? {}), [key]: { file, line: null, on: this.on, change: null, changes: null,
      mode: /\.(md|markdown|mdown)$/i.test(file) ? "preview" : "source", collapseOthers: false, revision: Date.now(), from: "files" } });
    cx.spawn(async () => {
      if (!focused()?.pane) run("pane.focus", { pane: pane.pane });
      widenFor(file);
      run("layout.select", { stack: "panel-body", child: "chat-preview" });
    });
    cx.notify();
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().when(this.file === path, el => el.bg(t.selected)).pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.open(path, cx))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openMenu(`${this.root}/${path}`, this.on); })
        .child(entry.dir ? svg(`mods/slack/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/slack/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  // 바뀐 파일만: git status 표시가 붙은 파일을 루트 기준 경로로 한 줄씩.
  changedRows(t) {
    const root = this.root ?? "";
    return Object.entries(this.marks).sort(([a], [b]) => a.localeCompare(b)).map(([abs, mark]) => {
      const rel = abs.startsWith(root + "/") ? abs.slice(root.length + 1) : abs;
      const name = rel.split("/").pop(), dir = rel.slice(0, rel.length - name.length).replace(/\/$/, "");
      return h_flex().id(`changed-${abs}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(this.file === rel || this.file === abs, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.open(rel, cx))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openMenu(abs, this.on); })
        .child(svg("mods/slack/file.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_none().max_w(200).truncate().child(name))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(dir))
        .child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark));
    });
  }

  render(cx) {
    if (this.menu) return renderMenu(theme());
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const changed = Object.keys(this.marks).length;
    const toggle = (_e, cx) => { this.changedOnly = !this.changedOnly; cx.notify(); };
    const rows = this.changedOnly ? this.changedRows(t) : this.rows("", 0, [], t);
    const empty = this.error || (this.loading ? "파일을 읽는 중…" : !this.root ? "폴더가 없어요" : this.changedOnly ? "바뀐 파일이 없어요" : "파일이 없어요");
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(this.root ?? "").child(this.root?.split(/[\\/]/).pop() ?? ""))
        .child(div().id("files-changed").flex_none().px(8).py(4).rounded(6).cursor_pointer().text_size(12)
          .bg(this.changedOnly ? t.selected : t.background).text_color(this.changedOnly ? t.foreground : t.muted)
          .hover(s => s.bg(t.hover).text_color(t.foreground)).on_click(toggle)
          .child(changed ? `바뀐 파일만 · ${changed}` : "바뀐 파일만")))
      .child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(rows)
        .when(Boolean(this.error) || !rows.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(empty)))
        .when(this.limited && !this.changedOnly, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("폴더마다 500개, 모두 5,000개까지만 보여요"))));
  }
}
