// '테마' 창(레일의 달 버튼): Slack 의 환경설정 > 테마 화면을 따른다.
//   색상 모드      라이트 · 다크 · 시스템 (settings.json 의 appearance)
//   Slack 테마     묶음별 기본 테마(단일 색상 · 시력 보조 색상 · 재미있고 새로움 · 업데이트된 클래식)
//   사용자 지정 테마  공유 · 가져오기 · 깜짝 제안, 색 네 가지, 창 그라데이션, 더 어두운 사이드바(라이트만)
// 바꾸는 즉시 적용된다. 색 코드를 타이핑할 때만 입력이 멈추고 0.5초 뒤에 창 바탕을 다시 만든다.
import { div, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, exec, notify } from "herdr";
import { PRESETS, PRESET_GROUPS, APPEARANCES, slackTheme, setSlackTheme, applyBackground, pickColor, isHex, normHex,
  readAppearance, setAppearance, isLight, luma, mixColor, themeString, parseThemeString, surpriseTheme, swatchColors, presetFields, canDarkenSidebar } from "./theme.js";
import { icon, strong } from "./parts.js";

const FIELDS = [
  { key: "nav", label: "시스템 탐색" },
  { key: "selected", label: "선택된 항목" },
  { key: "presence", label: "현재 상태" },
  { key: "notify", label: "알림" },
];
const APPEARANCE_ICONS = { light: "sun", dark: "moon", system: "laptop" };
const BG_DELAY_MS = 500;
const WIDTH = 640;
const PAD = 24;
const CARD_GAP = 10;
const CARD_W = Math.floor((WIDTH - PAD * 2 - 12 - CARD_GAP * 2) / 3); // 12: 세로 스크롤 막대 자리

export const themeOverlay = () => ({ mod: "slack", kind: "dialog", width: WIDTH, height: 720, props: { view: "theme" } });

// pbcopy 는 로케일 없이 실행되면 글자가 비는 일이 있어 UTF-8 로 연다(slack-chat 과 같다).
const copyText = (text) => exec("sh", ["-c", 'printf "%s" "$1" | env -u LC_ALL LC_CTYPE=UTF-8 pbcopy', "sh", text]);
const pasteText = async () => (await exec("sh", ["-c", "env -u LC_ALL LC_CTYPE=UTF-8 pbpaste"])).stdout ?? "";

export function initThemePanel(view, _cx) {
  const theme = slackTheme();
  view.colorInputs = {};
  view.bgTicket = 0;
  view.themeTab = PRESETS.some((p) => p.id === theme.preset) ? "slack" : "custom";
  // Repaint the window background a moment after the last change (typing a hex value changes it often).
  // 색 코드를 타이핑할 때는 글자마다 다시 만들지 않도록 잠깐 기다린다(delay). 테마·체크박스를 누를 때는 바로.
  view.scheduleBackground = (cx2, delay = 0) => {
    const ticket = ++view.bgTicket;
    const run = (cx3) => { if (ticket === view.bgTicket) cx3.spawn(async () => { await applyBackground(); }); };
    if (delay > 0) cx2.timer.after(delay, run); else run(cx2);
  };
  view.fillInputs = () => { for (const f of FIELDS) view.colorInputs[f.key].set_value(slackTheme()[f.key]); };
  view.setColors = (colors, cx2) => {
    setSlackTheme({ ...colors, preset: "custom" });
    view.fillInputs();
    view.scheduleBackground(cx2);
    cx2.notify();
  };
  view.setColor = (key, hex, cx2) => {
    setSlackTheme({ preset: "custom", [key]: hex });
    if (key === "nav" || key === "selected") view.scheduleBackground(cx2, BG_DELAY_MS);
    cx2.notify();
  };
  for (const f of FIELDS) {
    const input = InputState.new({ value: theme[f.key], placeholder: "#RRGGBB" });
    input.on("change", (_e, cx2) => {
      const v = input.value();
      if (isHex(v) && normHex(v) !== slackTheme()[f.key]) view.setColor(f.key, normHex(v), cx2);
    });
    view.colorInputs[f.key] = input;
  }
  view.usePreset = (preset, cx2) => {
    // Slack 처럼 테마마다 정해진 '더 어두운 사이드바' 값도 함께 바꾼다.
    setSlackTheme({ ...presetFields(preset), preset: preset.id, darkerSidebar: preset.sidebarInverted });
    view.fillInputs();
    view.scheduleBackground(cx2);
    cx2.notify();
  };
  view.pick = (key, cx2) => cx2.spawn(async (cx3) => {
    const hex = await pickColor(slackTheme()[key]);
    if (!hex) return;
    view.colorInputs[key].set_value(hex);
    view.setColor(key, hex, cx3);
  });
  view.share = (cx2) => cx2.spawn(async () => {
    const text = themeString();
    const r = await copyText(text).catch(() => null);
    notify(r?.code === 0 ? { title: "테마 색을 복사했어요", body: text, level: "success" }
      : { title: "테마 색을 복사하지 못했어요", body: text, level: "error" });
  });
  view.importTheme = (cx2) => cx2.spawn(async (cx3) => {
    const parsed = parseThemeString(await pasteText().catch(() => ""));
    if (!parsed) {
      notify({ title: "클립보드에 테마 색이 없어요", body: "예: #9C0000,#070C52,#000261,#026B5A 를 복사한 뒤 다시 눌러 주세요.", level: "warning" });
      return;
    }
    view.setColors(parsed, cx3);
  });
  view.surprise = (cx2) => view.setColors(surpriseTheme(), cx2);
  // 화면 모드: settings() 에서 읽어 오고, 고르면 settings.json 에 쓴다(창은 보여 주기만 한다).
  view.appearance = readAppearance();
  view.useAppearance = (id, cx2) => {
    const before = view.appearance;
    view.appearance = id;
    cx2.notify();
    cx2.spawn(async (cx3) => {
      if (await setAppearance(id)) return;
      view.appearance = before;
      cx3.notify();
    });
  };
  view.toggle = (key, cx2) => {
    setSlackTheme({ [key]: !slackTheme()[key] });
    view.scheduleBackground(cx2);
    cx2.notify();
  };
}

// 두 색을 왼쪽 위에서 오른쪽 아래로 섞은 동그라미(Slack 테마 견본).
const CIRCLE = () => PathBuilder.fill().move_to("100%", "50%")
  .arc_to("50%", "50%", 0, false, true, "0%", "50%").arc_to("50%", "50%", 0, false, true, "100%", "50%").close().build();
function swatch(a, b, size) {
  return div().size(size).flex_none().relative()
    .child(window.paint_path(CIRCLE(), Background.linear_gradient(135, a, b)).absolute().top(0).left(0).size_full());
}

function checkbox(t, id, on, iconName, title, desc, action) {
  return h_flex().id(id).pt(14).gap(10).items_start().cursor_pointer()
    .on_click((_e, cx) => action(cx))
    .child(div().size(18).mt(2).flex_none().rounded(4).flex().items_center().justify_center()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : "#00000000")
      .text_size(12).font_bold().text_color(t.accent_foreground).child(on ? "✓" : ""))
    .child(v_flex().gap(3)
      .child(h_flex().gap(6).items_center().text_color(strong(t))
        .child(icon(iconName, 16)).child(div().text_size(15).child(title)))
      .child(div().text_size(13).text_color(t.muted).child(desc)));
}

function outlineButton(t, id, iconName, text, action) {
  return h_flex().id(id).h(34).px(12).gap(8).items_center().rounded(8).cursor_pointer()
    .border_1().border_color(t.input).bg(t.popover).text_color(strong(t))
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => action(cx))
    .child(icon(iconName, 16)).child(div().text_size(14).font_bold().child(text));
}

export function renderThemePanel(view, t) {
  const p = props() ?? {};
  const theme = slackTheme();
  const light = isLight(t);
  const close = () => closeOverlay(p.overlay);
  const heading = (text, top = 20) => div().pt(top).pb(10).text_size(16).font_bold().text_color(strong(t)).child(text);

  // 색상 모드: 고른 칸은 강조색 테두리에 바깥 고리.
  const appearanceButton = (a) => {
    const on = view.appearance === a.id;
    return div().flex_1().p(3).rounded(11).when(on, (el) => el.bg(`${t.accent}55`))
      .child(h_flex().id(`appearance-${a.id}`).h(44).gap(10).justify_center().items_center().rounded(8).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.input).bg(on ? t.raised : t.popover)
        .text_color(strong(t)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => view.useAppearance(a.id, cx))
        .child(icon(APPEARANCE_ICONS[a.id], 18)).child(div().text_size(15).font_bold().child(a.name)));
  };

  const underline = light ? theme.nav : mixColor(theme.nav, "#FFFFFF", 0.7);
  const tab = (id, text) => {
    const on = view.themeTab === id;
    return v_flex().id(`tab-${id}`).px(14).pt(6).cursor_pointer()
      .on_click((_e, cx) => { view.themeTab = id; cx.notify(); })
      .child(div().pb(10).text_size(15).font_bold().text_color(on ? strong(t) : t.muted).child(text))
      .child(div().h(3).rounded(2).bg(on ? underline : "#00000000"));
  };

  const presetCard = (preset) => {
    const on = theme.preset === preset.id;
    return h_flex().id(`preset-${preset.id}`).w(CARD_W).h(68).px(14).gap(14).items_center().rounded(6).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.raised : t.popover)
      .hover((s) => s.border_color(t.accent))
      .on_click((_e, cx) => view.usePreset(preset, cx))
      .child(swatch(...swatchColors(preset, !light), 44))
      .child(div().flex_1().min_w(0).text_size(15).font_bold().text_color(strong(t)).child(preset.name));
  };
  const slackTab = () => v_flex().children(PRESET_GROUPS.map((g) => v_flex()
    .child(heading(g.name, 18))
    .child(h_flex().flex_wrap().gap(CARD_GAP).children(PRESETS.filter((x) => x.group === g.id).map(presetCard)))));

  // 색 칸: 라이트는 그 색을 아주 연하게 깐 바탕, 다크는 어둡게 깐 바탕(Slack 과 같다).
  const colorField = (f) => {
    const c = theme[f.key];
    const bg = light ? mixColor(c, "#FFFFFF", 0.93) : mixColor(c, "#000000", 0.78);
    const text = light ? (luma(c) > 150 ? "#1D1C1D" : mixColor(c, "#1D1C1D", 0.35)) : (luma(c) < 110 ? mixColor(c, "#FFFFFF", 0.8) : c);
    return v_flex().gap(8)
      .child(div().text_size(15).font_bold().text_color(strong(t)).child(f.label))
      .child(h_flex().w(CARD_W * 1.5 + CARD_GAP / 2).h(44).pl(8).pr(6).gap(10).items_center().rounded(22)
        .border_1().border_color(light ? t.input : mixColor(c, "#000000", 0.5)).bg(bg)
        .child(div().size(28).flex_none().rounded_full().bg(c).border_1().border_color(light ? "#00000022" : "#ffffff33"))
        .child(div().flex_1().min_w(0).child(Input.new(view.colorInputs[f.key]).h(30).px(2).border_0().bg("#00000000")
          .text_size(15).text_color(text)))
        .child(div().id(`pick-${f.key}`).size(30).flex_none().flex().items_center().justify_center().rounded_full()
          .cursor_pointer().text_color(text).tooltip("색 고르기").hover((s) => s.bg(light ? "#0000000f" : "#ffffff14"))
          .on_click((_e, cx) => view.pick(f.key, cx)).child(icon("square-pen", 16))));
  };
  const customTab = () => v_flex()
    .child(heading("테마 색상", 18))
    .child(h_flex().gap(12)
      .child(outlineButton(t, "share", "share", "공유", (cx) => view.share(cx)))
      .child(outlineButton(t, "import", "arrow-up", "가져오기", (cx) => view.importTheme(cx)))
      .child(outlineButton(t, "surprise", "sparkles", "깜짝 제안", (cx) => view.surprise(cx))))
    .child(h_flex().pt(18).flex_wrap().gap_x(CARD_GAP).gap_y(16).children(FIELDS.map(colorField)))
    .child(div().pt(4))
    .child(checkbox(t, "gradient-toggle", theme.gradient, "gradient-swatch", "창 그라데이션",
      "창 배경에서 시스템 탐색과 선택된 항목 색상을 함께 혼합합니다.", (cx) => view.toggle("gradient", cx)))
    .when(light && canDarkenSidebar(theme), (el) => el.child(checkbox(t, "darker-toggle", theme.darkerSidebar, "sidebar-dark", "더 어두운 사이드바",
      "라이트 모드에서 창 바탕을 연하게 바꾸지 않고 고른 색 그대로 칠합니다.", (cx) => view.toggle("darkerSidebar", cx))));

  return v_flex().id("theme-panel").size_full().bg(t.popover)
    .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
    .child(h_flex().px(PAD).pt(20).pb(4).items_center().flex_none()
      .child(div().flex_1().text_size(20).font_bold().text_color(strong(t)).child("테마"))
      .child(div().id("theme-close").size(28).flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_size(18).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(strong(t))).on_click(close).child("×")))
    .child(v_flex().id("theme-body").flex_1().min_h(0).overflow_y_scrollbar().px(PAD).pb(PAD)
      .child(heading("색상 모드", 12))
      .child(div().pb(12).text_size(14).text_color(t.muted)
        .child("창의 모양을 라이트 또는 다크 모드로 할지, 컴퓨터의 설정을 따를지 선택하세요."))
      .child(h_flex().gap(6).children(["light", "dark", "system"].map((id) => appearanceButton(APPEARANCES.find((a) => a.id === id)))))
      .child(h_flex().mt(26).border_b_1().border_color(t.border)
        .child(tab("slack", "Slack 테마")).child(tab("custom", "사용자 지정 테마")))
      .child(view.themeTab === "slack" ? slackTab() : customTab()));
}
