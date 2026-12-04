# Slack

Herdr dressed as the Slack desktop app. A gradient window frame holds a workspace rail, a sidebar where
each git repository is a section and each checkout or worktree (a Herdr space) is a channel, and a
main card that follows the system's light or dark mode. Each channel's agent sessions are tabs under the channel header, and an agent tab opens
as a Slack-style conversation by default. In it, the turn's tool runs fold into a "N개의 댓글" thread, a
reply can take side questions in a thread, the composer has Slack's formatting bar, and a glowing
"Claude Code 님이 입력 중…" line runs while the agent works. Themes are Slack's: its 28 themes with its own light and
dark palettes, or your own colors. The UI text is Korean.

![Slack](preview.png)

## What you see

Top to bottom, then left to right. The whole window sits on the theme background. By default it is a
gradient from the top-left corner, `#9C0000` to `#070C52`.

- **Top bar** (44px, transparent, drags the window)
  - Room on the left for the macOS window buttons (84px).
  - A sidebar toggle, then ← → (previous and next tab) and a clock (recent items).
  - A wide search field reading "무엇을 찾고 있는지 설명해 주세요" (max 820px, 30px high,
    white at 12% on the gradient).
  - A ? button on the right opens Herdr Slack 정보 (380×370 dialog): the layout's own picture
    (`layouts/slack.svg`, 160×100, radius 10; never Slack's logo), "Herdr Slack", 버전 x.y.z · date,
    and the result of a fresh check (최신 버전이에요 / 새 버전 x.y.z이 나왔어요 / 확인하지 못했어요).
    지금 업데이트 (when newer; handed to the rail like the update dialog) or 새 버전 확인, 닫기, then
    바뀐 점 보기 (when newer: the update dialog), 단축키 도움말 (`app.help`) and GitHub links.
- **Rail** (72px, transparent)
  - The workspace tile at the top: a 40px rounded square (radius 10) with the workspace picture, or
    its initials on `#e8a723`.
  - Then 홈, DM, 내 활동, 파일 and 더 보기. Each is a 36px icon cell with an 11px bold label under it;
    the chosen one has a white 19% cell.
  - At the bottom: + (new channel), a moon (theme) and your profile avatar (36px, radius 8) with a
    presence dot in the theme's presence color.
- **Main card** (6px in from the right and bottom, radius 12, 1px white 12% border; the sidebar, header
  and saved list round their own backgrounds to 11px where they meet its corners), holding:
  - **Sidebar** (300px, 220–480, resizable; black 28% over the gradient)
    - Header (52px): the workspace name (18px bold) with ⌄, a gear and a pen.
    - "대화 찾기..." field.
    - Quick links: 읽지 않은 항목 (with a count badge), 저장됨, 디렉터리; then a hairline. DMs are the
      rail's DM.
    - Sections, each with a 28px head: your own sections, one section per git repository (its name)
      and "채널" for spaces outside any repository, in the order you dragged them (default: yours,
      repositories, 채널); then + 채널 추가, then "다이렉트 메시지" (this channel's agents with
      presence dots).
    - A repository section's head shows an 18px rounded square with its first letter instead of the
      caret, colored per letter (26 hues stepped 11 apart, three lightness levels). Name prefixes
      listed in `data/slack/tile-prefixes.json` (e.g. `["acme-"]`) are skipped, so `acme-api` shows A.
    - Channel rows (28px, 15px text): "#" and the channel name. The current channel is filled with
      the theme's selected color. Channels with work you haven't seen are bold white. An agent waiting
      for you shows a count badge in the theme's notify color; a working one, a pulsing green dot.
  - **Channel header** (92px, `#1a1d21`, 1px `#35373b` bottom line)
    - Top row: "# channel ⌄" (18px bold), the channel description in 13px `#ababad` (the agent's
      session title, or folder · branch), then a 채팅 | 터미널 switch, an agent count, split (terminal
      view only; the chat is one conversation, nothing to split), search and ⋮.
    - Tab row: each of the channel's sessions as a tab (program icon + session title, white with a 2px
      underline when chosen), then +. Pinned at the right end: 파일 및 링크 and 터미널 (the right panel).
  - **Conversation** (`#1a1d21`)
    - Messages: 36px rounded-square avatars, a bold name (Claude Code in `#d97757`, with a grey "APP"
      badge), the time ("오후 2:13"), then the text. Messages from one author in a row stack under
      one header. Days are split by a "오늘" / "어제" / "11월 19일 수요일" pill on a line.
    - Under a turn's replies: a thread link. It shows the agent's avatar, "N개의 댓글" in `#1d9bd1`
      bold, and, while the turn runs, what the agent is doing now.
    - Composer (radius 8): a formatting bar (bold, italic, strike, link, numbered and bulleted list,
      quote, code, code block); the box with "#channel에 메시지 보내기"; a bottom bar with + (attach),
      emoji, @, / and a send button.
    - Under the composer, a 12px line: "**Claude Code** 님이 입력 중…".
  - **Right panel** (hidden until toggled; one at a time with the thread pane):
    - 파일 및 링크 (368px): a 40px tab row (미리보기 · 파일, a maximize button in 미리보기, ×) over a
      stack of 미리보기 (markdown/text/diff viewer for links and files) and 파일 (the channel folder's
      tree, with a "바뀐 파일만 · N" toggle).
    - 터미널 (560px): the channel's own shell in its folder, 12px text, no tab row, in a 1px `border`
      frame with radius 10 like the 파일 card.
- **Notifications**: a 360×72 card at the top right of the chat column, under the tab row (left of an
  open thread pane).

## How it behaves

**Agent status**

| Status | Sidebar channel | Rail | Conversation |
|---|---|---|---|
| working | pulsing green dot | — | thread link shows the current action with a glow; "님이 입력 중…" glows |
| blocked (needs you) | count badge (notify color) | badge on 내 활동 | the question in a box above the composer; the line reads "님이 답을 기다리고 있어요" in red |
| done, unseen | bold white name | count in 읽지 않은 항목 / 내 활동 | — |
| idle | normal | — | — |

The glow is a lighter copy of the text seen through a window that slides left to right in 1.4s, then
starts again from the left. It moves only while the agent works and the chat is on screen.

**Sidebar and rail**
- Click a channel to go to its space. Double-click to rename it. Right-click for a menu: move to a
  section, new section, rename, back to the branch name, new worktree (repository channels only),
  the space menu and 채널 닫기 (closes the space; Herdr asks first).
- Click a section head to fold it; a folded section still shows the current channel and channels that
  need you. Right-click a section head to rename it, give it an emoji, move it up or down, or delete it
  (its channels go back). A section emoji (or a repository's letter square) takes the caret's place
  and turns into the caret on hover.
- Drag a section head to reorder sections; an accent line shows where it lands and the dragged
  section fades. Releasing in place doesn't fold it; leaving the sidebar cancels.
- Hovering a repository section shows a + at its right: it opens 새 채널 with that repository's
  folder filled in and the first-message box focused.
- Channel names: a name you gave; else the branch without `feat/`, `fix/`… prefixes; else the agent's
  session title; else "새 채널" (numbered when repeated). A new channel appears only once its
  repository is known, so it never jumps sections.
- 저장됨: hovering a chat message shows a bookmark in its toolbar (Remix `bookmark`, filled once saved;
  click again to unsave). 저장됨 in the sidebar's quick links (shown selected while open) replaces the
  channel header and the conversation with a list, as in Slack; the sidebar stays. The list has a 49px
  head ("저장됨", "N개 항목") over full-width cards split by gray lines, newest saved first: avatar, the
  text's first two lines without markdown marks, `#channel · author · date` (time if today) and a
  filled bookmark that unsaves. Clicking one opens it in the right panel next to the list (tab row
  hidden; a bordered card like 파일): "저장됨" and `#channel` over the author, time and full markdown
  text, with 채널로 이동 and 저장 취소. 채널로 이동 closes the list, opens that channel's session tab
  and scrolls the chat so the message's top sits near the top (found by its time and the start of its
  text; earlier log is read if needed). Only the message's page and one on each side are drawn. The
  message is highlighted for 2.5s in the theme's `selected` pulled 45% toward gray and then 60% toward
  `background`, then fades over 0.6s to the sidebar's hover color laid on the chat background, and stays
  so while the 저장됨 pane is open; hovering keeps it. Going to any channel or tab closes the
  list and brings the chat back.
- 홈 shows channels, DM shows every agent (newest first). 내 활동 lists every session by when it last
  moved, newest first, under day headings (오늘, 어제, 11월 22일 일요일); a 읽지 않은 항목 chip filters to
  the unread ones (blocked, or done and unseen). Like Slack's activity list, it widens the sidebar to
  500px (back to the earlier width on leaving), uses the chat's `background`, and draws full-width
  cards (12px top/bottom, 20px right) split by gray `border` lines, with the same gray against the
  chat. Each card has three lines: the agent's name (bold only when unread, 14px) and time, then the
  last message in the conversation (14px; your own prefixed "나: ", markdown stripped, pasted image
  paths as [이미지]), then status · project · #tab in bold 12.5px, 6px lower. A red dot on the first
  line marks unread. Times are the last message's time in the log, so resuming a session doesn't
  move it to the top. Sessions stopped by a core restart stay in the list, faded, with "멈춤 · 누르면
  이어서 열어요": clicking one opens its tab, which resumes it.
  The 읽지 않은 항목 quick link opens it filtered. 파일 toggles the files panel, 더 보기 opens the palette.
- Workspace tile and sidebar title: rename the workspace or set its picture (right-click, or drop an
  image on the tile). Profile avatar: right-click to set your name and picture; they show on your
  messages.
- The pen, + and 채널 추가 open **새 채널**: choose an agent (installed ones, most used first) or a
  terminal, 작업 폴더 (선택) (type to search folders under home in a dropdown, or pick one), 채널 이름
  (선택) ("비우면 브랜치 이름으로 보여요") and 첫 메시지 (선택).
  - With a folder: a new channel, unless a channel on the same worktree (same `git rev-parse
    --show-toplevel`) exists; then the agent joins that channel as a tab. Channel = worktree.
  - With a name typed, **새 worktree 생성** can be ticked: it runs `git worktree add` with the name as
    the branch (spaces → `-`) in `<worktrees.directory or ~/.herdr/worktrees>/<repo>/<branch>` and
    opens the new channel there. Errors (not a repository, bad branch name, folder exists) show as a
    notification and keep the dialog open.
  - Without a folder: a tab in **#일반** (the home folder's space, created if missing), named after
    the first message.
    - A git link in its box (https, ssh, `git@host:owner/repo`, or `host/owner/repo`; web links to a
    file or branch are cut back to the repository) clones into `<작업 폴더>/<repo>` and opens the channel
    there. A confirm box first shows where it lands; an existing clone of the same repository is reused,
    any other folder in the way is an error. Clone never asks for a password (`GIT_TERMINAL_PROMPT=0`,
    ssh `BatchMode`).
- The header's + opens the same dialog for a new tab in this channel.
- The moon opens **테마** (640×720). 색상 모드 (라이트 · 다크 · 시스템) at the top writes `appearance` in
  Herdr's `settings.json` (시스템 removes it), the only place that choice lives; the whole window follows.
  - **Slack 테마** tab: Slack's 28 themes in its four groups (단일 색상, 시력 보조 색상, 재미있고 새로움,
    업데이트된 클래식), each a 135° two-color swatch drawn from the current mode's palette.
  - **사용자 지정** tab: four colors as hex or with the macOS color picker (시스템 탐색, 선택된 항목,
    현재 상태, 알림), 공유 (copies the colors), 가져오기 (pastes them) and a random suggestion.
  - Checkboxes: 창 그라데이션, and 더 어두운 사이드바 (light mode, themes with brightness 4–6 only).
  - A click applies at once; typing a color redraws the background 0.5s after the last key.

**Updates**
- 5s after Herdr starts, the rail reads `mods/slack/version.json` on the `release` branch (`curl`, 5s limit, at most
  once a day) and compares it with the installed one. A newer version opens a dialog: current → new
  version, what changed, and 이 버전 건너뛰기 · 나중에 · 지금 업데이트. What changed lists every release
  newer than the installed one from `version.json`'s `history` (newest first, a `1.2.0 · date` head
  per release when there are several; 12 rows, then it scrolls). Without `history`, the latest `notes`.
- 지금 업데이트 copies `mods/slack/update.sh` to `data/slack/update/` and runs it detached, since Herdr
  reloads a mod as soon as its files change. It downloads the `release` archive, backs up the mods it
  replaces and the themes to `data/slack/backup/<time>/` (last 3 kept), copies `mods/*`, `themes/*.json`
  and `layouts/slack.svg`, and restores the backup if a copy fails. `layouts/slack.json` is left alone
  (it holds your open panes and the theme background). The rail reads `result.json` and posts a
  notification; the log is `data/slack/update/update.log`.
- Right-click your avatar: 새 버전 확인 asks now (ignoring the daily limit and a skipped version), and
  시작할 때 새 버전 확인 끄기/켜기 turns the startup check off or on. State lives in shared `slack.update`.

**Conversation**
- Entering an agent tab opens the conversation (waiting up to 20s for a new agent to start). 터미널
  shows the terminal; the choice is kept per tab. Middle-click a tab to close it.
- After Herdr's core restarts, terminals come back as bare shells and their agents are gone. Opening
  such a tab shows "지난 대화를 불러오는 중…" and types `claude <same options> --resume <session>`
  (or `codex resume <session>`) into the shell, then the conversation shows as before. It only does so
  when the shell was recreated (its pid changed) and runs nothing; a Claude you quit yourself stays
  quit. After 45s without an agent it gives up with a notification and shows the terminal.
- **Right panel**: 파일 및 링크 and 터미널 in the tab row (and 파일 in the rail) toggle it; the other
  button switches it. Opening the panel closes the thread pane and opening a thread hides the panel.
  - 파일: click a file to open it in 미리보기 (markdown rendered, others as source, JSON indented by 2);
    a ← before the file name goes back to the tree. "바뀐 파일만" shows only files `git status`
    reports. Right-click a row for Finder에서 보기 (`open -R`; not for another machine's folder).
  - Opening a file from the tree widens the panel to 760px (480px for binary files such as archives,
    fonts, media and office documents) if it is narrower, in the same tick as switching to 미리보기 so
    it doesn't draw at the old width first. ← (or 저장됨) returns it to the earlier width.
  - 미리보기 shows its mode buttons only when there are two (Diff/File, Preview/Source).
  - 미리보기's maximize opens the preview in a large window.
  - 터미널 starts a shell per channel (`hc run --bg --keep --no-parent`, label `slack.panel=<space>`,
    no Herdr tab), and swaps to that channel's shell when you change channels.
- Hovering a message darkens its row and floats an icon toolbar at its top right: copy, plus "스레드에
  댓글 달기" on replies or "수정해서 다시 보내기" on yours, each with a tooltip. On a message taller than
  the chat, scrolled so its top is out of view, the toolbar stays at the top of the chat (inside the
  message) until the message's bottom comes up to it.
- The agent's question (Claude's AskUserQuestion) opens a box over the composer drawn like a Slack app
  message: a 4px bar in the agent's color (Claude `#d97757`), its 20px face, name and APP badge, "님이 답을
  기다리고 있어요", the question's headers as steps when it asks several, the whole question (15px), then
  radio buttons (checkboxes for multi-select) with each option's label (14px bold) and description (13px
  muted) wrapping, "Type something." as an input, and under a divider a green 보내기 (선택 완료 for
  multi-select), outlined 대화로 이야기하기 (Chat about this) and 건너뛰기 (Esc). The box is the theme's
  `raised` on the chat's background with an `input` border; the row under the terminal's cursor shows the
  chat's background. Clicking an option moves the terminal's selection there; 보내기 answers. A question
  only the screen shows (a permission prompt) gets the same box from the screen.
- The question also stays in the conversation as an attachment (bar on the left): one line naming it while
  the box is up, then the question with "✓ 답 …", or "답하지 않고 닫았어요" after Esc.
- Your messages show tags you typed (`<div>`) as text; Claude Code's `<pasted_content id="…">` wrappers
  (and `<\pasted_content …>` / `<\/pasted_content …>` for a paste inside a paste) are dropped, also when
  copying or editing the message.
- A message being sent stays right after the message that was last when you sent it, also when that one
  has been folded into a thread link; not found at all, it goes last, not above the page.
- The agent's first sentence before a tool run stays in the chat (up to 10s) until the log has it, instead
  of disappearing and coming back with the thread link.
- Losing the composer's focus within 60s of typing (a redraw, a toast) puts it back after 350ms, unless you
  clicked elsewhere, focused another field, left the app or opened a menu, palette or dialog. Each restore
  is logged to `data/slack-chat/focus-restore.log` (last 50 lines). Clicking the composer and still
  having no focus 0.4s later logs the app state (overlays, focused pane, why the last loss was not
  restored) to `data/slack-chat/focus-lost.log`, at most once every 5s.
- Agent names have fixed colors in dark / light: Claude `#d97757`, Codex sky blue `#5ab9e8` /
  `#1d9bd1`, Gemini, Copilot, OpenCode and Amp their own. Other programs use their color, darkened or
  lightened until it reads against the background. In light mode a dark program icon gets a light tile.
- When the chat's drawing stops (Herdr's "This view could not be re-rendered"), the chat reloads itself
  after 2s, 5s, 15s and 45s while you look at it, then posts a notification whose click reloads once more.
  The count starts over after 10 quiet minutes.
- A thread link or the thread button opens the thread pane on the right (300–900px; drag its left
  edge). Work threads list the turn's tool runs and thinking. Reply threads ask side questions about
  that reply without stopping the agent.
- Escape closes an open thread first, otherwise stops the agent's turn.
- Sending while the agent is asking closes its question (Escape to the terminal), then sends. This
  covers both a menu it opened after a turn and a question or permission request mid-turn.
- While the agent works, the "N개의 댓글" line spans the message width so its current action isn't cut;
  once done it is at most 640px, as in Slack.
- What you're typing survives the chat reloading.
- Enter with the cursor inside the text sends it as one line: the line break the box puts at the
  cursor before the send is dropped. A line break typed with Shift+Enter stays.
- At most two pages of 12 messages are drawn. With pages A B C D (D newest), the bottom shows C D.
  Once the whole view is inside C while scrolling up, B is added and D dropped (B C); then A B. Scrolling
  down into the lower page goes back (A B → B C). Each move takes two frames (add one side, measure,
  drop the other) so what you're reading never jumps. Messages arriving meanwhile wait until you're
  back on the newest page; "↓ Latest" jumps there. Reaching the top of what's parsed reads 4MB more
  of the log by itself ("Loading earlier history…"); there are no load buttons. A window taller than
  two pages adds the pages above (without dropping one) until it is full, so the top is never empty.
- Opening a chat reads the log's last 4MB, doubling until there are two pages of talk (up to 256MB
  for Codex, whose reader shrinks records over 256KB, and 16MB for others). An interrupted turn's
  work link sits under its replies, above the "Interrupted" pill.
- Before a new Claude session's log says otherwise, the mode and model come from
  `~/.claude/settings.json`: `permissions.defaultMode`, and `model` with a context suffix
  (`opus[1m]` shows "Opus 5.5 1M", effort from `modelSettings` or `effortLevel`).
- A new author's first row keeps the 18px gap even when it is only a thread link (a turn in progress).
- Long conversations first show a quick preview from the Flockbook sidecar (about 0.1s), then the
  full view once the log is parsed.
- A new Codex terminal with no log yet waits for its first message instead of asking to run /status.
  A Codex started as `codex resume <id>` finds its log by that id.

## Built from

**Layout** `layouts/slack.json`
- Root `column`:
  - `theme: {light: "slack-light", dark: "slack-dark"}`: follows the system's appearance (or
    settings.json's `appearance`). The colors live in `themes/slack-dark.json` (`background #1a1d21`,
    `foreground #d1d2d3`, `selected #1164a3`, `accent #1d9bd1`, …) and `themes/slack-light.json`
    (`background #ffffff`, `foreground #1d1c1d`, `accent #1264a3`, …), not in the layout: a layout's
    `colors` apply in both appearances.
  - `ui_font: "Lato"`, `terminal_padding: [10, 16]`, `titlebar: "none"`, `traffic_lights: [18, 16]`,
    `toast: "slack-toast"`, `preview: "layouts/slack.svg"`.
  - `background`: a color or an image that `mods/slack/theme.js` writes into this file.
- Tree:
  - `topbar` block 44 (window_drag)
  - `body` row (not resizable)
    - `rail` block 72
    - `workspace` row (resizable, radius 8, border 1 `#ffffff1f`)
      - `sidebar` column 300 (220–480): `channels` block
      - `work` column
        - `header` block 92
        - `work-body` row
          - `conversation-view` stack: `main` (`{tab: "active"}`), and `conversation-page` (the
            template page, a column with the `conversation-chat` block: `slack-chat`,
            `props {presentation: true}`)
          - `panel` column 368 (hidden): `panel-tabs` block 40 (`slack`, view `paneltabs`) and the
            `panel-body` stack of `files` (`slack-files`) / `changes` / `chat-preview`; the terminal
            adds `panel-term-<space>` blocks (`content.terminal`, `font_size 12`) to that stack.
    - `pad-right` 6
  - `pad-bottom` 6
- Blocks of mod `slack` take `props.view`: `topbar` | `rail` | `channels` | `header` | `paneltabs`.

**Mods**
- `mods/slack`:
  - `main.js` dispatches views and popups (`space-menu`, `profile-menu`, `profile-name`,
    `channel-menu`, `section-menu`, `workspace-menu`, `name-dialog`, `new-channel`, `theme`).
  - `topbar.js` records the window width in shared `slack.windowW`.
  - `rail.js`, `channels.js`, `header.js`.
  - `look.js`: names, `channelNames`, `groupByRepo`, `tabTitle`.
  - `repos.js`: `git rev-parse --git-common-dir` per space folder, every 0.3s for new folders and 15s
    otherwise.
  - `sections.js` (custom sections; section order in shared `slack.sectionOrder`), `sectionmenu.js`,
    `workspace.js`, `profilemenu.js`, `spaceimage.js`.
  - `about.js` (the ? dialog), `update.js` (check, dialog, start and result), `update.sh` (download, backup, copy, restore),
    `version.json` (`version`, `date`, `notes`, and `history`: every release newest first, at most 30).
  - `.github/workflows/release.yml` with `.github/scripts/`: versioning and notes on push to `release`.
  - `activity.js`: 내 활동. The rail records when each agent's `seq` rises (shared
    `slack.activityAt`), but only when its status turns to working, blocked or done, or it stops working:
    `seq` also rises when a finished agent is merely looked at (done → idle) or reconnects, and that is not activity; sessions with no time yet take the tab's `changed_at`, else the last row time
    the Flockbook sidecar reads from their log. When the sidecar finds no log (some Codex sessions), it reads
    the last 256 KB of the rollout file slack-chat recorded in shared `chat.bindings` (key `[tab, pane, address]`)
    for the last user or assistant message's time and text. Logs are read again 5 s after each `seq` change
    (the agent may not have written the new turn yet) and every 30 s while working; a working agent's time
    never moves back to an older log row. Filter in shared `slack.activityUnread`. The last
    message per agent is read the same way when its `seq` changes, into shared `slack.activityLast`,
    using its own sidecar cache (`data/slack/flockbook-activity-cache.json`); its last row time
    replaces the recorded time. Stopped sessions (from `slack.resume`) are read straight from the log
    file's last 2MB with `python3` into shared `slack.activityStopped`.
  - `saved.js`: 저장됨 list and pane. `slack-chat` writes shared `slack.saved` (newest first, at most
    200; `{id: <log>#<key>, kind, text, author, program, space, spaceName, tab, tabName, at, savedAt}`);
    the open one is shared `slack.savedOpen`. The list is a `saved-page` block (`view: "savedpage"`)
    added at the front of `work-body` when missing; while shared `slack.savedMain` (`{tab}`) is set,
    `header` and `conversation-view` are hidden, and the header block's timer closes it when the
    active tab changes. The pane is a `panel-saved` block (`view: "savedpane"`) that `panel.js` adds
    to `panel-body` when missing.
  - `newchannel.js`: folder search runs `find ~ -maxdepth 5`, pruning hidden folders (except
    `.config`), `node_modules`, `Library`, `*.app`, `*.photoslibrary` and build folders.
  - `theme.js`, `themepanel.js`, `gradient.py` (a 320×200 PNG, stretched), and `slackpalettes.js`: the
    20 palettes (12 shades each, light and dark) and the 28 themes (four roles, brightness 1–6,
    sidebar inverted or not), taken from the Slack desktop app's theme code.
  - `chatview.js`, `presentation.js`, `backstage.js`, `identity.js`: switching chat ↔ terminal.
  - `layoutlock.js`: one queue for every layout change (chat ↔ terminal, panel). `panel.js` reads the
    layout again inside it, so starting a shell can't write back an old copy over the chat page.
  - `panel.js`: the right panel (tab row, terminal shells per channel in shared `slack.panelTerms`,
    width before widening in `slack.panelW`, the big preview window).
  - `resume.js`: every 15s, records each live Claude and Codex terminal's session id (Claude:
    `~/.claude/sessions/<pid>.json`; Codex: the id after `resume` in its command, else the thread id
    at the end of its title, else the log the Flockbook sidecar last read), options, shell pid and
    title in shared `slack.resume`, and
    resumes it after a core restart; shared `slack.resuming` drives the chat's loading text.
  - `demo.js`: demo mode for screenshots. With `data/slack/demo.json`
    (`{"folder": "<home>/herdr-demo", "workspace": "Acme", "profile": "Jamie"}`), only spaces under
    that folder and their agents show, and the workspace and profile show those names without
    pictures. `preview.png` was taken this way.
  - Lucide icons as svg; the rail and the sidebar's quick links use Phosphor (`ph-*.svg`, bold as
    `-line` and fill, MIT; 홈 house-line, DM chats-circle, 내 활동 bell, 파일 files, 읽지 않은 항목
    notification; also 파일 및 링크 in the tab row, filled while open) and Remix Icon for 더 보기, 대화 찾기 and 디렉터리 (`ri-*.svg`, Apache 2.0). The
    rail's selected item shows the filled form. Lato fonts in `fonts/` (SIL OFL).
- `mods/slack-chat`: the conversation, from Herdr Chat Plus (MIT, see its `LICENSE` and `NOTICE.md`).
  The Slack parts: `look.js` (message rows, date pills, typing line, glow), `threads.js`,
  `flockfeed.js` and `bin/flockbook-modfeed` (Flockbook's sidecar, MIT), `enter.js` (Flockbook's
  `withoutEnter`: drops the line break Enter puts at the cursor before a send), and changes in `main.js`,
  `parse.js` (message times) and `session.js` (new Codex logs, resumed Codex logs).
- `mods/slack-chat-file`: the editor and image dialog behind `/memory`, `/config` and file previews
  (from Chat Plus).
- `mods/slack-toast`: reopens each notification as a `kind: "window"` overlay at the top right of the
  chat column, under the header: left of the right panel when it is open (layout node `panel`) and of
  the thread pane (its width in shared `slack.threadW`, written by `slack-chat`).
- `mods/slack-files`: a copy of Herdr's shipped `files` with Korean labels, a 바뀐 파일만 toggle,
  clicks that open the file in `chat-preview` (request in shared `chat.preview`, `from: "files"`),
  and a right-click popup (the same mod with `props.view: "menu"`).
- `mods/chat-preview`: Chat Plus's preview (MIT, see its `LICENSE` and `NOTICE.md`), plus the ← back
  to the file tree.
- Shipped mods used: `changes`, `menu`, `picker`, `worktree`; `project-open` if installed.
- `herdr` functions: `spaces`, `agents`, `panes`, `terminals`, `layout`, `shared`/`setShared`, `run`,
  `openOverlay`/`closeOverlay`, `exec`, `knownAgents`, `pickFolder`, `notify`, `window`, `home`,
  `appHome`, `setAgentOrder`.
- Commands: `space.select`, `space.new`, `space.rename`, `tab.select`, `tab.new`, `tab.rename`,
  `tab.close`, `tab.prev`/`next`, `agent.focus`, `layout.select`, `layout.toggle`, `pane.split`,
  `mod.open`, `app.settings`, `app.palette`, `app.help`.
- Programs it runs: `git`, `find`, `sips` (crops pictures), `osascript` (file and color pickers),
  `python3` (gradient image; Chat Plus's log readers), `hc`, `ps`, and the Flockbook sidecar.

## Watch out

- **What it runs and reads**:
  - Programs: `git` in each space folder, `find` over your home folder (new-channel dialog only),
    `python3`, `sips`, `osascript`, `hc`, `ps`, and `mods/slack-chat/bin/flockbook-modfeed`.
  - Files it reads: agent logs under `~/.claude` and `~/.codex`, and `~/.claude/sessions/*.json`.
  - Files it reads: `data/slack/tile-prefixes.json` (optional, yours; not part of the layout).
  - Files it writes: `layouts/slack.json` (the theme background), `backgrounds/slack-*.png`,
    `data/slack/` (pictures) and `data/slack-chat/` (sidecar cache).
  - 새 worktree 생성 runs `git worktree add` in the chosen repository; a git link runs `git clone`.
  - Resuming types `claude … --resume <id>` / `codex resume <id>` into a recreated, idle shell.
  - Network: the update check reads `raw.githubusercontent.com/yurseria/herdr-slack` once a day (off
    from the avatar menu), and 지금 업데이트 downloads from `codeload.github.com`. Apart from that, only
    what Chat Plus does for Claude and Codex.
- **Light and dark** follow Slack's rules (`themeColors(theme, mode)` in `theme.js`). There are three
  modes: dark, light, and light with the darker sidebar (only when brightness > 3).
  - The window gradient takes the primary and highlight1 palettes at a shade picked by mode and
    brightness. A light theme with brightness 4–6 keeps dark chrome and rail with white text.
  - Sidebar: white 90% in light, the primary palette's lightest shade at 11% when darker, `#101214` at
    60% in dark. The selected channel, presence dot and badges each take their own shade, and text on
    them is dark or white by brightness (`textOn`).
  - Custom colors are placed on that shade scale by CIELAB lightness, close to Slack's HCT tones.
  - The layout file holds one background, so the rail checks `isLight(theme())` every 0.3s and calls
    `applyBackground` again when it flips.
  Text: `strong(t)` for the brightest text (`ansi15` in dark, `foreground` in light, where
  `ansi15` is a terminal grey), `t.muted`/`t.dim`, and `t.accent_foreground` on filled tiles and
  badges. `isLight(t)` reads the background's brightness; `slack-chat` and `slack-toast` keep their
  own copy, since mods don't import each other.
- `layout.set` sent from a mod did not change the root background, so `theme.js` rewrites
  `layouts/slack.json` instead.
- A `loop` animation runs on a clock every view shares and goes there and back; a new element id does
  not restart it. The one-way glow therefore uses `transition("left")`: draw at the start under a new
  id, then set the far end 50ms later, every 1.4s.
- Don't measure text with `on_size_change` inside the chat: it re-lays the chat out and blanked it.
  The glow estimates text width from its characters (Hangul 12px, Latin 6.5px at 12px).
- An ellipsis (`truncate`) on a parent carries into the glow's clipped copy and draws "…" mid-text.
  Clip with `overflow_hidden` and `whitespace_nowrap` instead.
- Images need `.rounded()` on the `image` element itself; a parent's `overflow_hidden` clips only to
  a rectangle.
- Popups close their own tasks when they close, so picture picking is handed to the rail through
  shared `slack.spaceImageRequest`.
- Chat Plus creates its (empty) transcript as soon as it starts reading. "Nothing parsed yet" means
  empty entries, not a missing transcript.
- The layout name `slack` is checked in `slack-chat/presentation.js`. A clone needs that changed too.
- The Flockbook sidecar is a macOS binary (Intel and Apple Silicon). Elsewhere the quick preview is
  skipped. Remote machines' chats never use it.
- The window gradient is a radial PNG from the top-left corner, because layout gradients take two
  colors and one direction.
- Some controls in Slack have no counterpart and are left out: huddles, canvases, pins, reactions.
- Herdr gives no time for an agent's last activity, hence `activity.js`'s own record.
- `layout.set` replaces the whole tree. Two timers each building a new tree from their own copy let the
  panel's terminal undo a chat page just selected, hence `layoutlock.js`. Don't nest `withLayout`.
- Hiding a block stops its timers, so panel sync runs from the header's timer, not the panel tab row.
- A Claude you quit with /exit leaves the same shell (same pid), so `resume.js` tells it apart from a
  restart by the shell's pid. `~/.claude/sessions/<pid>.json` is deleted when Claude exits, so a
  session not recorded before the restart can't be found that way.
- A resumed Codex appends to its old log instead of writing a new one. The chat used to bind a Codex
  only to a log created after the process started, so a resumed one waited for a log forever
  ("Waiting for the session log"). `session.js` now reads the id from `codex … resume <id>` first.
- Claude's `-c` means `--continue` and is dropped on resume; Codex's `-c` is `--config key=value` and
  is kept with its value, so `resume.js` reads the two commands' options separately.
- Only Claude and Codex are recorded and resumed. Another agent needs three things checked by really
  restarting the core: where its live session id can be read, the command that reopens it, and how
  the chat finds that log afterwards.
- The sidecar answers relative to its cache file, so two callers must not share one: sharing let the
  activity list's reads cut the chat's first preview down to a few rows.
- The chat's log reader waits on a folder watch with a 15-second fallback timer. Create that wait
  inside the reading task, with the task's own `cx.timer`: a timer taken from the caller's `cx` is
  dead once that callback returns, so a watch that stopped answering could leave the chat short of
  the log's end.
- The log reader continues from its last byte offset and only takes whole lines. A record with no
  newline in 6MB used to keep the offset where it was forever, so nothing after it ever showed
  (Codex writes image-generation output as one 8MB line). It now finds that record's end and steps
  over it; only a record with no newline before the end of the file (still being written) waits.
- Section dragging is built from `on_mouse_down`/`on_mouse_move`/`on_mouse_up`; GPUI drag-and-drop
  for elements isn't exposed. `on_size_change` only fires on a change, so each paging step also
  moves on after 400ms.
- Claude logs AskUserQuestion's `tool_use` before the person answers, so the chat takes the question
  from the log (the screen keeps only the last 60 lines and cuts a long question's top). Its result is
  `Your questions have been answered: "Q"="A"` or, after Esc, an error. On screen Claude draws the
  question with a `│` bar on the left: a screen parser that drops table lines drops the question too.
  A rule sits between "Type something." and "Chat about this"; read across it, or the box vanishes when
  the cursor is on "Chat about this".
- `pbcopy` run from the app has no UTF-8 locale and copies nothing for text with Korean in it: run it as
  `env -u LC_ALL LC_CTYPE=UTF-8 pbcopy`.
- The markdown view takes `<…>` as HTML and hides unknown tags: draw the person's messages with
  `raw_html(false)`.
- A stopped draw keeps being retried by Herdr, so `render`'s start time keeps moving: keep the first
  failure's time (`brokenSince`) to tell how long it has been stuck. Reloading writes
  `mods/slack-chat/reload.stamp` (a visible name: Herdr ignores hidden files when reloading); keep it out
  of git.
- The composer's blur handler runs for every focus change; count only losses within 60s of typing, and
  check `herdr-app status` overlays before taking focus back.
- Publishing a new version: `git push origin main:release`. The Release workflow picks the version
  from the Conventional Commits since the last `v*` tag, has Copilot CLI write the Korean `notes`
  (secret `COPILOT_GITHUB_TOKEN`; commit subjects without it), prepends the release to `history`,
  tags and merges back into `main`.
  Installs compare `version.json` on `release`. Changes to `layouts/slack.json` don't reach installs.
- There is no `setTimeout` in a mod; use `cx.timer.after`.
- Tested on macOS at 2× only.

## Done when

- `herdr-app check` passes for `mods/slack`, `mods/slack-chat`, `mods/slack-chat-file` and
  `mods/slack-toast`.
- After `layout.switch {name: "slack"}`:
  - The window shows the gradient frame, the rail with the workspace tile, and the sidebar with
    "채널" holding your spaces.
  - A space whose folder is a git worktree is listed under its repository's section, named after its
    branch without `feat/`.
- An agent tab opens as a conversation with Slack-style messages, and 터미널 switches to the
  terminal.
- While Claude works:
  - A "N개의 댓글" link appears under its reply, with the current action glowing left to right.
  - Clicking the link opens the thread pane with the turn's tool runs.
- In dark mode, the moon → Lagoon turns the window to a `#003D61` → `#001A2D` gradient and the current
  channel to `#036696`.
- In light mode the whole window is light: a light tint of the theme behind a white card, dark text in
  the bar, rail and sidebar. Switching the system to dark repaints the window as before.
- The pen with an empty folder and a first message adds a tab to #일반 named after the message.
- A finished agent's notification appears at the top right.
- An agent's AskUserQuestion with long option descriptions shows whole in the box over the composer;
  clicking the second option and 보내기 answers it, and the conversation then shows "✓ 답 …".
- Copying a message with Korean text and pasting it elsewhere gives the same text.
- Dragging a repository section above your own sections keeps that order after a restart.
- Saving a reply from its bookmark lists it under 저장됨 in the main area; clicking it shows the whole
  text in the right panel, 저장 취소 removes it, and clicking a channel brings the chat back.
- 내 활동 shows yesterday's sessions under 어제 with their times; 읽지 않은 항목 leaves only red-dot
  sessions.
- With `mods/slack/version.json` set to an older version, restarting Herdr shows the update dialog;
  지금 업데이트 brings back the newer files and posts "Slack 레이아웃을 … (으)로 업데이트했어요".
- 새 채널 with a name and 새 worktree 생성 ticked creates the worktree and a channel named after its
  branch.
