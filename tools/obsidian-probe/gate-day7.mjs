// What the Parity gate's day 7 left to settle in Settings, on Obsidian 1.15.1.
// Run on a copy of the gate vault as the day's two halves left it (never the vault):
//
//   s00  context: version, the Settings sidebar's groups and tabs in order
//   s10  Quick switcher: the rows as `switcher.json` holds one key, the plugin's
//        options, Show attachments clicked on and off with the rows and the file
//        after each, and the options a plugin loaded from no file starts with
//   s20  Daily notes: the rows and which are shown, for each Date format option
//   s30  Canvas: the Zoom threshold row's markup, its slider and what it prints
//   s40  backlinks of Infrastructure.md: who links to it, and the status bar
//   s50  Hotkeys: the filter chips in order; Page preview: the rows and the filter
//
// Phases: fixtures | run
import fs from 'node:fs';
import path from 'node:path';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
if (phase === 'fixtures') process.exit(0);
const vp = (rel) => path.join(VAULT, rel);
const file = (rel) => { try { return fs.readFileSync(vp(rel), 'utf8'); } catch { return null; } };

const out = { startedAt: new Date().toISOString(), steps: {} };
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(out, null, 1));
const c = await connect();
const ev = (body) => c.evaluate(body);
const step = async (name, fn) => { const k = {}; out.steps[name] = k; try { await fn(k); } catch (e) { k.error = String(e && e.stack || e); } save(); console.error('[day7] ' + name + (k.error ? ' FAILED' : ' ok')); };

const LIB = `const strip = (h) => h.replace(/<svg[\\s\\S]*?<\\/svg>/g, (m) => '<svg class="' + ((m.match(/class="([^"]*)"/) || [])[1] || '') + '"/>');
  const shown = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) if (n.ownerDocument.defaultView.getComputedStyle(n).display === 'none') return false; return true; };
  const rows = (root) => Array.from(root.querySelectorAll('.setting-item')).map((r) => { const sel = r.querySelector('select'); const inp = r.querySelector('input[type=text], input[type=number], input:not([type])'); const sl = r.querySelector('input[type=range]'); const tg = r.querySelector('.checkbox-container');
    return { cls: r.className, name: (r.querySelector('.setting-item-name') || {}).textContent, desc: (r.querySelector('.setting-item-description') || {}).textContent, shown: shown(r),
      toggle: tg ? tg.classList.contains('is-enabled') : undefined, select: sel ? { value: sel.value, options: Array.from(sel.options).map((o) => [o.value, o.textContent]) } : undefined,
      input: inp ? { type: inp.type, value: inp.value, placeholder: inp.placeholder } : undefined, slider: sl ? { value: sl.value, min: sl.min, max: sl.max, step: sl.step } : undefined,
      buttons: Array.from(r.querySelectorAll('button')).map((b) => b.textContent || b.getAttribute('aria-label')), control: (r.querySelector('.setting-item-control') || {}).textContent }; });
  const tabEl = () => app.setting.activeTab.containerEl;`;
const openTab = async (id) => { await ev(`app.setting.open(); app.setting.openTabById(${JSON.stringify(id)}); return true;`); await sleep(700); };
const tabRows = () => ev(`${LIB} return rows(tabEl());`);

await step('s00 context', async (k) => {
  await ev(`app.setting.open(); return true;`); await sleep(800);
  Object.assign(k, await ev(`const root = app.setting.containerEl || app.setting.modalEl; const nav = [];
    root.querySelectorAll('.vertical-tab-header-group').forEach((g) => nav.push({ group: (g.querySelector('.vertical-tab-header-group-title') || {}).textContent, tabs: Array.from(g.querySelectorAll('.vertical-tab-nav-item')).map((t) => t.textContent) }));
    return { title: document.title, settingsTitle: root.ownerDocument.title, popout: root.ownerDocument !== document, search: (root.querySelector('.vertical-tab-header input, input[type=search]') || {}).placeholder, nav,
      settingTabs: app.setting.settingTabs.map((t) => t.id), pluginTabs: app.setting.pluginTabs.map((t) => t.id) };`));
});

await step('s10 quick switcher', async (k) => {
  const opts = () => ev(`return JSON.parse(JSON.stringify(app.internalPlugins.plugins.switcher.instance.options));`);
  const click = async (name) => { await ev(`${LIB} const r = Array.from(tabEl().querySelectorAll('.setting-item')).find((r) => r.querySelector('.setting-item-name').textContent === ${JSON.stringify(name)}); r.querySelector('.checkbox-container').click(); return true;`); await sleep(2500); };
  await openTab('switcher');
  k.asLeft = { file: file('.obsidian/switcher.json'), options: await opts(), rows: await tabRows() };
  await click('Show attachments'); k.attachmentsOn = { file: file('.obsidian/switcher.json'), options: await opts(), rows: await tabRows() };
  await click('Show attachments'); k.attachmentsOff = { file: file('.obsidian/switcher.json'), options: await opts(), rows: await tabRows() };
  // A plugin that loads from no file: its own defaults.
  k.noFile = await ev(`const p = app.internalPlugins.plugins.switcher; await p.disable(); try { await app.vault.adapter.remove(app.vault.configDir + '/switcher.json'); } catch (e) {} await p.enable(); await new Promise((r) => setTimeout(r, 500)); return JSON.parse(JSON.stringify(p.instance.options));`);
  await openTab('general'); await openTab('switcher');
  k.noFileRows = await tabRows(); k.noFileFile = file('.obsidian/switcher.json');
  await click('Show existing only'); k.noFileFirstClick = { file: file('.obsidian/switcher.json'), options: await opts() };
});

await step('s20 daily notes', async (k) => {
  await openTab('daily-notes');
  k.asLeft = { file: file('.obsidian/daily-notes.json'), rows: await tabRows() };
  const values = k.asLeft.rows[0].select.options.map((o) => o[0]);
  k.each = {};
  for (const v of [...values, k.asLeft.rows[0].select.value]) {
    await ev(`${LIB} const s = tabEl().querySelector('select'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change')); return true;`); await sleep(2500);
    k.each[v + (k.each[v] ? ' (again)' : '')] = { file: file('.obsidian/daily-notes.json'), rows: (await tabRows()).map((r) => ({ name: r.name, shown: r.shown, select: r.select && r.select.value, input: r.input && r.input.value })) };
  }
});

await step('s30 canvas', async (k) => {
  await openTab('canvas');
  k.rows = await tabRows();
  k.threshold = await ev(`${LIB} const r = Array.from(tabEl().querySelectorAll('.setting-item')).find((r) => /Zoom threshold/.test(r.textContent)); return { html: strip(r.outerHTML), aria: Array.from(r.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label')) };`);
  k.file = file('.obsidian/canvas.json');
});

await step('s40 backlinks of Infrastructure', async (k) => {
  await ev(`app.setting.close(); return true;`); await sleep(300);
  Object.assign(k, await ev(`const f = app.vault.getAbstractFileByPath('Infrastructure.md'); await app.workspace.getLeaf(false).openFile(f); await new Promise((r) => setTimeout(r, 1500));
    const resolved = Object.entries(app.metadataCache.resolvedLinks).filter(([, t]) => t['Infrastructure.md']).map(([s, t]) => [s, t['Infrastructure.md']]);
    let back = null; try { const b = app.metadataCache.getBacklinksForFile(f); back = Array.from(b.keys ? b.keys() : Object.keys(b.data)).map((p) => [p, (b.get ? b.get(p) : b.data[p]).length]); } catch (e) { back = String(e); }
    return { resolved, back, statusBar: Array.from(document.querySelectorAll('.status-bar-item')).map((e) => [e.className, e.textContent]) };`));
});

await step('s50 hotkeys and page preview', async (k) => {
  await openTab('hotkeys');
  k.hotkeys = await ev(`${LIB} const el = tabEl(); return { search: (el.querySelector('input') || {}).placeholder, chips: Array.from(el.querySelectorAll('.hotkey-filter-container *, .setting-filter-container *, .hotkey-search-container ~ * button, .chip, [class*=filter] [class*=item], [class*=filter] button')).map((e) => [e.className, e.textContent]).slice(0, 20), head: strip(el.innerHTML).slice(0, 2500) };`);
  await openTab('page-preview');
  k.pagePreview = { rows: await tabRows(), filter: await ev(`${LIB} return (tabEl().querySelector('input[type=search], input[type=text]') || {}).placeholder;`), head: await ev(`${LIB} return strip(tabEl().innerHTML).slice(0, 1500);`) };
  await openTab('command-palette');
  k.commandPalette = await ev(`${LIB} return strip(tabEl().innerHTML).slice(0, 2500);`);
  await ev(`app.setting.close(); return true;`);
});

await step('s11 quick switcher: when Show all file types is listed', async (k) => {
  const brief = async () => (await tabRows()).map((r) => [r.name, r.shown, r.toggle]);
  for (const on of [true, false]) {
    await ev(`app.vault.setConfig('showUnsupportedFiles', ${on}); return true;`); await sleep(400);
    await openTab('general'); await openTab('switcher');
    k['showUnsupportedFiles ' + on] = await brief();
  }
});

await step('s21 daily notes: Custom format on opening the tab', async (k) => {
  const brief = async () => (await tabRows()).map((r) => [r.name, r.shown, r.select ? r.select.value : r.input && r.input.value]);
  const p = '.obsidian/daily-notes.json';
  const keep = file(p);
  for (const [label, text] of [['preset YYYY-MM-DD', '{"format":"YYYY-MM-DD"}'], ['preset YYYY/MM/DD', '{"format":"YYYY/MM/DD"}'], ['no format key', '{"folder":"Daily"}'], ['a custom format', '{"format":"YYYY-MM-DD dddd"}'], ['empty format', '{"format":""}']]) {
    await ev(`app.setting.close(); const pl = app.internalPlugins.plugins['daily-notes']; await pl.disable(); await app.vault.adapter.write(${JSON.stringify(p)}, ${JSON.stringify(text)}); await pl.enable(); await new Promise((r) => setTimeout(r, 400)); return true;`);
    await openTab('daily-notes'); k[label] = { options: await ev(`return JSON.parse(JSON.stringify(app.internalPlugins.plugins['daily-notes'].instance.options));`), rows: await brief() };
    await openTab('general'); await openTab('daily-notes'); k[label].reopened = await brief();
  }
  await ev(`app.setting.close(); const pl = app.internalPlugins.plugins['daily-notes']; await pl.disable(); await app.vault.adapter.write(${JSON.stringify(p)}, ${JSON.stringify(keep)}); await pl.enable(); return true;`);
});

await step('s41 a canvas in the Backlinks pane and Outgoing links', async (k) => {
  await ev(`app.setting.close(); const f = app.vault.getAbstractFileByPath('Infrastructure.md'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); app.workspace.rightSplit.expand(); app.commands.executeCommandById('backlink:open'); return true;`); await sleep(2000);
  k.pane = await ev(`${LIB} const el = document.querySelector('.workspace-leaf-content[data-type=backlink]'); if (!el) return null;
    return { counts: Array.from(el.querySelectorAll('.tree-item-self.is-clickable .tree-item-flair, .tree-item-flair')).map((e) => e.textContent).slice(0, 12),
      files: Array.from(el.querySelectorAll('.search-result')).map((r) => ({ title: (r.querySelector('.tree-item-inner') || {}).textContent, flair: (r.querySelector('.tree-item-flair') || {}).textContent, matches: Array.from(r.querySelectorAll('.search-result-file-match')).map((m) => m.textContent), html: /canvas/i.test(r.textContent) ? strip(r.outerHTML).slice(0, 2500) : undefined })) };`);
  k.canvasLinks = await ev(`const out = {}; for (const [s, t] of Object.entries(app.metadataCache.resolvedLinks)) if (/\.canvas$/.test(s)) out[s] = t; const un = {}; for (const [s, t] of Object.entries(app.metadataCache.unresolvedLinks)) if (/\.canvas$/.test(s)) un[s] = t; return { resolved: out, unresolved: un, cache: Object.fromEntries(Object.keys(out).map((s) => [s, app.metadataCache.getCache(s)])) };`);
  k.canvasFiles = Object.fromEntries(['Data Pipeline Mindmap.canvas', 'PLMCRZY Mindmap.canvas'].map((n) => [n, file(n)]));
  // The canvas itself: what Outgoing links and the status bar say with it active.
  k.onCanvas = await ev(`const f = app.vault.getAbstractFileByPath('Data Pipeline Mindmap.canvas'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); app.commands.executeCommandById('outgoing-links:open'); await new Promise((r) => setTimeout(r, 2000));
    const el = document.querySelector('.workspace-leaf-content[data-type=outgoing-link]');
    return { statusBar: Array.from(document.querySelectorAll('.status-bar-item')).map((e) => [e.className, e.textContent, getComputedStyle(e).display]), outgoing: el ? el.innerText.slice(0, 800) : null };`);
});

await step('s42 a canvas that links to a note five times, and an unresolved link in a card', async (k) => {
  // A card with a link nothing stands behind, and an embed: what the canvas's own record holds.
  const p = 'D7 probe.canvas';
  await ev(`await app.vault.adapter.write(${JSON.stringify(p)}, ${JSON.stringify(JSON.stringify({ nodes: [
    { id: 'a1', type: 'text', text: '[[No Such Note D7]] and ![[Tech Stack]] and [md](Infrastructure.md) and #d7tag', x: 0, y: 0, width: 250, height: 60 },
    { id: 'a2', type: 'file', file: 'Tech Stack.md', subpath: '#Databases', x: 0, y: 100, width: 400, height: 400 },
    { id: 'a3', type: 'file', file: 'Gone D7.md', x: 0, y: 600, width: 400, height: 400 },
    { id: 'a4', type: 'group', label: '[[Infrastructure]]', x: -20, y: -20, width: 500, height: 100 },
    { id: 'a5', type: 'link', url: 'https://example.com', x: 500, y: 0, width: 400, height: 400 }], edges: [{ id: 'e1', fromNode: 'a1', fromSide: 'bottom', toNode: 'a2', toSide: 'top', label: '[[Infrastructure]]' }] }))}); return true;`);
  await sleep(2500);
  k.probeCanvas = await ev(`return { resolved: app.metadataCache.resolvedLinks[${JSON.stringify(p)}], unresolved: app.metadataCache.unresolvedLinks[${JSON.stringify(p)}], tags: Object.keys(app.metadataCache.getTags()).filter((t) => /d7/.test(t)) };`);
  for (const note of ['Tech Stack.md', 'Infrastructure.md']) {
    k[note] = await ev(`${LIB} const f = app.vault.getAbstractFileByPath(${JSON.stringify(note)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); app.commands.executeCommandById('backlink:open'); await new Promise((r) => setTimeout(r, 2500));
      const b = app.metadataCache.getBacklinksForFile(f); const back = Array.from(b.keys ? b.keys() : Object.keys(b.data)).map((p) => [p, (b.get ? b.get(p) : b.data[p]).length, /\.canvas$/.test(p) ? JSON.parse(JSON.stringify(b.get ? b.get(p) : b.data[p])) : undefined]);
      const el = document.querySelector('.workspace-leaf-content[data-type=backlink]');
      const sections = Array.from(el.querySelectorAll('.backlink-pane > .tree-item-self')).map((h) => h.textContent);
      const list = Array.from(el.querySelectorAll('.search-result')).map((r) => ({ title: (r.querySelector('.tree-item-inner') || {}).textContent, flair: (r.querySelector('.tree-item-flair') || {}).textContent, matches: r.querySelectorAll('.search-result-file-match').length, collapsible: !!r.querySelector('.collapse-icon'), html: /canvas/i.test(r.textContent) ? strip(r.outerHTML).slice(0, 1500) : undefined }));
      return { back, sections, rows: list, statusBar: (document.querySelector('.status-bar-item.plugin-backlink') || {}).textContent };`);
  }
  await ev(`await app.vault.adapter.remove(${JSON.stringify(p)}); return true;`);
});

out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
