// The menu a property's type icon opens in the note's Properties block
// (Parity gate day 3): its rows, the Property type submenu, and what
// Automatic, a type, Copy, Cut, Paste and Remove write to the note, to
// `types.json` and to the clipboard.
//
// Fixtures: `Note.md` with five properties, `.obsidian/types.json` typing four.
//
//   s00  context
//   s01  the menu on `count` (rows, icons, sections) and its submenu (rows, the checked one)
//   s02  the submenu's checked row on `title`, which types.json does not name
//   s03  Automatic on `count`: types.json, the note, the row's widget, the checked row after
//   s04  Text on `count`, then Number again: the same
//   s05  Checkbox on `title` (a text value under a type it does not fit)
//   s05b Copy on `list` (the clipboard), and Paste of `due` while the note has a `due`
//   s06  Copy on `due`: the clipboard
//   s07  Cut on `done`: the note, the clipboard
//   s08  Paste on `title` with that clipboard: the note
//   s09  Paste with plain text on the clipboard
//   s10  Remove on `list`: the note, types.json
//
// Phases: fixtures | run
import fs from 'node:fs';
import path from 'node:path';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
const vp = (rel) => path.join(VAULT, rel);
const NOTE = '---\ntitle: Some title\ncount: 3\ndone: true\ndue: 2026-12-07\nlist:\n  - a\n  - b\n---\nbody\n';
const TYPES = '{\n  "types": {\n    "count": "number",\n    "done": "checkbox",\n    "due": "date",\n    "list": "multitext"\n  }\n}';
if (phase === 'fixtures') {
  fs.mkdirSync(vp('.obsidian'), { recursive: true });
  fs.writeFileSync(vp('Note.md'), NOTE);
  fs.writeFileSync(vp('.obsidian/types.json'), TYPES);
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));
const c = await connect();

const disk = () => ({ note: fs.readFileSync(vp('Note.md'), 'utf8'), types: (() => { try { return fs.readFileSync(vp('.obsidian/types.json'), 'utf8'); } catch { return null; } })() });
const ICON = (key) => `.markdown-source-view .metadata-property[data-property-key="${key}"] .metadata-property-icon`;
const menus = () => c.evaluate(`
  return Array.from(document.querySelectorAll('.menu')).map((m) => Array.from(m.querySelectorAll('.menu-item, .menu-separator')).map((e) => e.classList.contains('menu-separator') ? '---' : ({
    title: (e.querySelector('.menu-item-title') || {}).textContent,
    icon: ((e.querySelector('.menu-item-icon svg') || {}).getAttribute ? e.querySelector('.menu-item-icon svg').getAttribute('class') : null),
    cls: e.className.replace('menu-item', '').trim(),
    section: e.dataset.section || null,
    checked: !!e.querySelector('.menu-item-icon.mod-checked, .mod-checked svg') || e.classList.contains('mod-checked') || !!e.querySelector('.menu-item-icon.mod-submenu ~ .mod-checked'),
    html: e.innerHTML.length < 900 ? e.innerHTML.replace(/<path[^>]*>/g, '').replace(/ (width|height|viewBox|fill|stroke[a-z-]*|xmlns)="[^"]*"/g, '') : null,
  })));`);
const itemIndex = (title) => c.evaluate(`return Array.from(document.querySelectorAll('.menu .menu-item')).findIndex((i) => (i.querySelector('.menu-item-title') || {}).textContent === ${JSON.stringify(title)});`);
const openMenu = async (key) => { await c.pressKey('Escape'); await sleep(200); await c.clickElement(ICON(key)); await sleep(500); };
const openSub = async (key) => { await openMenu(key); const ix = await itemIndex('Property type'); await c.hover('.menu .menu-item', ix); await sleep(700); };
const pick = async (title) => { const ix = await itemIndex(title); if (ix < 0) throw new Error('no row ' + title); await c.clickElement('.menu .menu-item', { index: ix }); await sleep(900); };
const row = (key) => c.evaluate(`
  const r = document.querySelector('.markdown-source-view .metadata-property[data-property-key="${key}"]');
  if (!r) return null;
  const v = r.querySelector('.metadata-property-value');
  return { type: r.dataset.propertyType, icon: (r.querySelector('.metadata-property-icon svg') || { getAttribute() {} }).getAttribute('class'), value: v ? v.textContent : null, valueClass: v && v.firstElementChild ? v.firstElementChild.className : null, warning: !!r.querySelector('.metadata-property-warning-icon, .mod-warning'), rowClass: r.className };`);
const rows = () => c.evaluate(`return Array.from(document.querySelectorAll('.markdown-source-view .metadata-property')).map((r) => r.dataset.propertyKey + ':' + r.dataset.propertyType);`);
const clip = () => c.evaluate(`const cb = window.require('electron').clipboard; return { formats: cb.availableFormats(), text: cb.readText(), html: cb.readHTML() };`).catch((e) => ({ error: String(e) }));
const checkedOf = async (key) => { await openSub(key); const m = await menus(); await c.pressKey('Escape'); await c.pressKey('Escape'); return (m[1] || []).filter((i) => i !== '---').map((i) => (i.checked ? '[x] ' : '[ ] ') + i.title); };
const step = async (name, fn) => { try { out.steps[name] = await fn(); } catch (e) { out.steps[name] = { error: String(e) }; } save(); await c.pressKey('Escape'); await sleep(200); };

await c.evaluate(`
  const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
  await leaf.openFile(app.vault.getAbstractFileByPath('Note.md'), { state: { mode: 'source', source: false } });
  app.workspace.setActiveLeaf(leaf, { focus: true }); return true;`);
await sleep(1500);

await step('s00', async () => ({ version: await c.evaluate(`return require('electron').ipcRenderer.sendSync('version');`), rows: await rows(), disk: disk() }));
await step('s01', async () => { await openMenu('count'); const menu = await menus(); const ix = await itemIndex('Property type'); await c.hover('.menu .menu-item', ix); await sleep(700); return { menu: menu[0], afterHover: await menus() }; });
await step('s02', async () => ({ title: await checkedOf('title'), count: await checkedOf('count'), list: await checkedOf('list') }));
await step('s03', async () => { await openSub('count'); await pick('Automatic'); return { disk: disk(), row: await row('count'), checked: await checkedOf('count') }; });
await step('s04', async () => {
  const r = {};
  await openSub('count'); await pick('Text'); r.text = { disk: disk(), row: await row('count') };
  await openSub('count'); await pick('Number'); r.number = { disk: disk(), row: await row('count') };
  return r;
});
await step('s05', async () => { await openSub('title'); await pick('Checkbox'); const r = { disk: disk(), row: await row('title') }; await openSub('title'); await pick('Automatic'); r.backToAutomatic = { disk: disk(), row: await row('title'), checked: await checkedOf('title') }; return r; });
await step('s05b', async () => { await openMenu('list'); await pick('Copy'); const list = await clip(); await openMenu('due'); await pick('Copy'); await openMenu('title'); await pick('Paste'); await sleep(600); return { listClipboard: list, pasteOfAnExistingKey: disk().note, rows: await rows() }; });
await step('s06', async () => { await c.writeClipboard('before'); await openMenu('due'); await pick('Copy'); return { clipboard: await clip(), disk: disk() }; });
await step('s07', async () => { await openMenu('done'); await pick('Cut'); return { clipboard: await clip(), disk: disk(), rows: await rows() }; });
await step('s08', async () => { await openMenu('title'); await pick('Paste'); await sleep(600); return { disk: disk(), rows: await rows() }; });
await step('s09', async () => { await c.writeClipboard('just words'); await openMenu('title'); await pick('Paste'); await sleep(600); const a = { disk: disk(), rows: await rows() }; await c.writeClipboard('extra: 5\nother: text'); await openMenu('title'); await pick('Paste'); await sleep(600); return { plain: a, yaml: { disk: disk(), rows: await rows() } }; });
await step('s10', async () => { await openMenu('list'); await pick('Remove'); return { disk: disk(), rows: await rows() }; });
out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
