// What the Parity gate's day 6 left to settle on a base (D51 to D54), on Obsidian 1.15.1:
//
//   s00  context: version, the fixture as Obsidian indexed it, the toolbar's items
//   s10  Properties > Add formula: the page's strings, what the name field holds,
//        and a timeline of the file's bytes and the view's own data against every
//        keystroke (name, formula, an invalid formula, Enter, leaving the page)
//   s11  what the file holds after: a named formula, an untouched name (three in a
//        row), names with a space and other characters, an empty name, a name
//        another formula has, a name with no formula and each way of leaving the
//        page, a name changed after the formula was saved
//   s12  an existing formula used in order, sort, groupBy, summaries, columnSize, a
//        view filter and another formula: its gear's page, a new name typed there,
//        the name cleared; the column header's menu
//   s13  a base with `Untitled` and `properties.formula.Untitled.displayName`: its
//        row, its page, a name typed there, and the next Add formula
//   s20  Filter > Add filter: the row a base without filters shows, the row added,
//        the property list, `file` picked and what is written before a value
//   s21  the eight operators of `file`: the value control, its suggestions, a value
//        picked and a value typed, the statement written, the row shown on reopening
//   s22  statements already in a file, as the simple row shows them
//   s30  a grouped table by state, score, done, due, tags, two formulas and a
//        folder, ascending and descending: group order, the no-value group, the
//        heading's markup; a missing key against an empty value; a display name
//   s31  the heading's look, a click on it, where the fold is kept
//   s40  summaries: Sum grouped and not, a group with no numbers, two columns, what
//        the foot counts under a fold, a search and a limit
//   s41  every summary name on `score` and `big`, grouped and not; the menu a
//        summary cell opens, per column type
//
// Fixtures: `D6/Item 1.md` to `Item 8.md`, three `Loose` notes, `UI.base`. Every
// case writes the base it needs through the vault adapter before opening it.
// HOLD=1 keeps the run phase alive after the fixtures are open, until the file
// `<results>.stop` appears, so a person can explore over CDP_PORT.
// Phases: fixtures | run
import fs from 'node:fs';
import path from 'node:path';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const vp = (rel) => path.join(VAULT, rel);

const STATE = ['open', 'done', 'blocked', 'open', 'done', 'blocked'];
const SCORE = [11, 8, 5, 14, 8, 5];
const OWNER = ['S', 'S', 'S', 'O', 'O', 'O'];
const TAGS = [['red', 'blue'], ['red'], ['blue'], ['blue', 'red'], ['red'], []];
const BIG = [1234567.891, 1000, 0.5, null, null, null];
const NOTES = {};
for (let i = 0; i < 6; i++) {
  const tags = TAGS[i].length ? 'tags:\n' + TAGS[i].map((t) => `  - ${t}\n`).join('') : 'tags: []\n';
  NOTES[`D6/Item ${i + 1}.md`] = `---\nstate: ${STATE[i]}\nscore: ${SCORE[i]}\ndue: 2026-12-${11 + i}\ndone: false\nowner: ${OWNER[i]}\n${tags}${BIG[i] === null ? '' : `big: ${BIG[i]}\n`}---\nItem ${i + 1}.\n`;
}
NOTES['D6/Item 7.md'] = '---\nscore: 2\n---\nItem 7 has a score and no state key.\n';
NOTES['D6/Item 8.md'] = '---\nstate:\n---\nItem 8 has an empty state.\n';
NOTES['Loose A.md'] = 'Loose A has no front matter.\n';
NOTES['Loose B.md'] = 'Loose B has no front matter. [[Item 1]]\n';
NOTES['Loose C.md'] = '# Loose C\n\nNo front matter either.\n';
const TYPES = { types: { state: 'text', score: 'number', due: 'date', done: 'checkbox', owner: 'text', big: 'number', tags: 'tags' } };

const MD = 'filters:\n  and:\n    - file.ext == "md"\n';
const table = (name, extra) => `  - type: table\n    name: ${name}\n${extra}    order:\n      - file.name\n      - state\n      - score\n      - owner\n`;
const BASES = {
  // Questions 1 and 2 start from this one and drive the toolbar.
  'UI.base': `${MD}views:\n${table('Table', '')}`,
};

if (phase === 'fixtures') {
  for (const [rel, text] of Object.entries({ ...NOTES, ...BASES })) { fs.mkdirSync(path.dirname(vp(rel)), { recursive: true }); fs.writeFileSync(vp(rel), text); }
  fs.mkdirSync(vp('.obsidian'), { recursive: true });
  fs.writeFileSync(vp('.obsidian/types.json'), JSON.stringify(TYPES, null, 2));
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase + (ONLY ? ':' + process.env.ONLY : '')] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const c = await connect();
const ev = (body) => c.evaluate(body);

if (process.env.HOLD) {
  console.error('[day6] holding; touch ' + RESULTS + '.stop to finish');
  while (!fs.existsSync(RESULTS + '.stop')) await sleep(1000);
  fs.unlinkSync(RESULTS + '.stop');
  c.close(); process.exit(0);
}

// ---- helpers ---------------------------------------------------------------
const J = JSON.stringify;
const rd = (p) => ev(`return await app.vault.adapter.read(${J(p)});`);
/** An element's markup with each icon cut down to its class: the drawing is Obsidian's, the name is what is observed. */
const STRIP = `const strip = (h) => h.replace(/<svg[\\s\\S]*?<\\/svg>/g, (m) => '<svg class="' + ((m.match(/class="([^"]*)"/) || [])[1] || '') + '"/>');`;
/** One tab, the sidebars folded, no panel open, no group folded; `text` written first when given. */
const openBase = async (p, text) => {
  await c.pressKey('Escape'); await sleep(100);
  await ev(`document.querySelectorAll('.menu').forEach((m) => m.remove());
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
    const leaves = []; app.workspace.iterateRootLeaves((l) => leaves.push(l)); for (const l of leaves.slice(1)) l.detach();
    const leaf = leaves[0] || app.workspace.getLeaf(false);
    await leaf.setViewState({ type: 'empty' });
    for (const k of Object.keys(localStorage)) if (/bases-group-fold/.test(k)) localStorage.removeItem(k);
    ${text === undefined ? '' : `await app.vault.adapter.write(${J(p)}, ${J(text)}); await new Promise((r) => setTimeout(r, 500));`}
    await leaf.openFile(app.vault.getAbstractFileByPath(${J(p)}));
    app.workspace.setActiveLeaf(leaf, { focus: true }); return true;`);
  await sleep(1500);
};
const openPanel = async (cls) => {
  for (let a = 0; a < 3; a++) {
    await c.clickElement('.workspace-leaf.mod-active .' + cls);
    for (let i = 0; i < 8; i++) { await sleep(150); if (await ev(`return !!document.querySelector('.menu.bases-toolbar-menu');`)) return true; }
    await c.pressKey('Escape'); await sleep(200);
  }
  return false;
};
const closePanels = async () => { for (let i = 0; i < 3; i++) { if (!(await ev(`return !!document.querySelector('.menu, .suggestion-container');`))) break; await c.pressKey('Escape'); await sleep(250); } };
/** A row of the Properties panel by its name; `part` a selector inside it. */
const rowAt = (text, part = '') => ev(`const it = Array.from(document.querySelectorAll('.menu .bases-toolbar-menu-item')).find((e) => ((e.querySelector('.bases-toolbar-menu-item-name') || e).textContent || '').trim() === ${J(text)}); if (!it) return null; const t = ${J(part)} ? it.querySelector(${J(part)}) : it; if (!t) return null; t.scrollIntoView({ block: 'nearest' }); const b = t.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, cls: it.className };`);
const propRows = (n = 8) => ev(`return Array.from(document.querySelectorAll('.menu .bases-toolbar-menu-item')).slice(0, ${n}).map((e) => ({ cls: e.className.replace('suggestion-item bases-toolbar-menu-item', '').trim(), name: e.textContent.trim(), checked: e.querySelector('input') ? e.querySelector('input').checked : undefined, icon: (e.querySelector('.bases-toolbar-menu-item-info-icon svg') || { getAttribute() {} }).getAttribute('class') }));`);
/** The open panel's page: its title, each form row, the formula status, where focus is. */
const page = () => ev(`${STRIP} const m = document.querySelector('.menu.bases-toolbar-menu'); if (!m) return null; const s = m.querySelector('.formula-editor-status');
  return { title: (m.querySelector('.back-label') || m.querySelector('.bases-toolbar-menu-header-title') || {}).textContent,
    rows: Array.from(m.querySelectorAll('.input-row')).map((r) => ({ label: (r.querySelector('.input-row-label') || {}).textContent || null, input: r.querySelector('input') ? { type: r.querySelector('input').type, value: r.querySelector('input').value, placeholder: r.querySelector('input').placeholder } : undefined, combo: (r.querySelector('.combobox-button-label') || {}).textContent || undefined, editor: r.querySelector('.cm-content') ? { text: Array.from(r.querySelectorAll('.cm-line')).map((l) => l.querySelector('.cm-placeholder') ? '' : l.textContent).join('\\n'), placeholder: r.querySelector('.cm-content').getAttribute('aria-placeholder') } : undefined })),
    status: s ? { cls: s.className, text: s.textContent, aria: s.getAttribute('aria-label'), icon: (s.querySelector('svg') || { getAttribute() {} }).getAttribute('class') } : null,
    focus: (() => { const a = document.activeElement; return a ? { tag: a.tagName, cls: String(a.className).slice(0, 60), value: a.value, sel: a.selectionStart === undefined || a.selectionStart === null ? undefined : [a.selectionStart, a.selectionEnd] } : null; })() };`);
const heads = () => ev(`return Array.from(document.querySelectorAll('.workspace-leaf.mod-active .bases-thead .bases-table-header-name')).map((e) => e.textContent);`);
const notices = () => ev(`return Array.from(document.querySelectorAll('.notice')).map((n) => n.textContent);`);
const menuItems = () => ev(`return Array.from(document.querySelectorAll('.menu')).filter((m) => !m.classList.contains('bases-toolbar-menu')).map((m) => Array.from(m.querySelectorAll('.menu-item, .menu-separator')).map((e) => e.classList.contains('menu-separator') ? '---' : { title: (e.querySelector('.menu-item-title') || e).textContent.trim(), icon: (e.querySelector('.menu-item-icon svg') || { getAttribute() {} }).getAttribute('class') || undefined, checked: e.classList.contains('mod-checked') || !!e.querySelector('.menu-item-icon.mod-checked, .lucide-check') || undefined, cls: e.className.replace('menu-item', '').replace('tappable', '').trim() || undefined }));`);

// A recorder in the page: every 30 ms it reads the file from disk and the view's own
// serialization, and logs each change beside the marks the script leaves, on one clock.
const recStart = (p) => ev(`if (window.__d6) clearInterval(window.__d6.iv);
  const view = app.workspace.activeLeaf.view;
  const R = window.__d6 = { t0: performance.now(), log: [], disk: null, mem: null, busy: false };
  const tick = async () => { if (R.busy) return; R.busy = true; try {
      const t = Math.round(performance.now() - R.t0);
      let mem = null; try { mem = String(view.controller.query.toString()); } catch (e) { mem = 'ERR ' + e; }
      if (mem !== R.mem) { R.mem = mem; R.log.push({ t, mem }); }
      const disk = await app.vault.adapter.read(${J(p)});
      if (disk !== R.disk) { R.disk = disk; R.log.push({ t: Math.round(performance.now() - R.t0), disk }); }
    } catch (e) { R.log.push({ err: String(e) }); } finally { R.busy = false; } };
  await tick(); R.iv = setInterval(tick, 30); return true;`);
const mark = (name) => ev(`const R = window.__d6; R.log.push({ t: Math.round(performance.now() - R.t0), mark: ${J(name)} }); return true;`);
const recStop = () => ev(`const R = window.__d6; clearInterval(R.iv); return R.log;`);
/** Poll the file for `ms`: the times at which its bytes changed from `last`. */
const watch = async (p, ms, last) => { const t0 = Date.now(); const ch = []; while (Date.now() - t0 < ms) { const f = await rd(p); if (f !== last) { ch.push({ at: Date.now() - t0, file: f }); last = f; } await sleep(40); } return ch; };

async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  const r = {}; out.steps[name] = r; const t = Date.now();
  try { await fn(r); r.ok = true; } catch (e) { r.ok = false; r.error = String(e && e.stack ? e.stack : e); }
  r.ms = Date.now() - t;
  try { await closePanels(); await ev(`document.querySelectorAll('.menu').forEach((m) => m.remove()); return true;`); } catch { /* ignore */ }
  save();
  console.error(`[day6] ${name}: ${r.ok ? 'ok' : 'FAILED ' + r.error.split('\n')[0]} (${r.ms} ms)`);
}
/** One case of a step, kept apart so that one failing leaves the others. */
const kase = async (r, name, fn) => { const k = {}; r[name] = k; try { await fn(k); } catch (e) { k.error = String(e && e.stack ? e.stack : e); } try { await closePanels(); } catch { /* ignore */ } save(); };

// ---- s00: context ------------------------------------------------------------
await step('s00', async (r) => {
  r.version = await ev(`return require('electron').ipcRenderer.sendSync('version');`).catch((e) => String(e));
  r.title = await ev(`return document.title;`);
  r.files = await ev(`return app.vault.getFiles().map((f) => f.path).sort();`);
  r.frontmatter = await ev(`const o = {}; for (const f of app.vault.getMarkdownFiles()) o[f.path] = (app.metadataCache.getFileCache(f) || {}).frontmatter || null; return o;`);
  r.types = await ev(`return await app.vault.adapter.read('.obsidian/types.json');`);
  await openBase('UI.base', BASES['UI.base']);
  r.toolbar = await ev(`return Array.from(document.querySelectorAll('.workspace-leaf.mod-active .bases-toolbar-item')).map((e) => ({ cls: e.className, text: e.textContent.trim(), icon: (e.querySelector('svg') || { getAttribute() {} }).getAttribute('class') }));`);
});

// ---- Question 1: a formula's name ---------------------------------------------
const BASE0 = `${MD}views:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - score\n`;
const PROPS = 'bases-toolbar-properties-menu';
const clickAddFormula = async () => { const a = await rowAt('Add formula'); if (!a) throw new Error('no Add formula row'); await c.clickAt(a.x, a.y); };
const nameField = () => c.rect('.menu .bases-toolbar-menu-form input[type="text"]');
const editorRect = () => c.rect('.menu .formula-editor .cm-content');
const leavePage = async (how) => {
  if (how === 'back') { const b = await c.rect('.menu .back-button .back-icon'); await c.clickAt(b.cx, b.cy); }
  else if (how === 'close') { const b = await c.rect('.menu .bases-toolbar-menu-container-header .close-icon'); await c.clickAt(b.cx, b.cy); }
  else if (how === 'clickAway') { const b = await c.rect('.workspace-leaf.mod-active .bases-table-container'); await c.clickAt(b.cx, b.y + b.h - 40); }
  else await c.pressKey('Escape');
};
const WAIT = 2700; // longer than the 2 s the view takes to write

await step('s10-formula-page', async (r) => {
  await openBase('UI.base', BASE0);
  await openPanel(PROPS);
  r.panel = { title: (await page()).title, rows: await propRows(4), tail: await ev(`return Array.from(document.querySelectorAll('.menu .bases-toolbar-menu-item')).slice(-3).map((e) => ({ text: e.textContent.trim(), icon: (e.querySelector('svg') || { getAttribute() {} }).getAttribute('class') }));`), search: await ev(`return document.querySelector('.menu input[type=search]').placeholder;`) };
  await recStart('UI.base');
  await mark('click Add formula'); await clickAddFormula(); await sleep(500);
  r.atOpen = await page();
  r.pageHtml = await ev(`${STRIP} return strip(document.querySelector('.menu .bases-toolbar-menu-container').outerHTML);`);
  r.help = await ev(`const h = document.querySelector('.menu .help-icon'); return h ? { aria: h.getAttribute('aria-label'), tag: h.tagName, href: h.getAttribute('href'), icon: h.querySelector('svg').getAttribute('class') } : null;`);
  await sleep(WAIT); await mark('2.7 s after the click, nothing typed');
  for (const ch of 'double') { await mark('name key ' + ch); await c.typeText(ch); await sleep(250); }
  r.named = { page: await page(), headers: await heads() };
  await sleep(WAIT); await mark('2.7 s after the name');
  await mark('Enter in the name field'); await c.pressKey('Enter'); await sleep(400);
  r.afterEnter = await page();
  await sleep(WAIT); await mark('2.7 s after Enter');
  const e = await editorRect(); await mark('click the Formula editor'); await c.clickAt(e.cx, e.cy); await sleep(300);
  for (const ch of 'score * 2') { await mark('formula key ' + J(ch)); await c.typeText(ch); await sleep(250); }
  r.typed = { page: await page(), headers: await heads() };
  await sleep(WAIT); await mark('2.7 s after the formula');
  await mark('type " +" (invalid)'); await c.typeText(' +', 60); await sleep(500);
  r.invalid = { page: await page(), statusHtml: await ev(`${STRIP} return strip(document.querySelector('.menu .formula-editor-status').outerHTML);`), rowError: await ev(`const e = document.querySelector('.menu .formula-editor-container'); return e.className;`) };
  await sleep(WAIT); await mark('2.7 s after the invalid formula');
  r.invalidTable = { headers: await heads(), cells: await ev(`return Array.from(document.querySelectorAll('.workspace-leaf.mod-active .bases-td[data-property="formula.double"]')).slice(0, 3).map((e) => e.textContent);`), error: await ev(`const e = document.querySelector('.workspace-leaf.mod-active .bases-error'); return e ? e.textContent : null;`) };
  await mark('Backspace twice'); await c.pressKey('Backspace'); await c.pressKey('Backspace'); await sleep(400);
  r.validAgain = { page: await page(), statusHtml: await ev(`${STRIP} return strip(document.querySelector('.menu .formula-editor-status').outerHTML);`) };
  await mark('Enter in the editor'); await c.pressKey('Enter'); await sleep(400);
  r.afterEditorEnter = await page();
  await sleep(WAIT); await mark('2.7 s after Enter in the editor');
  await mark('Escape'); await c.pressKey('Escape'); await sleep(400);
  r.afterEscape = { page: await page(), rows: await propRows(4) };
  await mark('Escape again'); await c.pressKey('Escape'); await sleep(WAIT);
  r.panelOpenAfterSecondEscape = await ev(`return !!document.querySelector('.menu.bases-toolbar-menu');`);
  r.timeline = await recStop();
  r.file = fs.readFileSync(vp('UI.base'), 'utf8'); r.headers = await heads();
});

/** Add formula on `base`, then: a name (undefined leaves the field alone, '' empties it), a formula, a second name, a way out. */
const addFormula = async (k, { base = BASE0, name, formula, rename, leave = 'escape' }) => {
  await openBase('UI.base', base);
  await openPanel(PROPS); await recStart('UI.base');
  await mark('click Add formula'); await clickAddFormula(); await sleep(500);
  k.atOpen = await page();
  if (name !== undefined) {
    await mark('type the name ' + J(name));
    if (name === '') await c.pressKey('Backspace'); else await c.typeText(name, 40);
    await sleep(300); k.named = { page: await page(), headers: await heads(), notices: await notices() };
  }
  if (formula !== undefined) {
    const e = await editorRect(); await c.clickAt(e.cx, e.cy); await sleep(250);
    await mark('type the formula ' + J(formula)); await c.typeText(formula, 40); await mark('formula typed');
    await sleep(WAIT); k.withFormula = { page: await page(), headers: await heads() };
  }
  if (rename !== undefined) {
    const n = await nameField(); await c.clickAt(n.cx, n.cy); await sleep(150); await c.pressKey('a', { ctrl: true }); await sleep(100);
    await mark('type a second name ' + J(rename)); await c.typeText(rename, 40); await mark('second name typed');
    await sleep(WAIT); k.renamed = { page: await page(), headers: await heads() };
  }
  await mark('leave: ' + leave); await leavePage(leave); await sleep(500);
  k.afterLeave = { page: await page(), rows: await propRows(5) };
  await sleep(WAIT); await mark('2.7 s after leaving');
  k.timeline = await recStop();
  await closePanels();
  k.file = fs.readFileSync(vp('UI.base'), 'utf8'); k.headers = await heads(); k.notices = await notices();
};
const WITH_DOUBLE = BASE0.replace('views:', 'formulas:\n  double: score * 2\nviews:') + '      - formula.double\n';

await step('s11-formula-cases', async (r) => {
  await kase(r, 'named double', (k) => addFormula(k, { name: 'double', formula: 'score * 2' }));
  await kase(r, 'name untouched', (k) => addFormula(k, { formula: 'score + 1' }));
  await kase(r, 'name untouched, three in a row', async (k) => {
    await addFormula(k.first = {}, { formula: 'score + 1' });
    await addFormula(k.second = {}, { base: fs.readFileSync(vp('UI.base'), 'utf8'), formula: 'score + 2' });
    await addFormula(k.third = {}, { base: fs.readFileSync(vp('UI.base'), 'utf8'), formula: 'score + 3' });
  });
  for (const name of ['my total', 'a.b', 'x: y', '# h', "it's", '"q"', ' pad ', '[x]', '1', 'true', 'Ünï-code_2', 'score', 'file.name']) {
    await kase(r, 'named ' + J(name), (k) => addFormula(k, { name, formula: 'score' }));
  }
  await kase(r, 'name emptied', (k) => addFormula(k, { name: '', formula: 'score' }));
  await kase(r, 'a name another formula has', (k) => addFormula(k, { base: WITH_DOUBLE, name: 'double', formula: 'score * 3' }));
  await kase(r, 'a name another formula has, no formula typed', (k) => addFormula(k, { base: WITH_DOUBLE, name: 'double', leave: 'back' }));
  for (const leave of ['escape', 'back', 'close', 'clickAway']) {
    await kase(r, 'name only, leave by ' + leave, (k) => addFormula(k, { name: 'lonely', leave }));
  }
  await kase(r, 'nothing typed, leave by back', (k) => addFormula(k, { leave: 'back' }));
  await kase(r, 'formula saved, then named', (k) => addFormula(k, { formula: 'score * 2', rename: 'later' }));
  await kase(r, 'named, saved, then named again', (k) => addFormula(k, { name: 'first', formula: 'score * 2', rename: 'second' }));
  // The new formula's page, opened again from its row's gear.
  await kase(r, 'the new formula reopened from its gear', async (k) => {
    await addFormula(k.add = {}, { name: 'double', formula: 'score * 2' });
    await openBase('UI.base'); await openPanel(PROPS);
    k.rows = await propRows(5);
    const g = await rowAt('double', '.bases-toolbar-menu-item-icon'); await c.clickAt(g.x, g.y); await sleep(600);
    k.page = await page();
  });
});

const REN = `${MD}formulas:\n  double: score * 2\n  other: formula.double + 1\nviews:\n  - type: table\n    name: Table\n    groupBy:\n      property: formula.double\n      direction: ASC\n    order:\n      - file.name\n      - formula.double\n      - score\n      - formula.other\n    sort:\n      - property: formula.double\n        direction: DESC\n    summaries:\n      formula.double: Sum\n    columnSize:\n      formula.double: 200\n  - type: table\n    name: Second\n    filters:\n      and:\n        - formula.double > 10\n    order:\n      - formula.double\n`;
/** Open `name`'s gear page in the Properties panel, type `text` over the field ('' empties it), leave. */
const gearEdit = async (k, file, name, text, leave = 'escape') => {
  await openPanel(PROPS);
  k.rows = await propRows(6);
  const g = await rowAt(name, '.bases-toolbar-menu-item-icon'); if (!g) throw new Error('no row ' + name);
  await recStart(file); await mark('click the gear'); await c.clickAt(g.x, g.y); await sleep(600);
  k.page = await page();
  k.header = await ev(`${STRIP} return strip(document.querySelector('.menu .bases-toolbar-menu-container-header').outerHTML);`);
  if (text !== undefined) {
    await c.pressKey('a', { ctrl: true }); await sleep(80);
    await mark('type ' + J(text)); if (text === '') await c.pressKey('Backspace'); else await c.typeText(text, 40); await mark('typed');
    await sleep(WAIT); k.typed = { page: await page(), headers: await heads() };
  }
  await mark('leave: ' + leave); await leavePage(leave); await sleep(WAIT);
  k.timeline = await recStop(); await closePanels();
  k.file = fs.readFileSync(vp(file), 'utf8'); k.headers = await heads();
};

await step('s12-formula-rename', async (r) => {
  await kase(r, 'the gear page of a formula in use', async (k) => {
    await openBase('Ren.base', REN);
    k.headersBefore = await heads();
    await gearEdit(k, 'Ren.base', 'double', 'twice');
    k.groupHeadings = await ev(`return Array.from(document.querySelectorAll('.workspace-leaf.mod-active .bases-group-heading')).map((h) => h.querySelector('.bases-group-property').textContent + ' | ' + h.querySelector('.bases-group-value').textContent);`);
  });
  await kase(r, 'the page again, the name emptied', async (k) => {
    await openBase('Ren.base');
    await gearEdit(k, 'Ren.base', 'twice', '');
  });
  await kase(r, 'the page more menu', async (k) => {
    await openBase('Ren.base', REN); await openPanel(PROPS);
    const g = await rowAt('double', '.bases-toolbar-menu-item-icon'); await c.clickAt(g.x, g.y); await sleep(600);
    const m = await ev(`const h = document.querySelector('.menu .bases-toolbar-menu-container-header'); const b = Array.from(h.querySelectorAll('.clickable-icon')).filter((e) => !e.classList.contains('close-icon'))[0].getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };`);
    await c.clickAt(m.x, m.y); await sleep(500);
    k.menu = await menuItems();
    await c.pressKey('Escape'); await sleep(300);
  });
  await kase(r, 'the column header menu of a formula', async (k) => {
    await openBase('Ren.base', REN);
    const h = await c.rect('.workspace-leaf.mod-active .bases-thead .bases-td.mod-formula');
    await c.clickAt(h.cx, h.cy, { button: 'right' }); await sleep(600);
    k.rightClick = await menuItems(); k.panelOnRightClick = await page();
    await closePanels(); await ev(`document.querySelectorAll('.menu').forEach((m) => m.remove()); return true;`);
    await c.clickAt(h.cx, h.cy); await sleep(600);
    k.click = await menuItems(); k.panelOnClick = await page();
    await closePanels(); await ev(`document.querySelectorAll('.menu').forEach((m) => m.remove()); return true;`);
    await c.clickAt(h.cx, h.cy, { button: 'right' }); await sleep(600);
    const it = await ev(`const e = Array.from(document.querySelectorAll('.menu .menu-item')).find((e) => e.textContent.trim() === 'Edit formula...'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };`);
    if (it) { await c.clickAt(it.x, it.y); await sleep(700); k.editFormula = { page: await page(), modal: await ev(`const m = document.querySelector('.modal-container .modal'); return m ? m.innerText.slice(0, 400) : null;`), panelCls: await ev(`const m = document.querySelector('.menu.bases-toolbar-menu'); return m ? m.className : null;`) }; }
  });
  await kase(r, 'a note property gear page, for comparison', async (k) => {
    await openBase('Ren.base', REN); await openPanel(PROPS);
    const g = await rowAt('score', '.bases-toolbar-menu-item-icon'); await c.clickAt(g.x, g.y); await sleep(600);
    k.page = await page();
  });
});

const LEGACY = `${MD}formulas:\n  Untitled: score * 2\nproperties:\n  formula.Untitled:\n    displayName: double\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - score\n      - formula.Untitled\n    sort:\n      - property: formula.Untitled\n        direction: DESC\n`;
await step('s13-formula-legacy', async (r) => {
  await kase(r, 'as shown', async (k) => {
    await openBase('Legacy.base', LEGACY);
    k.headers = await heads();
    await gearEdit(k, 'Legacy.base', 'double', undefined);
  });
  await kase(r, 'its name edited', async (k) => {
    await openBase('Legacy.base', LEGACY);
    await gearEdit(k, 'Legacy.base', 'double', 'triple');
  });
  await kase(r, 'its name emptied', async (k) => {
    await openBase('Legacy.base', LEGACY);
    await gearEdit(k, 'Legacy.base', 'double', '');
  });
  await kase(r, 'the next Add formula', async (k) => {
    await openBase('Legacy.base', LEGACY); await openPanel(PROPS); await recStart('Legacy.base');
    await clickAddFormula(); await sleep(500);
    k.atOpen = await page();
    const e = await editorRect(); await c.clickAt(e.cx, e.cy); await sleep(250); await c.typeText('score', 40); await sleep(WAIT);
    await c.pressKey('Escape'); await sleep(WAIT);
    k.timeline = await recStop(); await closePanels();
    k.file = fs.readFileSync(vp('Legacy.base'), 'utf8'); k.headers = await heads();
  });
  await kase(r, 'Add formula, named as the display name', async (k) => {
    await openBase('Legacy.base', LEGACY); await openPanel(PROPS); await recStart('Legacy.base');
    await clickAddFormula(); await sleep(500);
    await c.typeText('double', 40); await sleep(300);
    const e = await editorRect(); await c.clickAt(e.cx, e.cy); await sleep(250); await c.typeText('score', 40); await sleep(WAIT);
    await c.pressKey('Escape'); await sleep(WAIT);
    k.timeline = await recStop(); await closePanels();
    k.file = fs.readFileSync(vp('Legacy.base'), 'utf8'); k.headers = await heads();
  });
});

// ---- Question 2: the simple filter row for `file` --------------------------------
const FBASE = 'views:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - state\n';
const FILTER = 'bases-toolbar-filter-menu';
const SEC = `const sec = Array.from(document.querySelectorAll('.menu .bases-toolbar-section')).find((s) => s.querySelector('.bases-toolbar-section-header span').textContent === 'This view');`;
/** The rows of the panel's "This view" section, as drawn. */
const frows = () => ev(`${STRIP} ${SEC} if (!sec) return null; return Array.from(sec.querySelectorAll('.filter-row')).map((r) => { const s = r.querySelector('.filter-statement'); const rhs = r.querySelector('.filter-rhs-container'); const err = r.querySelector('.filter-row-error'); const ed = r.querySelector('.formula-editor-container'); const shown = (e) => !!e && getComputedStyle(e).display !== 'none';
  return { conj: (r.querySelector('.conjunction') || {}).textContent, statementCls: s ? s.className : null, rhsType: s ? s.getAttribute('data-rhs-type') : null,
    property: shown(r.querySelector('.filter-property-select')) ? r.querySelector('.filter-property-select .combobox-button-label').textContent : null, propertyIcon: (r.querySelector('.filter-property-select svg') || { getAttribute() {} }).getAttribute('class'),
    operator: shown(r.querySelector('.filter-operator')) ? r.querySelector('.filter-operator .combobox-button-label').textContent : null,
    rhs: shown(rhs) ? strip(rhs.outerHTML).slice(0, 1200) : null,
    values: shown(rhs) ? Array.from(rhs.querySelectorAll('input, [contenteditable=true], .multi-select-pill, .combobox-button-label')).map((e) => ({ tag: e.tagName, cls: e.className, type: e.type || undefined, value: e.value !== undefined ? e.value : e.textContent, placeholder: e.getAttribute('placeholder') || undefined })) : null,
    advanced: shown(ed) ? Array.from(ed.querySelectorAll('.cm-line')).map((l) => l.querySelector('.cm-placeholder') ? '' : l.textContent).join('\\n') : null,
    toggle: (r.querySelector('.filer-expression-mode-toggle') || { getAttribute() {} }).getAttribute('aria-label'), error: shown(err) ? err.textContent : null }; });`);
const inSec = (sel, index = 0) => ev(`${SEC} const all = sec.querySelectorAll(${J(sel)}); const e = all[${index} < 0 ? all.length + ${index} : ${index}]; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, left: b.x };`);
const sugg = (n = 30) => ev(`return Array.from(document.querySelectorAll('.suggestion-container')).map((s) => ({ cls: s.className, search: s.querySelector('input') ? s.querySelector('input').placeholder : undefined, count: s.querySelectorAll('.suggestion-item').length, items: Array.from(s.querySelectorAll('.suggestion-item')).slice(0, ${n}).map((e) => ({ text: (e.querySelector('.suggestion-title') || e.querySelector('.suggestion-content') || e).textContent.trim(), aux: (e.querySelector('.suggestion-aux') || {}).textContent || undefined, note: (e.querySelector('.suggestion-note') || {}).textContent || undefined, sel: e.classList.contains('is-selected') || undefined, checked: !!e.querySelector('.lucide-check') || undefined, icon: (e.querySelector('svg') || { getAttribute() {} }).getAttribute('class') || undefined })), empty: (s.querySelector('.suggestion-empty') || {}).textContent }));`);
const pick = async (text) => { const p = await ev(`const it = Array.from(document.querySelectorAll('.suggestion-container .suggestion-item')).find((e) => (e.querySelector('.suggestion-title') || e.querySelector('.suggestion-content') || e).textContent.trim() === ${J(text)}); if (!it) return null; it.scrollIntoView({ block: 'nearest' }); const b = it.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };`); if (!p) return false; await c.mouseMove(p.x - 5, p.y); await sleep(60); await c.clickAt(p.x, p.y); await sleep(400); return true; };
const sections = () => ev(`return Array.from(document.querySelectorAll('.menu .bases-toolbar-section')).map((s) => ({ header: s.querySelector('.bases-toolbar-section-header span').textContent, collapsed: s.querySelector('.bases-toolbar-section-header').classList.contains('is-collapsed'), flair: (() => { const f = s.querySelector('.flair'); return f ? { text: f.textContent, shown: getComputedStyle(f).display !== 'none' } : null; })(), rows: s.querySelectorAll('.filter-row').length, actions: Array.from(s.querySelectorAll('.filter-group-actions .text-icon-button')).map((e) => e.textContent.trim()), select: (s.querySelector('select.conjunction') || {}).value }));`);
const clickAddFilter = async () => { const a = await ev(`${SEC} const e = Array.from(sec.querySelectorAll('.text-icon-button')).find((e) => e.textContent.trim() === 'Add filter'); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };`); await c.clickAt(a.x, a.y); await sleep(600); };
const focusInfo = () => ev(`const a = document.activeElement; return a ? { tag: a.tagName, cls: String(a.className).slice(0, 80), placeholder: a.getAttribute('placeholder'), value: a.value } : null;`);
const filterBadge = () => ev(`const e = document.querySelector('.workspace-leaf.mod-active .bases-toolbar-filter-menu'); return { text: e.textContent.trim(), cls: e.className };`);
const OPS = ['links to', 'in folder', 'has tag', 'has property', 'does not link to', 'is not in folder', 'does not have tag', 'does not have property'];
const QUERY = { 'links to': ['Item 1', 'D6/Item 1'], 'does not link to': ['Item 1', 'D6/Item 1'], 'in folder': ['D', 'D6'], 'is not in folder': ['D', 'D6'], 'has tag': ['re', 'red'], 'does not have tag': ['re', 'red'], 'has property': ['sta', 'state'], 'does not have property': ['sta', 'state'] };

await step('s20-filter-add', async (r) => {
  await openBase('F.base', FBASE); await openPanel(FILTER);
  r.panelTitle = (await page()).title;
  r.sections = await sections();
  r.rowsBeforeAdd = await frows();
  r.badgeBefore = await filterBadge();
  let last = await rd('F.base');
  await clickAddFilter();
  r.afterAdd = { rows: await frows(), sections: await sections(), suggestions: await sugg(40), focus: await focusInfo() };
  r.pickedFile = await pick('file');
  r.afterPick = { rows: await frows(), suggestions: await sugg(), focus: await focusInfo(), written: await watch('F.base', WAIT, last), badge: await filterBadge() };
  r.viewData = await ev(`return String(app.workspace.activeLeaf.view.controller.query.toString());`);
  // Picking the property opens the operator list by itself (afterPick.suggestions). Escape on it:
  await c.pressKey('Escape'); await sleep(300);
  r.afterEscapeOnList = { panelOpen: await ev(`return !!document.querySelector('.menu.bases-toolbar-menu');`), suggestions: await sugg(), rows: await frows(), focus: await focusInfo() };
  // The list opened by a click on the operator.
  if (r.afterEscapeOnList.panelOpen) { const o = await inSec('.filter-row .filter-operator', -1); await c.mouseMove(o.x, o.y); await sleep(100); await c.clickAt(o.x, o.y); await sleep(600);
    r.operators = await sugg(); r.operatorFocus = await focusInfo();
    await c.typeText('not', 40); await sleep(400); r.operatorsFiltered = await sugg(); }
  await closePanels(); await sleep(WAIT);
  r.fileAfterClosing = fs.readFileSync(vp('F.base'), 'utf8');
  // Opened again: is the untouched row still there?
  await openPanel(FILTER); r.rowsOnReopen = await frows(); await closePanels();
  // The row a base without filters shows, used as it is: an operator and a value on it, no Add filter.
  await kase(r, 'the first row used without Add filter', async (k) => {
    await openBase('F.base', FBASE); await openPanel(FILTER);
    const v = await inSec('.filter-row .filter-rhs-container', 0); await c.clickAt(v.x, v.y); await sleep(500);
    await c.typeText('Item 1', 40); await sleep(500); k.suggestions = await sugg(6);
    const last2 = await rd('F.base'); k.picked = await pick('D6/Item 1');
    k.written = await watch('F.base', WAIT, last2); k.rows = await frows();
  });
});

await step('s21-filter-operators', async (r) => {
  for (const op of OPS) {
    for (const variant of ['pick', 'typeEnter', 'typeBlur']) {
      await kase(r, `${op} / ${variant}`, async (k) => {
        await openBase('F.base', FBASE); await openPanel(FILTER);
        let last = await rd('F.base');
        await clickAddFilter(); k.pickedFile = await pick('file');
        // Picking the property leaves the operator list open; open it by hand only if it is not.
        if (!(await ev(`return !!document.querySelector('.suggestion-container.combobox');`))) { const o = await inSec('.filter-row .filter-operator', -1); await c.mouseMove(o.x, o.y); await sleep(100); await c.clickAt(o.x, o.y); await sleep(500); k.operatorListOpenedByHand = true; }
        k.pickedOperator = await pick(op);
        k.rowAfterOperator = (await frows()).slice(-1)[0]; k.focusAfterOperator = await focusInfo(); k.suggestionsAfterOperator = await sugg(16);
        k.writtenAfterOperator = await watch('F.base', WAIT, last); if (k.writtenAfterOperator.length) last = k.writtenAfterOperator.slice(-1)[0].file;
        const v = await inSec('.filter-row .filter-rhs-container', -1); await c.clickAt(v.x, v.y); await sleep(500);
        k.focus = await focusInfo(); k.suggestionsOnFocus = await sugg(16);
        const [q, want] = QUERY[op];
        if (variant === 'pick') {
          await c.typeText(q, 40); await sleep(500);
          k.typed = q; k.suggestionsTyped = await sugg(16);
          k.picked = (await pick(want)) ? want : null;
          if (!k.picked) { await c.pressKey('Enter'); k.pressedEnter = true; }
        } else {
          const text = { 'links to': 'Nope', 'does not link to': 'Nope', 'in folder': 'No/Such', 'is not in folder': 'No/Such', 'has tag': 'nope', 'does not have tag': 'nope', 'has property': 'nope', 'does not have property': 'nope' }[op];
          await c.typeText(text, 40); await sleep(500); k.typed = text; k.suggestionsTyped = await sugg(6);
          if (variant === 'typeEnter') await c.pressKey('Enter');
          else { const h = await c.rect('.menu .bases-toolbar-menu-header-title'); await c.clickAt(h.cx, h.cy); }
        }
        await sleep(400);
        k.rowAfterValue = ((await frows()) || []).slice(-1)[0] || null; k.focusAfter = await focusInfo(); k.suggestionsAfter = await sugg(4);
        k.written = await watch('F.base', WAIT, last);
        k.rowLater = ((await frows()) || []).slice(-1)[0] || null;
        k.fileBeforeClosing = fs.readFileSync(vp('F.base'), 'utf8');
        await closePanels(); await sleep(WAIT); // closing the panel takes focus from the field, which commits a typed value
        k.file = fs.readFileSync(vp('F.base'), 'utf8'); k.badge = await filterBadge();
        k.results = await ev(`return (document.querySelector('.workspace-leaf.mod-active .bases-toolbar-result-count') || {}).textContent;`);
        // Shown back: the same file opened afresh.
        await openBase('F.base'); await openPanel(FILTER);
        k.reopened = await frows(); await closePanels(); await sleep(WAIT);
        k.fileAfterReopen = fs.readFileSync(vp('F.base'), 'utf8') === k.file ? 'unchanged' : fs.readFileSync(vp('F.base'), 'utf8');
      });
    }
  }
});

const STATEMENTS = [
  'file.hasLink("D6/Item 1.md")', 'file.inFolder("D6")', 'file.hasTag("red")', 'file.hasProperty("state")',
  '!file.hasLink("D6/Item 1.md")', '!file.inFolder("D6")', '!file.hasTag("red")', '!file.hasProperty("state")',
  'file.hasLink("Item 1")', 'file.hasLink("D6/Item 1")', 'file.hasLink(link("D6/Item 1"))', 'file.hasLink("[[Item 1]]")', 'file.hasLink(this)', 'file.hasLink("")',
  'file.inFolder("D6/")', 'file.inFolder("/")', 'file.inFolder("")', 'file.inFolder("No/Such")',
  'file.hasTag("#red")', 'file.hasTag("red", "blue")', 'file.hasTag("")', 'file.hasProperty("")', 'file.hasProperty("nope")',
  'file.inFolder("D6") == false', 'file.inFolder("D6") != true', '!(file.inFolder("D6"))', 'not file.inFolder("D6")',
  "file.inFolder('D6')", 'file.hasTag( "red" )', 'file.links.contains(link("D6/Item 1"))', 'file.tags.contains("red")', 'file == ""', 'file.folder == "D6"',
];
await step('s22-filter-readback', async (r) => {
  r.cases = [];
  for (const st of STATEMENTS) {
    const k = { statement: st };
    try {
      const yaml = `views:\n  - type: table\n    name: Table\n    filters:\n      and:\n        - ${J(st)}\n    order:\n      - file.name\n`;
      await openBase('RB.base', yaml);
      k.results = await ev(`return (document.querySelector('.workspace-leaf.mod-active .bases-toolbar-result-count') || {}).textContent;`);
      k.viewError = await ev(`const e = document.querySelector('.workspace-leaf.mod-active .bases-error'); return e ? e.textContent : null;`);
      await openPanel(FILTER);
      const rows = await frows(); k.row = rows && rows[0] ? { property: rows[0].property, operator: rows[0].operator, values: rows[0].values, advanced: rows[0].advanced, toggle: rows[0].toggle, error: rows[0].error, rhsType: rows[0].rhsType } : rows;
      await closePanels(); await sleep(300);
      k.fileKept = fs.readFileSync(vp('RB.base'), 'utf8') === yaml;
    } catch (e) { k.error = String(e); }
    r.cases.push(k); save();
  }
  // All eight in one group, then left open for the 2 s a write would take.
  const eight = `views:\n  - type: table\n    name: Table\n    filters:\n      or:\n${STATEMENTS.slice(0, 8).map((s) => `        - ${s.startsWith('!') ? J(s) : s}\n`).join('')}    order:\n      - file.name\n`;
  await openBase('RB.base', eight); await openPanel(FILTER);
  r.eight = { yaml: eight, sections: await sections(), rows: (await frows()).map((x) => ({ conj: x.conj, property: x.property, operator: x.operator, values: x.values, advanced: x.advanced, rhs: x.rhs })), badge: await filterBadge() };
  await sleep(WAIT); await closePanels(); await sleep(WAIT);
  r.eight.fileKept = fs.readFileSync(vp('RB.base'), 'utf8') === eight;
  // The advanced toggle on a simple row: the statement it shows.
  await openBase('RB.base', eight); await openPanel(FILTER);
  r.advancedOfEach = [];
  for (let i = 0; i < 8; i++) {
    const t = await inSec('.filter-row .filer-expression-mode-toggle', i); await c.clickAt(t.x, t.y); await sleep(350);
    const row = (await frows())[i]; r.advancedOfEach.push({ advanced: row.advanced, toggle: row.toggle });
  }
  await sleep(WAIT); await closePanels();
  r.fileAfterToggles = fs.readFileSync(vp('RB.base'), 'utf8') === eight ? 'unchanged' : fs.readFileSync(vp('RB.base'), 'utf8');
});

// ---- Questions 3 and 4: a grouped table, its headings and its summaries -----------
/** The table as drawn: each group's heading, summary row and rows, the foot, and the view's own groups. */
const tableDump = () => ev(`${STRIP} const leaf = document.querySelector('.workspace-leaf.mod-active'); const view = leaf.querySelector('.bases-view'); if (!view) return { error: (leaf.querySelector('.bases-error') || {}).textContent || 'no view' };
  const cells = (tr) => Array.from(tr.querySelectorAll('.bases-td')).map((td) => { const n = td.querySelector('.summary-function-name'); const v = td.querySelector('.summary-function-value'); const ph = td.querySelector('.placeholder'); return n || v ? { name: n ? n.textContent : null, value: v ? v.textContent : null, valueHtml: v && v.innerHTML !== v.textContent ? strip(v.innerHTML) : undefined } : ph ? { placeholder: ph.textContent } : { text: td.textContent }; });
  const rowName = (tr) => { const n = tr.querySelector('[data-property="file.name"]'); return n ? n.textContent.trim() : tr.textContent.trim().slice(0, 40); };
  const kids = (el) => Array.from(el.children).map((e) => e.className.split(' ').slice(0, 3).join('.'));
  let grouped = null; try { grouped = app.workspace.activeLeaf.view.controller.view.data.groupedData.map((g) => ({ key: g.key === null || g.key === undefined ? null : String(g.key), hasKey: typeof g.hasKey === 'function' ? g.hasKey() : undefined, files: g.entries.map((e) => e.file.basename) })); } catch (e) { grouped = String(e); }
  const foot = view.querySelector(':scope > .bases-table-footer') || view.querySelector('.bases-table-footer');
  const tables = Array.from(view.querySelectorAll('.bases-table-container > .bases-table'));
  return { cls: view.className, results: (leaf.querySelector('.bases-toolbar-result-count') || {}).textContent, headers: Array.from(view.querySelectorAll('.bases-thead .bases-table-header-name')).map((e) => e.textContent), viewKids: kids(view),
    groups: tables.map((t) => { const h = t.querySelector('.bases-group-heading'); const s = t.querySelector('.bases-table-group-summary-row'); const b = t.getBoundingClientRect();
      return { cls: t.className, kids: kids(t), top: Math.round(b.top), height: Math.round(b.height), heading: h ? { cls: h.className, html: strip(h.outerHTML), property: (h.querySelector('.bases-group-property') || {}).textContent, value: (h.querySelector('.bases-group-value') || {}).textContent, checkbox: h.querySelector('input[type=checkbox]') ? { checked: h.querySelector('input[type=checkbox]').checked, indeterminate: h.querySelector('input[type=checkbox]').indeterminate, disabled: h.querySelector('input[type=checkbox]').disabled } : undefined, top: Math.round(h.getBoundingClientRect().top) } : null,
        summary: s ? { top: Math.round(s.getBoundingClientRect().top), shown: getComputedStyle(s).display !== 'none', cells: cells(s) } : null, rows: Array.from(t.querySelectorAll('.bases-tbody .bases-tr')).map(rowName), rowTops: Array.from(t.querySelectorAll('.bases-tbody .bases-tr')).slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().top)) }; }),
    foot: foot ? { cls: foot.className, parent: foot.parentElement.className.split(' ')[0], top: Math.round(foot.getBoundingClientRect().top), height: Math.round(foot.getBoundingClientRect().height), shown: getComputedStyle(foot).display !== 'none', position: getComputedStyle(foot).position, cells: cells(foot) } : null,
    theadBottom: view.querySelector('.bases-thead') ? Math.round(view.querySelector('.bases-thead').getBoundingClientRect().bottom) : null, containerBottom: view.querySelector('.bases-table-container') ? Math.round(view.querySelector('.bases-table-container').getBoundingClientRect().bottom) : null, viewText: tables.length ? undefined : view.textContent.slice(0, 300), grouped };`);
/** A dump cut down to what a reader compares: one line per group. */
const brief = (d) => d.error ? d : { results: d.results, viewText: d.viewText, groups: d.groups.map((g) => `${g.heading ? g.heading.property + ' | ' + (g.heading.checkbox ? (g.heading.checkbox.checked ? '[x]' : '[ ]') : g.heading.value) : '(no heading)'} :: ${g.rows.join(', ')}${g.summary && g.summary.shown ? ' :: ' + g.summary.cells.filter((x) => x.name).map((x) => x.name + ' ' + x.value).join('; ') : ''}`), foot: d.foot && d.foot.shown ? d.foot.cells.map((x) => x.name ? x.name + ' ' + x.value : '').join(' | ') : null };
const tbl = (extra, { filter = 'file.ext == "md"', order = ['file.name', 'state', 'score', 'owner'], top = '' } = {}) => `filters:\n  and:\n    - ${filter}\n${top}views:\n  - type: table\n    name: Table\n${extra}    order:\n${order.map((o) => `      - ${o}\n`).join('')}`;
const FORMULAS = 'formulas:\n  double: score * 2\n  band: if(score > 7, "high", "low")\n  day: date(due)\n';
const modify = (p, text) => ev(`await app.vault.modify(app.vault.getAbstractFileByPath(${J(p)}), ${J(text)}); await new Promise((r) => setTimeout(r, 1200)); return true;`);

await step('s30-groups', async (r) => {
  r.cases = {};
  const GROUPS = [['state'], ['score'], ['done'], ['due'], ['tags'], ['owner'], ['big'], ['formula.double'], ['formula.band'], ['formula.day'], ['file.folder'], ['file.tags'], ['file.ext', 'file.name != ""']];
  for (const [prop, filter] of GROUPS) {
    for (const dir of ['ASC', 'DESC']) {
      const k = {}; r.cases[`${prop} ${dir}`] = k;
      try {
        const yaml = tbl(`    groupBy:\n      property: ${prop}\n      direction: ${dir}\n`, { top: FORMULAS, filter: filter || 'file.ext == "md"', order: ['file.name', 'state', 'score', 'due', 'done', 'tags', 'formula.double'] });
        await openBase('G.base', yaml);
        const d = await tableDump();
        k.brief = brief(d); k.headings = d.error ? null : d.groups.map((g) => g.heading && g.heading.html); k.keys = d.grouped && d.grouped.map ? d.grouped.map((g) => `${g.key} (hasKey ${g.hasKey}) x${g.files.length}`) : d.grouped;
        k.rowsDrawn = d.error ? null : d.groups.reduce((n, g) => n + g.rows.length, 0);
        if (prop === 'state' && dir === 'ASC') { r.fullDumpStateAsc = d; r.yamlStateAsc = yaml; }
        await sleep(300); k.fileKept = fs.readFileSync(vp('G.base'), 'utf8') === yaml;
      } catch (e) { k.error = String(e); }
      save();
    }
  }
  // done: one note ticked, for the heading of a true.
  await kase(r, 'done with one true', async (k) => {
    const p = 'D6/Item 2.md';
    await modify(p, NOTES[p].replace('done: false', 'done: true'));
    try { for (const dir of ['ASC', 'DESC']) { await openBase('G.base', tbl(`    groupBy:\n      property: done\n      direction: ${dir}\n`)); const d = await tableDump(); k[dir] = { brief: brief(d), headings: d.groups.map((g) => g.heading.html) }; } }
    finally { await modify(p, NOTES[p]); }
  });
  // A missing key, an empty value, an empty string, a blank string, an empty list, a null.
  await kase(r, 'kinds of no value', async (k) => {
    const V = { 'D6/Item 1.md': 'state: ""', 'D6/Item 2.md': 'state: " "', 'D6/Item 3.md': 'state: []', 'D6/Item 4.md': 'state: null', 'D6/Item 5.md': 'state: ~', 'D6/Item 6.md': 'state: 0' };
    try {
      for (const [p, line] of Object.entries(V)) await modify(p, NOTES[p].replace(/^state: .*$/m, line));
      k.lines = V;
      for (const dir of ['ASC', 'DESC']) { await openBase('G.base', tbl(`    groupBy:\n      property: state\n      direction: ${dir}\n`)); const d = await tableDump(); k[dir] = { brief: brief(d), headings: d.groups.map((g) => g.heading.html), keys: d.grouped }; }
    } finally { for (const p of Object.keys(V)) await modify(p, NOTES[p]); }
  });
  await kase(r, 'a display name on the grouped property', async (k) => {
    await openBase('G.base', tbl('    groupBy:\n      property: state\n      direction: ASC\n', { top: 'properties:\n  note.state:\n    displayName: Status\n' }));
    const d = await tableDump(); k.brief = brief(d); k.headers = d.headers; k.heading = d.groups[0].heading.html;
  });
  await kase(r, 'grouped and sorted', async (k) => {
    for (const dir of ['ASC', 'DESC']) { await openBase('G.base', tbl(`    groupBy:\n      property: state\n      direction: ASC\n    sort:\n      - property: score\n        direction: ${dir}\n`)); k['sort score ' + dir] = brief(await tableDump()); }
    await openBase('G.base', tbl('    groupBy:\n      property: state\n      direction: ASC\n    sort:\n      - property: state\n        direction: DESC\n')); k['sort state DESC under group ASC'] = brief(await tableDump());
  });
  await kase(r, 'groupBy without a direction, and as a bare string', async (k) => {
    await openBase('G.base', tbl('    groupBy:\n      property: state\n')); k.noDirection = brief(await tableDump());
    await openBase('G.base', tbl('    groupBy: state\n')); k.bareString = brief(await tableDump());
  });
});

await step('s31-heading', async (r) => {
  const yaml = tbl('    groupBy:\n      property: state\n      direction: ASC\n    summaries:\n      score: Sum\n');
  await openBase('G.base', yaml);
  r.style = await ev(`const h = document.querySelector('.workspace-leaf.mod-active .bases-group-heading'); const cs = (e) => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height), fontSize: s.fontSize, fontWeight: s.fontWeight, color: s.color, display: s.display, padding: s.padding, gap: s.gap, cursor: s.cursor, background: s.backgroundColor, borderTop: s.borderTopWidth + ' ' + s.borderTopStyle, borderBottom: s.borderBottomWidth + ' ' + s.borderBottomStyle, position: s.position, opacity: s.opacity, transform: s.transform }; };
    const sr = document.querySelector('.workspace-leaf.mod-active .bases-table-group-summary-row'); const ft = document.querySelector('.workspace-leaf.mod-active .bases-table-footer'); const sc = sr.querySelector('.summary-function-name').closest('.bases-table-summary-cell');
    return { body: getComputedStyle(document.body).fontSize, heading: cs(h), property: cs(h.querySelector('.bases-group-property')), value: cs(h.querySelector('.bases-group-value')), indicator: cs(h.querySelector('.collapse-indicator')), indicatorSvg: cs(h.querySelector('.collapse-indicator svg')),
      summaryRow: cs(sr), summaryCell: cs(sc), summaryName: cs(sc.querySelector('.summary-function-name')), summaryValue: cs(sc.querySelector('.summary-function-value')), summaryContent: Object.assign(cs(sc.querySelector('.summary-content')), { justify: getComputedStyle(sc.querySelector('.summary-content')).justifyContent, textAlign: getComputedStyle(sc.querySelector('.summary-content')).textAlign }), expandButton: cs(sc.querySelector('.summary-expand-button')), placeholder: cs(sr.querySelector('.placeholder')), footer: cs(ft), tableRow: cs(document.querySelector('.workspace-leaf.mod-active .bases-tbody .bases-tr')) };`);
  const state = () => ev(`return Array.from(document.querySelectorAll('.workspace-leaf.mod-active .bases-table-container > .bases-table')).map((t) => { const h = t.querySelector('.bases-group-heading'); return { table: t.className, heading: h.className, indicator: h.querySelector('.collapse-indicator').className, indicatorTransform: getComputedStyle(h.querySelector('.collapse-indicator svg')).transform, height: Math.round(t.getBoundingClientRect().height), rows: t.querySelectorAll('.bases-tbody .bases-tr').length, summaryShown: getComputedStyle(t.querySelector('.bases-table-group-summary-row')).display !== 'none', value: h.querySelector('.bases-group-value').textContent }; });`);
  const folds = () => ev(`return Object.keys(localStorage).filter((k) => /bases-group-fold/.test(k)).map((k) => k.replace(/^[0-9a-f]+-/, '<app id>-') + ' = ' + localStorage.getItem(k));`);
  r.before = await state();
  const v = await c.rect('.workspace-leaf.mod-active .bases-group-heading .bases-group-value', 0);
  await c.mouseMove(v.cx, v.cy); await sleep(300);
  r.hover = await ev(`const h = document.querySelector('.workspace-leaf.mod-active .bases-group-heading'); return { background: getComputedStyle(h).backgroundColor, cursor: getComputedStyle(h).cursor, indicatorOpacity: getComputedStyle(h.querySelector('.collapse-indicator')).opacity, tooltip: (document.querySelector('.tooltip') || {}).textContent || null, aria: h.getAttribute('aria-label') };`);
  await c.clickAt(v.cx, v.cy); await sleep(500);
  r.afterClickOnValue = { state: await state(), folds: await folds(), brief: brief(await tableDump()), results: (await tableDump()).results };
  await c.clickAt(v.cx, v.cy); await sleep(500);
  r.afterSecondClick = { state: (await state()).map((s) => s.table), folds: await folds() };
  const pr = await c.rect('.workspace-leaf.mod-active .bases-group-heading .bases-group-property', 1); await c.clickAt(pr.cx, pr.cy); await sleep(500);
  r.afterClickOnProperty = { state: (await state()).map((s) => s.table), folds: await folds() };
  const ind = await c.rect('.workspace-leaf.mod-active .bases-group-heading .collapse-indicator', 2); await c.clickAt(ind.cx, ind.cy); await sleep(500);
  r.afterClickOnIndicator = { state: (await state()).map((s) => s.table), folds: await folds() };
  const far = await c.rect('.workspace-leaf.mod-active .bases-group-heading', 3); await c.clickAt(far.x + far.w - 200, far.cy); await sleep(500);
  r.afterClickFarRight = { state: (await state()).map((s) => s.table), folds: await folds() };
  await c.clickAt(v.cx, v.cy, { button: 'right' }); await sleep(500);
  r.rightClick = await menuItems(); await c.pressKey('Escape'); await sleep(200);
  await c.clickAt(v.cx, v.cy, { clickCount: 2 }); await sleep(500);
  r.afterDoubleClick = { state: (await state()).map((s) => s.table) };
  await sleep(WAIT);
  r.fileKept = fs.readFileSync(vp('G.base'), 'utf8') === yaml;
  // Folds outlive a reopen of the file (the helper clears them, so reopen by hand).
  r.foldsBeforeReopen = await folds();
  await ev(`const leaf = app.workspace.activeLeaf; await leaf.setViewState({ type: 'empty' }); await leaf.openFile(app.vault.getAbstractFileByPath('G.base')); return true;`); await sleep(1500);
  r.afterReopen = (await state()).map((s) => `${s.value}: ${s.table}`);
  // A group without a summary row.
  await openBase('G.base', tbl('    groupBy:\n      property: state\n      direction: ASC\n'));
  const d = await tableDump(); r.noSummaries = { kids: d.groups[0].kids, summary: d.groups[0].summary, foot: d.foot, rowTops: d.groups[0].rowTops, headingTop: d.groups[0].heading.top, groupHeights: d.groups.map((g) => g.height) };
});

const SUMS = (m) => `    summaries:\n${Object.entries(m).map(([k, v]) => `      ${k}: ${v}\n`).join('')}`;
const GB = '    groupBy:\n      property: state\n      direction: ASC\n';
const ORDER5 = ['file.name', 'state', 'score', 'big', 'owner'];
await step('s40-summaries', async (r) => {
  await kase(r, 'Sum, grouped', async (k) => { const y = tbl(GB + SUMS({ score: 'Sum' })); await openBase('S.base', y); const d = await tableDump(); k.yaml = y; k.brief = brief(d); k.dump = d; });
  await kase(r, 'Sum, grouped, Item 7 left out (a group with no numbers)', async (k) => { await openBase('S.base', tbl(GB + SUMS({ score: 'Sum' }), { filter: 'file.ext == "md" && file.name != "Item 7"' })); const d = await tableDump(); k.brief = brief(d); k.noneGroup = d.groups.slice(-1)[0]; });
  await kase(r, 'Sum, not grouped', async (k) => { await openBase('S.base', tbl(SUMS({ score: 'Sum' }))); const d = await tableDump(); k.brief = brief(d); k.dump = d; });
  await kase(r, 'no summaries, not grouped', async (k) => { await openBase('S.base', tbl('')); const d = await tableDump(); k.foot = d.foot; k.viewKids = d.viewKids; k.groups = d.groups.map((g) => ({ kids: g.kids, summary: g.summary })); });
  await kase(r, 'two columns, grouped', async (k) => { await openBase('S.base', tbl(GB + SUMS({ score: 'Sum', big: 'Average' }), { order: ORDER5 })); const d = await tableDump(); k.brief = brief(d); k.foot = d.foot; });
  await kase(r, 'two columns, not grouped', async (k) => { await openBase('S.base', tbl(SUMS({ score: 'Sum', big: 'Average' }), { order: ORDER5 })); const d = await tableDump(); k.brief = brief(d); k.foot = d.foot; });
  await kase(r, 'a summary on a column that is not shown', async (k) => { await openBase('S.base', tbl(GB + SUMS({ score: 'Sum', big: 'Sum' }))); const d = await tableDump(); k.brief = brief(d); k.headers = d.headers; });
  await kase(r, 'the foot under a fold', async (k) => {
    await openBase('S.base', tbl(GB + SUMS({ score: 'Sum' })));
    const v = await c.rect('.workspace-leaf.mod-active .bases-group-heading .bases-group-value', 0); await c.clickAt(v.cx, v.cy); await sleep(500);
    const d = await tableDump(); k.brief = brief(d); k.foldedGroup = d.groups[0];
  });
  await kase(r, 'the foot under a search', async (k) => {
    await openBase('S.base', tbl(GB + SUMS({ score: 'Sum' })));
    await c.clickElement('.workspace-leaf.mod-active .bases-toolbar-search'); await sleep(600);
    k.search = await ev(`const i = document.querySelector('.workspace-leaf.mod-active .bases-search-row input, .workspace-leaf.mod-active .bases-toolbar input'); return i ? { placeholder: i.placeholder } : null;`);
    await c.typeText('Item 1', 40); await sleep(1200);
    const d = await tableDump(); k.brief = brief(d); k.groups = d.groups; k.foot = d.foot; k.searchRow = await ev(`const e = document.querySelector('.workspace-leaf.mod-active .bases-search-row'); return e ? e.textContent : null;`);
    await c.pressKey('Escape'); await sleep(400);
    k.afterEscape = brief(await tableDump());
  });
  await kase(r, 'the foot under a limit', async (k) => {
    await openBase('S.base', tbl('    limit: 3\n' + GB + SUMS({ score: 'Sum' }))); k.grouped = brief(await tableDump());
    await openBase('S.base', tbl('    limit: 3\n    sort:\n      - property: score\n        direction: DESC\n' + SUMS({ score: 'Sum' }))); k.sortedNotGrouped = brief(await tableDump());
  });
  await kase(r, 'the foot under a view filter', async (k) => { await openBase('S.base', tbl('    filters:\n      and:\n        - owner == "S"\n' + GB + SUMS({ score: 'Sum' }))); k.brief = brief(await tableDump()); });
  await kase(r, 'a group that scrolls: the foot stays', async (k) => {
    await openBase('S.base', tbl('    groupBy:\n      property: file.name\n      direction: ASC\n' + SUMS({ score: 'Sum' }), { filter: 'file.name != ""' }));
    const d = await tableDump(); k.results = d.results; k.groupsDrawn = d.groups.length; k.foot = d.foot; k.containerBottom = d.containerBottom; k.window = await ev(`return [innerWidth, innerHeight];`);
  });
});

/** The panel a click on a summary cell opens: its title, its search field, each row's name and the value shown beside it. */
const summaryPanel = () => ev(`const m = document.querySelector('.menu.bases-toolbar-menu'); if (!m) return null; return { cls: m.className, title: (m.querySelector('.bases-toolbar-menu-header-title') || {}).textContent, search: (m.querySelector('input[type=search]') || {}).placeholder,
  groups: Array.from(m.querySelectorAll('.suggestion-group')).map((g) => g.getAttribute('data-group')),
  rows: Array.from(m.querySelectorAll('.bases-toolbar-menu-item')).map((e) => ({ group: (e.closest('.suggestion-group') || { getAttribute() {} }).getAttribute('data-group'), name: (e.querySelector('.bases-toolbar-menu-item-name') || e).textContent, value: (e.querySelector('.bases-toolbar-menu-item-value') || {}).textContent, icon: (e.querySelector('.bases-toolbar-menu-item-info-icon svg') || { getAttribute() {} }).getAttribute('class') || undefined, gear: (e.querySelector('.bases-toolbar-menu-item-icon svg') || { getAttribute() {} }).getAttribute('class') || undefined, cls: e.className.replace('suggestion-item bases-toolbar-menu-item', '').trim() || undefined })) };`);
await step('s41-summary-names', async (r) => {
  r.byName = {};
  for (const name of ['Sum', 'Average', 'Min', 'Max', 'Median', 'Range', 'Stddev', 'Empty', 'Filled', 'Unique', 'Nonsense', 'sum']) {
    const k = {}; r.byName[name] = k;
    try {
      const m = { score: name, big: name, state: name };
      await openBase('S.base', tbl(GB + SUMS(m), { order: ORDER5 })); const g = await tableDump(); k.grouped = brief(g); k.footCells = g.foot && g.foot.cells;
      await openBase('S.base', tbl(SUMS(m), { order: ORDER5 })); k.notGrouped = brief(await tableDump());
      await openBase('S.base', tbl(SUMS(m), { order: ORDER5, filter: 'file.inFolder("D6") && score > 0' })); k.onlyNotesWithAScore = brief(await tableDump());
    } catch (e) { k.error = String(e); }
    save();
  }
  // The menu a summary cell opens, per column type, and what picking a row writes.
  await kase(r, 'the summary menu', async (k) => {
    const order = ['file.name', 'state', 'score', 'due', 'done', 'tags', 'formula.double', 'file.mtime'];
    // A foot is drawn only once a view has a summary, so start with one on the last column.
    const yaml = tbl(SUMS({ 'file.mtime': 'Empty' }), { top: FORMULAS, order });
    await openBase('S.base', yaml);
    k.menus = {};
    for (let i = 0; i < order.length; i++) {
      const cell = await c.rect('.workspace-leaf.mod-active .bases-table-footer .bases-td', i); if (!cell) { k.menus[order[i]] = null; continue; }
      await c.mouseMove(cell.cx, cell.cy); await sleep(200);
      if (i === 2) k.hover = await ev(`const f = document.querySelectorAll('.workspace-leaf.mod-active .bases-table-footer .bases-td')[2]; const p = f.querySelector('.placeholder'); const b = f.querySelector('.summary-expand-button'); return { placeholder: p ? { text: p.textContent, opacity: getComputedStyle(p).opacity, visibility: getComputedStyle(p).visibility, display: getComputedStyle(p).display, color: getComputedStyle(p).color } : null, button: b ? { opacity: getComputedStyle(b).opacity, display: getComputedStyle(b).display } : null };`);
      await c.clickAt(cell.cx, cell.cy); await sleep(600);
      k.menus[order[i]] = await summaryPanel();
      await closePanels();
    }
    // Pick Average on score from the foot, then read the file; then the same row again.
    for (const round of ['pick', 'pickAgain']) {
      const cell = await c.rect('.workspace-leaf.mod-active .bases-table-footer .bases-td', 2); await c.clickAt(cell.cx, cell.cy); await sleep(600);
      const row = await rowAt('Average', '.bases-toolbar-menu-item-info'); k[round] = { row: !!row };
      if (!row) { await closePanels(); continue; }
      const before = fs.readFileSync(vp('S.base'), 'utf8');
      await c.clickAt(row.x, row.y); await sleep(500);
      k[round].panelAfter = await summaryPanel();
      k[round].written = await watch('S.base', WAIT, before);
      await closePanels(); await sleep(300);
      k[round].file = fs.readFileSync(vp('S.base'), 'utf8'); k[round].table = brief(await tableDump());
    }
  });
  await kase(r, 'summaries on other types', async (k) => {
    const order = ['file.name', 'state', 'due', 'done', 'tags'];
    for (const [label, m] of [['Empty', { state: 'Empty', due: 'Empty', done: 'Empty', tags: 'Empty' }], ['Filled', { state: 'Filled', due: 'Filled', done: 'Filled', tags: 'Filled' }], ['Unique', { state: 'Unique', due: 'Unique', done: 'Unique', tags: 'Unique' }], ['dates and checkboxes', { due: 'Earliest', done: 'Checked' }], ['dates and checkboxes 2', { due: 'Latest', done: 'Unchecked' }], ['date range', { due: 'Range' }]]) {
      await openBase('S.base', tbl(GB + SUMS(m), { order })); const d = await tableDump(); k[label] = { brief: brief(d), foot: d.foot && d.foot.cells };
    }
  });
});

out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
