// What the Parity gate's day 5 left to settle on a canvas (D44 to D48):
//
//   s00  context: version, devicePixelRatio, the canvas plugin's options
//   s01  where a paste lands: one card and two, with the pointer at four places
//        over the canvas and once outside it; the background menu's Paste
//   s02  where a new card goes in the `nodes` array and on the canvas, by the
//        way it was made: a double-click, the background menu's Add card and
//        Add note from vault, a paste, a duplicate
//   s03  a press on a connector dot without a drag, a click on a small card at
//        a low zoom, and a connector dragged onto empty background
//   s04  a link in a card: a click, Ctrl+click, and a click while the card is
//        selected; the leaves afterwards
//   s05  Export as image's estimate, with the window's devicePixelRatio
//   s06  the menu a connector dropped on empty background raises: each row from
//        each side of the card, Escape, and a click away
//
// Fixtures: `Board.canvas`, `Note.md`, `Other.md`.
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
const BOARD = {
  nodes: [
    { id: 'a', type: 'text', text: 'Card A', x: 0, y: 0, width: 200, height: 100, color: '1' },
    { id: 'b', type: 'text', text: 'Card B', x: 300, y: 40, width: 200, height: 100 },
    { id: 's', type: 'text', text: 'small', x: 800, y: 0, width: 220, height: 60, color: '5' },
    { id: 'l', type: 'text', text: 'Link: [[Note]] and [[Note#H|alias]].', x: 0, y: 300, width: 400, height: 100 },
  ],
  edges: [{ id: 'e1', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }],
};
if (phase === 'fixtures') {
  fs.writeFileSync(vp('Board.canvas'), JSON.stringify(BOARD, null, '\t'));
  fs.writeFileSync(vp('Note.md'), '# H\nnote body\n');
  fs.writeFileSync(vp('Other.md'), 'other\n');
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase + (ONLY ? ':' + process.env.ONLY : '')] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const c = await connect();
const ev = (body) => c.evaluate(body);
const C = `const v = app.workspace.getLeavesOfType('canvas')[0].view; const c = v.canvas;`;
const KNOWN = ['a', 'b', 's', 'l', 'e1'];
/** Board.canvas back to its fixture bytes, open in the one tab, nothing selected, at zoom 0 around (x, y). */
const reset = async (x = 400, y = 200, zoom = 0) => {
  await c.pressKey('Escape'); await sleep(100);
  await ev(`app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
    const leaves = []; app.workspace.iterateRootLeaves((l) => leaves.push(l)); for (const l of leaves.slice(1)) l.detach();
    await app.vault.adapter.write('Board.canvas', ${JSON.stringify(JSON.stringify(BOARD, null, '\t'))});
    await new Promise((r) => setTimeout(r, 400));
    const leaf = leaves[0] || app.workspace.getLeaf(false);
    await leaf.setViewState({ type: 'empty' });
    await leaf.openFile(app.vault.getAbstractFileByPath('Board.canvas'));
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;`);
  await sleep(900);
  await ev(`${C} c.deselectAll(); c.setViewport(${x}, ${y}, ${zoom}); return true;`);
  await sleep(450);
};
const scr = (x, y) => ev(`${C} const r = c.canvasRect; return { x: r.left + (${x} - c.x) * c.scale + r.width / 2, y: r.top + (${y} - c.y) * c.scale + r.height / 2 };`);
const fresh = () => ev(`${C} return { order: Array.from(c.nodes.keys()), data: v.getViewData ? JSON.parse(v.getViewData()).nodes.map((n) => n.id) : null,
  new: Array.from(c.nodes.values()).filter((n) => !${JSON.stringify(KNOWN)}.includes(n.id)).map((n) => n.getData()),
  newEdges: Array.from(c.edges.values()).filter((e) => !${JSON.stringify(KNOWN)}.includes(e.id)).map((e) => e.getData()),
  sel: Array.from(c.selection).map((n) => n.id), editing: Array.from(c.nodes.values()).filter((n) => n.isEditing).map((n) => n.id) };`);
const select = (ids) => ev(`${C} c.deselectAll(); for (const id of ${JSON.stringify(ids)}) c.select(c.nodes.get(id)); return Array.from(c.selection).map((n) => n.id);`);
const menuTitles = () => ev(`const m = document.querySelector('.menu'); return m ? Array.from(m.querySelectorAll('.menu-item')).map((e) => (e.querySelector('.menu-item-title') || e).textContent.trim()) : null;`);
const clickMenu = (title) => ev(`const m = document.querySelector('.menu'); const it = m && Array.from(m.querySelectorAll('.menu-item')).find((e) => (e.querySelector('.menu-item-title') || e).textContent.trim() === ${JSON.stringify(title)}); if (!it) return false; it.click(); return true;`);
const leaves = () => ev(`const o = []; app.workspace.iterateRootLeaves((l) => o.push({ type: l.view.getViewType(), file: l.view.file ? l.view.file.path : null, active: l === app.workspace.activeLeaf })); return o;`);

async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  const r = {}; out.steps[name] = r;
  try { await fn(r); r.ok = true; } catch (e) { r.ok = false; r.error = String(e && e.stack ? e.stack : e); }
  try { await c.pressKey('Escape'); await sleep(150); await ev(`document.querySelectorAll('.menu').forEach((m) => m.remove()); document.querySelectorAll('.modal-container .modal-close-button').forEach((b) => b.click()); return true;`); } catch { /* ignore */ }
  save();
}

await step('s00', async (r) => {
  r.version = await ev(`return require('electron').ipcRenderer.sendSync('version');`).catch((e) => String(e));
  r.devicePixelRatio = await ev(`return window.devicePixelRatio;`);
  r.options = await ev(`return JSON.parse(JSON.stringify(app.internalPlugins.plugins.canvas.instance.options || {}));`);
  await reset();
  r.rect = await ev(`${C} const q = c.canvasRect; return { left: q.left, top: q.top, w: q.width, h: q.height, x: c.x, y: c.y, scale: c.scale, zoom: c.zoom, keys: Object.keys(c).slice(0, 80) };`);
});

await step('s01-paste', async (r) => {
  r.cases = [];
  // Canvas points the pointer rests on when Ctrl+V is pressed; `null` leaves the canvas (the tab header).
  const POINTS = [[700, 400], [100, 50], [100, 50], [333.3, 277.7], [-200, -150], null];
  for (const [ix, ids] of [[0, ['a']], [1, ['a']], [2, ['a', 'b']], [3, ['a', 'b']], [4, ['s']], [5, ['a']]]) {
    await reset();
    const k = { copied: ids, pointerCanvas: POINTS[ix] };
    k.selected = await select(ids); await sleep(150);
    await c.pressKey('c', { ctrl: true }); await sleep(300);
    k.clipboard = ix === 0 || ix === 2 ? await c.readClipboard() : undefined;
    await ev(`${C} c.deselectAll(); return true;`);
    if (POINTS[ix]) { const p = await scr(POINTS[ix][0], POINTS[ix][1]); k.pointerScreen = p; await c.mouseMove(p.x - 15, p.y - 9); await sleep(80); await c.mouseMove(p.x, p.y); await sleep(150); }
    else { const p = await ev(`const h = document.querySelector('.workspace-tab-header-container'); const q = h.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 };`); k.pointerScreen = p; await c.mouseMove(p.x, p.y); await sleep(150); }
    await c.pressKey('v', { ctrl: true }); await sleep(600);
    k.after = await fresh();
    r.cases.push(k); save();
  }
  // The background menu's Paste, opened at a known point.
  await reset();
  const k = { via: 'menu', at: [650, 350] };
  await select(['a']); await c.pressKey('c', { ctrl: true }); await sleep(300); await ev(`${C} c.deselectAll(); return true;`);
  const p = await scr(650, 350); await c.clickAt(p.x, p.y, { button: 'right' }); await sleep(400);
  k.menu = await menuTitles(); k.clicked = await clickMenu('Paste'); await sleep(600);
  k.after = await fresh(); r.menuPaste = k;
});

await step('s02-order', async (r) => {
  const made = async (name, fn) => {
    await reset();
    const k = {};
    try { await fn(k); await sleep(500); k.after = await fresh(); await c.pressKey('Escape'); await sleep(2600); k.diskOrder = JSON.parse(fs.readFileSync(vp('Board.canvas'), 'utf8')).nodes.map((n) => n.id); k.diskNew = JSON.parse(fs.readFileSync(vp('Board.canvas'), 'utf8')).nodes.filter((n) => !KNOWN.includes(n.id)); }
    catch (e) { k.error = String(e); }
    r[name] = k; save();
  };
  await made('doubleClick', async (k) => { const p = await scr(650, 350); k.at = [650, 350]; await c.clickAt(p.x, p.y, { clickCount: 2 }); await sleep(300); await c.typeText('dbl', 20); });
  await made('menuAddCard', async (k) => { const p = await scr(650, 350); k.at = [650, 350]; await c.clickAt(p.x, p.y, { button: 'right' }); await sleep(400); k.menu = await menuTitles(); k.clicked = await clickMenu('Add card'); await sleep(300); await c.typeText('menu', 20); });
  await made('menuAddNote', async (k) => {
    const p = await scr(650, 350); k.at = [650, 350]; await c.clickAt(p.x, p.y, { button: 'right' }); await sleep(400);
    k.clicked = await clickMenu('Add note from vault'); await sleep(500);
    k.prompt = await ev(`const i = document.querySelector('.prompt-input'); return i ? { placeholder: i.placeholder, items: Array.from(document.querySelectorAll('.suggestion-item')).map((e) => e.textContent.trim()).slice(0, 6) } : null;`);
    await c.typeText('Other', 20); await sleep(400); await c.pressKey('Enter');
  });
  await made('menuAddNoteOverlapping', async (k) => {
    // On top of card A: is it still written first?
    const p = await scr(100, 50); k.at = [100, 50]; await c.clickAt(p.x - 150, p.y - 100, { button: 'right' }); await sleep(400);
    k.menuAt = [100 - 150, 50 - 100]; k.clicked = await clickMenu('Add note from vault'); await sleep(500);
    await c.typeText('Other', 20); await sleep(400); await c.pressKey('Enter');
  });
  await made('paste', async () => { await select(['a']); await c.pressKey('c', { ctrl: true }); await sleep(300); const p = await scr(650, 350); await c.mouseMove(p.x, p.y); await sleep(150); await c.pressKey('v', { ctrl: true }); });
  await made('duplicate', async () => { await select(['a']); await sleep(150); await c.pressKey('d', { ctrl: true }); });
});

await step('s03-connector', async (r) => {
  // A press and release on a connection point of the hovered card.
  await reset();
  const mid = await scr(100, 50); await c.mouseMove(mid.x - 20, mid.y); await sleep(150); await c.mouseMove(mid.x, mid.y); await sleep(500);
  const dots = await ev(`return Array.from(document.querySelectorAll('.canvas-node-connection-point')).map((e) => { const q = e.getBoundingClientRect(); return { cls: e.className, x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width, h: q.height }; });`);
  r.dots = dots;
  if (dots.length) { const d = dots[0]; await c.mouseMove(d.x, d.y); await sleep(200); await c.clickAt(d.x, d.y); await sleep(600); }
  r.dotClick = await fresh(); r.dotClickMenu = await menuTitles();
  // The small card at the zoom a wide canvas opens with: one click on its middle.
  for (const zoom of [-2.1, -1.5, -1]) {
    await reset(400, 200, zoom);
    const p = await scr(910, 30); await c.mouseMove(p.x - 30, p.y - 20); await sleep(150); await c.mouseMove(p.x, p.y); await sleep(450);
    const k = { zoom, scale: await ev(`${C} return c.scale;`), cardPx: await ev(`${C} const q = c.nodes.get('s').nodeEl.getBoundingClientRect(); return [q.width, q.height];`),
      dots: await ev(`return Array.from(document.querySelectorAll('.canvas-node-connection-point')).map((e) => { const q = e.getBoundingClientRect(); return [Math.round(q.x), Math.round(q.y), Math.round(q.width), Math.round(q.height)]; });`),
      under: await ev(`const e = document.elementFromPoint(${p.x}, ${p.y}); return e ? e.className : null;`) };
    await c.clickAt(p.x, p.y); await sleep(500);
    k.after = await fresh(); (r.smallCard = r.smallCard || []).push(k); save();
  }
  // A connector dragged out and dropped on empty background.
  await reset();
  await c.mouseMove(mid.x - 20, mid.y); await sleep(150); await c.mouseMove(mid.x, mid.y); await sleep(500);
  const d2 = await ev(`const e = Array.from(document.querySelectorAll('.canvas-node-connection-point')).find((e) => /bottom/.test(e.className)) || document.querySelector('.canvas-node-connection-point'); const q = e.getBoundingClientRect(); return { cls: e.className, x: q.x + q.width / 2, y: q.y + q.height / 2 };`);
  const drop = await scr(100, 220);
  await c.drag(d2.x, d2.y, drop.x, drop.y, { steps: 10 }); await sleep(600);
  r.dragDrop = { from: d2, dropCanvas: [100, 220], menu: await menuTitles(), after: await fresh() };
});

await step('s06-connector-menu', async (r) => {
  // A connector dragged from each side of card `a` (0, 0, 200 by 100) onto empty background,
  // then one row of the menu it raises, or Escape.
  const dragOut = async (side, to) => {
    const mid = await scr(100, 50); await c.mouseMove(mid.x - 20, mid.y); await sleep(150); await c.mouseMove(mid.x, mid.y); await sleep(500);
    const anchors = { top: [100, 0], right: [200, 50], bottom: [100, 100], left: [0, 50] };
    const want = await scr(anchors[side][0], anchors[side][1]);
    const d = await ev(`const es = Array.from(document.querySelectorAll('.canvas-node-connection-point')).map((e) => { const q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }); es.sort((p, q) => Math.hypot(p.x - ${want.x}, p.y - ${want.y}) - Math.hypot(q.x - ${want.x}, q.y - ${want.y})); return es[0] || null;`);
    if (!d) throw new Error('no connection point');
    const drop = await scr(to[0], to[1]);
    await c.drag(d.x, d.y, drop.x, drop.y, { steps: 10 }); await sleep(600);
    return { dot: d, menu: await menuTitles(), menuAt: await ev(`const m = document.querySelector('.menu'); if (!m) return null; const q = m.getBoundingClientRect(); return { x: q.x, y: q.y };`), dropScreen: drop };
  };
  r.cases = [];
  for (const [side, to, pick] of [['bottom', [120, 520], 'Add card'], ['right', [460, 250], 'Add card'], ['top', [130, -210], 'Add card'], ['left', [-333, 77], 'Add card'], ['bottom', [120, 520], 'Add note from vault'], ['right', [460, 250], 'Add note from vault'], ['bottom', [120, 520], 'Escape'], ['bottom', [120, 520], 'ClickAway']]) {
    await reset();
    const k = { side, drop: to, pick };
    try {
      Object.assign(k, await dragOut(side, to));
      if (pick === 'Escape') { await c.pressKey('Escape'); await sleep(500); }
      else if (pick === 'ClickAway') { const p = await scr(900, 380); await c.clickAt(p.x, p.y); await sleep(500); }
      else {
        k.clicked = await clickMenu(pick); await sleep(600);
        if (pick === 'Add note from vault') { await c.typeText('Other', 20); await sleep(400); await c.pressKey('Enter'); await sleep(700); }
      }
      k.after = await fresh();
      k.focus = await ev(`const a = document.activeElement; return a ? a.tagName + '.' + String(a.className).slice(0, 80) : null;`);
      if (pick === 'Add card') { await c.typeText('typed', 20); await sleep(300); }
      await c.pressKey('Escape'); await sleep(2600);
      const disk = JSON.parse(fs.readFileSync(vp('Board.canvas'), 'utf8'));
      k.diskOrder = disk.nodes.map((n) => n.id); k.diskNew = disk.nodes.filter((n) => !KNOWN.includes(n.id)); k.diskEdges = disk.edges.filter((e) => !KNOWN.includes(e.id));
    } catch (e) { k.error = String(e); }
    r.cases.push(k); save();
  }
});

await step('s04-link', async (r) => {
  const linkAt = () => ev(`${C} const a = c.nodes.get('l').nodeEl.querySelector('a.internal-link'); if (!a) return null; const q = a.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, text: a.textContent, href: a.getAttribute('href') };`);
  for (const [name, opts, pre] of [['click', {}, null], ['ctrlClick', { mods: { ctrl: true } }, null], ['clickWhileSelected', {}, 'select'], ['middleClick', { button: 'middle' }, null]]) {
    await reset(200, 300);
    const k = {};
    if (pre === 'select') { k.selected = await select(['l']); await sleep(200); }
    k.link = await linkAt(); k.before = await leaves();
    if (k.link) { await c.clickAt(k.link.x, k.link.y, opts); await sleep(1200); }
    k.after = await leaves();
    k.canvasSel = await ev(`const l = app.workspace.getLeavesOfType('canvas')[0]; return l ? Array.from(l.view.canvas.selection).map((n) => n.id) : null;`);
    r[name] = k; save();
  }
});

await step('s05-export', async (r) => {
  await reset();
  r.devicePixelRatio = await ev(`return window.devicePixelRatio;`);
  r.bounds = { x: [0, 1020], y: [0, 400], units: [1020, 400] };
  r.ran = await ev(`return app.commands.executeCommandById('canvas:export-as-image');`); await sleep(800);
  r.rows = await ev(`const m = document.querySelector('.modal'); return m ? Array.from(m.querySelectorAll('.setting-item')).map((e) => ({ name: (e.querySelector('.setting-item-name') || {}).textContent, desc: (e.querySelector('.setting-item-description') || {}).textContent })) : null;`);
});

out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
