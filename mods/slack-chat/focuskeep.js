// 글을 쓰는 중에 채팅 입력란이 포커스를 잃으면(알림 창, 레이아웃 교체, 화면 다시 그리기 등) 되돌린다.
// 사람이 다른 곳을 눌렀거나, 다른 앱으로 갔거나, 메뉴·팔레트·대화상자를 열었으면 건드리지 않는다.
// 무엇이 포커스를 가져갔는지 data/slack-chat/focus-restore.log 에 남긴다(마지막 50줄).
// 입력란을 눌렀는데 포커스가 안 잡히면 그때 상태를 data/slack-chat/focus-lost.log 에 남긴다(noteClick).
import { exec, appHome, focused, window as appWindow } from "herdr";
import * as fs from "fs/promises";

const TYPED_MS = 60000;  // 마지막 입력에서 이만큼 안에 잃은 포커스만 되돌린다
const SETTLE_MS = 350;   // 잃은 뒤 이만큼 기다린다: 클릭이면 그 사이 마우스를 떼는 기록이 남는다
const CLICK_CHECK_MS = 400; // 입력란을 누른 뒤 이만큼 지나도 포커스가 없으면 기록한다
const LOST_GAP_MS = 5000;   // 못 잡힌 클릭 기록 사이 최소 간격
const LOG = (name = "focus-restore") => `${appHome()}/data/slack-chat/${name}.log`;

async function log(line, name) {
  try {
    const file = LOG(name);
    const old = await fs.readFile(file, "utf8").catch(() => "");
    const lines = [...old.split("\n").filter(Boolean), JSON.stringify(line)].slice(-50);
    await fs.writeFile(file, lines.join("\n") + "\n");
  } catch {}
}

async function appStatus() {
  try { return JSON.parse((await exec("herdr-app", ["status"], { timeout: 3000 })).stdout); } catch { return null; }
}

// 띄운 창(kind: window, 알림·미리보기)은 키보드를 빼앗아도 되돌린다. 대화상자·팝업(메뉴, 팔레트)은 사람이 연 것이다.
const blocking = (overlay) => {
  const s = JSON.stringify(overlay ?? "").toLowerCase();
  return !(s.includes("toast") || s.includes('"window"'));
};

// 입력란의 blur 처리에서 부른다. view: typedAt(마지막 입력), pointerAt(마지막 마우스 뗌),
// otherFocusAt(이 채팅의 다른 입력칸이 포커스를 받은 때), inputFocused, input, chatVisible().
export function keepFocus(view, cx) {
  const blurAt = Date.now();
  const blur = view.lastBlur = { at: new Date(blurAt).toISOString(), skip: null };
  if (blurAt - (view.typedAt ?? 0) > TYPED_MS) { blur.skip = "not-typing"; return; }
  cx.timer.after(SETTLE_MS, (cx) => {
    if (view.inputFocused) { blur.skip = "refocused"; return; }
    if ((view.pointerAt ?? 0) >= blurAt - 100) { blur.skip = "clicked-elsewhere"; return; }
    if ((view.otherFocusAt ?? 0) >= blurAt - 100) { blur.skip = "other-input"; return; }
    if (!appWindow()?.active) { blur.skip = "window-inactive"; return; }
    let visible = false;
    try { visible = view.chatVisible(); } catch {}
    if (!visible) { blur.skip = "chat-hidden"; return; }
    cx.spawn(async (cx) => {
      const status = await appStatus();
      const overlays = status?.overlays ?? [];
      if (overlays.some(blocking)) { blur.skip = "overlay"; blur.overlays = overlays; return; }
      if (view.inputFocused || (view.pointerAt ?? 0) >= blurAt - 100) return;
      view.input.focus();
      blur.skip = "restored";
      cx.notify();
      log({ at: new Date().toISOString(), term: view.term ?? null, after: Date.now() - blurAt,
        overlays, focusedPane: status?.focused_pane ?? null, focused: focused() });
    });
  });
}

// 입력란(composer)을 마우스로 누를 때 부른다. 잠시 뒤에도 포커스가 없으면 그때 상태를 남긴다:
// 앱 오버레이, 포커스된 패인, 창 활성 여부, 마지막으로 포커스를 잃은 때와 되돌리지 않은 이유.
export function noteClick(view, cx) {
  const clickAt = Date.now();
  cx.timer.after(CLICK_CHECK_MS, (cx) => {
    if (view.inputFocused || view.otherFocusAt >= clickAt) return;
    if (clickAt - (view.lostLoggedAt ?? 0) < LOST_GAP_MS) return;
    view.lostLoggedAt = clickAt;
    let visible = null;
    try { visible = view.chatVisible(); } catch {}
    cx.spawn(async () => {
      const status = await appStatus();
      log({ at: new Date(clickAt).toISOString(), what: "click-no-focus", term: view.term ?? null, pane: view.pane ?? null,
        windowActive: appWindow()?.active ?? null, chatVisible: visible, inputFocused: view.inputFocused,
        lastBlur: view.lastBlur ?? null, overlays: status?.overlays ?? null, floats: status?.floats ?? null,
        focusedPane: status?.focused_pane ?? null, layout: status?.layout ?? null, errors: status?.errors ?? null,
        focused: focused() }, "focus-lost");
    });
  });
}
