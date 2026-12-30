import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, isLine, strongerLine, linesIn, colName } = load('Book', 'History', 'isLine', 'strongerLine', 'linesIn', 'colName');
const R = (top, left, bottom, right) => ({ top, left, bottom, right });

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const style = (range, change) => run('setStyle', { range, style: change });
  /** 見える線。横の線は「行の上 A〜C」、縦の線は「列の左 1〜3」の形 */
  const lines = (range = R(0, 0, 9, 9)) => linesIn(sheet, range).map(({ axis, at, from, to, line }) => (axis === 'row' ? `${at + 1}行の上 ${colName(from)}〜${colName(to)} ${line}` : `${colName(at)}列の左 ${from + 1}〜${to + 1} ${line}`)).sort();
  return { sheet, history, run, style, lines };
}

test('線の書き方', () => {
  for (const line of [null, 'thin', 'double #c00000', 'mediumDashDotDot']) assert.equal(isLine(line), true, line);
  for (const line of ['', 'none', 'toString', 'thin #fff', 'thin red', 'thin #C00000 x', 1, undefined]) assert.equal(isLine(line), false, String(line));
  const { style } = setup();
  assert.throws(() => style(R(0, 0, 0, 0), { lineTop: 'futoi' }), /書式にできません/);
});

test('隣り合うセルの線は、強いほうの1本。同じ強さなら、左か上のセル', () => {
  assert.equal(strongerLine('thin', 'medium #ff0000'), 'medium #ff0000');
  assert.equal(strongerLine('thick', 'double'), 'thick');
  assert.equal(strongerLine('thin #ff0000', 'thin #0000ff'), 'thin #ff0000');
  assert.equal(strongerLine(null, 'hair'), 'hair');
  const { style, lines } = setup();
  style(R(1, 1, 1, 1), { lineRight: 'thin', lineBottom: 'thick' });
  style(R(1, 2, 1, 2), { lineLeft: 'double' });
  style(R(2, 1, 2, 1), { lineTop: 'dotted' });
  assert.deepEqual(lines(), ['3行の上 B〜B thick', 'C列の左 2〜2 double']);
});

test('同じ線は、続けて1本になる。種類か色が変わると分かれる', () => {
  const { style, lines } = setup();
  style(R(1, 1, 3, 3), { lineTop: 'thin' });
  style(R(2, 3, 2, 3), { lineTop: 'thin #ff0000' });
  assert.deepEqual(lines(), ['2行の上 B〜D thin', '3行の上 B〜C thin', '3行の上 D〜D thin #ff0000', '4行の上 B〜D thin']);
  assert.deepEqual(lines(R(2, 2, 2, 2)), ['3行の上 C〜C thin', '4行の上 C〜C thin'], '見えている分だけ');
});

test('強い線が、あとに描かれる', () => {
  const { sheet, style } = setup();
  style(R(0, 0, 0, 0), { lineTop: 'thick', lineRight: 'hair', lineBottom: 'medium', lineLeft: 'thin' });
  assert.deepEqual(linesIn(sheet, R(0, 0, 5, 5)).map(({ line }) => line), ['hair', 'thin', 'medium', 'thick']);
});

test('行と列をまるごと決めた線と、表の端', () => {
  const { sheet, style, lines } = setup();
  style(R(2, 0, 2, 99), { lineBottom: 'thin' });
  style(R(0, 99, 9999, 99), { lineRight: 'medium' });
  assert.equal(sheet.rows.size, 1, '交わる所だけに、セルを作る');
  assert.deepEqual(lines(R(0, 0, 5, 3)), ['4行の上 A〜D thin']);
  assert.deepEqual(lines(R(9995, 98, 9999, 99)), ['CW列の左 9996〜10000 medium']);
});

test('線のない表では、探さない。線を消すと出ない', () => {
  const { sheet, style, lines } = setup();
  style(R(0, 0, 3, 3), { bold: true });
  assert.equal(sheet.styles.hasLines, false);
  assert.deepEqual(lines(), []);
  style(R(0, 0, 0, 0), { lineTop: 'thin' });
  assert.equal(sheet.styles.hasLines, true);
  style(R(0, 0, 0, 0), { lineTop: null });
  assert.deepEqual(lines(), []);
});

test('結合のまわりにだけ線が出る。中は通らない', () => {
  const { style, run, lines } = setup();
  run('mergeCells', { range: R(1, 1, 2, 3) });
  style(R(1, 1, 2, 3), { lineTop: 'thin', lineRight: 'thin', lineBottom: 'thin', lineLeft: 'thin' });
  const frame = ['2行の上 B〜D thin', '4行の上 B〜D thin', 'B列の左 2〜3 thin', 'E列の左 2〜3 thin'];
  assert.deepEqual(lines(), frame);
  run('mergeCells', { range: R(3, 1, 3, 3) });
  assert.deepEqual(lines(), frame, '隣の結合との間の線は残る');
});

test('外枠のある範囲を結合しても、枠が残る。解除と取り消しでも同じ', () => {
  const { sheet, history, style, run, lines } = setup();
  style(R(1, 1, 1, 3), { lineTop: 'medium' });
  style(R(3, 1, 3, 3), { lineBottom: 'medium' });
  style(R(1, 1, 3, 1), { lineLeft: 'medium' });
  style(R(1, 3, 3, 3), { lineRight: 'medium' });
  style(R(2, 2, 2, 2), { lineTop: 'thin' });
  const frame = ['2行の上 B〜D medium', '5行の上 B〜D medium', 'B列の左 2〜4 medium', 'E列の左 2〜4 medium'];
  const before = lines();
  assert.deepEqual(before, [...frame, '3行の上 C〜C thin'].sort());
  run('mergeCells', { range: R(1, 1, 3, 3) });
  assert.deepEqual(lines(), frame);
  assert.equal(sheet.styleAt(2, 2).lineTop, null);
  run('unmergeCells', { range: R(1, 1, 3, 3) });
  assert.deepEqual(lines(), frame);
  history.undo();
  history.undo();
  assert.deepEqual(lines(), before);
});

test('左上のセルだけに線があれば、結合の全体に延びる', () => {
  const { style, run, lines } = setup();
  style(R(1, 1, 1, 1), { lineBottom: 'double', fill: '#ffeeaa' });
  run('mergeCells', { range: R(1, 1, 2, 3) });
  assert.deepEqual(lines(), ['4行の上 B〜D double']);
});

test('行を足すと、線が一緒に動く', () => {
  const { style, run, lines } = setup();
  style(R(4, 1, 4, 2), { lineTop: 'thin' });
  run('insertRows', { at: 1, count: 2 });
  assert.deepEqual(lines(), ['7行の上 B〜C thin']);
});

const ALL_SIDES = ['top', 'right', 'bottom', 'left', 'across', 'down'];
const OUTER = ALL_SIDES.slice(0, 4);
const sidesOf = (names, line) => Object.fromEntries(names.map((name) => [name, line]));

test('格子、外枠、内側、1辺だけの線を引ける', () => {
  const t = setup();
  const draw = (range, names, line = 'thin') => t.run('setLines', { range, lines: sidesOf(names, line) });
  draw(R(1, 1, 3, 2), ALL_SIDES);
  assert.deepEqual(t.lines(), ['2行の上 B〜C thin', '3行の上 B〜C thin', '4行の上 B〜C thin', '5行の上 B〜C thin', 'B列の左 2〜4 thin', 'C列の左 2〜4 thin', 'D列の左 2〜4 thin']);
  assert.deepEqual([t.sheet.styleAt(2, 1), t.sheet.styleAt(2, 2)].map((s) => [s.lineTop, s.lineRight, s.lineBottom, s.lineLeft]), [['thin', 'thin', 'thin', 'thin'], ['thin', 'thin', 'thin', 'thin']], 'どのセルも、コピーすれば4辺が付いてくる');
  t.history.undo();
  draw(R(1, 1, 3, 2), OUTER, 'medium');
  assert.deepEqual(t.lines(), ['2行の上 B〜C medium', '5行の上 B〜C medium', 'B列の左 2〜4 medium', 'D列の左 2〜4 medium']);
  t.history.undo();
  draw(R(1, 1, 3, 2), ['across', 'down']);
  assert.deepEqual(t.lines(), ['3行の上 B〜C thin', '4行の上 B〜C thin', 'C列の左 2〜4 thin']);
  t.history.undo();
  draw(R(1, 1, 3, 2), ['bottom'], 'double');
  assert.deepEqual(t.lines(), ['5行の上 B〜C double']);
  draw(R(1, 1, 3, 2), ['right'], 'thin #c00000');
  assert.deepEqual(t.lines(), ['5行の上 B〜C double', 'D列の左 2〜4 thin #c00000'], 'ほかの辺の線は残る');
});

test('隣のセルが持つ線も、弱い線に替えたり、消したりできる', () => {
  const t = setup();
  for (const [r, c, name] of [[0, 1, 'lineBottom'], [2, 1, 'lineTop'], [1, 0, 'lineRight'], [1, 2, 'lineLeft']]) t.style(R(r, c, r, c), { [name]: 'thick', fill: '#ffeeaa' });
  const before = t.lines();
  assert.equal(before.length, 4);
  t.run('setLines', { range: R(1, 1, 1, 1), lines: sidesOf(OUTER, 'hair') });
  assert.deepEqual(t.lines(), ['2行の上 B〜B hair', '3行の上 B〜B hair', 'B列の左 2〜2 hair', 'C列の左 2〜2 hair']);
  t.run('setLines', { range: R(1, 1, 1, 1), lines: sidesOf(ALL_SIDES, null) });
  assert.deepEqual(t.lines(), []);
  assert.equal(t.sheet.styleAt(0, 1).fill, '#ffeeaa', '隣の塗りは変わらない');
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.lines(), before, '1回ずつで戻る');
  t.history.redo();
  t.history.redo();
  assert.deepEqual(t.lines(), []);
});

test('「なし」は、範囲の外へ向いた線は残す', () => {
  const t = setup();
  t.run('setLines', { range: R(0, 0, 4, 4), lines: sidesOf(ALL_SIDES, 'thin') });
  t.run('setLines', { range: R(1, 1, 1, 1), lines: sidesOf(ALL_SIDES, null) });
  assert.deepEqual(t.lines(R(1, 1, 1, 1)), []);
  assert.deepEqual(t.lines(R(1, 2, 1, 2)), ['2行の上 C〜C thin', '3行の上 C〜C thin', 'D列の左 2〜2 thin']);
});

test('列や行をまるごと選んでも、セルを1万個作らない', () => {
  const t = setup();
  const cols = R(0, 1, 9999, 2);
  t.run('setLines', { range: cols, lines: sidesOf(ALL_SIDES, 'thin') });
  assert.equal(t.sheet.rows.size, 0, '格子は、列の書式だけ');
  assert.deepEqual(t.lines(R(500, 0, 501, 4)), ['501行の上 B〜C thin', '502行の上 B〜C thin', '503行の上 B〜C thin', 'B列の左 501〜502 thin', 'C列の左 501〜502 thin', 'D列の左 501〜502 thin']);
  t.history.undo();
  assert.equal(t.sheet.colInfo.size, 0);
  t.run('setLines', { range: cols, lines: sidesOf(OUTER, 'thin') });
  assert.deepEqual([t.sheet.rows.size, t.lines(R(500, 0, 501, 4)), t.lines(R(0, 0, 1, 4))], [1, ['B列の左 501〜502 thin', 'D列の左 501〜502 thin'], ['1行の上 B〜C thin', 'B列の左 1〜2 thin', 'D列の左 1〜2 thin']]);
  t.history.undo();
  t.run('setLines', { range: R(2, 0, 3, 99), lines: sidesOf(['across', 'down', 'bottom'], 'thin') });
  assert.ok(t.sheet.rows.size <= 2);
  assert.deepEqual(t.lines(R(0, 5, 9, 6)), ['4行の上 F〜G thin', '5行の上 F〜G thin', 'F列の左 3〜4 thin', 'G列の左 3〜4 thin', 'H列の左 3〜4 thin']);
  assert.deepEqual(t.lines(R(2, 0, 3, 0)), ['4行の上 A〜A thin', '5行の上 A〜A thin', 'B列の左 3〜4 thin'], '左の端には引かない');
  t.history.undo();
  t.run('setLines', { range: R(0, 0, 9999, 99), lines: sidesOf(ALL_SIDES, 'thin') });
  assert.ok(t.sheet.rows.size <= 1 && t.sheet.colInfo.size === 100, '表の全体でも同じ');
});

test('結合したセルにも引ける', () => {
  const t = setup();
  t.run('mergeCells', { range: R(1, 1, 2, 2) });
  t.run('setLines', { range: R(1, 1, 2, 2), lines: sidesOf(ALL_SIDES, 'thin') });
  assert.deepEqual(t.lines(), ['2行の上 B〜C thin', '4行の上 B〜C thin', 'B列の左 2〜3 thin', 'D列の左 2〜3 thin']);
  t.run('setLines', { range: R(1, 1, 2, 2), lines: { bottom: null } });
  assert.equal(t.lines().length, 3);
});

test('知らない辺や線は、何も変えずに断る。変わらなければ、取り消しに残さない', () => {
  const t = setup();
  for (const lines of [{ top: 'thin', bottom: 'x' }, { top: 'thin', middle: 'thin' }]) assert.throws(() => t.run('setLines', { range: R(0, 0, 1, 1), lines }), /線にできません/);
  assert.throws(() => t.run('setLines', { range: R(0, 0, 10000, 1), lines: { top: 'thin' } }), /表の外/);
  t.run('setLines', { range: R(0, 0, 1, 1), lines: sidesOf(ALL_SIDES, null) });
  t.run('setLines', { range: R(0, 0, 0, 0), lines: { across: 'thin', down: 'thin' } });
  assert.deepEqual([t.lines(), t.history.undos.length], [[], 0]);
});

test('でたらめな順に引いても、辺ごとに覚えたものと同じになり、全部取り消せる', () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 30; round++) {
    const t = setup();
    const want = new Map(); // 「向き 番号 場所」ごとの線
    for (let i = 0; i < 10; i++) {
      const [top, left] = [random(5), random(5)];
      const range = R(top, left, top + random(5 - top), left + random(5 - left));
      const names = ALL_SIDES.filter(() => random(2));
      const line = [null, 'hair', 'thin', 'thick #c00000'][random(4)];
      t.run('setLines', { range, lines: sidesOf(names, line) });
      const { bottom, right } = range;
      const put = (key) => (line ? want.set(key, line) : want.delete(key));
      for (let c = left; c <= right; c++) for (let r = top; r <= bottom + 1; r++) if (names.includes(r === top ? 'top' : r > bottom ? 'bottom' : 'across')) put(`row ${r} ${c}`);
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right + 1; c++) if (names.includes(c === left ? 'left' : c > right ? 'right' : 'down')) put(`col ${c} ${r}`);
    }
    const got = linesIn(t.sheet, R(0, 0, 6, 6)).flatMap(({ axis, at, from, to, line }) => Array.from({ length: to - from + 1 }, (_, i) => [`${axis} ${at} ${from + i}`, line]));
    assert.deepEqual(new Map(got.sort()), new Map([...want].sort()), `${round}回目`);
    while (t.history.undo());
    assert.deepEqual([t.lines(), t.sheet.rows.size], [[], 0]);
  }
});
