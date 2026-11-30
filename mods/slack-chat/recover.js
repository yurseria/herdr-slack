// Herdr 는 화면 그리기가 중단되면(render 가 시간 초과로 끊기거나 예외를 던지면) "This view could not be
// re-rendered" 를 띄우고 마지막으로 성공한 화면에 머문다. 탭을 옮겨도 그대로였고, 모드를 다시 불러오면 풀렸다.
// render 의 시작·끝 시각으로 그 상태를 알아채고, 점점 늦게 몇 번만 모드를 다시 불러온다.
import { appHome, shared, setShared, notify } from "herdr";
import * as fs from "fs/promises";

const KEY = "slack.chatRecover";              // { tries, at, pending, notified }
const DELAYS = [2000, 5000, 15000, 45000];   // 에러를 본 뒤 기다리는 시간, 시도마다 늘어난다
const STUCK_MS = 1500;                       // 그리기가 이만큼 끝나지 않으면 중단된 것으로 본다
const QUIET_MS = 10 * 60 * 1000;             // 마지막 시도 뒤 이만큼 탈이 없으면 횟수를 처음부터 센다
const PENDING_MS = 10000;                    // 다시 불러오기를 요청했는데 이만큼 소식이 없으면 요청을 잊는다
// 이 폴더의 파일을 쓰면 Herdr 가 모드의 모든 창을 다시 불러온다(숨김 파일은 무시하므로 보이는 이름).
const STAMP = () => `${appHome()}/mods/slack-chat/reload.stamp`;

function record() {
  const rec = shared(KEY) ?? {};
  if (Date.now() - (rec.at ?? 0) > QUIET_MS) return { tries: 0, at: 0 };
  return rec;
}

// 모드를 다시 불러온다. manual 이면(알림 버튼) 횟수를 처음부터 센다.
export function reloadChat(manual = false) {
  const rec = manual ? { tries: 0, at: 0 } : record();
  setShared(KEY, { tries: (rec.tries ?? 0) + (manual ? 0 : 1), at: Date.now(), pending: true });
  fs.writeFile(STAMP(), String(Date.now())).catch(() => {});
}

// 새로 뜬 창이 부른다: 요청한 다시 불러오기가 끝났다.
export function markBooted() {
  const rec = shared(KEY);
  if (rec?.pending) setShared(KEY, { ...rec, pending: false });
}

// view.renderStart / renderEnd / brokenSince 는 render 가 적는다. 보이는 창에서 그리기가 끝나지 않은 채로 남아 있으면 처리한다.
export function watchRender(view, cx) {
  cx.timer.every(1000, () => {
    const started = view.renderStart ?? 0;
    const since = view.brokenSince ?? started;
    const stuck = started > (view.renderEnd ?? 0) && Date.now() - since > STUCK_MS;
    if (!stuck) { view.failedAt = null; return; }
    let visible = false;
    try { visible = view.chatVisible(); } catch {}
    if (!visible) return;
    view.failedAt ??= Date.now();
    const rec = record();
    if (rec.pending && Date.now() - rec.at < PENDING_MS) return;
    const tries = rec.tries ?? 0;
    if (tries >= DELAYS.length) {
      if (!rec.notified) {
        setShared(KEY, { ...rec, pending: false, notified: true });
        notify({ title: "채팅 화면을 다시 불러오지 못했어요", level: "error", timeout: 20000,
          body: `${DELAYS.length}번 다시 불러왔지만 그리기가 계속 멈춰요. 누르면 한 번 더 불러와요.`,
          action: { name: "slack-chat.reload" } });
      }
      return;
    }
    if (Date.now() - view.failedAt >= DELAYS[tries]) reloadChat();
  });
}
