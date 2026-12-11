// What the Parity gate's day 4 left to settle (D38, D39, D40 and the daily
// note's previous and next):
//
//   s00  context: version, the three plugins, their options
//   s01  Extract this heading with links into the section from a third note and
//        from the source itself, six ways: `alwaysUpdateLinks` unset (is there a
//        prompt?), set, a typed name, an existing note, Markdown links, and
//        Extract current selection over the same section
//   s05  the edges of s01: a selection that starts or ends inside a heading line
//        or a block's paragraph, and links inside the section that moves
//   s02  today's daily note from a template, with the Templates plugin's
//        `dateFormat` and `timeFormat` set to something else
//   s03  Open previous / next daily note: from today, past either end, and from
//        a note that is not a daily note
//   s04  Insert template's rows: a folder with sub-folders, empty and typed
//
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
const write = (rel, text) => { fs.mkdirSync(path.dirname(vp(rel)), { recursive: true }); fs.writeFileSync(vp(rel), text); };
const disk = (rel) => { try { return fs.readFileSync(vp(rel), 'utf8'); } catch { return null; } };
const tree = () => {
  const o = [];
  const walk = (d) => { for (const e of fs.readdirSync(vp(d), { withFileTypes: true })) {
    const rel = d ? d + '/' + e.name : e.name;
    if (e.name === '.obsidian') continue;
    if (e.isDirectory()) walk(rel); else o.push(rel);
  } };
  walk('');
  return o.sort();
};

const SETS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
const src = (x) => `Self [[Src ${x}#Moved ${x}]] and [[#Inner ${x}]] and [[#Stay ${x}]].\n\n## Stay ${x}\nstay body ^stay${x.toLowerCase()}\n\n## Moved ${x}\nmoved body ^mblk${x.toLowerCase()}\n\n### Inner ${x}\ninner body\n\n## After ${x}\nafter body\n`;
const third = (x) => [
  `[[Src ${x}#Moved ${x}]]`, `[[Src ${x}#Inner ${x}]]`, `[[Src ${x}#Moved ${x}#Inner ${x}]]`, `[[Src ${x}#Stay ${x}]]`,
  `[[Src ${x}#^mblk${x.toLowerCase()}]]`, `[[Src ${x}#^stay${x.toLowerCase()}]]`, `[[Src ${x}#Moved ${x}|alias]]`, `![[Src ${x}#Moved ${x}]]`,
  `[md](Src%20${x}.md#Moved%20${x})`, `[[Src ${x}]]`, `[[Src ${x}#moved ${x.toLowerCase()}]]`, `[[Src ${x}#After ${x}]]`, '',
].join('\n');

if (phase === 'fixtures') {
  for (const x of SETS) { write(`Src ${x}.md`, src(x)); write(`Third ${x}.md`, third(x)); }
  // J: links inside the section itself, to headings that stay and that move.
  write('Src J.md', 'Top [[#Moved J]].\n\n## Stay J\nstay body\n\n## Moved J\nmoved [[#Stay J]] [[#Inner J]] [[Src J#Stay J]] [[Src J#Inner J]] [[Src J]] ^mblkj\n\n### Inner J\ninner body\n\n## After J\nafter body\n');
  write('Third J.md', '[[Src J#Moved J]]\n');
  write('Exist E.md', 'existing e\n');
  write('Plain.md', 'plain\n\nline\n');
  write('Daily/2020.01.01.md', 'old 1\n'); write('Daily/2020.01.02.md', 'old 2\n'); write('Daily/2099.01.01.md', 'far\n');
  write('Templates/Daily T.md', 'd={{date}} t={{time}} title={{title}} d2={{date:YYYY}} t2={{time:HH}}\n');
  write('Templates/Zed.md', 'zed\n'); write('Templates/alpha top.md', 'alpha\n');
  write('Templates/Sub/Inner T.md', 'inner\n'); write('Templates/Sub/Deep/Deep T.md', 'deep\n'); write('Templates/Aaa/B.md', 'b\n');
  write('.obsidian/daily-notes.json', JSON.stringify({ format: 'YYYY.MM.DD', folder: 'Daily', template: 'Templates/Daily T.md' }, null, 2));
  write('.obsidian/templates.json', JSON.stringify({ folder: 'Templates', dateFormat: 'DD-MM-YYYY', timeFormat: 'HH:mm:ss' }, null, 2));
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase + (ONLY ? ':' + process.env.ONLY : '')] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const c = await connect();
await c.evaluate(`
window.__p = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  notices: [],
  watch() {
    if (this.obs) return;
    this.obs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
      if (n.nodeType === 1 && (n.classList.contains('notice') || n.querySelector && n.querySelector('.notice'))) {
        const el = n.classList.contains('notice') ? n : n.querySelector('.notice');
        this.notices.push(el.textContent);
      } } });
    this.obs.observe(document.body, { childList: true, subtree: true });
  },
  takeNotices() { const n = this.notices; this.notices = []; return n; },
  async open(file) {
    let f = null;
    for (let i = 0; i < 30 && !f; i++) { f = app.vault.getAbstractFileByPath(file); if (!f) await this.sleep(200); }
    if (!f) throw new Error('no file ' + file);
    const leaf = app.workspace.getLeaf(false);
    await leaf.openFile(f);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    await this.sleep(350);
    const st = leaf.getViewState();
    st.state = Object.assign({}, st.state, { mode: 'source', source: true });
    await leaf.setViewState(st);
    await this.sleep(250);
    return this.where();
  },
  where() {
    const leaves = [];
    app.workspace.iterateRootLeaves((l) => leaves.push({ type: l.view.getViewType(), file: l.view.file ? l.view.file.path : null, active: l === app.workspace.activeLeaf }));
    const a = app.workspace.getActiveFile();
    return { leaves, active: a ? a.path : null };
  },
  modals() {
    return Array.from(document.querySelectorAll('.modal-container')).map((m) => {
      const root = m.querySelector('.modal') || m.querySelector('.prompt') || m;
      const q = (s) => Array.from(root.querySelectorAll(s));
      return {
        title: (root.querySelector('.modal-title') || {}).textContent || null,
        content: (root.querySelector('.modal-content') || {}).textContent || null,
        inputs: q('input').map((i) => ({ placeholder: i.placeholder, value: i.value })),
        buttons: q('button').map((b) => ({ text: b.textContent.trim(), focused: document.activeElement === b })),
        items: q('.suggestion-item').map((x) => ({ text: x.textContent.trim(), selected: x.classList.contains('is-selected'), html: x.innerHTML.slice(0, 300) })),
        empty: (root.querySelector('.suggestion-empty') || {}).textContent || null,
      };
    });
  },
  closeModals() { let n = 0; for (const m of Array.from(document.querySelectorAll('.modal-container'))) { const b = m.querySelector('.modal-close-button'); if (b) b.click(); else m.remove(); n++; } return n; },
};
window.__p.watch();
return true;`);
const P = (expr) => c.evaluate(`return await (async () => { const p = window.__p; ${expr} })();`);
const modals = () => P(`return p.modals();`);
const setApp = (k, v) => P(`app.vault.setConfig(${JSON.stringify(k)}, ${JSON.stringify(v)}); return app.vault.getConfig(${JSON.stringify(k)}) ?? null;`);
async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  const r = {}; out.steps[name] = r;
  try { await fn(r); r.ok = true; } catch (e) { r.ok = false; r.error = String(e && e.stack ? e.stack : e); }
  try { await c.pressKey('Escape'); await sleep(200); const left = await P(`return p.closeModals();`); if (left) r.modalsLeftClosed = left; } catch { /* ignore */ }
  save();
}
async function typePrompt(text) {
  await P(`const i = document.querySelector('.modal-container .prompt-input, .modal-container input'); if (i) { i.focus(); i.select(); } return !!i;`);
  await c.pressKey('Backspace');
  await c.typeText(text, 25);
  await sleep(500);
}

await step('s00', async (r) => {
  r.version = await c.evaluate(`return require('electron').ipcRenderer.sendSync('version');`).catch((e) => String(e));
  r.plugins = await P(`const o = {}; for (const id of ['daily-notes', 'templates', 'note-composer']) { const x = app.internalPlugins.plugins[id]; if (x && !x.enabled) await x.enable(); o[id] = x ? { enabled: x.enabled, options: x.instance && x.instance.options ? JSON.parse(JSON.stringify(x.instance.options)) : null } : null; } return o;`);
  r.app = { alwaysUpdateLinks: await P(`return app.vault.getConfig('alwaysUpdateLinks') ?? null;`), useMarkdownLinks: await P(`return app.vault.getConfig('useMarkdownLinks') ?? null;`) };
});

/** One extraction over set `x`: `cmd` with the caret or selection, the name typed or kept, the Update links prompt answered. */
async function extract(r, x, { cmd = 'note-composer:extract-heading', caret, name = null, answer = 'Just once', before } = {}) {
  if (before) r.setup = await before();
  const t0 = tree();
  r.opened = await P(`return await p.open(${JSON.stringify(`Src ${x}.md`)});`);
  r.caret = await P(`const ed = app.workspace.activeLeaf.view.editor; ed.focus(); const s = ${JSON.stringify(caret)}; if (s.sel) ed.setSelection(s.sel[0], s.sel[1]); else ed.setCursor(s.cursor); return { sel: ed.getSelection(), from: ed.getCursor('from'), to: ed.getCursor('to') };`);
  await P(`p.takeNotices(); return true;`);
  r.ran = await P(`return app.commands.executeCommandById(${JSON.stringify(cmd)});`);
  await sleep(800);
  r.prompt = await modals();
  if (!r.prompt.length) throw new Error('no prompt');
  if (name !== null) { await typePrompt(name); r.typed = await modals(); }
  await c.pressKey('Enter');
  // The prompt, if any, may take a moment: poll for it rather than sleep once.
  r.afterEnter = [];
  for (let i = 0; i < 12; i++) {
    await sleep(250);
    const ms = await modals();
    if (ms.length) { r.afterEnter = ms; break; }
  }
  const links = r.afterEnter.find((m) => /Update links/.test(m.title || ''));
  if (links) {
    r.linkPrompt = { content: links.content, buttons: links.buttons };
    r.clicked = await P(`const ms = Array.from(document.querySelectorAll('.modal')).filter((m) => /Update links/.test((m.querySelector('.modal-title') || {}).textContent || '')); const b = ms.length ? Array.from(ms[ms.length - 1].querySelectorAll('button')).find((b) => b.textContent === ${JSON.stringify(answer)}) : null; if (!b) return null; b.click(); return b.textContent;`);
  }
  await sleep(2800);
  r.notices = await P(`return p.takeNotices();`);
  r.where = await P(`return p.where();`);
  r.alwaysUpdateLinksAfter = await P(`return app.vault.getConfig('alwaysUpdateLinks') ?? null;`);
  const t1 = tree();
  r.created = t1.filter((f) => !t0.includes(f));
  r.bytes = {};
  for (const f of [`Src ${x}.md`, `Third ${x}.md`, ...r.created, ...(x === 'E' ? ['Exist E.md'] : [])]) r.bytes[f] = disk(f);
  save();
}
const HEAD = { cursor: { line: 5, ch: 3 } };
await step('s01-A-unset', (r) => extract(r, 'A', { caret: HEAD, before: async () => ({ alwaysUpdateLinks: await P(`return app.vault.getConfig('alwaysUpdateLinks') ?? null;`) }) }));
await step('s01-B-always', (r) => extract(r, 'B', { caret: HEAD, before: async () => ({ alwaysUpdateLinks: await setApp('alwaysUpdateLinks', true) }) }));
await step('s01-C-typed-name', (r) => extract(r, 'C', { caret: HEAD, name: 'Typed C' }));
await step('s01-D-selection', (r) => extract(r, 'D', { cmd: 'note-composer:split-file', caret: { sel: [{ line: 5, ch: 0 }, { line: 11, ch: 0 }] }, name: 'Picked D' }));
await step('s01-E-existing', (r) => extract(r, 'E', { caret: HEAD, name: 'Exist E' }));
await step('s01-F-markdown-links', (r) => extract(r, 'F', { caret: HEAD, before: async () => ({ useMarkdownLinks: await setApp('useMarkdownLinks', true) }) }));
const SEL = (a, b) => ({ cmd: 'note-composer:split-file', caret: { sel: [{ line: a[0], ch: a[1] }, { line: b[0], ch: b[1] }] } });
await step('s05-G-mid-heading-to-mid-block', (r) => extract(r, 'G', { ...SEL([5, 3], [6, 5]), name: 'Picked G', before: async () => ({ alwaysUpdateLinks: await setApp('alwaysUpdateLinks', true) }) }));
await step('s05-H-start-of-block', (r) => extract(r, 'H', { ...SEL([6, 0], [6, 5]), name: 'Picked H' }));
await step('s05-I-mid-block-to-mid-inner', (r) => extract(r, 'I', { ...SEL([6, 2], [9, 3]), name: 'Picked I' }));
await step('s05-J-links-inside', (r) => extract(r, 'J', { caret: HEAD }));
await step('s01-reset', async (r) => { r.useMarkdownLinks = await setApp('useMarkdownLinks', false); r.alwaysUpdateLinks = await setApp('alwaysUpdateLinks', false); });

const today = await P(`return window.moment().format('YYYY.MM.DD');`);
await step('s02-daily-template', async (r) => {
  r.today = today;
  r.options = await P(`const o = {}; for (const id of ['daily-notes', 'templates']) o[id] = JSON.parse(JSON.stringify(app.internalPlugins.plugins[id].instance.options)); return o;`);
  await P(`await p.open('Plain.md'); p.takeNotices(); return true;`);
  r.before = await P(`return p.where();`);
  r.ran = await P(`return app.commands.executeCommandById('daily-notes');`);
  await sleep(2500);
  r.clock = await P(`return window.moment().format('YYYY-MM-DD HH:mm:ss');`);
  r.after = await P(`return p.where();`);
  r.notices = await P(`return p.takeNotices();`);
  r.bytes = disk(`Daily/${today}.md`);
});

await step('s03-prev-next', async (r) => {
  const press = async (id) => {
    await P(`p.takeNotices(); return true;`);
    const ran = await P(`return app.commands.executeCommandById(${JSON.stringify(id)});`);
    await sleep(900);
    return { id, ran, active: (await P(`return p.where();`)).active, notices: await P(`return p.takeNotices();`), modals: (await modals()).map((m) => m.title || m.content) };
  };
  r.listed = await P(`const o = {}; for (const id of ['daily-notes', 'daily-notes:goto-prev', 'daily-notes:goto-next']) { const x = app.commands.commands[id]; o[id] = x ? { name: x.name, check: !!x.checkCallback, callback: !!x.callback } : null; } return o;`);
  await P(`return await p.open(${JSON.stringify(`Daily/${today}.md`)});`);
  r.fromToday = [];
  for (const id of ['daily-notes:goto-prev', 'daily-notes:goto-prev', 'daily-notes:goto-prev', 'daily-notes:goto-prev', 'daily-notes:goto-next', 'daily-notes:goto-next', 'daily-notes:goto-next', 'daily-notes:goto-next', 'daily-notes:goto-next']) { r.fromToday.push(await press(id)); save(); }
  await P(`return await p.open('Plain.md');`);
  r.fromPlainPrev = await press('daily-notes:goto-prev');
  await P(`return await p.open('Plain.md');`);
  r.fromPlainNext = await press('daily-notes:goto-next');
  r.tree = tree().filter((f) => f.startsWith('Daily/'));
});

await step('s04-insert-template', async (r) => {
  await P(`return await p.open('Plain.md');`);
  await P(`const ed = app.workspace.activeLeaf.view.editor; ed.focus(); ed.setCursor({ line: 1, ch: 0 }); return true;`);
  r.ran = await P(`return app.commands.executeCommandById('insert-template');`);
  await sleep(800);
  const rows = async () => { const m = await modals(); return m.length ? { placeholder: (m[0].inputs[0] || {}).placeholder, items: m[0].items, empty: m[0].empty } : null; };
  r.empty = await rows();
  r.queries = {};
  for (const q of ['sub', 'deep t', 'Sub/', 'b', 'Templates', 'T.md', 'zzz']) { await typePrompt(q); r.queries[q] = await rows(); save(); }
  await typePrompt('Sub/Inner');
  await c.pressKey('Enter');
  await sleep(1500);
  r.inserted = await P(`return app.workspace.activeLeaf.view.editor.getValue();`);
});

out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
