import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, makeCell, toText, copyBlock, textToBlock, pasteRange, pasteCells, runMove, shiftFormula, followFormula, inspectFormula, explainError, tokenize, MAX_FORMULA } = load(
  'Book', 'History', 'readCell', 'makeCell', 'toText', 'copyBlock', 'textToBlock', 'pasteRange', 'pasteCells', 'runMove', 'shiftFormula', 'followFormula', 'inspectFormula', 'explainError', 'tokenize', 'MAX_FORMULA',
);

const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
/** 'A1:B2' を範囲にする */
const at = (name) => {
  const [token] = tokenize(name);
  const { from, to } = token.type === 'range' ? token : { from: token, to: token };
  return box(from.row, from.col, to.row, to.col);
};

const start = (cells = {}) => {
  const book = new Book();
  const sheet = book.sheets[0];
  const history = new History(book);
  const write = (list) => history.run({ name: 'setCells', sheet: 1, cells: list });
  const type = (name, text) => write([[at(name).top, at(name).left, readCell(text)]]);
  for (const [name, text] of Object.entries(cells)) type(name, text);
  return {
    sheet, history, type,
    get: (name) => toText(sheet.get(at(name).top, at(name).left)),
    formula: (name) => sheet.getCell(at(name).top, at(name).left)?.formula ?? null,
    copy(from, to) {
      const block = copyBlock(sheet, at(from));
      write(pasteCells(sheet, block, pasteRange(block, at(to)), at(from)));
    },
    move: (from, to) => runMove(history, sheet, at(from), at(to)),
    all: () => JSON.stringify([...sheet.cellsIn(box(0, 0, 30, 30))].map(([row, col, cell]) => [row, col, cell, toText(sheet.get(row, col))])),
  };
};

/** 1回で元に戻り、やり直しで同じになる */
const undoable = (t, run) => {
  const before = t.all();
  const count = t.history.undos.length;
  run();
  const after = t.all();
  assert.equal(t.history.undos.length, count + 1, '取り消しは1回分');
  t.history.undo();
  assert.equal(t.all(), before);
  t.history.redo();
  assert.equal(t.all(), after);
};

// 正解は LibreOffice 24.2 で確かめた。表の外へ出たときの書き方だけは、本家に合わせて #REF! 1つにまとめる
test('コピーのずらし：$ のない側だけが動く', () => {
  for (const [formula, want] of [
    ['=B2', '=C4'], ['=$B2', '=$B4'], ['=B$2', '=C$2'], ['=$B$2', '=$B$2'], ['=SUM(B2:C3)', '=SUM(C4:D5)'], ['=SUM($B$2:C3)', '=SUM($B$2:D5)'], ['=A1+1', '=B3+1'],
  ]) assert.equal(shiftFormula(formula, 2, 1), want, formula);
});

test('コピーのずらし：表の外へ出た番地は #REF!。範囲は、片方でも出たら全部', () => {
  for (const [formula, want] of [
    ['=B2', '=#REF!'], ['=$B2', '=#REF!'], ['=B$2', '=A$2'], ['=A1+1', '=#REF!+1'], ['=SUM(B2:C3)', '=SUM(#REF!)'], ['=SUM(A1:B2)*B9', '=SUM(#REF!)*A7'],
  ]) assert.equal(shiftFormula(formula, -2, -1), want, formula);
  assert.equal(shiftFormula('=CV10000', 1, 0), '=#REF!');
  assert.equal(shiftFormula('=CV10000', 0, 1), '=#REF!');
});

test('番地のほかは、空白も全角も書いたまま残る', () => {
  assert.equal(shiftFormula('= sum( B2 , "B2" ) ', 1, 0), '= sum( B3 , "B2" ) ');
  assert.equal(shiftFormula('＝（Ｂ２＋$C$1）×３', 1, 1), '＝（C3＋$C$1）×３');
  assert.equal(shiftFormula('=B2 : C3', 1, 0), '=B3 : C4');
  assert.equal(shiftFormula('=b2+$c$1', 0, 0), '=b2+$c$1', '動かなければ、大文字にもしない');
  assert.equal(shiftFormula('=LOG10(B2)&B2', 1, 0), '=LOG10(B3)&B3');
  assert.equal(shiftFormula('=#REF!+B2', 1, 0), '=#REF!+B3');
});

test('式を下へコピーすると、行ごとの金額になる。1回で取り消せる', () => {
  const t = start({ B2: '480', C2: '120', B3: '35', C3: '2000', B4: '2200', C4: '14', D2: '=B2*C2' });
  undoable(t, () => t.copy('D2', 'D3:D4'));
  assert.deepEqual(['D2', 'D3', 'D4'].map(t.formula), ['=B2*C2', '=B3*C3', '=B4*C4']);
  assert.deepEqual(['D3', 'D4'].map(t.get), ['70000', '30800']);
});

test('四角のコピーは、どのセルも同じだけずれる。元のセルは変わらない', () => {
  const t = start({ A1: '1', B1: '=A1+$A$1', A2: '=B1', B2: '=SUM(A1:B1)' });
  undoable(t, () => t.copy('A1:B2', 'D5'));
  assert.deepEqual(['D5', 'E5', 'D6', 'E6'].map((n) => t.formula(n) ?? t.get(n)), ['1', '=D5+$A$1', '=E5', '=SUM(D5:E5)']);
  assert.equal(t.formula('B1'), '=A1+$A$1');
});

test('ほかのソフトから貼った式の文字は、ずれない', () => {
  const t = start();
  const block = textToBlock('=A1\t=B1');
  t.history.run({ name: 'setCells', sheet: 1, cells: pasteCells(t.sheet, block, pasteRange(block, at('C5'))) });
  assert.deepEqual([t.formula('C5'), t.formula('D5')], ['=A1', '=B1']);
});

test('切り取りの追いかけ：まるごと動いた番地と範囲が追う。横へ抜けた端は追わない', () => {
  // A2:A3 を C2 へ。正解は LibreOffice 24.2
  for (const [formula, want] of [
    ['=A2', '=C2'], ['=$A$2', '=$C$2'], ['=SUM(A2:A3)', '=SUM(C2:C3)'], ['=SUM(A3:A2)', '=SUM(C3:C2)'], ['=SUM(A1:A5)', '=SUM(A1:A5)'], ['=C2', '=C2'], ['=A4+a1', '=A4+a1'], ['=CW1', '=CW1'],
  ]) assert.equal(followFormula(formula, at('A2:A3'), 0, 2), want, formula);
});

test('範囲の端の切り取り：動いた端まで、範囲が伸び縮みする', () => {
  for (const [formula, source, rows, cols, want, why] of [
    ['=SUM(A1:A5)', 'A5', 2, 0, '=SUM(A1:A7)', '下の端を下へ'],
    ['=SUM(A1:A5)', 'A5', -2, 0, '=SUM(A1:A3)', '下の端を上へ'],
    ['=SUM(A3:A5)', 'A3', -2, 0, '=SUM(A1:A5)', '上の端を上へ'],
    ['=SUM(A1:A5)', 'A1', 2, 0, '=SUM(A3:A5)', '上の端を下へ'],
    ['=SUM(A1:E1)', 'E1', 0, 2, '=SUM(A1:G1)', '右の端を右へ'],
    ['=SUM(C1:E1)', 'C1', 0, -2, '=SUM(A1:E1)', '左の端を左へ'],
    ['=SUM(A1:A5)', 'A3', 9, 0, '=SUM(A1:A5)', '中ほどのセル'],
    ['=SUM(A1:A5)', 'A5', 0, 2, '=SUM(A1:A5)', '横へ抜ける'],
    ['=SUM(A1:A5)', 'A5', 2, 2, '=SUM(A1:A5)', '斜め'],
    ['=SUM(A3:A5)', 'A5', -4, 0, '=SUM(A3:A5)', '反対の端を通り越す'],
    ['=SUM(A3:A5)', 'A3', 4, 0, '=SUM(A3:A5)', '反対の端を通り越す'],
    ['=SUM(A1:A5)', 'A4:A6', 2, 0, '=SUM(A1:A7)', '範囲の外までまとめて'],
    ['=SUM(A1:A5)', 'A4:A5', -3, 0, '=SUM(A1:A3)', '反対の端にかぶせる。A3は残る'],
    ['=SUM(A1:B5)', 'A5:B5', 2, 0, '=SUM(A1:B7)', '2列とも'],
    ['=SUM(A1:B5)', 'B5', 2, 0, '=SUM(A1:B5)', '角だけ'],
    ['=SUM(A1:B5)', 'B1:B5', 0, 1, '=SUM(A1:C5)', '右の列'],
    ['=SUM($A$5:$A$1)', 'A5', 2, 0, '=SUM($A$7:$A$1)', '逆に書いた範囲と $'],
    ['=SUM(A5:B1)', 'A5:B5', 2, 0, '=SUM(A7:B1)', '角が逆の範囲'],
    ['=SUM(A1:A5)+A5', 'A5', 2, 0, '=SUM(A1:A7)+A7', '1つのセルの番地も'],
  ]) assert.equal(followFormula(formula, at(source), rows, cols), want, `${why} ${formula}`);
});

test('範囲の端の切り取り：答えも合い、1回で取り消せる', () => {
  const t = start({ A1: '1', A2: '2', A3: '3', A4: '4', A5: '5', C1: '=SUM(A1:A5)' });
  undoable(t, () => t.move('A5', 'A7'));
  assert.deepEqual([t.formula('C1'), t.get('C1')], ['=SUM(A1:A7)', '15']);
  undoable(t, () => t.move('A3', 'E9'));
  assert.deepEqual([t.formula('C1'), t.get('C1')], ['=SUM(A1:A7)', '12']);
});

test('切り取り：式はそのままで、読んでいた式が移動先を追う。1回で取り消せる', () => {
  const t = start({ B2: '480', C2: '120', D2: '=B2*C2', D3: '=D2+1', D4: '=SUM(D2:D3)' });
  undoable(t, () => t.move('D2', 'F9'));
  assert.deepEqual([t.formula('D2'), t.formula('F9'), t.formula('D3')], [null, '=B2*C2', '=F9+1']);
  assert.deepEqual([t.get('F9'), t.get('D3'), t.formula('D4')], ['57600', '57601', '=SUM(D2:D3)']);
  undoable(t, () => t.move('B2:C2', 'B3'));
  assert.deepEqual([t.formula('F9'), t.get('F9')], ['=B3*C3', '57600']);
});

test('切り取り：いっしょに動く式も、動いたセルを追う', () => {
  const t = start({ A1: '5', B1: '=A1+C1', C1: '1' });
  undoable(t, () => t.move('A1:B1', 'A2'));
  assert.deepEqual([t.formula('B2'), t.get('B2')], ['=A2+C1', '6']);
});

test('切り取り：元と先が重なっても崩れない', () => {
  const t = start({ A1: '1', A2: '2', H1: '=A1', H2: '=A2', H3: '=A3', H4: '=SUM(A1:A3)' });
  undoable(t, () => t.move('A1:A2', 'A2'));
  assert.deepEqual(['A1', 'A2', 'A3'].map(t.get), ['', '1', '2']);
  assert.deepEqual(['H1', 'H2', 'H3', 'H4'].map(t.formula), ['=A2', '=A3', '=A3', '=SUM(A2:A3)']);
});

test('切り取り：同じ所へ貼れば、何も変わらない', () => {
  const t = start({ A1: '1', B1: '=A1' });
  const count = t.history.undos.length;
  t.move('A1:B1', 'A1');
  assert.equal(t.history.undos.length, count);
  assert.equal(t.formula('B1'), '=A1');
});

test('切り取りを取り消したとき、見せるのは動かした所だけ', () => {
  const t = start({ A1: '1', H20: '=A1' });
  t.move('A1', 'B2');
  assert.deepEqual({ ...t.history.undo().range }, box(0, 0, 1, 1));
  assert.deepEqual({ ...t.history.redo().range }, box(0, 0, 1, 1));
  t.move('C3', 'C4'); // 空のセルだけなら、取り消すものもない
  t.type('H21', '=C3');
  t.move('C3', 'C4');
  assert.equal(t.formula('H21'), '=C4', '空のセルも追う');
  assert.deepEqual({ ...t.history.undo().range }, box(20, 7), 'つられて直した式しかなければ、それを見せる');
});

test('式の中の #REF! は、そのままエラーになり、直し方が出る', () => {
  const t = start({ A1: '=#REF!+1', A2: '=SUM(1,#ref!)', A3: '=COUNT(#REF!)', A4: '=#DIV/0!' });
  assert.deepEqual(['A1', 'A2', 'A3', 'A4'].map(t.get), ['#REF!', '#REF!', '0', '#DIV/0!']);
  const why = (text) => {
    const { message, start, end } = explainError(inspectFormula(text, () => null));
    return [text.slice(start, end), message];
  };
  assert.deepEqual(why('=#REF!+1'), ['#REF!', '読んでいたセルが、行や列やシートごと消えたか、表の外へ出たので、番地がなくなりました。「#REF!」を、正しい番地に書き直してください']);
  assert.match(why('=1+#DIV/0!')[1], /エラーの記号/);
  assert.throws(() => readCell('=#あ'), /「#」/);
});

test('ずれて長くなった式も、落ちずに計算できる', () => {
  const text = `=${'A1+'.repeat(2700)}A1`;
  const t = start({ A1: '1', B1: text });
  t.copy('B1', 'B9001');
  assert.ok(t.formula('B9001').length > MAX_FORMULA);
  assert.equal(t.get('B9001'), '0');
  assert.ok(inspectFormula(t.formula('B9001'), () => null));
});

test('1万個の式を貼っても、切り取っても、待たせない', () => {
  const t = start({ A1: '1', B1: '=A1*2+$A$1' });
  const began = performance.now();
  t.copy('B1', 'B1:B10000');
  t.move('A1:A10000', 'C1');
  const time = performance.now() - began;
  assert.equal(t.formula('B10000'), '=C10000*2+$C$1');
  assert.ok(time < 2000, `${time}ミリ秒`);
});
