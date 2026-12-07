// The Outline's heading drag (Parity gate day 2, D17): what a heading row
// dragged onto another row writes to the note, for each pair of rows and for
// a drop on the top, the middle and the bottom of the target row; what is
// drawn while the drag is held; and what a note with no final newline gets.
//
// Fixture: `Doc.md`, rewritten before every case.
//
//   s00  context: the rows of the Outline and their markup
//   s01  held: the classes and extra elements while a row is held over
//        another at each of the three heights
//   s02  the matrix: source row, target row, height -> the note's text
//   s03  the same for a few pairs on a note with no final newline
//
// Phases: fixtures | run
import fs from 'node:fs';
import path from 'node:path';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const VAULT = process.env.VAULT;
const RESULTS = process.env.RESULTS;
if (!VAULT || !RESULTS) { console.error('VAULT and RESULTS env vars are required'); process.exit(2); }
const DOC = 'intro\n\n# A\na text\n\n## B\nb text\n\n### B1\nb1 text\n\n## C\nc text\n\n# D\nd text\n';
if (phase === 'fixtures') {
  fs.writeFileSync(path.join(VAULT, 'Doc.md'), DOC);
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), doc: DOC, steps: {} };
all[phase] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const c = await connect();
const PANE = '.workspace-leaf-content[data-type="outline"]';
const rows = () => c.evaluate(`
  return Array.from(document.querySelectorAll(${JSON.stringify(PANE)} + ' .tree-item-self')).map(s => {
    const r = s.getBoundingClientRect();
    return { text: s.textContent.trim(), cls: s.className, draggable: s.getAttribute('draggable'), x: r.x, y: r.y, w: r.width, h: r.height };
  });`);
const row = async (name) => {
  const r = (await rows()).find((x) => x.text === name && x.w > 0);
  if (!r) throw new Error('no row ' + name);
  return r;
};
const HEIGHTS = { top: 0.15, middle: 0.5, bottom: 0.85 };
const setDoc = async (text) => {
  await c.evaluate(`
    const f = app.vault.getAbstractFileByPath('Doc.md');
    await app.vault.modify(f, ${JSON.stringify(text)});
    return true;`);
  await sleep(900);
};
const readDoc = () => c.evaluate(`return await app.vault.adapter.read('Doc.md');`);

await c.evaluate(`
  await app.workspace.openLinkText('Doc', '', false);
  app.commands.executeCommandById('outline:open');
  return true;`);
await sleep(1200);
out.steps.s00 = { version: await c.evaluate(`return (document.title || '');`), rows: await rows(), html: await c.evaluate(`const p = document.querySelector(${JSON.stringify(PANE)}); return p ? p.innerHTML.slice(0, 4000) : null;`) };
save();

// s01: what is drawn while the drag is held.
out.steps.s01 = {};
for (const [h, f] of Object.entries(HEIGHTS)) {
  const r = {};
  try {
    await setDoc(DOC);
    const src = await row('C'); const dst = await row('B');
    const held = await c.dragOverOnly(src.x + 30, src.y + src.h / 2, dst.x + 30, dst.y + dst.h * f);
    r.started = held.started; r.data = held.data || null; r.error = held.error || null;
    await sleep(400);
    r.rows = await rows();
    r.extra = await c.evaluate(`
      const p = document.querySelector(${JSON.stringify(PANE)});
      const marked = Array.from(p.querySelectorAll('[class*="drag"], [class*="drop"]')).map(e => ({ tag: e.tagName, cls: e.className, text: e.textContent.trim().slice(0, 40), rect: (() => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })() }));
      const body = Array.from(document.body.children).filter(e => /drag|drop|ghost/.test(e.className)).map(e => ({ cls: e.className, text: e.textContent.trim().slice(0, 60) }));
      return { marked, body };`);
    if (held.finish) await held.finish();
    await sleep(300);
    r.afterCancel = await readDoc() === DOC ? 'unchanged' : await readDoc();
  } catch (e) { r.error = String(e); }
  out.steps.s01[h] = r;
  save();
}

const PAIRS = [
  ['D', 'A'], ['C', 'B'], ['B', 'C'], ['B1', 'C'], ['B1', 'A'], ['C', 'D'], ['A', 'D'],
  ['C', 'B1'], ['B', 'B1'], ['D', 'B'], ['D', 'B1'], ['B', 'D'], ['C', 'A'], ['B1', 'B'],
];
const matrix = async (doc, pairs) => {
  const runs = [];
  for (const [from, to] of pairs) {
    for (const [h, f] of Object.entries(HEIGHTS)) {
      const r = { from, to, at: h };
      try {
        await setDoc(doc);
        const src = await row(from); const dst = await row(to);
        const drop = await c.dragAndDrop(src.x + 30, src.y + src.h / 2, dst.x + 30, dst.y + dst.h * f);
        r.started = drop.started;
        await sleep(900);
        const text = await readDoc();
        r.text = text === doc ? 'unchanged' : text;
        r.outline = (await rows()).map((x) => x.text);
      } catch (e) { r.error = String(e); }
      runs.push(r);
    }
  }
  return runs;
};
out.steps.s02 = await matrix(DOC, PAIRS);
save();
const BARE = DOC.replace(/\n$/, '');
out.steps.s03 = { doc: BARE, runs: await matrix(BARE, [['D', 'A'], ['C', 'D'], ['A', 'D'], ['B', 'C']]) };
out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
