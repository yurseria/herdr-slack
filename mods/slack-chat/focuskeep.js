// 글을 쓰는 중에 채팅 입력란이 포커스를 잃으면(알림 창, 레이아웃 교체, 화면 다시 그리기 등) 되돌린다.
// 사람이 다른 곳을 눌렀거나, 다른 앱으로 갔거나, 메뉴·팔레트·대화상자를 열었으면 건드리지 않는다.
// 무엇이 포커스를 가져갔는지 data/slack-chat/focus-restore.log 에 남긴다(마지막 50줄).
import { exec, appHome, focused, window as appWindow } from "herdr";
import * as fs from "fs/promises";

const TYPED_MS = 60000;  // 마지막 입력에서 이만큼 안에 잃은 포커스만 되돌린다
const SETTLE_MS = 350;   // 잃은 뒤 이만큼 기다린다: 클릭이면 그 사이 마우스를 떼는 기록이 남는다
const LOG = () => `${appHome()}/data/slack-chat/focus-restore.log`;

async function log(line) {
  try {
    const old = await fs.readFile(LOG(), "utf8").catch(() => "");
    const lines = [...old.split("\n").filter(Boolean), JSON.stringify(line)].slice(-50);
    await fs.writeFile(LOG(), lines.join("\n") + "\n");
  } catch {}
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
  if (blurAt - (view.typedAt ?? 0) > TYPED_MS) return;
  cx.timer.after(SETTLE_MS, (cx) => {
    if (view.inputFocused) return;
    if ((view.pointerAt ?? 0) >= blurAt - 100) return;
    if ((view.otherFocusAt ?? 0) >= blurAt - 100) return;
    if (!appWindow()?.active) return;
    let visible = false;
    try { visible = view.chatVisible(); } catch {}
    if (!visible) return;
    cx.spawn(async (cx) => {
      let status = null;
      try { status = JSON.parse((await exec("herdr-app", ["status"], { timeout: 3000 })).stdout); } catch {}
      const overlays = status?.overlays ?? [];
      if (overlays.some(blocking)) return;
      if (view.inputFocused || (view.pointerAt ?? 0) >= blurAt - 100) return;
      view.input.focus();
      cx.notify();
      log({ at: new Date().toISOString(), term: view.term ?? null, after: Date.now() - blurAt,
        overlays, focusedPane: status?.focused_pane ?? null, focused: focused() });
    });
  });
}
