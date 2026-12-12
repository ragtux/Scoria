// The window zoom with a popout open (issue #73): which windows each zoom
// command scales, from which window, and what a popout opened later starts at.
//
//   s00  version
//   s01  Note A in the vault window, Note B moved to a new window (popout P1)
//   s02  the vault window active (a real click in its editor): zoom-in, zoom-in,
//        zoom-out, reset-zoom by command id; every window's level after each
//   s03  P1 active (a real click in its editor): the same four by command id
//   s04  P1 active: Zoom in through the command palette opened in P1 (Ctrl+P,
//        typed, Enter), then Reset zoom the same way
//   s05  the View menu's Zoom In / Zoom Out / Actual Size clicked with P1's
//        BrowserWindow passed as the focused window (what the menu
//        accelerators Ctrl+= / Ctrl+- / Ctrl+0 do in a popout: the headless
//        compositor reports no focused window, so it is passed by title);
//        needs MAIN_PORT
//   s06  the vault window at level 1 (two Zoom ins): Note C moved to a new
//        window (P2) — the level P2 starts at; then one Zoom in and one Reset
//        zoom with both popouts open
//   s07  where it is kept: the vault window at 1, P1 left at its own level,
//        workspace.json's `floating` nodes and the window file `<vault id>.json`
//        after a layout save; then a clean quit
//   after-restart: every window's level when the vault comes back
//
// "Every window's level" is read three ways: the renderer's
// `webFrame.getZoomLevel()` (the popout's through `win.electron`), each
// window's `devicePixelRatio` (the zoom factor on a scale-1 display), and,
// with MAIN_PORT, `webContents.getZoomLevel()` of every BrowserWindow in the
// main process.
//
// Run with OBSIDIAN_ARGS="--inspect=<MAIN_PORT>" and MAIN_PORT for s05 and the
// main-process reads. Phases: fixtures | run | after-restart. ONLY=<regex>
// picks steps of `run` (s01 is the setup the others need); RUN_LABEL keeps a
// second run beside the first in the results file.
import fs from 'node:fs';
import path from 'node:path';
import { connect, sleep, pageTargets } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
const MAIN_PORT = process.env.MAIN_PORT;
const UDD = process.env.USER_DATA_DIR || path.join(process.env.HOME, '.config/obsidian');
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
if (!['fixtures', 'run', 'after-restart'].includes(phase)) { console.error('phase must be fixtures|run|after-restart'); process.exit(2); }

const T0 = Date.now();
function loadResults() { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } }
const all = loadResults();
all.popoutZoom = all.popoutZoom || {};
const out = { startedAt: new Date().toISOString(), steps: {}, order: [] };
all.popoutZoom[phase + (process.env.RUN_LABEL ? ':' + process.env.RUN_LABEL : '')] = out;
const save = () => { out.elapsedMs = Date.now() - T0; fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1)); };
save();
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + ms + 'ms: ' + what)), ms))]);
async function step(name, fn, ms = 90000) {
  if (phase === 'run' && ONLY && !ONLY.test(name)) return null;
  out.order.push(name);
  const t = Date.now();
  const r = {};
  out.steps[name] = { ok: null, partial: r }; save();
  try { await withTimeout(fn(r), ms, name); out.steps[name] = { ok: true, ms: Date.now() - t, ...r }; }
  catch (e) { out.steps[name] = { ok: false, ms: Date.now() - t, error: String(e && e.stack ? e.stack : e), ...r }; }
  save();
  console.error(`[popout-zoom] ${name}: ${out.steps[name].ok ? 'ok' : 'FAILED ' + out.steps[name].error.split('\n')[0]}`);
  return out.steps[name];
}

const vp = (rel) => path.join(VAULT, rel);
const readOr = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

if (phase === 'fixtures') {
  fs.mkdirSync(vp('.obsidian'), { recursive: true });
  for (const n of ['A', 'B', 'C', 'D']) fs.writeFileSync(vp(`Note ${n}.md`), `# Note ${n}\n\nBody of note ${n}, a line to click into.\n`);
  fs.writeFileSync(vp('.obsidian/app.json'), '{}');
  save();
  process.exit(0);
}

// ---- disk (read on the host, never through Obsidian) -----------------------
function vaultId() {
  try {
    const reg = JSON.parse(readOr(path.join(UDD, 'obsidian.json'))).vaults || {};
    for (const [id, v] of Object.entries(reg)) if (v.path.replace(/\/+$/, '') === VAULT.replace(/\/+$/, '')) return id;
  } catch { /* none */ }
  return null;
}
function disk() {
  const id = vaultId();
  const s = { vaultId: id };
  s.windowFile = id ? readOr(path.join(UDD, id + '.json')) : null;
  try {
    const f = JSON.parse(readOr(vp('.obsidian/workspace.json'))).floating;
    s.workspaceFloating = f ? f.children.map((x) => ({ id: x.id, zoom: x.zoom, x: x.x, y: x.y, width: x.width, height: x.height, files: JSON.stringify(x).match(/"file":"[^"]*"/g) })) : null;
  } catch { s.workspaceFloating = 'unreadable'; }
  const pref = readOr(path.join(UDD, 'Preferences'));
  if (pref) {
    try { const j = JSON.parse(pref); s.preferencesZoom = { partition: j.partition || null, default_zoom_level: (j.profile || {}).default_zoom_level ?? null }; }
    catch { s.preferencesZoom = 'unparsable'; }
  }
  s.obsidianJson = readOr(path.join(UDD, 'obsidian.json'));
  return s;
}

async function mainEval(body) {
  if (!MAIN_PORT) return 'no MAIN_PORT';
  const ts = await (await fetch(`http://127.0.0.1:${MAIN_PORT}/json`)).json();
  const ws = new WebSocket(ts[0].webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const v = await new Promise((res, rej) => {
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) { const r = m.result || {}; r.exceptionDetails ? rej(new Error(JSON.stringify(r.exceptionDetails).slice(0, 800))) : res(r.result && r.result.value); } };
    const expression = `(async () => { const require = process.mainModule.require.bind(process.mainModule); ${body} })()`;
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    setTimeout(() => rej(new Error('main eval timeout')), 15000);
  });
  ws.close();
  return v;
}

const r4 = (x) => (typeof x === 'number' ? Math.round(x * 10000) / 10000 : x);
let c = await connect();
out.vaultPath = await c.vaultPath();
if (out.vaultPath.replace(/\/+$/, '') !== VAULT.replace(/\/+$/, '')) { out.error = 'wrong vault ' + out.vaultPath; save(); process.exit(3); }
const ev = (body) => c.evaluate(body);

// Every window's level. Popouts are named P1, P2... by their order in
// floatingSplit (the order they were opened in).
async function levels() {
  const rend = await ev(`
    const r4 = (x) => Math.round(x * 10000) / 10000;
    const e = require('electron');
    const fl = app.workspace.floatingSplit;
    const pops = fl ? fl.children.map((ch, i) => { const w = ch.win; let lvl = null;
      try { lvl = w.electron ? w.electron.webFrame.getZoomLevel() : 'no electron'; } catch (x) { lvl = String(x); }
      return { name: 'P' + (i + 1), level: lvl, dpr: r4(w.devicePixelRatio), active: activeWindow === w,
        file: (() => { let f = null; app.workspace.iterateAllLeaves((l) => { if (!f && l.getContainer && l.getContainer() === ch && l.view.file) f = l.view.file.path; }); return f; })() }; }) : [];
    return { main: { level: e.webFrame.getZoomLevel(), dpr: r4(window.devicePixelRatio), active: activeWindow === window }, popouts: pops };`);
  if (MAIN_PORT) {
    rend.mainProcess = await mainEval(`const { BrowserWindow } = require('electron');
      return BrowserWindow.getAllWindows().map((w) => ({ id: w.id, title: w.getTitle(), level: w.webContents.getZoomLevel(), focused: w.isFocused() }));`).catch((e) => String(e));
  }
  return rend;
}
// A short form for the observation table: [main, P1, P2...].
const brief = (l) => [l.main.level, ...l.popouts.map((p) => p.level)];

async function popoutClients() {
  const res = [];
  for (const url of await pageTargets()) {
    try {
      const pc = await connect(url);
      const isPop = await pc.evaluate(`return document.body.classList.contains('is-popout-window');`).catch(() => false);
      if (!isPop) { pc.close(); continue; }
      const file = await pc.evaluate(`const t = document.querySelector('.workspace-tab-header.is-active .workspace-tab-header-inner-title'); return t ? t.textContent : null;`).catch(() => null);
      res.push({ pc, file });
    } catch { /* next */ }
  }
  return res;
}
async function popoutFor(title) {
  const ps = await popoutClients();
  let hit = null;
  for (const p of ps) { if (!hit && p.file === title) hit = p.pc; else p.pc.close(); }
  return hit;
}
async function clickEditor(client) {
  const r = await client.rect('.cm-content');
  if (r) await client.clickAt(r.cx, r.cy);
  await sleep(500);
  return !!r;
}
const run = (id) => ev(`let ran = null, err = null; try { ran = app.commands.executeCommandById(${JSON.stringify(id)}); } catch (x) { err = String(x); } return { ran, err };`);
async function runAndRead(id, rows) {
  const before = disk();
  const res = await run(id);
  await sleep(700);
  const l = await levels();
  rows.push({ cmd: id, ...res, levels: brief(l), detail: l });
  const after = disk();
  if (after.windowFile !== before.windowFile) rows[rows.length - 1].windowFileNow = after.windowFile;
}
async function moveToNewWindow(file) {
  await ev(`const l = app.workspace.getLeaf('tab'); await l.openFile(app.vault.getAbstractFileByPath(${JSON.stringify(file)})); app.workspace.setActiveLeaf(l, { focus: true }); await new Promise((r) => setTimeout(r, 400)); return true;`);
  const res = await run('workspace:move-to-new-window');
  await sleep(2500);
  return res;
}
async function saveLayout() {
  await ev(`app.workspace.requestSaveLayout && app.workspace.requestSaveLayout(); return true;`);
  await sleep(3000);
  return disk();
}

if (phase === 'after-restart') {
  await step('r01-after-restart', async (r) => {
    await sleep(3000);
    r.levels = await levels();
    r.brief = brief(r.levels);
    r.disk = disk();
  });
  c.close();
  process.exit(0);
}

await step('s00-version', async (r) => {
  r.version = await ev(`return { app: require('electron').ipcRenderer.sendSync('version'), ua: navigator.userAgent };`);
  r.disk = disk();
});

await step('s01-setup', async (r) => {
  await ev(`const f = app.vault.getAbstractFileByPath('Note A.md'); const l = app.workspace.getLeaf(false); await l.openFile(f); app.workspace.setActiveLeaf(l, { focus: true }); return true;`);
  r.move = await moveToNewWindow('Note B.md');
  r.levels = await levels();
  r.brief = brief(r.levels);
});

await step('s02-main-active', async (r) => {
  await ev(`window.focus(); return true;`);
  r.clicked = await clickEditor(c);
  r.start = await levels();
  r.rows = [];
  for (const id of ['window:zoom-in', 'window:zoom-in', 'window:zoom-out', 'window:reset-zoom']) await runAndRead(id, r.rows);
  // Does an open popout catch up later, e.g. when it gets focus?
  await runAndRead('window:zoom-in', r.rows);
  const pc = await popoutFor('Note B');
  if (pc) { r.popoutClicked = await clickEditor(pc); pc.close(); }
  await sleep(1500);
  r.afterFocusingPopout = brief(await levels());
  await ev(`window.focus(); return true;`);
  await clickEditor(c);
  await runAndRead('window:reset-zoom', r.rows);
  r.disk = await saveLayout();
});

await step('s03-popout-active', async (r) => {
  const pc = await popoutFor('Note B');
  r.popoutTarget = !!pc;
  if (pc) { r.clicked = await clickEditor(pc); pc.close(); }
  r.start = await levels();
  r.rows = [];
  for (const id of ['window:zoom-in', 'window:zoom-in', 'window:zoom-out', 'window:reset-zoom']) await runAndRead(id, r.rows);
  r.disk = await saveLayout();
});

await step('s04-popout-palette', async (r) => {
  const pc = await popoutFor('Note B');
  r.popoutTarget = !!pc;
  if (!pc) return;
  await clickEditor(pc);
  r.start = await levels();
  r.rows = [];
  for (const name of ['Zoom in', 'Zoom in', 'Reset zoom']) {
    await pc.pressKey('p', { ctrl: true });
    await sleep(600);
    r.paletteInPopout = await pc.evaluate(`return !!document.querySelector('.prompt');`);
    await pc.typeText(name);
    await sleep(500);
    const top = await pc.evaluate(`const s = document.querySelector('.suggestion-item.is-selected'); return s ? s.textContent : null;`);
    await pc.pressKey('Enter');
    await sleep(800);
    const l = await levels();
    r.rows.push({ palette: name, selectedRow: top, levels: brief(l), detail: l });
  }
  pc.close();
});

await step('s05-menu-in-popout', async (r) => {
  if (!MAIN_PORT) { r.skipped = 'no MAIN_PORT'; return; }
  const pc = await popoutFor('Note B');
  if (pc) { await clickEditor(pc); pc.close(); }
  const click = (label) => mainEval(`const { Menu, BrowserWindow } = require('electron');
    let m = Menu.getApplicationMenu(); let item = null;
    for (const l of ['&View', ${JSON.stringify(label)}]) { item = m.items.find((i) => i.label === l); m = item && item.submenu; }
    if (!item) return 'no item';
    // The headless compositor reports no window focused (getFocusedWindow is
    // null), so the popout is handed to the item as the focused window, the
    // way an accelerator pressed in it would.
    const focused = BrowserWindow.getFocusedWindow();
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle().startsWith('Note B'));
    item.click(undefined, w, w && w.webContents);
    await new Promise((r) => setTimeout(r, 500));
    return { focusedTitle: focused ? focused.getTitle() : null, clickedWith: w ? w.getTitle() : null };`);
  r.rows = [];
  for (const label of ['Zoom In', 'Zoom In', 'Zoom Out', 'Actual Size']) {
    const res = await click(label).catch((e) => String(e));
    const l = await levels();
    r.rows.push({ menu: label, res, levels: brief(l), detail: l });
  }
  // Leave P1 at level 1 through the menu, to see what the layout records and
  // whether a vault-window command touches a popout already off level 0.
  r.leave = [await click('Zoom In'), await click('Zoom In')];
  r.leftAt = brief(await levels());
  await ev(`window.focus(); return true;`);
  await clickEditor(c);
  r.mainRows = [];
  await runAndRead('window:zoom-in', r.mainRows);
  await runAndRead('window:reset-zoom', r.mainRows);
  r.disk = await saveLayout();
});

await step('s06-new-popout-after-zoom', async (r) => {
  await ev(`window.focus(); return true;`);
  await clickEditor(c);
  r.rows = [];
  await runAndRead('window:zoom-in', r.rows);
  await runAndRead('window:zoom-in', r.rows);
  r.move = await moveToNewWindow('Note C.md');
  r.afterNewPopout = await levels();
  r.brief = brief(r.afterNewPopout);
  await ev(`window.focus(); return true;`);
  await clickEditor(c);
  await runAndRead('window:zoom-in', r.rows);
  await runAndRead('window:zoom-out', r.rows);
  r.disk = await saveLayout();
});

await step('s07-persist-and-quit', async (r) => {
  // The vault window at 1 (it is there after s06), popouts as they are.
  r.levels = await levels();
  r.brief = brief(r.levels);
  r.diskAfterSave = await saveLayout();
  out.quitting = true; save();
  try { await c.quit(); r.quit = true; } catch (e) { r.quit = String(e); }
  await sleep(1500);
  r.diskAfterQuit = disk();
}, 120000);

save();
process.exit(0);
