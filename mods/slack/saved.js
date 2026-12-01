// '저장됨'(슬랙처럼): 채팅 메시지 도구 막대의 책갈피로 저장한 메시지. slack-chat 이 shared slack.saved 에 적는다.
//   목록  사이드바 빠른 메뉴 '저장됨'을 누르면 본문 영역(채널 머리줄 + 채팅 자리)에 saved-page 블록을 보인다:
//         아바타 · 본문 앞 두 줄 · #채널 · 작성자 · 날짜, 최근 저장 먼저. 사이드바는 그대로 두고 '저장됨'만 고른 표시.
//         다른 채널·탭으로 가면(또는 채널을 누르면) 닫고 채팅으로 돌아온다(머리줄 블록이 지켜본다).
//   보기  항목을 누르면 오른쪽 패널(panel-saved 블록)에 전체 본문 · 채널로 이동 · 저장 취소
// 항목: { id, kind: "user" | "assistant", text, author, program, space, spaceName, tab, tabName, at, savedAt }
import { div, image } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { shared, setShared, spaces, run, notify, layout } from "herdr";
import { icon, strong, programAvatar, CARD_RADIUS } from "./parts.js";
import { timeLabel } from "./activity.js";
import { profile } from "./spaceimage.js";
import { themeColors, textOn } from "./theme.js";
import { openSavedPane, hidePanel, panelState } from "./panel.js";
import { herdr } from "./backstage.js";
import { withLayout, layoutBusy } from "./layoutlock.js";
import { activeTab } from "./chatview.js";

export const SAVED_KEY = "slack.saved";
export const SAVED_OPEN_KEY = "slack.savedOpen";
export const SAVED_MAIN_KEY = "slack.savedMain"; // { tab }: 저장됨이 본문을 차지한 동안, 그때의 탭
const PAGE = "saved-page";
const JUMP_KEY = "slack.chatJump";
const HIDDEN_WHILE_SAVED = ["header", "conversation-view"];

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export const savedMainOn = () => Boolean(shared(SAVED_MAIN_KEY));

// 본문에 저장됨 목록: 머리줄과 채팅 스택을 숨기고 saved-page 블록을 보인다(없으면 work-body 맨 앞, 채팅 자리에 넣는다).
// 오른쪽 패널은 work-body 의 형제로 남아 목록 옆에 그대로 열린다.
export function showSavedMain() {
  setShared(SAVED_MAIN_KEY, { tab: activeTab()?.id ?? null });
  return withLayout(async () => {
    const tree = layout();
    if (!findNode(tree, PAGE)) {
      const next = JSON.parse(JSON.stringify(tree));
      const body = findNode(next, "work-body");
      if (!body) throw new Error("Slack 레이아웃이 아니에요");
      body.children.unshift({ id: PAGE, type: "block", content: { mod: "slack", props: { view: "savedpage" } } });
      for (const id of HIDDEN_WHILE_SAVED) { const n = findNode(next, id); if (n) n.hidden = true; }
      await herdr("layout.set", { layout: next });
      return;
    }
    for (const id of HIDDEN_WHILE_SAVED) await herdr("layout.hide", { id });
    await herdr("layout.show", { id: PAGE });
  }).catch((error) => notify({ title: "저장됨을 열지 못했어요", body: String(error?.message ?? error), level: "error" }));
}

export function hideSavedMain() {
  setShared(SAVED_MAIN_KEY, null);
  return withLayout(async () => {
    const tree = layout();
    if (findNode(tree, PAGE) && !findNode(tree, PAGE).hidden) await herdr("layout.hide", { id: PAGE });
    for (const id of HIDDEN_WHILE_SAVED) if (findNode(tree, id)?.hidden) await herdr("layout.show", { id });
  }).catch(() => {});
}

// 머리줄 블록이 300ms 마다 부른다: 저장됨을 연 뒤 탭이 바뀌면 닫는다. 꺼졌는데 블록이 보이면(앱 재시작 등) 맞춘다.
export function syncSavedMain(view) {
  if (view.savedBusy || layoutBusy()) return;
  const on = shared(SAVED_MAIN_KEY);
  const page = findNode(layout(), PAGE);
  const stale = on ? (activeTab()?.id ?? null) !== on.tab : Boolean(page && !page.hidden);
  if (!stale) return;
  view.savedBusy = true;
  hideSavedMain().finally(() => { view.savedBusy = false; });
}
export const savedItems = () => shared(SAVED_KEY) ?? [];
const openItem = () => savedItems().find((s) => s.id === shared(SAVED_OPEN_KEY)) ?? null;

export function removeSaved(id) {
  setShared(SAVED_KEY, savedItems().filter((s) => s.id !== id));
}

// 목록에 보일 글: 마크다운 기호를 걷어 낸 앞 두 줄.
function preview(text) {
  return String(text ?? "")
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .split("\n").map((l) => l.replace(/^\s*(#{1,6}\s+|>\s?)/, "").trim()).filter(Boolean).slice(0, 2);
}

// 슬랙처럼 오늘이면 시각, 아니면 '11월 4일'(올해가 아니면 연도도).
function dateLabel(ms) {
  if (ms == null) return "";
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return timeLabel(ms);
  const year = d.getFullYear() !== now.getFullYear() ? `${d.getFullYear()}년 ` : "";
  return `${year}${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 에이전트 말은 프로그램 아바타, 내 말은 프로필 사진(없으면 이름 첫 글자).
function avatar(t, s, size) {
  if (s.kind === "assistant") return programAvatar(t, s.program, size);
  const picture = profile().image;
  return picture ? image(picture).size(size).flex_none().rounded(Math.round(size * 0.22))
    : div().size(size).flex_none().rounded(Math.round(size * 0.22)).flex().items_center().justify_center().bg("#5b5fc7")
      .text_size(size * 0.42).font_bold().text_color(t.accent_foreground).child(Array.from(s.author ?? "?")[0]?.toUpperCase() ?? "?");
}

function open(s) {
  setShared(SAVED_OPEN_KEY, s.id);
  openSavedPane().catch((error) => notify({ title: "저장한 메시지를 열지 못했어요", body: String(error?.message ?? error), level: "error" }));
}

function savedCard(t, s, i, picked) {
  const pick = picked ? themeColors().item : null;
  const ink = pick ? textOn(pick) : null;
  const lines = preview(s.text);
  return h_flex().id(`saved-${i}`).flex_none().pl(20).pr(16).py(12).gap(10).items_start().cursor_pointer()
    .border_b_1().border_color(t.border)
    .when(picked, (el) => el.bg(pick))
    .when(!picked, (el) => el.hover((st) => st.bg(t.hover)))
    .on_click(() => open(s))
    .child(div().pt(2).flex_none().child(avatar(t, s, 36)))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .children((lines.length ? lines : ["(빈 메시지)"]).map((line, n) => div().id(`saved-${i}-l${n}`).min_w(0).truncate()
        .text_size(14).text_color(ink ?? t.foreground).child(line)))
      .child(h_flex().pt(4).min_w(0).gap(4).items_center().text_size(12.5).text_color(ink ?? t.muted)
        .when(Boolean(ink), (el) => el.opacity(0.85))
        .when(Boolean(s.spaceName), (el) => el.child(div().flex_none().child(`#${s.spaceName}`)).child(div().flex_none().child("·")))
        .child(div().min_w(0).truncate().font_bold().child(s.author ?? ""))
        .child(div().flex_none().child("·"))
        .child(div().flex_none().child(dateLabel(s.at ?? s.savedAt)))))
    .child(div().id(`saved-${i}-remove`).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(ink ?? t.muted).tooltip("저장 취소").hover((st) => st.bg(t.raised).text_color(strong(t)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); removeSaved(s.id); })
      .child(icon("ri-bookmark-fill", 16)));
}

// 본문 영역의 저장됨(saved-page 블록): 49px 머리 + 목록.
export function renderSavedPage(_view, t) {
  const list = savedItems();
  const picked = shared(SAVED_OPEN_KEY);
  // 머리줄이 숨은 동안 오른쪽 위 모서리는 이 목록(패널이 닫혀 있을 때)이나 패널 칸의 것이다.
  return v_flex().id("saved-page").size_full().when(!panelState().shown, (el) => el.rounded_tr(CARD_RADIUS)).bg(t.background)
    .child(h_flex().id("saved-page-head").h(49).flex_none().px(20).gap(10).items_center().border_b_1().border_color(t.border)
      .child(div().flex_none().text_size(18).font_bold().text_color(strong(t)).child("저장됨"))
      .child(div().flex_none().text_size(13).text_color(t.muted).child(list.length ? `${list.length}개 항목` : ""))
      .child(div().flex_1()))
    .child(v_flex().id("saved-list").flex_1().min_h(0).pb(16).overflow_y_scroll()
      .when(list.length === 0, (el) => el.child(div().px(20).py(16).text_size(14).text_color(t.muted)
        .child("저장한 메시지가 없어요. 채팅에서 메시지에 마우스를 올리고 책갈피를 누르면 여기에 모여요.")))
      .children(list.map((s, i) => savedCard(t, s, i, s.id === picked))));
}

// 그 채널(·세션 탭)로 가서 채팅을 그 메시지 위치로 스크롤한다(slack-chat 이 shared slack.chatJump 를 본다).
// 같은 탭이면 탭이 바뀌지 않으므로 저장됨 목록을 직접 닫는다.
function goToChannel(s) {
  const space = spaces().find((x) => x.id === s.space);
  const tab = space?.tabs?.find((x) => x.id === s.tab);
  if (!space) return notify({ title: "이 채널은 이미 닫혔어요", body: `#${s.spaceName ?? ""}`, level: "warning", timeout: 4000 });
  const cut = s.id.lastIndexOf("#");
  setShared(JUMP_KEY, { file: s.id.slice(0, cut), at: s.at ?? null, head: String(s.text ?? "").slice(0, 80), req: Date.now() });
  if (savedMainOn()) hideSavedMain();
  run("space.select", { id: space.id });
  if (tab) run("tab.select", { id: tab.id });
}

function paneButton(t, id, text, primary, action) {
  return h_flex().id(id).h(30).px(12).items_center().rounded(6).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(13).font_bold()
    .hover((st) => st.opacity(0.88)).on_click(action).child(text);
}

// 오른쪽 패널의 저장한 메시지(슬랙의 스레드 칸처럼 머리 + 본문).
export function renderSavedPane(_view, t) {
  const s = openItem();
  const close = () => { setShared(SAVED_OPEN_KEY, null); hidePanel(); };
  const head = h_flex().id("saved-pane-head").h(49).flex_none().pl(16).pr(8).gap(8).items_center().border_b_1().border_color(t.border)
    .child(div().flex_none().text_size(17).font_bold().text_color(strong(t)).child("저장됨"))
    .child(div().min_w(0).flex_1().truncate().text_size(13).text_color(t.muted).child(s?.spaceName ? `#${s.spaceName}` : ""))
    .child(div().id("saved-pane-close").size(28).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_size(18).text_color(t.muted).tooltip("닫기").hover((st) => st.bg(t.hover).text_color(strong(t)))
      .on_click(close).child("×"));
  if (!s) {
    return v_flex().id("saved-pane").size_full().rounded(10).overflow_hidden().border_1().border_color(t.border).bg(t.background).child(head)
      .child(div().p(16).text_size(13).text_color(t.muted).child("저장됨 목록에서 메시지를 고르면 여기에 보여요."));
  }
  return v_flex().id("saved-pane").size_full().rounded(10).overflow_hidden().border_1().border_color(t.border).bg(t.background).child(head)
    .child(v_flex().id("saved-pane-body").flex_1().min_h(0).overflow_y_scroll().px(16).py(14).gap(12)
      .child(h_flex().gap(10).items_start()
        .child(avatar(t, s, 36))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(h_flex().gap(8).items_center()
            .child(div().min_w(0).truncate().text_size(15).font_bold().text_color(strong(t)).child(s.author ?? ""))
            .child(div().flex_none().text_size(12).text_color(t.muted).child(`${dateLabel(s.at ?? s.savedAt)}${s.at && dateLabel(s.at) !== timeLabel(s.at) ? ` ${timeLabel(s.at)}` : ""}`)))
          .child(TextView.markdown(`saved-text-${s.savedAt}`, s.text ?? "").raw_html(false).selectable(true)
            .text_size(15).text_color(t.foreground))
          .when(Boolean(s.tabName), (el) => el.child(div().pt(4).text_size(12.5).text_color(t.dim).child(`#${s.spaceName ?? ""} · ${s.tabName}`))))))
    .child(h_flex().flex_none().px(16).py(12).gap(8).border_t_1().border_color(t.border)
      .child(paneButton(t, "saved-go", "채널로 이동", true, () => goToChannel(s)))
      .child(paneButton(t, "saved-remove", "저장 취소", false, () => { removeSaved(s.id); close(); })));
}
