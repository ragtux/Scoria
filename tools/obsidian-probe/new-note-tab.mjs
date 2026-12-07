// Which tab a new note opens in (Parity gate day 2, D4): the Files header's
// "New note" button, a folder's menu "New note", and the three
// `file-explorer:new-file*` commands, each with a note open in the active tab
// and again with an empty tab active.
//
// Fixtures: `Plan.md`, `Sub/Inner.md`.
//
//   s00  context
//   s01  for each way, from one tab showing Plan: the markdown leaves before
//        and after, the file created, the active file, where the focus is
//   s02  the same from an empty tab beside Plan's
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
const FILES = { 'Plan.md': 'plan\n', 'Sub/Inner.md': 'inner\n' };
if (phase === 'fixtures') {
  for (const [rel, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(vp(rel)), { recursive: true });
    fs.writeFileSync(vp(rel), text);
  }
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const c = await connect();
const EXPLORER = '.workspace-leaf-content[data-type="file-explorer"]';
const tabs = () => c.evaluate(`
  const leaves = []; app.workspace.iterateRootLeaves(l => leaves.push({ type: l.view.getViewType(), file: (l.getViewState().state || {}).file ?? null }));
  const strip = Array.from(document.querySelectorAll('.mod-root .workspace-tab-header')).map(h => ({ title: (h.querySelector('.workspace-tab-header-inner-title') || {}).textContent, active: h.classList.contains('is-active') }));
  const ae = document.activeElement;
  return { leaves, strip, activeFile: app.workspace.getActiveFile() ? app.workspace.getActiveFile().path : null, focus: ae ? (ae.tagName + '.' + ae.className) : null, files: app.vault.getFiles().map(f => f.path).sort() };`);

// One tab showing Plan, or Plan's tab and an empty one that is active.
const reset = async (empty) => {
  await c.pressKey('Escape');
  await c.evaluate(`
    const leaves = []; app.workspace.iterateRootLeaves(l => leaves.push(l));
    for (const l of leaves.slice(1)) l.detach();
    await leaves[0].openFile(app.vault.getAbstractFileByPath('Plan.md'));
    app.workspace.setActiveLeaf(leaves[0], { focus: true });
    if (${empty}) { const l = app.workspace.getLeaf('tab'); app.workspace.setActiveLeaf(l, { focus: true }); }
    return true;`);
  await sleep(500);
};

const WAYS = {
  headerButton: async () => { await c.clickElement(`${EXPLORER} .nav-action-button[aria-label="New note"]`); },
  folderMenu: async () => {
    await c.rightClickElement(`${EXPLORER} .nav-folder-title[data-path="Sub"]`);
    await sleep(500);
    const ix = await c.evaluate(`return Array.from(document.querySelectorAll('.menu .menu-item')).findIndex(i => (i.querySelector('.menu-item-title') || {}).textContent === 'New note');`);
    if (ix < 0) throw new Error('no New note row in the folder menu');
    await c.clickElement('.menu .menu-item', { index: ix });
  },
  'file-explorer:new-file': null,
  'file-explorer:new-file-in-current-tab': null,
  'file-explorer:new-file-in-new-pane': null,
};

out.steps.s00 = await c.evaluate(`return { version: (window.require ? require('electron').ipcRenderer.sendSync('version') : null), newFileLocation: app.vault.getConfig('newFileLocation') ?? null, focusNewTab: app.vault.getConfig('focusNewTab') ?? null };`).catch((e) => ({ error: String(e) }));
save();

for (const [step, empty] of [['s01', false], ['s02', true]]) {
  const runs = {};
  for (const [name, fn] of Object.entries(WAYS)) {
    const r = {};
    try {
      await reset(empty);
      r.before = await tabs();
      if (fn) await fn();
      else await c.evaluate(`app.commands.executeCommandById(${JSON.stringify(name)}); return true;`);
      await sleep(1200);
      r.after = await tabs();
      r.created = r.after.files.filter((f) => !r.before.files.includes(f));
    } catch (e) { r.error = String(e); }
    runs[name] = r;
    out.steps[step] = runs;
    save();
  }
}
out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
