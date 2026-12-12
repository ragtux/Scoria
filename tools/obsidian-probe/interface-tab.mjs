// Settings -> Interface on the current Obsidian (issue #47), and the view
// header's actions per leaf kind.
//
// 1.14.4's probe (`frame-setting-key.mjs`, 2026-10-20) listed the tab's rows
// but read neither the "Ribbon menu configuration" control nor the "Zoom
// level" range's limits, nor where "Open settings in new window" is kept.
// This one records, per step:
//   s01  every row of the tab: name, description, heading, the control with
//        its markup, a range's min/max/step/value, where Settings lives
//   s02  the "Zoom level" range: what setting it to each value does to the
//        window's zoom (webFrame), devicePixelRatio, and which file or
//        local-storage key changes; whether the zoom commands move the range
//   s03  "Open settings in new window": what turning it off and on writes,
//        and which document Settings then opens in
//   s04  "Ribbon menu configuration": what a click on the row opens (a
//        page inside Settings on 1.15.1, not a modal), the page's rows and
//        controls, what its Delete writes, and its back button
//   s05  the view header's actions on a note (editing and reading), a
//        canvas, a PDF, an image, an audio file, a video, a base, the graph
//        and an empty tab, and the More options menu wherever there is one
// Files are compared before and after each change under the vault's
// `.obsidian` and the data directory's top-level JSON files (USER_DATA_DIR,
// which run-block.sh passes Obsidian as `--user-data-dir`).
//
// Phases: fixtures | run.   ONLY_STEPS=s02,s05 re-runs steps.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
const UDD = process.env.USER_DATA_DIR || '';
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const vp = (rel) => path.join(VAULT, rel);

const out = fs.existsSync(RESULTS) && phase !== 'fixtures' ? JSON.parse(fs.readFileSync(RESULTS, 'utf8')) : {};
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(out, null, 1));
const only = (process.env.ONLY_STEPS || '').split(',').filter(Boolean);
const step = async (id, fn) => {
  if (only.length && !only.includes(id)) return;
  try { out[id] = await fn(); } catch (e) { out[id] = { ERR: e.message, stack: e.stack }; }
  save();
  console.error('[interface-tab] ' + id);
};

if (phase === 'fixtures') {
  fs.mkdirSync(vp('.obsidian'), { recursive: true });
  fs.writeFileSync(vp('Alpha.md'), '# Alpha\n\nSome text and a [[Beta]] link.\n');
  fs.writeFileSync(vp('Beta.md'), '# Beta\n');
  fs.writeFileSync(vp('Board.canvas'), '{"nodes":[{"id":"a1","type":"text","text":"Card","x":0,"y":0,"width":250,"height":60}],"edges":[]}');
  fs.writeFileSync(vp('Table.base'), 'views:\n  - type: table\n    name: Table\n');
  const copy = (from, to) => fs.copyFileSync(path.join(REPO, from), vp(to));
  copy('crates/scoria-pdf/tests/fixtures/pages.pdf', 'Doc.pdf');
  copy('crates/scoria-audio/tests/data/tone.mp3', 'Tone.mp3');
  copy('crates/scoria-audio/tests/data/clip.mp4', 'Clip.mp4');
  copy('docs/img/app/autocomplete.png', 'Shot.png');
  out.fixtures = fs.readdirSync(VAULT);
  save();
  process.exit(0);
}
if (phase === 'after-restart') process.exit(0);

// ---- file snapshots ------------------------------------------------------
const snapDir = (dir, depth = 0) => {
  const res = {};
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return res; }
  for (const n of names) {
    const p = path.join(dir, n);
    let st; try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) {
      if (depth < 1 && !/Cache|IndexedDB|Local Storage|Session Storage|blob_storage|Crashpad|GPUCache|Dawn|Dictionaries|Shared|WebStorage|adblock|Partitions|Network|sentry|Service Worker|shared_proto_db|VideoDecodeStats|Trust Tokens|Local State/i.test(n)) {
        for (const [k, v] of Object.entries(snapDir(p, depth + 1))) res[n + '/' + k] = v;
      }
    } else if (/\.json$/.test(n) && st.size < 200000) {
      res[n] = fs.readFileSync(p, 'utf8');
    }
  }
  return res;
};
const snapshot = () => ({ vault: snapDir(vp('.obsidian')), udd: UDD ? snapDir(UDD) : {} });
const diff = (a, b) => {
  const d = {};
  for (const side of ['vault', 'udd']) {
    for (const k of new Set([...Object.keys(a[side]), ...Object.keys(b[side])])) {
      if (a[side][k] !== b[side][k]) d[side + ':' + k] = { before: a[side][k] ?? null, after: b[side][k] ?? null };
    }
  }
  return d;
};
const LS = `const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = String(localStorage.getItem(k)).slice(0, 300); } return o;`;
const lsDiff = (a, b) => {
  const d = {};
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) if ((a || {})[k] !== (b || {})[k]) d[k] = { before: (a || {})[k] ?? null, after: (b || {})[k] ?? null };
  return d;
};

const c = await connect();
out.vaultPath = await c.vaultPath();
out.version = await c.evaluate(`return { app: (require('electron').ipcRenderer.sendSync('version')), apiVersion: (window.apiVersion || null), ua: navigator.userAgent };`).catch((e) => ({ ERR: e.message }));
save();

const zoomNow = `let wf = null; try { wf = require('electron').webFrame.getZoomLevel(); } catch (e) { wf = 'ERR ' + e.message; } return { webFrame: wf, dpr: window.devicePixelRatio, inner: [innerWidth, innerHeight] };`;

// The Settings container, wherever it is, and its rows.
const ROOT = `const root = app.setting.activeTab && app.setting.activeTab.containerEl;`;
const ITEMS = `${ROOT} if (!root) return { noRoot: true };
  const ctl = (it) => {
    const c = it.querySelector('.setting-item-control'); if (!c) return null;
    const r = c.querySelector('input[type=range]');
    const t = c.querySelector('.checkbox-container');
    const s = c.querySelector('select');
    const b = c.querySelector('button');
    const icons = Array.from(c.querySelectorAll('.clickable-icon, .extra-setting-button')).map(e => ({ cls: e.className, aria: e.getAttribute('aria-label'), icon: e.querySelector('svg') ? e.querySelector('svg').getAttribute('class') : null }));
    return {
      range: r ? { min: r.min, max: r.max, step: r.step, value: r.value, cls: r.className, tooltip: r.getAttribute('aria-label') } : null,
      toggle: t ? t.classList.contains('is-enabled') : null,
      select: s ? { value: s.value, options: Array.from(s.options).map(o => [o.value, o.textContent]) } : null,
      button: b ? { text: b.textContent, cls: b.className } : null,
      icons,
      html: c.outerHTML.slice(0, 1500),
    };
  };
  return {
    inMainDocument: root.ownerDocument === document,
    settingsDocTitle: root.ownerDocument.title,
    items: Array.from(root.querySelectorAll('.setting-item')).map(it => ({
      name: ((it.querySelector('.setting-item-name') || {}).textContent || '').trim(),
      desc: ((it.querySelector('.setting-item-description') || {}).textContent || '').trim(),
      heading: it.classList.contains('setting-item-heading'),
      cls: it.className,
      control: ctl(it),
    })),
  };`;
const row = (re) => `${ROOT} const it = Array.from(root.querySelectorAll('.setting-item')).find(it => ${re}.test(((it.querySelector('.setting-item-name')||{}).textContent||'').trim()));`;
const openInterface = async () => {
  await c.evaluate(`app.setting.open(); return true;`);
  await sleep(1200);
  await c.evaluate(`app.setting.openTabById('interface'); return true;`);
  await sleep(900);
};

await step('s01', async () => {
  await openInterface();
  const r = await c.evaluate(ITEMS);
  r.settingWindow = await c.evaluate(`return { hasWin: !!app.setting.win, containerInMain: app.setting.containerEl ? app.setting.containerEl.ownerDocument === document : null };`).catch((e) => ({ ERR: e.message }));
  r.zoom = await c.evaluate(zoomNow);
  r.localStorage = await c.evaluate(LS);
  r.files = snapshot();
  return r;
});

await step('s02', async () => {
  await openInterface();
  const res = { start: await c.evaluate(zoomNow), tries: [] };
  const RANGE = `${row('/^Zoom level$/')} const r = it && it.querySelector('input[type=range]');`;
  res.range = await c.evaluate(`${RANGE} return r ? { min: r.min, max: r.max, step: r.step, value: r.value } : null;`);
  for (const v of ['1', '0.5', '0.25', '-1', '3', '-5', '5', '1.5', '2', '2.5', '-0.5', '-1.5', '-2', '-2.5', '0']) {
    const before = snapshot(); const lsBefore = await c.evaluate(LS);
    const set = await c.evaluate(`${RANGE} if (!r) return null; r.value = ${JSON.stringify(v)}; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return r.value;`);
    await sleep(1200);
    const after = snapshot(); const lsAfter = await c.evaluate(LS);
    const shown = await c.evaluate(`${RANGE} if (!it) return null; const s = it.querySelector('.slider-value'); const x = it.querySelector('.extra-setting-button'); return { text: s ? s.textContent : null, restoreDisabled: x ? x.getAttribute('aria-disabled') : null, fill: r ? r.style.getPropertyValue('--slider-fill-ratio') : null };`);
    res.tries.push({ asked: v, rangeValue: set, shown, zoom: await c.evaluate(zoomNow), files: diff(before, after), localStorage: lsDiff(lsBefore, lsAfter) });
    save();
  }
  // Restore default from level 1.
  await c.evaluate(`${RANGE} r.value = '1'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return true;`);
  await sleep(800);
  await c.evaluate(`${RANGE} it.querySelector('.extra-setting-button').click(); return true;`);
  await sleep(800);
  res.restoreDefault = { zoom: await c.evaluate(zoomNow), shown: await c.evaluate(`${RANGE} return { value: r.value, text: (it.querySelector('.slider-value') || {}).textContent, restoreDisabled: it.querySelector('.extra-setting-button').getAttribute('aria-disabled') };`) };
  // Does the range follow the zoom commands?
  res.commands = [];
  for (const id of ['window:zoom-in', 'window:zoom-in', 'window:zoom-out', 'window:reset-zoom']) {
    const before = snapshot();
    await c.evaluate(`app.commands.executeCommandById(${JSON.stringify(id)}); return true;`);
    await sleep(1000);
    const live = await c.evaluate(`${RANGE} return r ? r.value : null;`);
    await c.evaluate(`app.setting.openTabById('interface'); return true;`);
    await sleep(700);
    const redrawn = await c.evaluate(`${RANGE} return r ? r.value : null;`);
    res.commands.push({ id, zoom: await c.evaluate(zoomNow), rangeLive: live, rangeAfterRedraw: redrawn, files: diff(before, snapshot()) });
  }
  return res;
});

await step('s03', async () => {
  await openInterface();
  const TOGGLE = `${row('/^Open settings in new window$/')} const t = it && it.querySelector('.checkbox-container');`;
  const res = { start: await c.evaluate(`${TOGGLE} return t ? t.classList.contains('is-enabled') : null;`), flips: [] };
  for (let i = 0; i < 2; i++) {
    const before = snapshot(); const lsBefore = await c.evaluate(LS);
    await c.evaluate(`${TOGGLE} t.click(); return true;`);
    await sleep(1200);
    const flip = {
      toggle: await c.evaluate(`${TOGGLE} return t ? t.classList.contains('is-enabled') : null;`),
      files: diff(before, snapshot()),
      localStorage: lsDiff(lsBefore, await c.evaluate(LS)),
      notices: await c.evaluate(`return Array.from(document.querySelectorAll('.notice')).map(n => n.textContent);`),
    };
    // Close and reopen: where does Settings come up now?
    await c.evaluate(`app.setting.close(); return true;`);
    await sleep(1200);
    await openInterface();
    flip.reopened = await c.evaluate(`${ROOT} return root ? { inMainDocument: root.ownerDocument === document, modalInMain: !!document.querySelector('.modal.mod-settings') } : null;`);
    flip.files2 = diff(before, snapshot());
    res.flips.push(flip);
    save();
  }
  return res;
});

await step('s04', async () => {
  await openInterface();
  const res = {};
  const before = snapshot();
  res.ribbonBefore = await c.evaluate(`return Array.from(document.querySelectorAll('.side-dock-ribbon .side-dock-ribbon-action')).map(a => a.getAttribute('aria-label'));`);
  // 1.15.1 draws the row as `mod-navigable tappable` with a chevron: the
  // row itself is what a click lands on.
  res.clicked = await c.evaluate(`${row('/^Ribbon menu configuration$/')} if (!it) return null; const b = it.querySelector('.setting-item-control button, .setting-item-control .clickable-icon, .setting-item-control .extra-setting-button') || it; b.click(); return { cls: b.className, text: b.textContent.trim(), aria: b.getAttribute('aria-label') };`);
  await sleep(1200);
  // A navigable row opens a page inside Settings, beside the tab's own
  // container (which is hidden then): the visible children of the content
  // container, and that page's header and rows.
  const PAGE = `${ROOT} const d = root.ownerDocument; const box = d.querySelector('.vertical-tab-content-container');
    const shown = (e) => d.defaultView.getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
    const kids = box ? Array.from(box.children) : [];
    const page = kids.find(e => e !== root && shown(e) && !root.contains(e)) || null;`;
  res.page = await c.evaluate(`${PAGE}
    return {
      activeTab: app.setting.activeTab && app.setting.activeTab.id,
      rootShown: shown(root),
      kids: kids.map(e => ({ cls: e.className, shown: shown(e), isRoot: e === root, text: e.textContent.trim().slice(0, 200) })),
      page: page ? {
        cls: page.className,
        text: page.textContent.slice(0, 3000),
        header: Array.from(page.querySelectorAll('[class*=header], [class*=title], [class*=back]')).slice(0, 12).map(e => ({ cls: e.className, text: e.textContent.trim().slice(0, 80) })),
        rows: Array.from(page.querySelectorAll('.setting-item, .mobile-option-setting-item, [draggable=true]')).map(e => ({
          cls: e.className,
          name: ((e.querySelector('.setting-item-name, .mobile-option-setting-item-name') || e).textContent || '').trim().slice(0, 120),
          desc: ((e.querySelector('.setting-item-description') || {}).textContent || '').trim().slice(0, 200),
          icons: Array.from(e.querySelectorAll('svg')).map(s => ({ cls: s.getAttribute('class'), aria: s.closest('[aria-label]') ? s.closest('[aria-label]').getAttribute('aria-label') : null })),
          toggle: e.querySelector('.checkbox-container') ? e.querySelector('.checkbox-container').classList.contains('is-enabled') : null,
          draggable: e.getAttribute('draggable'),
        })),
        html: page.outerHTML.slice(0, 12000),
      } : null,
    };`);
  save();
  // The page's rows carry Delete (`lucide-x`) and a drag handle: delete
  // the first, and read what is written and what the page becomes.
  const RIBBON = `return Array.from(document.querySelectorAll('.side-dock-ribbon .side-dock-ribbon-action')).map(a => a.getAttribute('aria-label') + (a.offsetWidth ? '' : ' (hidden)'));`;
  const PAGE_NOW = `${PAGE} if (!page) return null; return { text: page.textContent.slice(0, 2000), html: page.outerHTML.replace(/<svg[^]*?<\\/svg>/g, (m) => '<svg ' + ((m.match(/class="([^"]*)"/) || [])[1] || '') + '/>').slice(0, 12000) };`;
  const b2 = snapshot();
  res.deleteFirst = await c.evaluate(`${PAGE} if (!page) return null; const x = page.querySelector('[aria-label="Delete"]'); if (!x) return { none: true }; const row = x.closest('.setting-item'); const name = row ? row.textContent.trim() : null; x.click(); return { row: name };`);
  await sleep(1500);
  res.afterDelete = { files: diff(b2, snapshot()), ribbon: await c.evaluate(RIBBON), page: await c.evaluate(PAGE_NOW) };
  save();
  // The back button.
  res.back = await c.evaluate(`${PAGE} const b = root.ownerDocument.querySelector('.setting-page-back-button'); if (!b) return null; const vis = shown(b); b.click(); return { shownBefore: vis, aria: b.getAttribute('aria-label') };`);
  await sleep(700);
  res.afterBack = await c.evaluate(`${PAGE} return { rootShown: shown(root), page: page ? page.className : null };`);
  res.total = diff(before, snapshot());
  return res;
});

await step('s05', async () => {
  await c.evaluate(`app.setting.close(); return true;`);
  await sleep(800);
  const ACTIONS = `const leaf = app.workspace.getMostRecentLeaf ? app.workspace.getMostRecentLeaf() : app.workspace.activeLeaf; const el = leaf && leaf.view && leaf.view.containerEl;
    if (!el) return null;
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    return { viewType: leaf.view.getViewType(), mode: leaf.view.getMode ? leaf.view.getMode() : null,
      actions: Array.from(el.querySelectorAll('.view-header .view-actions > *')).map(a => ({ aria: a.getAttribute('aria-label'), cls: a.className, icon: a.querySelector('svg') ? a.querySelector('svg').getAttribute('class') : null, rect: r(a), padding: getComputedStyle(a).padding })) };`;
  const MENU = `return Array.from(document.querySelectorAll('.menu')).map(m => Array.from(m.querySelectorAll('.menu-item, .menu-separator')).map(e => e.classList.contains('menu-separator') ? '---' : {
      title: ((e.querySelector('.menu-item-title') || e).textContent || '').trim(), section: e.dataset.section || null,
      icon: e.querySelector('.menu-item-icon svg') ? e.querySelector('.menu-item-icon svg').getAttribute('class') : null,
      disabled: e.classList.contains('is-disabled'), checked: e.classList.contains('mod-checked') }));`;
  const res = {};
  const look = async (name, open) => {
    await c.evaluate(open);
    await sleep(1800);
    const a = await c.evaluate(ACTIONS);
    let menu = null;
    const more = a && a.actions.find((x) => x.aria === 'More options' && x.rect[2] > 0);
    if (more) {
      await c.clickAt(more.rect[0] + more.rect[2] / 2, more.rect[1] + more.rect[3] / 2);
      await sleep(700);
      menu = await c.evaluate(MENU);
      await c.pressKey('Escape');
      await sleep(400);
    }
    res[name] = { ...a, menu };
    save();
  };
  const openFile = (p, extra = '') => `const f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); const leaf = app.workspace.getLeaf('tab'); await leaf.openFile(f${extra}); app.workspace.setActiveLeaf(leaf, { focus: true }); return true;`;
  await look('note', openFile('Alpha.md', ", { state: { mode: 'source', source: false } }"));
  await look('noteReading', openFile('Alpha.md', ", { state: { mode: 'preview' } }"));
  await look('canvas', openFile('Board.canvas'));
  await look('pdf', openFile('Doc.pdf'));
  await look('image', openFile('Shot.png'));
  await look('audio', openFile('Tone.mp3'));
  await look('video', openFile('Clip.mp4'));
  await look('base', openFile('Table.base'));
  await look('graph', `app.commands.executeCommandById('graph:open'); return true;`);
  await look('empty', `const leaf = app.workspace.getLeaf('tab'); app.workspace.setActiveLeaf(leaf, { focus: true }); return true;`);
  return res;
});

save();
c.close();
process.exit(0);
