// The status bar's counts (Parity gate day 3, D26): which items the bar holds
// for a note, and what "N words" and "N characters" count. One fixture note a
// case, each opened in Source mode, Live Preview and reading view, and the
// bar read back; then selections.
//
//   s00  context: version, the core plugins on, the bar on an empty tab
//   s01  every case in Source mode: the bar's items (class, text)
//   s02  a few cases in Live Preview and in reading view
//   s03  selections in Source mode: a word, two words, a line and a half,
//        two ranges, and the bar after the selection is collapsed
//   s04  typing: the bar 100, 400 and 1500 ms after a word is typed
//   s05  the word class, a character at a time: `a<ch>b` reads 1 word where
//        the character joins, 2 where it splits and 3 where it is a word of
//        its own; then the joiners (`v1.2`, `a.5`, a lone apostrophe)
//   s06  (only with ONLY=s06, it is long) the whole Basic Multilingual Plane
//        against a model of the rule: for each block of 256 characters, the
//        words of "c c c ..." and of "cc cc cc ...", which give how many
//        characters are in a word and how many are words of their own; a
//        block that disagrees with the model is read again by sixteens and
//        then a character at a time, and the characters that differ are listed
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

// name -> the whole file. Names sort in the order they are read.
const CASES = {
  // --- characters
  'c01 two letters': 'ab',
  'c02 a space': 'a b',
  'c03 two spaces': 'a  b',
  'c04 a tab': 'a\tb',
  'c05 a newline': 'a\nb',
  'c06 a blank line': 'a\n\nb',
  'c07 final newline': 'ab\n',
  'c08 two final newlines': 'ab\n\n',
  'c09 leading and trailing space': ' ab ',
  'c10 crlf': 'a\r\nb\r\n',
  'c11 an astral emoji': '😀',
  'c12 a skin tone emoji': '👍🏽',
  'c13 e acute composed': 'é',
  'c14 e acute decomposed': 'é',
  'c15 a nbsp': 'a b',
  'c16 empty': '',
  'c17 only a newline': '\n',
  // --- words: Latin
  'w01 three words': 'one two three',
  'w02 punctuation': 'one, two. three! (four) "five" [six]',
  'w03 hyphen': 'well-known up-to-date - -- --- -a a-',
  'w04 apostrophes': "don't it's 'quoted' rock 'n' roll",
  'w05 curly apostrophe': 'don’t it’s ‘quoted’',
  'w06 underscore': 'snake_case _lead trail_ a_b_c __',
  'w07 digits': '1 22 333 007',
  'w08 decimals': '3.5 1,000 1.000,5 1,2,3 1. .5 5. 1..2 1,,2',
  'w09 digits and letters': '3rd v2 foo123bar 12abc a1b2 1a 2026-12-07 15:30',
  'w10 signs and units': '-5 +5 $5.00 50% 5kg 5km/h #5 5x5 1e10 0x1F',
  'w11 symbols alone': '| = ~ * # $ % & + / \\ < > ^ @ ! ?',
  'w12 a path': '/home/user/big_data/file.txt',
  'w13 a url': 'https://example.com/a-b?x=1&y=two#frag',
  'w14 an email': 'someone@example.com',
  'w15 dots and slashes': 'e.g. i.e. a.b a/b and/or C++ C# .NET node.js',
  'w16 dashes': 'a—b a–b a — b wait… what',
  'w17 accents': 'café naïve Ünïcödé å ñ ß æ œ ø',
  'w18 decomposed accent': 'café naïve',
  'w19 caps and case': 'ONE Two tHREE',
  'w20 single letters': 'a b c I',
  // --- words: other scripts
  'x01 japanese': '日本語のテキスト',
  'x02 chinese': '中文字符',
  'x03 cjk with a space': '日本語のテキスト 中文字符',
  'x04 korean': '한국어 텍스트',
  'x05 latin in cjk': 'abc日本def 日本abc',
  'x06 cyrillic': 'привет мир',
  'x07 greek': 'γεια σου',
  'x08 arabic': 'مرحبا بك',
  'x09 hebrew': 'שלום עולם',
  'x10 thai': 'สวัสดี ครับ',
  'x11 devanagari': 'नमस्ते दुनिया',
  'x12 emoji among words': '😀 hello 👍 world😀',
  'x13 cjk punctuation': '日本、語。「引用」',
  'x14 fullwidth': 'ＡＢＣ １２３',
  'x15 katakana halfwidth': 'ﾃｷｽﾄ テキスト ー',
  'x16 vietnamese': 'Tiếng Việt',
  // --- Markdown
  'm01 heading': '# Heading one\n\n## Second heading\n',
  'm02 emphasis': '*one* **two** ~~three~~ ==four== _five_',
  'm03 a wikilink': 'A [[Target Note|shown text]] here',
  'm04 a bare wikilink': '[[Target Note]] and [[Target Note#Heading one]]',
  'm05 a markdown link': 'a [web link](https://example.com/a-b) here',
  'm06 an embed': '![[image.png]] ![alt text](pic.png)',
  'm07 inline code': 'with `inline code` here',
  'm08 a code block': '```rust\nfn main() { println!("hi"); }\n```\n',
  'm09 a table': '| Col A | Col B |\n| --- | --- |\n| one two | three |\n',
  'm10 a list': '- one\n- [ ] two\n- [x] three\n1. four\n',
  'm11 a quote and callout': '> quoted words\n\n> [!note] Title here\n> body text\n',
  'm12 a comment': 'seen %%hidden words%% seen\n\n%%\nblock hidden\n%%\n',
  'm13 html': '<b>bold</b> <!-- gone away --> <span class="x">in span</span>',
  'm14 a tag': 'text #tag/nested more',
  'm15 math': 'inline $x + y$ and\n\n$$\na = b\n$$\n',
  'm16 a footnote': 'text[^1] more\n\n[^1]: the note\n',
  'm17 a rule': 'above\n\n---\n\nbelow\n',
  'm18 a block id': 'a paragraph ^block-id\n',
  // --- front matter
  'p01 front matter and body': '---\ntitle: Some title here\ntags:\n  - one\n  - two\n---\nbody words here\n',
  'p02 front matter only': '---\ntitle: Some title here\n---\n',
  'p03 front matter no final newline': '---\ntitle: Some title here\n---',
  'p04 one property': '---\ntitle: T\n---\nbody\n',
  'p05 empty front matter': '---\n---\nbody\n',
  'p06 blank line after': '---\na: 1\nb: 2\nc: 3\n---\n\nbody\n',
  'p07 not front matter': 'text\n---\ntitle: x\n---\n',
  'p08 unclosed front matter': '---\ntitle: x\nbody words\n',
  'p09 a nested property': '---\na:\n  b: 1\n  c: 2\nd: [1, 2]\n---\nbody\n',
};
// A longer note for the selections of s03.
const SELECT = 'First line has five words.\nSecond line, with [[a link|shown]] and `code`.\n\n| a | b |\n| --- | --- |\n| c d | e |\n\n日本語 three more words\n';

// s05: a<ch>b for each of these.
const CLASS = ["'", '\u2019', '\u02bc', '`', '_', '-', '\u2010', '\u2011', '\u2013', '.', ',', ':', '5', '\u0663', '\u2163', '\u00b2',
  '\u00bd', '\u00aa', '\u00b5', '\u00ba', '\u02b0', '\u02c8', '\u0301', '\u3400', '\u4dbf', '\u4e00', '\u9fa5', '\u9fa6', '\u9fff', '\uf900',
  '\u{20000}', '\u3105', '\u1100', '\u3131', '\ud55c', '\u3005', '\u3006', '\u3007', '\u309d', '\u30fb', '\u309b', '\u30fc', '\u30fd', '\u3040',
  '\u3041', '\u3097', '\u309f', '\u30a0', '\u30ff', '\u31f0', '\u32d0', '\uff71', '\uff9f', '\uff70', '\uff11', '\uff21', '\u{1d400}', '\u01c5',
  '\u00ad', '\u200b', '\u200d', '\ufb01', '\u2116', '\u00a9', '\u20ac', '\u00b0', '\u0e31', '\u093e', '\u0640', '\u05f3', '\u05b4', '\u00df', '\u0131',
  '\u00d7', '\u00f7', '\u3000', '\u2028', '\u0085', '\ufeff', '\u1e9e', '\u0e01', '\u0915', '\u10d0', '\u0561', '\u1780', '\u1000', '\u0f40', '\u12a0'];
const hex = (ch) => Array.from(ch).map((x) => 'U+' + x.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');
const JOIN = ['v1.2', 'a.5', 'a,5', '1.a', '1,a', '1.2.3', '1.2,3', '-.5', 'a-.5', '1.5-2.5', "'", '\u2019', "''", "'a'", "a''b", "5'", "'5", "a'5", "5'a",
  '\u0663.\u0663', '1.\u0663', 'a.b.5', '1.5a', '1.5.a', 'a-', '-', '--a--', "'-'", '1,', ',1', '1,000,000.50', '1.2.', 'x\u00b2', 'a\u0301b c\u0301',
  '\u65e5.5', '5.\u65e5', "\u65e5'\u672c", '\u65e5-\u672c', '-\u65e5-', '\ud55c\u65e5\ud55c'];
const fileOf = (name) => `cases/${name}.md`;
if (phase === 'fixtures') {
  fs.mkdirSync(vp('cases'), { recursive: true });
  for (const [name, text] of Object.entries(CASES)) fs.writeFileSync(vp(fileOf(name)), text);
  fs.mkdirSync(vp('class'), { recursive: true });
  CLASS.forEach((ch, i) => fs.writeFileSync(vp(`class/k${String(i).padStart(3, '0')}.md`), `a${ch}b`));
  JOIN.forEach((t, i) => fs.writeFileSync(vp(`class/j${String(i).padStart(3, '0')}.md`), t));
  fs.writeFileSync(vp('Select.md'), SELECT);
  fs.writeFileSync(vp('Target Note.md'), '# Heading one\n\ntarget\n');
  fs.writeFileSync(vp('Linker.md'), 'links to [[w01 three words]] and [[w01 three words]] twice\n');
  process.exit(0);
}

const all = (() => { try { return JSON.parse(fs.readFileSync(RESULTS, 'utf8')); } catch { return {}; } })();
const out = { startedAt: new Date().toISOString(), steps: {} };
all[phase] = out;
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(all, null, 1));

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const want = (step) => !ONLY || ONLY.test(step);
const c = await connect();
const bar = () => c.evaluate(`return Array.from(document.querySelectorAll('.status-bar .status-bar-item')).map((e) => ({ cls: e.className.replace('status-bar-item', '').trim(), text: e.textContent.trim(), shown: getComputedStyle(e).display !== 'none', aria: e.getAttribute('aria-label') }));`);
// The items that are drawn, as one line: "plugin-word-count: 3 words | 13 characters".
const line = (items) => items.filter((i) => i.shown && i.text).map((i) => `${i.cls.replace('plugin-', '')}: ${i.text}`).join(' | ');
const open = async (rel, mode, source) => {
  await c.evaluate(`
    const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit) || app.workspace.getLeaf(false);
    await leaf.openFile(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), { state: { mode: ${JSON.stringify(mode)}, source: ${source} } });
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;`);
  await sleep(900);
};

try {
  await c.pressKey('Escape');
  out.steps.s00 = await c.evaluate(`
    const leaves = []; app.workspace.iterateRootLeaves(l => leaves.push(l));
    for (const l of leaves.slice(1)) l.detach();
    await leaves[0].setViewState({ type: 'empty' });
    await new Promise(r => setTimeout(r, 600));
    return {
      version: (window.require ? require('electron').ipcRenderer.sendSync('version') : null),
      plugins: Object.keys(app.internalPlugins.plugins).filter(k => app.internalPlugins.plugins[k].enabled).sort(),
      emptyTab: Array.from(document.querySelectorAll('.status-bar .status-bar-item')).map((e) => ({ cls: e.className, text: e.textContent.trim(), shown: getComputedStyle(e).display !== 'none' })),
    };`).catch((e) => ({ error: String(e) }));
  save();

  const s01 = {};
  for (const name of want('s01') ? Object.keys(CASES) : []) {
    try { await open(fileOf(name), 'source', true); const items = await bar(); s01[name] = { text: CASES[name], line: line(items), items }; }
    catch (e) { s01[name] = { error: String(e) }; }
    out.steps.s01 = s01; save();
  }

  if (want('s02')) {
  const s02 = {};
  for (const name of ['w01 three words', 'm03 a wikilink', 'm05 a markdown link', 'm08 a code block', 'm09 a table', 'm12 a comment', 'm13 html', 'p01 front matter and body', 'p02 front matter only', 'x03 cjk with a space']) {
    const r = {};
    try {
      await open(fileOf(name), 'source', false); r.live = line(await bar());
      await open(fileOf(name), 'preview', false); r.reading = line(await bar());
    } catch (e) { r.error = String(e); }
    s02[name] = r; out.steps.s02 = s02; save();
  }
  await open('Linker.md', 'source', true);
  s02['Linker (links twice to w01)'] = line(await bar());
  await open(fileOf('w01 three words'), 'source', true);
  s02['w01 once linked to'] = { line: line(await bar()), items: await bar() };
  out.steps.s02 = s02; save();
  }
  if (want('s03')) {
  // Selections, by character offsets into SELECT.
  const s03 = {};
  await open('Select.md', 'source', true);
  s03.none = line(await bar());
  const select = async (ranges) => {
    await c.evaluate(`
      const ed = app.workspace.activeEditor.editor;
      const rs = ${JSON.stringify(ranges)}.map(([a, b]) => ({ anchor: ed.offsetToPos(a), head: ed.offsetToPos(b) }));
      ed.setSelections(rs); ed.focus(); return true;`);
    await sleep(700);
    return line(await bar());
  };
  const at = (needle) => SELECT.indexOf(needle);
  const SEL = {
    'one word "First"': [[0, 5]],
    'two words "First line"': [[0, 10]],
    'half a word "Fir"': [[0, 3]],
    'the first line with its newline': [[0, SELECT.indexOf('\n') + 1]],
    'a line and a half': [[0, at('with')]],
    'the link "[[a link|shown]]"': [[at('[['), at(']]') + 2]],
    'the table': [[at('| a'), at('日') - 1]],
    'the cjk "日本語"': [[at('日'), at('日') + 3]],
    'backwards "First line"': [[10, 0]],
    'two ranges "First" and "Second"': [[0, 5], [at('Second'), at('Second') + 6]],
    'collapsed again': [[3, 3]],
    'only a space': [[5, 6]],
  };
  for (const [name, ranges] of Object.entries(SEL)) {
    try { s03[name] = { selected: ranges.map(([a, b]) => SELECT.slice(Math.min(a, b), Math.max(a, b))), line: await select(ranges) }; }
    catch (e) { s03[name] = { error: String(e) }; }
    out.steps.s03 = s03; save();
  }
  // The same selection read in reading view: a selection of rendered text.
  try {
    await open('Select.md', 'preview', false);
    s03.readingNone = line(await bar());
    await c.evaluate(`
      const p = document.querySelector('.markdown-preview-view p');
      const r = document.createRange(); r.selectNodeContents(p);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      document.dispatchEvent(new Event('selectionchange')); return p.textContent;`);
    await sleep(900);
    s03.readingFirstParagraph = line(await bar());
  } catch (e) { s03.readingError = String(e); }
  out.steps.s03 = s03; save();
  }
  if (want('s04')) {
  // Typing: how soon the bar follows.
  const s04 = {};
  try {
    await open(fileOf('c16 empty'), 'source', true);
    s04.before = line(await bar());
    await c.evaluate(`const ed = app.workspace.activeEditor.editor; ed.focus(); ed.replaceRange('typed three words', { line: 0, ch: 0 }); return true;`);
    for (const ms of [100, 300, 1100]) { await sleep(ms); s04[`after +${ms} ms`] = line(await bar()); }
    await c.evaluate(`const ed = app.workspace.activeEditor.editor; ed.setValue(''); return true;`);
    await sleep(2500);
    s04.emptiedAgain = line(await bar());
  } catch (e) { s04.error = String(e); }
  out.steps.s04 = s04; save();
  }
  if (want('s05')) {
  const counts = (items) => { const w = items.find((i) => i.cls.includes('word-count')); return w ? w.text : null; };
  const s05 = { class: {}, join: {} };
  for (const [i, ch] of CLASS.entries()) {
    try { await open(`class/k${String(i).padStart(3, '0')}.md`, 'source', true); s05.class[hex(ch)] = { text: `a${ch}b`, counts: counts(await bar()) }; }
    catch (e) { s05.class[hex(ch)] = { error: String(e) }; }
    out.steps.s05 = s05; save();
  }
  for (const [i, t] of JOIN.entries()) {
    try { await open(`class/j${String(i).padStart(3, '0')}.md`, 'source', true); s05.join[t] = { hex: hex(t), counts: counts(await bar()) }; }
    catch (e) { s05.join[t] = { error: String(e) }; }
    out.steps.s05 = s05; save();
  }
  }

  if (ONLY && ONLY.test('s06')) {
    // The model: a letter of the Hiragana and Katakana blocks or a unified
    // ideograph is a word of its own; any other letter, an ASCII digit, a
    // hyphen-minus and the two apostrophes run together into words.
    const own = (cp) => ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x4e00 && cp <= 0x9fa6)) && /\p{L}/u.test(String.fromCodePoint(cp));
    const run = (cp) => !own(cp) && (/[\p{L}0-9'\u2019-]/u.test(String.fromCodePoint(cp)));
    const model = (cps) => ({ single: cps.filter((x) => own(x) || run(x)).length, paired: cps.filter(run).length + 2 * cps.filter(own).length });
    await open(fileOf('c16 empty'), 'source', true);
    let last = null;
    const words = async (text) => {
      // A marker first, so a count equal to the one before is still a new reading.
      for (const t of [last === 'x' ? 'x x' : 'x', text]) {
        await c.evaluate(`app.workspace.activeEditor.editor.setValue(${JSON.stringify(t)}); return true;`);
        await sleep(t === text ? 520 : 420);
      }
      last = null;
      const w = (await bar()).find((i) => i.cls.includes('word-count'));
      const m = w && /^([\d,.\s\u202f\u00a0]+) words?/.exec(w.text);
      return m ? Number(m[1].replace(/[^\d]/g, '')) : null;
    };
    const read = async (cps) => {
      const chars = cps.map((x) => String.fromCodePoint(x));
      return { single: await words(chars.join(' ')), paired: await words(chars.map((x) => x + x).join(' ')) };
    };
    const span = (from, n) => Array.from({ length: n }, (_, i) => from + i).filter((x) => x < 0xd800 || x > 0xdfff);
    const same = (a, b) => a.single === b.single && a.paired === b.paired;
    const s06 = { blocks: {}, differ: {} };
    for (let b = 0; b < 0x10000; b += 256) {
      const cps = span(b, 256);
      if (!cps.length) continue;
      const got = await read(cps); const exp = model(cps);
      const key = 'U+' + b.toString(16).toUpperCase().padStart(4, '0');
      s06.blocks[key] = same(got, exp) ? 'as the model' : { got, model: exp };
      if (!same(got, exp)) {
        for (let r = b; r < b + 256; r += 16) {
          const row = span(r, 16);
          if (!row.length || same(await read(row), model(row))) continue;
          for (const cp of row) {
            const g = await read([cp]);
            if (!same(g, model([cp]))) s06.differ['U+' + cp.toString(16).toUpperCase().padStart(4, '0')] = { got: g.single === 0 ? 'no word' : g.paired === 2 ? 'a word of its own' : 'runs into words', model: own(cp) ? 'a word of its own' : run(cp) ? 'runs into words' : 'no word', raw: g };
          }
        }
      }
      out.steps.s06 = s06; save();
    }
  }
} catch (e) { out.error = String(e); }
out.finishedAt = new Date().toISOString();
save();
c.close();
process.exit(0);
