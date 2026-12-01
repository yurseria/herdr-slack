// 새 버전 알림과 업데이트.
//   확인   Herdr 가 켜지고 5초 뒤 레일이 GitHub release 브랜치의 mods/slack/version.json 을 읽어 설치된 version.json 과 견준다.
//          하루에 한 번까지만 묻는다. 프로필 메뉴의 '새 버전 확인'은 언제든 묻고, 거기서 자동 확인을 끌 수 있다.
//   알림창 update-dialog: 지금 버전 → 새 버전, 바뀐 점, [이 버전 건너뛰기] [나중에] [지금 업데이트]
//          바뀐 점은 version.json 의 history 에서 설치된 버전보다 새 버전마다 묶어 보인다(1.0 → 1.3 이면 1.3 · 1.2 · 1.1).
//          history 가 없으면(예전 version.json) 최신 버전의 notes 만.
//   업데이트 update.sh 를 data/slack/update 로 복사해 모드와 따로 실행한다(모드 파일이 바뀌면 Herdr 가
//          모드를 다시 불러와 기다리던 일이 끊기므로). 끝나면 result.json 을 레일이 읽어 알림을 띄운다.
// 팝업은 닫히면 하던 일이 끊기므로 확인·업데이트는 늘 살아 있는 레일이 맡는다(UPDATE_REQUEST_KEY).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, exec, props, shared, setShared, openOverlay, closeOverlay, notify } from "herdr";
import * as fs from "fs/promises";
import { strong } from "./parts.js";

export const REPO = "yurseria/herdr-slack";
const SOURCE = {
  version: `https://raw.githubusercontent.com/${REPO}/release/mods/slack/version.json`,
  archive: `https://codeload.github.com/${REPO}/tar.gz/refs/heads/release`,
};
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const RUN_LIMIT_MS = 5 * 60 * 1000;   // 이만큼 지나도 결과가 없으면 실패로 본다
export const START_DELAY_MS = 5000;    // 켜고 이만큼 뒤에 확인한다(창이 다 그려진 뒤)
export const UPDATE_REQUEST_KEY = "slack.updateRequest"; // { action: "check" | "install", at }
const STATE_KEY = "slack.update"; // { auto, checkedAt, skip, running: { id, at } }
// 시험용: shared 의 slack.updateSource = { version, archive } 로 받을 곳을 바꾼다(file:// 도 된다).
const source = () => ({ ...SOURCE, ...(shared("slack.updateSource") ?? {}) });

const work = () => `${appHome()}/data/slack/update`;
export const updateState = () => shared(STATE_KEY) ?? {};
const setState = (patch) => setShared(STATE_KEY, { ...updateState(), ...patch });
export const autoCheck = () => updateState().auto !== false;
export const setAutoCheck = (on) => setState({ auto: on });

export function newer(a, b) {
  const pa = String(a ?? "").split(".").map(Number);
  const pb = String(b ?? "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function localVersion() {
  try { return JSON.parse(await fs.readFile(`${appHome()}/mods/slack/version.json`, "utf8")); } catch { return { version: "0.0.0" }; }
}

export async function remoteVersion() {
  const r = await exec("curl", ["-fsSL", "--max-time", "5", source().version], { timeout: 8000 });
  if (r.code !== 0) throw new Error((r.stderr || `curl ${r.code}`).trim());
  const v = JSON.parse(r.stdout);
  if (!v?.version) throw new Error("version.json 에 version 이 없어요");
  return v;
}

const MAX_ROWS = 12; // 바뀐 점 칸이 이보다 많으면 스크롤한다
// 설치된 버전보다 새 릴리스들(최신 먼저, 10개까지).
function releasesSince(current, latest) {
  const all = Array.isArray(latest.history) && latest.history.length ? latest.history : [latest];
  const list = all.filter((r) => r?.version && newer(r.version, current.version)).slice(0, 10)
    .map((r) => ({ version: r.version, date: r.date ?? null, notes: (r.notes ?? []).slice(0, 8) }));
  return list.length ? list : [{ version: latest.version, date: latest.date ?? null, notes: (latest.notes ?? []).slice(0, 8) }];
}
const dialogHeight = (rels) => 250 + Math.min(rels.reduce((n, r) => n + r.notes.length + (rels.length > 1 ? 1 : 0), 0), MAX_ROWS) * 26;
export function updateOverlay(current, latest) {
  const releases = releasesSince(current, latest);
  return { mod: "slack", kind: "dialog", width: 460, height: dialogHeight(releases),
    props: { view: "update-dialog", current: current.version, latest: latest.version, date: latest.date ?? null, releases } };
}

// manual: 프로필 메뉴에서 직접 물었을 때. 하루 제한·자동 확인 끔·건너뛴 버전을 무시하고, 결과를 알림으로도 알린다.
export async function checkUpdate(manual = false) {
  const st = updateState();
  if (!manual && (!autoCheck() || Date.now() - (st.checkedAt ?? 0) < CHECK_EVERY_MS)) return;
  if (st.running) return;
  const current = await localVersion();
  let latest;
  try { latest = await remoteVersion(); } catch (e) {
    if (manual) notify({ title: "새 버전을 확인하지 못했어요", body: String(e?.message ?? e), level: "warning", timeout: 6000 });
    return;
  }
  setState({ checkedAt: Date.now() });
  if (newer(latest.version, current.version) && (manual || st.skip !== latest.version)) openOverlay(updateOverlay(current, latest));
  else if (manual) notify({ title: "최신 버전이에요", body: `Slack 레이아웃 ${current.version}`, level: "success", timeout: 4000 });
}

async function install() {
  if (updateState().running) return;
  const dir = work();
  const id = String(Date.now());
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(`${dir}/update.sh`, await fs.readFile(`${appHome()}/mods/slack/update.sh`, "utf8"));
    await fs.unlink(`${dir}/result.json`).catch(() => {});
    setState({ running: { id, at: Date.now() } });
    // 모드가 다시 불러와져도 끝까지 돌도록 떼어서 실행한다.
    const r = await exec("sh", ["-c", 'nohup sh "$1" "$2" "$3" "$4" > "$5" 2>&1 < /dev/null &', "sh",
      `${dir}/update.sh`, appHome(), source().archive, id, `${dir}/update.log`], { timeout: 10000 });
    if (r.code !== 0) throw new Error(r.stderr || `sh ${r.code}`);
    notify({ title: "Slack 레이아웃을 업데이트하는 중이에요", body: "끝나면 다시 알려 드릴게요.", level: "info", timeout: 4000 });
  } catch (e) {
    setState({ running: null });
    notify({ title: "업데이트를 시작하지 못했어요", body: String(e?.message ?? e), level: "error" });
  }
}

async function readResult() {
  const run = updateState().running;
  if (!run) return;
  let res = null;
  try { res = JSON.parse(await fs.readFile(`${work()}/result.json`, "utf8")); } catch {}
  if (res?.id === run.id) {
    setState({ running: null, ...(res.ok ? { skip: null } : {}) });
    if (res.ok) notify({ title: `Slack 레이아웃을 ${res.version}(으)로 업데이트했어요`, body: "바뀐 모드는 바로 다시 불러왔어요. 이전 파일은 data/slack/backup 에 있어요.", level: "success", timeout: 8000 });
    else notify({ title: "업데이트하지 못했어요", body: `${res.message} 자세한 내용: data/slack/update/update.log`, level: "error" });
    return;
  }
  if (Date.now() - run.at > RUN_LIMIT_MS) {
    setState({ running: null });
    notify({ title: "업데이트가 끝나지 않았어요", body: "data/slack/update/update.log 를 확인해 주세요.", level: "error" });
  }
}

// 레일이 1초마다 부른다: 확인·업데이트 요청을 처리하고, 돌고 있는 업데이트의 결과를 읽는다.
export function handleUpdate(view, cx) {
  const req = shared(UPDATE_REQUEST_KEY);
  if (req) {
    // 요청은 읽자마자 지운다: 업데이트로 레일이 다시 불러와져도 같은 요청을 또 처리하지 않는다.
    setShared(UPDATE_REQUEST_KEY, null);
    if (req.action === "install") cx.spawn(async () => { await install(); });
    else if (req.action === "check") cx.spawn(async () => { await checkUpdate(true); });
  }
  if (updateState().running && !view.updateReading) {
    view.updateReading = true;
    cx.spawn(async () => { try { await readResult(); } finally { view.updateReading = false; } });
  }
}

export function renderUpdateDialog(_view, t) {
  const p = props() ?? {};
  const close = () => closeOverlay(p.overlay);
  const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(6)
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(13).font_bold().cursor_pointer()
    .hover((s) => s.opacity(0.88)).on_click(action).child(text);
  const releases = p.releases ?? [{ version: p.latest, date: p.date, notes: p.notes ?? [] }];
  const multi = releases.length > 1;
  const note = (id, n) => h_flex().id(id).gap(8).items_start().text_size(13).text_color(t.foreground)
    .child(div().flex_none().text_color(t.dim).child("•")).child(div().flex_1().min_w(0).child(n));
  return v_flex().id("update-dialog").size_full().p(20).gap(10).bg(t.popover)
    .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
    .child(div().text_size(17).font_bold().text_color(strong(t)).child("Slack 레이아웃 새 버전이 나왔어요"))
    .child(div().text_size(13).text_color(t.muted).child(`지금 ${p.current ?? "?"} → 새 버전 ${p.latest ?? "?"}${p.date ? ` (${p.date})` : ""}`))
    // 버전이 여럿이면 버전마다 머리(1.3.0 · 날짜)를 달아 최신 먼저.
    .child(v_flex().id("update-notes").flex_1().min_h(0).overflow_y_scroll().gap(6).pt(4)
      .children(releases.flatMap((r, ri) => [
        ...(multi ? [h_flex().id(`rel-${ri}`).gap(8).items_center().when(ri > 0, (el) => el.pt(6))
          .child(div().text_size(13).font_bold().text_color(strong(t)).child(r.version))
          .child(div().text_size(12).text_color(t.dim).child(r.date ?? ""))] : []),
        ...r.notes.map((n, i) => note(`note-${ri}-${i}`, n)),
      ])))
    .child(div().text_size(12).text_color(t.dim).child("레이아웃 배치와 테마 설정은 그대로 두고, 모드 파일만 바꿔요. 바꾸기 전 파일은 백업해요."))
    .child(h_flex().pt(4).gap(8).items_center()
      .child(div().id("update-skip").text_size(13).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(strong(t)))
        .on_click(() => { setState({ skip: p.latest }); close(); }).child("이 버전 건너뛰기"))
      .child(div().flex_1())
      .child(button("update-later", "나중에", false, close))
      .child(button("update-now", "지금 업데이트", true, () => { setShared(UPDATE_REQUEST_KEY, { action: "install", at: Date.now() }); close(); })));
}
