import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, readCell, toText, tokenize, copyBlock, textToBlock, pasteRange, pasteChange, pasteProblem, cutProblem, runMove, MAX_ROWS, MAX_COLS } = load(
  'Book', 'History', 'makeCell', 'readCell', 'toText', 'tokenize', 'copyBlock', 'textToBlock', 'pasteRange', 'pasteChange', 'pasteProblem', 'cutProblem', 'runMove', 'MAX_ROWS', 'MAX_COLS',
);

const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
/** 'A1:B2' を範囲にする */
const at = (name) => {
  const [token] = tokenize(name);
  const { from, to } = token.type === 'range' ? token : { from: token, to: token };
  return box(from.row, from.col, to.row, to.col);
};
const nameOf = ({ top, left, bottom, right }) => `${String.fromCharCode(65 + left)}${top + 1}:${String.fromCharCode(65 + right)}${bottom + 1}`;
const col = (n) => box(0, n, MAX_ROWS - 1, n);

/** cells は { A1: '文字か式' }、merges は ['A1:B2'] */
function setup(cells = {}, merges = []) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more, to = sheet) => history.run({ name, sheet: to.id, ...more });
  const type = (name, text, to) => run('setCells', { cells: [[at(name).top, at(name).left, readCell(text)]] }, to);
  for (const [name, text] of Object.entries(cells)) type(name, text);
  for (const name of merges) run('mergeCells', { range: at(name) });
  const whole = () => book.sheets.map((s) => ({
    cells: [...s.rows].flatMap(([row, line]) => [...line].map(([c, cell]) => [row, c, cell])).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    lines: [s.rowInfo, s.colInfo].map((lines) => [...lines].sort((a, b) => a[0] - b[0])),
    merges: list(s),
    index: [...s.merges.rows].map(([row, ranges]) => [row, ranges.map(nameOf).sort()]).sort((a, b) => a[0] - b[0]),
  }));
  const list = (s = sheet) => [...s.merges.list].map(nameOf).sort();
  return {
    book, history, sheet, run, type, whole, list,
    get: (name, s = sheet) => toText(s.get(at(name).top, at(name).left)),
    formula: (name, s = sheet) => s.getCell(at(name).top, at(name).left)?.formula ?? null,
    paste(block, to, source = null) {
      const range = pasteRange(block, at(to));
      const problem = pasteProblem(sheet, block, range);
      if (!problem) run('changeMerges', pasteChange(sheet, block, range, source));
      return problem;
    },
    copy(from, to) {
      return this.paste(copyBlock(sheet, at(from)), to, at(from));
    },
    /** 1回で元に戻り、やり直しで同じになる。隠れたセルは、いつも空 */
    undoable(action) {
      const before = whole();
      const count = history.undos.length;
      action();
      const after = whole();
      assert.equal(history.undos.length, count + 1, '取り消しは1回分');
      for (const s of book.sheets) for (const [row, line] of s.rows) for (const [c, cell] of line) if (s.merges.covers(row, c)) assert.deepEqual([cell.value, cell.formula], [null, null], '隠れたセルは空');
      for (let i = 0; i < 2; i++) {
        history.undo();
        assert.deepEqual(whole(), before, '取り消し');
        history.redo();
        assert.deepEqual(whole(), after, 'やり直し');
      }
    },
  };
}

const splices = [
  // [操作, 最初の番号, 数, 前, あと]
  ['insertRows', 1, 2, 'B2:C4', ['B4:C6'], 'すぐ上に足すと、ずれる'],
  ['insertRows', 2, 2, 'B2:C4', ['B2:C6'], '途中に足すと、広がる'],
  ['insertRows', 4, 1, 'B2:C4', ['B2:C4'], 'すぐ下に足しても、広がらない'],
  ['insertCols', 1, 1, 'B2:C4', ['C2:D4'], 'すぐ左'],
  ['insertCols', 2, 1, 'B2:C4', ['B2:D4'], '途中の列'],
  ['insertCols', 3, 1, 'B2:C4', ['B2:C4'], 'すぐ右'],
  ['deleteRows', 0, 1, 'B2:C4', ['B1:C3'], '上を消すと、ずれる'],
  ['deleteRows', 0, 2, 'B2:C4', ['B1:C2'], '上の端にかかると、縮む'],
  ['deleteRows', 2, 1, 'B2:C4', ['B2:C3'], '途中を消すと、縮む'],
  ['deleteRows', 3, 5, 'B2:C4', ['B2:C3'], '下の端にかかると、縮む'],
  ['deleteRows', 1, 3, 'B2:C4', [], '全部消すと、なくなる'],
  ['deleteRows', 4, 1, 'B2:C4', ['B2:C4'], '下を消しても、変わらない'],
  ['deleteCols', 2, 1, 'B2:C4', ['B2:B4'], '1列になっても、縦には結合のまま'],
  ['deleteCols', 2, 1, 'B2:C2', [], '1つのセルになったら、結合ではない'],
  ['deleteCols', 0, 1, 'B2:C4', ['A2:B4'], '左を消すと、ずれる'],
];
for (const [name, first, count, before, after, title] of splices) {
  test(`${name}：${title}`, () => {
    const t = setup({ B2: '見出し', A9: '下' }, [before, 'E8:F9']);
    t.undoable(() => t.run(name, { at: first, count }));
    assert.deepEqual(t.list().filter((n) => !/[8-9]|1\d/.test(n) && !/^[DEF][3-7]:[EFG][4-8]$/.test(n)), after);
    assert.equal(t.list().length, after.length + 1, 'ほかの結合も残る');
  });
}

test('途中に足した行も、結合の書式になる。左上が残れば、値も残る', () => {
  const t = setup({ B2: '見出し' }, ['B2:C4']);
  t.run('setStyle', { range: at('B2:C4'), style: { fill: '#fff2cc' } });
  t.run('insertRows', { at: 2, count: 2 });
  assert.deepEqual([t.get('B2'), t.sheet.styleAt(3, 2).fill, t.sheet.styleAt(5, 2).fill], ['見出し', '#fff2cc', '#fff2cc']);
  t.undoable(() => t.run('deleteRows', { at: 1, count: 1 }));
  assert.deepEqual([t.list(), t.get('B2')], [['B2:C5'], ''], '左上の行を消すと、値は消える');
});

test('表の端から押し出された結合は、入る分だけ残る。取り消すと戻る', () => {
  const t = setup();
  t.run('mergeCells', { range: box(MAX_ROWS - 3, 0, MAX_ROWS - 1, 1) });
  t.run('mergeCells', { range: box(0, MAX_COLS - 2, 0, MAX_COLS - 1) });
  t.undoable(() => t.run('insertRows', { at: 5, count: 1 }));
  assert.deepEqual([...t.sheet.merges.list][0], box(MAX_ROWS - 2, 0, MAX_ROWS - 1, 1));
  t.undoable(() => t.run('insertCols', { at: 5, count: 1 }));
  assert.equal(t.sheet.merges.list.size, 1, '1つのセルだけ残っても、結合ではない');
  t.undoable(() => t.run('insertRows', { at: 5, count: 9 }));
  assert.equal(t.sheet.merges.list.size, 0);
});

test('コピーで、結合も一緒に貼られる。繰り返しても貼れる', () => {
  const t = setup({ A1: '見出し', A2: '5', B2: '=A2*2' }, ['A1:B1']);
  t.undoable(() => t.copy('A1:B2', 'D4'));
  assert.deepEqual([t.list(), t.get('D4'), t.formula('E5')], [['A1:B1', 'D4:E4'], '見出し', '=D5*2']);
  t.undoable(() => t.copy('A1:B2', 'G1:J4'));
  assert.deepEqual(t.list(), ['A1:B1', 'D4:E4', 'G1:H1', 'G3:H3', 'I1:J1', 'I3:J3']);
});

test('先の結合は、全部が入っていれば、貼る四角の結合に替わる', () => {
  const t = setup({ A1: '1', B1: '2', A2: '3', B2: '4', D1: '消える' }, ['D1:E2']);
  t.undoable(() => t.copy('A1:B2', 'D1:E2'));
  assert.deepEqual([t.list(), ['D1', 'E1', 'D2', 'E2'].map((n) => t.get(n))], [[], ['1', '2', '3', '4']]);
});

test('先の結合の一部だけにかかる貼り付けは、理由を返し、何も変えない', () => {
  const t = setup({ A1: '1', B1: '2', D2: '結合' }, ['D2:E3']);
  const before = t.whole();
  assert.match(t.copy('A1:B1', 'D2'), /一部だけ/);
  assert.match(t.copy('A1:B1', 'C2'), /一部だけ/);
  assert.match(t.paste(textToBlock('x\ty'), 'D2'), /一部だけ/);
  assert.deepEqual(t.whole(), before);
});

test('1つのセルは、結合に貼っても結合のまま、左上に入る', () => {
  const t = setup({ A1: '=1+2', D2: '前' }, ['D2:E3']);
  t.run('setStyle', { range: at('A1'), style: { fill: '#fff2cc' } });
  t.undoable(() => t.copy('A1', 'D2:E3'));
  assert.deepEqual([t.list(), t.get('D2'), t.get('E3'), t.sheet.styleAt(2, 4).fill], [['D2:E3'], '3', '', '#fff2cc']);
  t.undoable(() => t.paste(textToBlock('文字'), 'D2:E3'));
  assert.deepEqual([t.list(), t.get('D2'), t.get('E3'), t.sheet.styleAt(2, 4).fill], [['D2:E3'], '文字', '', '#fff2cc']);
  t.undoable(() => t.copy('A1', 'C1:F4'));
  assert.deepEqual([t.list(), t.get('C1'), t.get('D2'), t.get('E2'), t.get('F4')], [['D2:E3'], '3', '3', '', '3'], '結合を含む広い範囲を埋める');
});

test('ほかのソフトの文字は、結合を変えない。隠れる所に文字があれば、断る', () => {
  const t = setup({}, ['A1:B1']);
  t.undoable(() => assert.equal(t.paste(textToBlock('見出し\t\n1\t2'), 'A1:B1'), null));
  assert.deepEqual([t.list(), t.get('A1'), t.get('A2'), t.get('B2')], [['A1:B1'], '見出し', '1', '2']);
  const before = t.whole();
  assert.match(t.paste(textToBlock('1\t2'), 'A1:B1'), /隠れ/);
  assert.deepEqual(t.whole(), before);
});

test('同じものを同じ所に貼っても、取り消しの列に入らない', () => {
  const t = setup({ A1: '見出し' }, ['A1:B2']);
  const { length } = t.history.undos;
  assert.equal(t.copy('A1:B2', 'A1:B2'), null);
  assert.equal(t.history.undos.length, length);
});

test('切り取りで、結合も動き、読む式が追いかける', () => {
  const t = setup({ A1: '5', D1: '=A1*2' }, ['A1:B2']);
  t.undoable(() => runMove(t.history, t.sheet, at('A1:B2'), at('F5')));
  assert.deepEqual([t.list(), t.get('F5'), t.get('A1'), t.formula('D1'), t.get('D1')], [['F5:G6'], '5', '', '=F5*2', '10']);
  t.type('B1', '7');
  assert.equal(t.get('B1'), '7', '元の場所は、ふつうのセルに戻る');
});

test('切り取りの元と先が重なっても、動く', () => {
  const t = setup({ A1: '5' }, ['A1:B2', 'A3:B3']);
  t.undoable(() => runMove(t.history, t.sheet, at('A1:B3'), at('B2')));
  assert.deepEqual([t.list(), t.get('B2'), t.get('A1')], [['B2:C3', 'B4:C4'], '5', '']);
});

test('切り取りの先の結合は、全部が入っていれば消える。一部なら断る', () => {
  const t = setup({ A1: '1', B2: '4', D1: '前', G1: '別' }, ['D1:E1', 'G1:G5']);
  t.undoable(() => runMove(t.history, t.sheet, at('A1:B2'), at('D1')));
  assert.deepEqual([t.list(), t.get('D1'), t.get('E2')], [['G1:G5'], '1', '4']);
  const before = t.whole();
  const { length } = t.history.undos;
  assert.throws(() => runMove(t.history, t.sheet, at('D1:E2'), at('G1')), /一部だけ/);
  assert.throws(() => runMove(t.history, t.sheet, at('G2:G3'), at('A1')), /一部だけ/);
  assert.deepEqual([t.whole(), t.history.undos.length, t.history.marks], [before, length, []]);
});

test('1つのセルを切り取って結合に貼ると、結合のまま左上に入る', () => {
  const t = setup({ A1: '5', B1: '=A1' }, ['D2:E3']);
  t.run('setStyle', { range: at('A1'), style: { fill: '#fff2cc' } });
  t.undoable(() => runMove(t.history, t.sheet, at('A1'), at('D2')));
  assert.deepEqual([t.list(), t.get('D2'), t.get('A1'), t.formula('B1'), t.sheet.styleAt(2, 4).fill], [['D2:E3'], '5', '', '=D2', '#fff2cc']);
});

test('別のシートへ切り取っても、結合が動く', () => {
  const t = setup({ A1: '5', D1: '=A1' }, ['A1:B2']);
  t.run('addSheet', { title: '先' });
  const to = t.book.named('先');
  t.run('mergeCells', { range: at('C3:D4') }, to);
  t.undoable(() => runMove(t.history, t.sheet, at('A1:B2'), at('C3'), to));
  assert.deepEqual([t.list(), t.list(to), t.get('C3', to), t.formula('D1')], [[], ['C3:D4'], '5', '=先!C3']);
});

test('列のまるごと：中に収まる結合は付いてくる。はみ出す結合は、コピーでは付かず、切り取りは断る', () => {
  const t = setup({ A1: '表題', A3: '縦' }, ['A1:B1', 'A3:A4']);
  assert.match(cutProblem(t.sheet, col(0)), /一部だけ/);
  assert.equal(cutProblem(t.sheet, box(0, 0, MAX_ROWS - 1, 1)), null);
  const block = copyBlock(t.sheet, col(0));
  t.undoable(() => t.run('changeMerges', pasteChange(t.sheet, block, col(4), col(0))));
  assert.deepEqual([t.list(), t.get('E1'), t.get('E3')], [['A1:B1', 'A3:A4', 'E3:E4'], '表題', '縦']);
  assert.match(pasteProblem(t.sheet, block, col(1)), /一部だけ/);
  t.undoable(() => runMove(t.history, t.sheet, box(0, 0, MAX_ROWS - 1, 1), { top: 0, left: 6 }));
  assert.deepEqual(t.list(), ['E3:E4', 'G1:H1', 'G3:G4']);
});

test('結合が多くても、貼り付けと行の追加ができる', () => {
  const t = setup({ A1: '1' }, ['A1:B1']);
  t.copy('A1:B1', 'A1:J9999');
  assert.equal(t.sheet.merges.list.size, 9999 * 5);
  t.run('insertRows', { at: 3, count: 1 });
  assert.equal(t.sheet.merges.list.size, 9999 * 5);
  t.history.undo();
  t.history.undo();
  assert.deepEqual(t.list(), ['A1:B1']);
});
