// The Outgoing links pane's rows for notes of an existing vault (Parity gate
// day 3: the count of unlinked mentions the hand run read differed from
// Scoria's). Give run-block.sh a COPY of the vault as its vault-dir and name
// the notes in NOTES, comma separated; nothing is written to the vault.
//
//   s01  for each note: the sections with their counts, every file row with
//        its count, and every match row's text with its highlighted words
//
// Phases: fixtures (nothing) | run
import fs from 'node:fs';
import { connect, sleep } from './cdp.mjs';

const phase = process.argv[2];
const RESULTS = process.env.RESULTS;
const NOTES = (process.env.NOTES || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!RESULTS || !NOTES.length) { console.error('RESULTS and NOTES env vars are required'); process.exit(2); }
if (phase === 'fixtures') process.exit(0);

const out = { startedAt: new Date().toISOString(), notes: {} };
const save = () => fs.writeFileSync(RESULTS, JSON.stringify({ [phase]: out }, null, 1));
const c = await connect();
for (const note of NOTES) {
  try {
    out.notes[note] = await c.evaluate(`
      const file = app.metadataCache.getFirstLinkpathDest(${JSON.stringify(note)}, '');
      if (!file) return { error: 'no such note' };
      const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
      await leaf.openFile(file, { state: { mode: 'source', source: true } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await app.commands.executeCommandById('outgoing-links:open');
      await new Promise(r => setTimeout(r, 2500));
      const pane = document.querySelector('.workspace-leaf-content[data-type="outgoing-link"] .outgoing-link-pane');
      if (!pane) return { error: 'no outgoing links pane' };
      // Open every collapsed row, so the matches are in the DOM.
      for (let i = 0; i < 4; i++) {
        const closed = Array.from(pane.querySelectorAll('.tree-item-self.is-collapsed, .tree-item.is-collapsed > .tree-item-self, .is-collapsed > .tree-item-self'));
        if (!closed.length) break;
        closed.forEach(el => el.click());
        await new Promise(r => setTimeout(r, 2500));
      }
      const rows = [];
      const walk = (el, depth) => {
        for (const ch of el.children) {
          if (ch.classList.contains('search-result-file-match')) {
            rows.push({ depth, match: ch.textContent.trim(), marked: Array.from(ch.querySelectorAll('.search-result-file-matched-text')).map(m => m.textContent) });
          } else if (ch.classList.contains('tree-item-self')) {
            const flair = ch.querySelector('.tree-item-flair');
            rows.push({ depth, row: (ch.querySelector('.tree-item-inner') || ch).textContent.trim(), count: flair ? flair.textContent.trim() : null });
            continue;
          } else walk(ch, depth + (ch.classList.contains('tree-item-children') || ch.classList.contains('search-result-container') ? 1 : 0));
        }
      };
      walk(pane, 0);
      // The list is drawn a screen at a time: scroll through it and keep every
      // match row once, by where it sits in the scrolled content.
      const scroller = pane.closest('.view-content') || pane.parentElement;
      const seen = new Map();
      for (let y = 0; y <= scroller.scrollHeight; y += 150) {
        scroller.scrollTop = y;
        await new Promise(r => setTimeout(r, 250));
        const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
        for (const m of pane.querySelectorAll('.search-result-file-match')) {
          const key = Math.round(m.getBoundingClientRect().top - base);
          seen.set(key, { match: m.textContent.trim(), marked: Array.from(m.querySelectorAll('.search-result-file-matched-text')).map(x => x.textContent) });
        }
      }
      const matches = Array.from(seen.entries()).sort((a, b) => a[0] - b[0]).map(e => e[1]);
      return { path: file.path, rows, matches, top: Array.from(pane.children).map(ch => ({ cls: ch.className, kids: Array.from(ch.children).map(k => k.className) })) };`);
  } catch (e) { out.notes[note] = { error: String(e) }; }
  save();
  await sleep(300);
}
out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
