// 오른쪽 위 ? : 'Herdr Slack 정보' 창(dialog). 레이아웃 그림 · 설치된 버전 · 새 버전 확인 결과,
// [지금 업데이트](새 버전이 있을 때) 또는 [새 버전 확인], 아래에 단축키 도움말 · GitHub.
// 업데이트는 알림창과 같이 레일에 맡긴다(UPDATE_REQUEST_KEY): 이 창이 닫혀도 끝까지 간다.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, setShared, run, exec, window } from "herdr";
import { strong } from "./parts.js";
import { localVersion, remoteVersion, newer, updateState, updateOverlay, UPDATE_REQUEST_KEY, REPO } from "./update.js";

// 로고 자리: 레이아웃을 만들 때 그린 그림(layouts/slack.svg, 설정 화면의 레이아웃 미리보기). Slack 로고는 쓰지 않는다.
const LOGO = "layouts/slack.svg";
export const aboutOverlay = () => ({ mod: "slack", kind: "dialog", width: 380, height: 370, props: { view: "about" } });

function refresh(view, cx) {
  const a = (view.about = { ...(view.about ?? {}), checking: true, error: null });
  cx.spawn(async (cx) => {
    a.current = await localVersion();
    cx.notify();
    try { a.latest = await remoteVersion(); } catch (e) { a.latest = null; a.error = String(e?.message ?? e); }
    a.checking = false;
    cx.notify();
  });
  cx.notify();
}

export const initAbout = (view, cx) => refresh(view, cx);

export function renderAbout(view, t) {
  const p = props() ?? {};
  const a = view.about ?? {};
  const close = () => closeOverlay(p.overlay);
  const cur = a.current?.version ?? null;
  const fresh = Boolean(a.latest && cur && newer(a.latest.version, cur));
  const running = Boolean(updateState().running);
  const status = running ? "업데이트하는 중이에요…"
    : a.checking ? "새 버전을 확인하는 중…"
      : a.error ? "새 버전을 확인하지 못했어요"
        : fresh ? `새 버전 ${a.latest.version}이 나왔어요` : "최신 버전이에요";
  const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(6)
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(13).font_bold().cursor_pointer()
    .hover((s) => s.opacity(0.88)).on_click(action).child(text);
  const link = (id, text, action) => div().id(id).text_size(12.5).text_color(t.muted).cursor_pointer()
    .hover((s) => s.text_color(strong(t)).underline()).on_click(action).child(text);
  const openRepo = () => exec(window()?.platform === "macos" ? "open" : "xdg-open", [`https://github.com/${REPO}`]);
  return v_flex().id("about").size_full().px(24).pt(26).pb(20).gap(6).items_center().bg(t.popover)
    .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
    .child(image(LOGO).w(160).h(100).flex_none().rounded(10))
    .child(div().pt(8).text_size(19).font_bold().text_color(strong(t)).child("Herdr Slack"))
    .child(div().text_size(13).text_color(t.muted).child(cur ? `버전 ${cur}${a.current?.date ? ` · ${a.current.date}` : ""}` : "버전을 읽는 중…"))
    .child(div().text_size(13).text_color(fresh ? strong(t) : t.dim).when(fresh, (el) => el.font_bold()).tooltip(a.error ?? "").child(status))
    .child(div().flex_1())
    .child(h_flex().gap(8).items_center()
      .when(fresh && !running, (el) => el.child(button("about-update", "지금 업데이트", true, () => {
        setShared(UPDATE_REQUEST_KEY, { action: "install", at: Date.now() });
        close();
      })))
      .when(!fresh && !running, (el) => el.child(button("about-check", "새 버전 확인", false, (_e, cx) => refresh(view, cx))))
      .child(button("about-close", "닫기", false, close)))
    .child(h_flex().pt(10).gap(14).items_center()
      // 새 버전이 있으면 설치된 버전 이후 바뀐 점을 버전마다(업데이트 알림창으로).
      .when(fresh, (el) => el.child(link("about-notes", "바뀐 점 보기", () => { close(); openOverlay(updateOverlay(a.current, a.latest)); })))
      .child(link("about-keys", "단축키 도움말", () => { close(); run("app.help"); }))
      .child(link("about-github", "GitHub", openRepo)));
}
