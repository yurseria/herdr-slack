// 슬랙 테마: Slack 의 환경설정 > 테마를 따른다.
//   Slack 테마(preset)  Slack 앱의 테마 정의(slackpalettes.js): 역할별 팔레트 + 밝기. 모드마다 다른 명암을 칠한다.
//   사용자 지정          색 네 가지(hex). Slack 처럼 그 색조의 명암 단계를 만들어 모드에 맞는 단계를 칠한다.
//     nav       시스템 탐색 (primary)    창 바탕(위 띠·레일·사이드바 뒤)
//     selected  선택된 항목 (highlight1) 그라데이션의 끝색, 사이드바에서 지금 채널의 강조
//     presence  현재 상태 (highlight2)   내 아바타의 접속 점
//     notify    알림 (important)         멘션 뱃지
//   gradient       창 그라데이션 — 창 바탕을 nav 에서 selected 로 섞는다(끄면 한 색)
//   darkerSidebar  더 어두운 사이드바 — Slack 의 light-inverted-sidebar 모드(라이트에서만)
// shared "slack.theme" 에 { preset, nav, selected, presence, notify, gradient, darkerSidebar } 로 둔다.
import { shared, setShared, exec, appHome, notify, settings, theme as herdrTheme } from "herdr";
import * as fs from "fs/promises";
import { findNode } from "./presentation.js";
import { PALETTES, SLACK_THEME_GROUPS } from "./slackpalettes.js";

const THEME_KEY = "slack.theme";
const INVERTED = "light-inverted-sidebar";

export const PRESET_GROUPS = SLACK_THEME_GROUPS.map(({ id, name }) => ({ id, name }));
export const PRESETS = SLACK_THEME_GROUPS.flatMap((g) => g.themes.map((x) => ({ ...x, group: g.id })));
const presetOf = (theme) => PRESETS.find((p) => p.id === theme?.preset) ?? null;

export const isHex = (v) => /^#?[0-9a-f]{6}$/i.test(String(v ?? "").trim());
export const normHex = (v) => `#${String(v).trim().replace(/^#/, "").toUpperCase()}`;

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(normHex(hex).slice(i, i + 2), 16));
const hexOf = (rgb) => `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
// 사람 눈 기준 밝기(0~255).
export const luma = (hex) => { const [r, g, b] = rgbOf(hex); return 0.299 * r + 0.587 * g + 0.114 * b; };
// hex 를 to 쪽으로 k(0~1)만큼 섞는다.
export const mixColor = (hex, to, k) => {
  const a = rgbOf(hex), b = rgbOf(to);
  return hexOf(a.map((c, i) => c + (b[i] - c) * k));
};
// 색이 칠해진 칸(고른 채널, 뱃지) 위 글자: 밝은 칸엔 검은 글자, 어두운 칸엔 흰 글자.
export const textOn = (hex) => (luma(hex) > 160 ? "#1D1C1D" : "#FFFFFF");

// 바탕이 밝은 테마인가(시스템이 라이트면 themes/slack-light.json). 바탕색의 밝기로 판단한다.
let lastBg, lastLight;
export function isLight(t) {
  if (t.background === lastBg) return lastLight; // 렌더마다 여러 번 불리니 바탕이 같으면 다시 계산하지 않는다.
  lastBg = t.background;
  const hex = String(t.background ?? "").replace(/^#/, "");
  if (!/^[0-9a-f]{6}/i.test(hex)) return (lastLight = false);
  return (lastLight = luma(`#${hex.slice(0, 6)}`) > 140);
}

// ---- 명암 단계(Slack 과 같은 이름 "0" ~ "100")
// 사용자 지정 색의 단계별 명도(Slack 의 tone 표). 라이트는 0 이 가장 밝고, 다크는 0 이 가장 어둡다.
const LIGHT_TONES = { 0: 97, 5: 91, 10: 85, 20: 78, 30: 69, 40: 57, 50: 45, 60: 38, 70: 28, 80: 19, 90: 11, 100: 4 };
const SHADES = Object.keys(LIGHT_TONES);
const DARK_TONES = Object.fromEntries(SHADES.map((s, i) => [s, LIGHT_TONES[SHADES[SHADES.length - 1 - i]]]));
const tonesOf = (mode) => (mode === "dark" ? DARK_TONES : LIGHT_TONES);

// Slack getConicGradientShadeColor: 창 바탕(primary)과 그라데이션 끝(highlight1)의 단계.
function conicShade(mode, role, b) {
  if (role === "primary") {
    if (mode === "dark") return "10";
    const inv = mode === INVERTED;
    return { 1: "0", 2: "5", 3: "10", 4: inv ? "70" : "60", 5: inv ? "80" : "70", 6: inv ? "90" : "80" }[b] ?? "70";
  }
  if (mode === "dark") return "0";
  return { 1: "10", 2: "20", 3: "30", 4: "80", 5: "90", 6: "100" }[b] ?? "90";
}
// Slack 테마 변수의 단계: 선택된 항목(base-hgl-1), 현재 상태(base-inv-hgl-2), 알림(base-inv-imp).
const ITEM_SHADE = { dark: "30", [INVERTED]: "0", light: "80" };
const PRESENCE_SHADE = { dark: "60", [INVERTED]: "50", light: "50" };
const NOTIFY_SHADE = { dark: "30", [INVERTED]: "70", light: "70" };
// 사이드바(Slack --dt_color-theme-surf-inv-sec): 창 바탕 위에 얹는 반투명 한 겹. [색, 불투명도]
//   라이트  흰색 90% — 테마와 상관없이 거의 흰 단색(라이트에서만 팔레트를 쓰지 않는다)
//   라이트 + 더 어두운 사이드바  primary 팔레트 0 단계를 11% — 창 바탕이 거의 그대로 비친다
//   다크    gray 팔레트(다크) 0 단계를 60% — 창 바탕을 어둡게 누른다
const SIDE_ALPHA = { light: 0.9, [INVERTED]: 0.11, dark: 0.6 };
const withAlpha = (hex, a) => `${normHex(hex)}${Math.round(a * 255).toString(16).padStart(2, "0").toUpperCase()}`;
// 테마 견본 동그라미(Slack getLinearGradientShadeFromPaletteBrightness): 135도, primary → highlight1.
const SWATCH_SHADES = { 1: ["0", "10"], 2: ["5", "20"], 3: ["10", "30"], 4: ["60", "80"], 5: ["70", "90"], 6: ["80", "100"] };
const brightnessOfShade = (s) => ({ 0: 1, 5: 1, 10: 2, 20: 2, 30: 3, 40: 3, 50: 4, 60: 4, 70: 5, 80: 5, 90: 6, 100: 6 }[s] ?? 5);

// ---- 사용자 지정 색의 명암 단계: 색조·채도는 두고 명도(CIELAB L*)만 바꾼다. Slack 은 HCT 를 쓰는데 L* 가 HCT 의 tone 과 같다.
const toLinear = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLinear = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const WHITE = [0.95047, 1, 1.08883];
const labF = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const labFi = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
function toLab(hex) {
  const [r, g, b] = rgbOf(hex).map(toLinear);
  const xyz = [0.4124 * r + 0.3576 * g + 0.1805 * b, 0.2126 * r + 0.7152 * g + 0.0722 * b, 0.0193 * r + 0.1192 * g + 0.9505 * b];
  const [fx, fy, fz] = xyz.map((v, i) => labF(v / WHITE[i]));
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function fromLab([l, a, b]) {
  const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const [x, y, z] = [labFi(fx) * WHITE[0], labFi(fy) * WHITE[1], labFi(fz) * WHITE[2]];
  const lin = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
  return { rgb: lin.map(fromLinear), inGamut: lin.every((v) => v >= -0.0005 && v <= 1.0005) };
}
const toneMemo = new Map();
// hex 와 같은 색조에서 명도가 tone(0~100)인 색. 화면에 못 그리는 색이면 채도를 줄인다.
function atTone(hex, tone) {
  const key = `${hex}|${tone}`;
  if (toneMemo.has(key)) return toneMemo.get(key);
  const [, a, b] = toLab(hex);
  let k = 1, out = fromLab([tone, a, b]);
  while (!out.inGamut && k > 0) { k = Math.max(0, k - 0.05); out = fromLab([tone, a * k, b * k]); }
  const res = hexOf(out.rgb);
  toneMemo.set(key, res);
  return res;
}
const customShade = (hex, mode, shade) => atTone(hex, tonesOf(mode)[shade]);
// 그 색 자신의 명도에 가장 가까운 단계.
function ownShade(hex, mode) {
  const l = toLab(hex)[0], tones = tonesOf(mode);
  return SHADES.reduce((best, s) => (Math.abs(tones[s] - l) < Math.abs(tones[best] - l) ? s : best), SHADES[0]);
}
// Slack getCustomHexFlatBackgroundShade: 색 자신의 단계를 밝기에 맞는 범위 안으로 당긴다.
function customFlatShade(hex, mode) {
  const b = brightnessOfShade(ownShade(hex, "light"));
  const z = +conicShade(mode, "primary", b), y = +conicShade(mode, "highlight1", b), j = +ownShade(hex, mode);
  if (mode === "dark") return String(j <= z ? j : z);
  return String(y <= j ? y : j <= z ? z : j);
}
// Slack getCustomHexHighlght1ConicGradientShadeColor.
function customEndShade(mode, flat) {
  if (mode === "dark") return "0";
  return { 0: "10", 5: "20", 10: "30", 20: "30", 30: "30", 40: "30", 50: "80", 60: "80", 70: "90" }[flat] ?? "100";
}

// 테마 밝기(1~6). Slack 테마는 정의된 값, 사용자 지정은 시스템 탐색 색의 명도로 정한다(Slack getBrightnessFromCustomHex).
export function themeBrightness(theme = slackTheme()) {
  const preset = presetOf(theme);
  if (preset) return preset.brightness;
  return isHex(theme.nav) ? brightnessOfShade(ownShade(normHex(theme.nav), "light")) : 5;
}
// '더 어두운 사이드바'는 밝기 4 이상인 테마에만 있다(Slack shouldInvertSidebar, 설정 창에서도 그 밖에는 숨긴다).
export const canDarkenSidebar = (theme = slackTheme()) => themeBrightness(theme) > 3;

// 지금 모드: dark | light | light-inverted-sidebar(라이트 + 더 어두운 사이드바).
export const themeMode = (theme = slackTheme(), light = isLight(herdrTheme())) =>
  (!light ? "dark" : theme.darkerSidebar && canDarkenSidebar(theme) ? INVERTED : "light");

// 테마를 모드에 맞춰 실제로 칠할 색으로 푼다: { nav, end, side, sideSolid, item, presence, notify }.
//   nav  창 바탕(그라데이션이면 시작색)   end  그라데이션 끝색   item  선택된 채널 바탕
//   side 사이드바 바탕(#RRGGBBAA, 창 바탕 위에 얹는다)   sideSolid  그 둘을 섞은 색(글자색·대비 판단용)
const colorMemo = new Map();
export function themeColors(theme = slackTheme(), mode = themeMode(theme)) {
  const key = JSON.stringify([mode, theme.preset, theme.nav, theme.selected, theme.presence, theme.notify, theme.gradient]);
  if (colorMemo.has(key)) return colorMemo.get(key);
  const preset = presetOf(theme);
  let out;
  if (preset && !preset.useCustomHex) {
    const pal = PALETTES[mode === "dark" ? "dark" : "light"];
    const b = preset.brightness;
    const shade = theme.gradient ? conicShade(mode, "primary", b) : conicShade(mode, mode === INVERTED ? "highlight1" : "primary", b);
    const nav = pal[preset.primary][shade];
    const sideColor = mode === "light" ? "#FFFFFF" : mode === "dark" ? PALETTES.dark.gray["0"] : PALETTES.light[preset.primary]["0"];
    const sideSolid = mixColor(nav, sideColor, SIDE_ALPHA[mode]);
    let item = pal[preset.highlight1][ITEM_SHADE[mode]];
    // 사이드바와 거의 같은 색이면 선택된 채널이 안 보이니 반대쪽 끝 단계로 바꾼다.
    if (Math.abs(luma(item) - luma(sideSolid)) < 45) item = pal[preset.highlight1][luma(sideSolid) < 128 ? (mode === "dark" ? "90" : "0") : (mode === "dark" ? "20" : "80")];
    out = { nav, end: pal[preset.highlight1][conicShade(mode, "highlight1", b)], side: withAlpha(sideColor, SIDE_ALPHA[mode]), sideSolid, item,
      presence: pal[preset.highlight2][PRESENCE_SHADE[mode]], notify: pal[preset.important][NOTIFY_SHADE[mode]] };
  } else {
    const c = preset ? { nav: preset.custom.primary, selected: preset.custom.highlight1, presence: preset.custom.highlight2, notify: preset.custom.important } : theme;
    const flat = customFlatShade(c.nav, mode);
    const nav = customShade(c.nav, mode, flat);
    const sideColor = mode === "light" ? "#FFFFFF" : mode === "dark" ? PALETTES.dark.gray["0"] : customShade(c.nav, "light", "0");
    out = { nav, end: customShade(c.selected, mode, customEndShade(mode, flat)),
      side: withAlpha(sideColor, SIDE_ALPHA[mode]), sideSolid: mixColor(nav, sideColor, SIDE_ALPHA[mode]),
      item: normHex(c.selected), presence: normHex(c.presence), notify: customShade(c.notify, mode, NOTIFY_SHADE[mode]) };
  }
  if (colorMemo.size > 200) colorMemo.clear();
  colorMemo.set(key, out);
  return out;
}

// 테마 견본 동그라미의 두 색(테마 창이 라이트인지 다크인지에 따라 다르다).
export function swatchColors(preset, dark) {
  const [a, b] = dark ? ["0", "10"] : SWATCH_SHADES[preset.brightness] ?? SWATCH_SHADES[5];
  if (preset.useCustomHex) {
    const mode = dark ? "dark" : "light";
    // 시력 보조 테마는 highlight1 이 거의 흰색이라 견본은 primary 의 두 단계로 그린다(Slack 견본과 같다).
    return [customShade(preset.custom.primary, mode, a), customShade(preset.custom.primary, mode, b)];
  }
  const pal = PALETTES[dark ? "dark" : "light"];
  return [pal[preset.primary][a], pal[preset.highlight1][b]];
}
// 테마를 고르면 사용자 지정 칸에 보여 줄 색(라이트 모드에서 칠하는 색).
export function presetFields(preset) {
  const c = themeColors({ preset: preset.id, gradient: false }, "light");
  const end = themeColors({ preset: preset.id, gradient: true }, "light").end;
  return { nav: c.nav, selected: end, presence: c.presence, notify: c.notify };
}

export function windowColors(theme, light) {
  const c = themeColors(theme, themeMode(theme, light));
  return { nav: c.nav, selected: c.end };
}

// 창 바탕(위 띠·레일·사이드바)이 어두운가. 어두우면 그 위 글자와 아이콘을 흰색 계열로 쓴다.
export function navIsDark(theme = slackTheme(), light = isLight(herdrTheme())) {
  const { nav, selected } = windowColors(theme, light);
  const level = theme.gradient ? (luma(nav) + luma(selected)) / 2 : luma(nav);
  return level < 150;
}

// 라이트 모드에서 어느 부분을 다크 테마 글자색(흰 글자)으로 그릴지(Slack useInvertedTheme). 다크 모드는 늘 t 그대로.
//   part "nav"      위 띠·레일: 테마 밝기가 4 이상일 때
//   part "sidebar"  채널 목록: 밝기 4 이상이고 '더 어두운 사이드바'가 켜졌을 때
// 채팅 카드와 팝업은 늘 t 를 쓴다.
const DARK_NAV = { background: "#1a1d21", foreground: "#d1d2d3", muted: "#e3d7e6", dim: "#ababad", border: "#35373b",
  hover: "#27292d", raised: "#2c2d30", surface: "#222529", input: "#565856", accent: "#1d9bd1", ansi15: "#ffffff" };
export function navTheme(t, part = "nav") {
  const light = isLight(t);
  if (!light) return t;
  const theme = slackTheme();
  const dark = part === "sidebar" ? themeMode(theme, light) === INVERTED : canDarkenSidebar(theme);
  return dark ? { ...t, ...DARK_NAV } : t;
}

// 메인 카드 둘레 선: 어두운 바탕엔 흰 반투명, 밝은 바탕엔 검은 반투명.
const cardBorder = (dark) => (dark ? "#ffffff1f" : "#1d1c1d1f");

const DEFAULT_PRESET = PRESETS[0]; // Aubergine
export function slackTheme() {
  return { preset: DEFAULT_PRESET.id, ...presetFields(DEFAULT_PRESET), gradient: false, darkerSidebar: DEFAULT_PRESET.sidebarInverted,
    ...(shared(THEME_KEY) ?? {}) };
}

export function setSlackTheme(patch) {
  setShared(THEME_KEY, { ...slackTheme(), ...patch });
}

// 공유·가져오기: Slack 처럼 "#nav,#selected,#presence,#notify". 예전 8색 문자열도 받는다
// (사이드바 바탕, 메뉴 바탕, 활성 항목, 활성 글자, 마우스 올림, 글자, 접속 표시, 멘션 뱃지).
export const themeString = (theme = slackTheme()) => [theme.nav, theme.selected, theme.presence, theme.notify].map(normHex).join(",");
export function parseThemeString(text) {
  const hex = String(text ?? "").match(/#?[0-9a-f]{6}\b/gi)?.map(normHex) ?? [];
  if (hex.length >= 8) return { nav: hex[0], selected: hex[2], presence: hex[6], notify: hex[7] };
  if (hex.length >= 4) return { nav: hex[0], selected: hex[1], presence: hex[2], notify: hex[3] };
  return null;
}
// 깜짝 제안: 어두운 탐색색과 같은 계열의 선택색, 잘 보이는 상태·알림색.
export function surpriseTheme() {
  const hsl = (h, s, l) => {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return normHex([f(0), f(8), f(4)].map((c) => c.toString(16).padStart(2, "0")).join(""));
  };
  const h = Math.random() * 360;
  return { nav: hsl(h, 0.55 + Math.random() * 0.35, 0.18 + Math.random() * 0.2),
    selected: hsl((h + 30 + Math.random() * 120) % 360, 0.6 + Math.random() * 0.3, 0.3 + Math.random() * 0.2),
    presence: hsl(140 + Math.random() * 30, 0.6, 0.45), notify: hsl(Math.random() * 360, 0.75, 0.5) };
}

// 창 바탕을 테마와 라이트/다크대로: 그라데이션이면 그림을 만들어(색마다 파일 하나) 깔고, 아니면 nav 한 색.
// 메인 카드 둘레 선도 바탕에 맞춘다. 레이아웃 파일(layouts/slack.json)의 이 둘만 고쳐 쓴다.
// Herdr 는 파일이 바뀌면 바로 다시 그린다. (모드 안에서 보낸 layout.set 은 바탕을 바꾸지 못했다.)
// 레이아웃 값은 라이트·다크를 하나만 가지므로, 시스템 모드가 바뀌면 레일이 이 함수를 다시 부른다.
export async function applyBackground(theme = slackTheme(), light = isLight(herdrTheme())) {
  const { nav, selected } = windowColors(theme, light);
  let background = nav;
  if (theme.gradient) {
    const name = `backgrounds/slack-${nav.slice(1)}-${selected.slice(1)}.png`.toLowerCase();
    const out = `${appHome()}/${name}`;
    const r = await exec("sh", ["-c", `mkdir -p "$(dirname "$1")" && { [ -f "$1" ] || python3 -I "$2" "$1" "$3" "$4"; }`,
      "sh", out, `${appHome()}/mods/slack/gradient.py`, nav, selected]).catch(() => null);
    if (r && r.code === 0) background = { image: name, fit: "cover" };
  }
  const file = `${appHome()}/layouts/slack.json`;
  try {
    const tree = JSON.parse(await fs.readFile(file, "utf8"));
    const card = findNode(tree, "workspace");
    const border = cardBorder(navIsDark(theme, light));
    if (JSON.stringify(tree.background) === JSON.stringify(background) && (!card || card.border?.color === border)) return;
    tree.background = background;
    if (card) card.border = { ...(card.border ?? { width: 1 }), color: border };
    await fs.writeFile(file, `${JSON.stringify(tree, null, 2)}\n`);
  } catch (error) {
    notify({ title: "테마 바탕을 바꾸지 못했어요", body: String(error?.message ?? error), level: "error" });
  }
}

// 라이트/다크: Herdr settings.json 의 appearance 가 유일한 출처다("light" | "dark", 없으면 시스템을 따른다).
// 테마 창은 이 값만 읽고 쓴다. 바뀌면 Herdr 가 {light, dark} 테마를 바꾸고, 레일이 창 바탕을 다시 그린다.
export const APPEARANCES = [
  { id: "system", name: "시스템" },
  { id: "light", name: "라이트" },
  { id: "dark", name: "다크" },
];
const settingsFile = () => `${appHome()}/settings.json`;

async function readSettings() {
  try {
    return JSON.parse(await fs.readFile(settingsFile(), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

export function readAppearance() {
  const value = settings()?.appearance;
  return value === "light" || value === "dark" ? value : "system";
}

// 다른 설정은 그대로 두고 appearance 만 바꾼다. 같은 값이면 쓰지 않는다. 성공하면 true.
export async function setAppearance(id) {
  try {
    const current = await readSettings();
    const next = { ...current };
    if (id === "light" || id === "dark") next.appearance = id;
    else delete next.appearance;
    if (current.appearance === next.appearance) return true;
    await fs.writeFile(settingsFile(), `${JSON.stringify(next, null, 2)}\n`);
    return true;
  } catch (error) {
    notify({ title: "화면 모드를 바꾸지 못했어요", body: String(error?.message ?? error), level: "error" });
    return false;
  }
}

// macOS 색 고르기 창. 고르면 "#RRGGBB", 취소하면 null.
export async function pickColor(current) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(current.slice(i, i + 2), 16) * 257);
  const res = await exec("osascript", ["-e", `choose color default color {${r}, ${g}, ${b}}`]).catch(() => null);
  if (!res || res.code !== 0) return null;
  const parts = res.stdout.trim().split(/\s*,\s*/).map((n) => Math.round(Number(n) / 257));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
