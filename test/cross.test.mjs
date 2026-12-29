// シートをまたぐ番地
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, readCell, enterCell, makeCell, toText, copyBlock, pasteCells, runMove, tokenize, parseFormula, readsOf, sheetPrefix, looksIn, rippleOf, keyOf, inspectFormula, explainError, layoutTree, ReadError, ERRORS } = load(
  'Book', 'History', 'readCell', 'enterCell', 'makeCell', 'toText', 'copyBlock', 'pasteCells', 'runMove', 'tokenize', 'parseFormula', 'readsOf', 'sheetPrefix', 'looksIn', 'rippleOf', 'keyOf', 'inspectFormula', 'explainError', 'layoutTree', 'ReadError', 'ERRORS',
);

const at = (name) => {
  const [token] = tokenize(name);
  const { from, to } = token.type === 'range' ? token : { from: token, to: token };
  return { top: from.row, left: from.col, bottom: to.row, right: to.col };
};

/** cells は { シートの名前: { A1: '480' } }。最初の名前が、シート1の代わりになる */
const start = (cells) => {
  const book = new Book();
  const history = new History(book);
  const names = Object.keys(cells);
  history.run({ name: 'renameSheet', sheet: 1, title: names[0] });
  for (const title of names.slice(1)) history.run({ name: 'addSheet', title });
  const run = (name, sheet, rest = {}) => history.run({ name, sheet: book.named(sheet).id, ...rest });
  const type = (sheet, name, text) => run('setCells', sheet, { cells: [[at(name).top, at(name).left, readCell(text)]] });
  for (const sheet of names) for (const [name, text] of Object.entries(cells[sheet])) type(sheet, name, text);
  const get = (sheet, name) => toText(book.named(sheet).get(at(name).top, at(name).left));
  const formula = (sheet, name) => book.named(sheet).getCell(at(name).top, at(name).left)?.formula ?? null;
  const all = () => JSON.stringify(book.sheets.map((s) => [s.id, s.name, [...s.rowInfo], [...s.cellsIn({ top: 0, left: 0, bottom: 9999, right: 99 })].map(([r, c, cell]) => [r, c, cell, toText(s.get(r, c))])]));
  /** 1回で元に戻り、やり直しで同じになる */
  const there = (act) => {
    const before = all();
    const count = history.undos.length;
    act();
    const after = all();
    assert.equal(history.undos.length, count + 1, '取り消しは1回分');
    for (let i = 0; i < 2; i++) {
      history.undo();
      assert.equal(all(), before, '取り消し');
      history.redo();
      assert.equal(all(), after, 'やり直し');
    }
  };
  const move = (from, source, to, target) => runMove(history, book.named(from), at(source), at(target), book.named(to));
  const report = (sheet, name) => {
    const s = book.named(sheet);
    const { top, left } = at(name);
    return inspectFormula(s.getCell(top, left).formula, s.read, s.loopOf(top, left));
  };
  const why = (sheet, name) => {
    const r = report(sheet, name);
    const reason = explainError(r);
    return reason && [r.text.slice(reason.start, reason.end), reason.message];
  };
  return { book, history, run, type, get, formula, there, move, report, why };
};

// ---- 読む ----

test('シートの名前つきの番地を読む', () => {
  const read = (text) => tokenize(text, 1).map((t) => [t.type, t.sheet ?? null, text.slice(t.start, t.end)]);
  for (const [text, want] of [
    ['=売上!B2', [['cell', '売上', '売上!B2']]],
    ["='4月 売上'!B2", [['cell', '4月 売上', "'4月 売上'!B2"]]],
    ['=売上!B2:B9', [['range', '売上', '売上!B2:B9']]],
    ['=4月!$B$2', [['cell', '4月', '4月!$B$2']]],
    ['=A1!B2', [['cell', 'A1', 'A1!B2']]],
    ["='o''clock'!A1", [['cell', "o'clock", "'o''clock'!A1"]]],
    ['=売上！Ｂ２：Ｂ９', [['range', '売上', '売上！Ｂ２：Ｂ９']]],
    ['=‘4月 売上’!B2', [['cell', '4月 売上', '‘4月 売上’!B2']]],
    ['=ＡＢ!B2', [['cell', 'ＡＢ', 'ＡＢ!B2']]],
    ['=売上!#REF!', [['error', null, '売上!#REF!']]],
    ['=1+売上!B2', [['number', null, '1'], ['op', null, '+'], ['cell', '売上', '売上!B2']]],
    ['="売上!B2"', [['string', null, '"売上!B2"']]],
    ['=B2', [['cell', null, 'B2']]],
  ]) assert.deepEqual(read(text), want, text);
});

test('読めない書き方は、場所と理由が出る', () => {
  for (const [text, part, message] of [
    ['=売上!', '売上!', /番地がありません/], ['=売上!単価', '売上!', /番地がありません/], ["='4月 売上!B2", "'4月 売上!B2", /閉じる「'」/],
    ["='4月 売上'", "'4月 売上'", /「!」/], ["=''!A1", "''!", /名前が空/], ['=!A1', '!', /売上!B2/],
  ]) {
    assert.throws(() => parseFormula(text), (e) => {
      assert.ok(e instanceof ReadError, String(e));
      assert.equal(text.slice(e.start, e.end), part, text);
      assert.match(e.message, message);
      return true;
    });
  }
});

test('式に書く名前は、要るときだけ囲む。書いたものは、読むと元の名前に戻る', () => {
  for (const [name, want] of [
    ['売上', '売上!'], ['Sales_1.x', 'Sales_1.x!'], ['4月 売上', "'4月 売上'!"], ['4月', "'4月'!"], ["o'clock", "'o''clock'!"], ['A1', "'A1'!"], ['Ａ１', "'Ａ１'!"], ['売上(1)', "'売上(1)'!"],
    ['売上（1）', "'売上（1）'!"], ['R1C1', "'R1C1'!"], ['c', "'c'!"], ['TRUE', "'TRUE'!"], ['ー', "'ー'!"], ['a-b', "'a-b'!"], ['’24', "'’24'!"], ['a＇b', "'a＇b'!"],
  ]) {
    assert.equal(sheetPrefix(name), want);
    const [token] = tokenize(`${want}B2`);
    assert.deepEqual([token.type, token.sheet, token.row, token.col], ['cell', name, 1, 1], name);
  }
});

// ---- 計算 ----

test('ほかのシートを読み、元を変えると答えも変わる', () => {
  const t = start({ 集計: { A1: '=売上!B2', A2: "='4月 売上'!B2*2", A3: '=SUM(売上!B2:B9)', A4: '=A3+売上!C1', A5: '=集計!A1', A6: '=sales!A1' }, 売上: { B2: '10', B9: '5', C1: '=B2+1' }, '4月 売上': { B2: '7' }, Sales: { A1: '3' } });
  const read = () => ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'].map((name) => t.get('集計', name));
  assert.deepEqual(read(), ['10', '14', '15', '26', '10', '3']);
  t.type('売上', 'B2', '100');
  t.type('4月 売上', 'B2', '1');
  assert.deepEqual(read(), ['100', '2', '105', '206', '100', '3']);
  t.type('集計', 'B2', '999');
  assert.deepEqual(read(), ['100', '2', '105', '206', '100', '3'], '同じ番地でも、別のシートなら関係ない');
  t.history.undo();
  t.history.undo();
  t.history.undo();
  assert.deepEqual(read(), ['10', '14', '15', '26', '10', '3']);
  t.type('売上', 'B5', '1');
  assert.equal(t.get('集計', 'A3'), '16', '範囲の中の、空だったセル');
});

test('変わっていないシートの答えは、計算し直さない', () => {
  const t = start({ 集計: { A1: '=売上!A1', A2: '=A3', A3: '1' }, 売上: { A1: '1', A2: '=A3' } });
  t.get('集計', 'A1');
  t.get('集計', 'A2');
  t.get('売上', 'A2');
  const { answers } = t.book;
  t.type('売上', 'A1', '2');
  answers.settle();
  assert.equal(answers.results.size, 2);
  assert.equal(t.get('集計', 'A1'), '2');
});

test('ないシートは #REF! になり、理由が出る。その名前のシートができると読める', () => {
  const t = start({ 集計: { A1: '=売上!B2', A2: '=SUM(売上!B2:B3)', A3: '=COUNTA(売上!A1:B3)', A4: '=1+A1' } });
  assert.deepEqual(['A1', 'A2', 'A3', 'A4'].map((n) => t.get('集計', n)), ['#REF!', '#REF!', '1', '#REF!']);
  assert.deepEqual(t.why('集計', 'A1'), ['売上!B2', '「売上」というシートはありません。シートの名前を確かめてください']);
  assert.deepEqual(t.why('集計', 'A2')[0], '売上!B2:B3');
  assert.match(t.why('集計', 'A2')[1], /「売上」というシートはありません/);
  assert.match(t.why('集計', 'A4')[1], /^A1 のエラー/);
  t.there(() => t.history.run({ name: 'addSheet', title: '売上' }));
  assert.deepEqual([t.formula('集計', 'A1'), t.get('集計', 'A1')], ['=売上!B2', '0']);
  t.type('売上', 'B2', '4');
  assert.deepEqual([t.get('集計', 'A1'), t.get('集計', 'A2')], ['4', '4']);
  t.history.undo();
  t.history.undo();
  assert.deepEqual([t.formula('集計', 'A1'), t.get('集計', 'A1')], ['=売上!B2', '#REF!'], '足す前に書いた式は、取り消しても残る');
});

test('ほかのシートのエラーは、シートの名前つきで説明する', () => {
  const t = start({ 集計: { A1: "='4月 売上'!B2", A2: "=SUM('4月 売上'!B1:B3)", A3: '=売上!A20000' }, '4月 売上': { B2: '=1/0' }, 売上: {} });
  assert.deepEqual(t.why('集計', 'A1'), ["'4月 売上'!B2", "'4月 売上'!B2 のエラー（#DIV/0!）が伝わっています。'4月 売上'!B2 を直すと、ここも直ります"]);
  assert.match(t.why('集計', 'A2')[1], /^'4月 売上'!B2 のエラー/);
  assert.match(t.why('集計', 'A3')[1], /「売上!A20000」は表の外です/);
  assert.equal(layoutTree(t.report('集計', 'A1')).nodes[0].label, "'4月 売上'!B2");
});

test('シートをまたぐ輪を見つけ、道を見せる', () => {
  const t = start({ 集計: { A1: '=売上!B1', A2: '=A1', B1: '=集計!B1' }, 売上: { B1: '=C1+1', C1: '=SUM(集計!A1:A1)', D1: '=D2', D2: '5' } });
  assert.deepEqual([t.get('集計', 'A1'), t.get('売上', 'B1'), t.get('売上', 'C1'), t.get('集計', 'A2'), t.get('売上', 'D1')], ['#循環!', '#循環!', '#循環!', '#循環!', '5']);
  assert.deepEqual(t.why('集計', 'A1'), ['売上!B1', '番地が輪になっています（A1 → 売上!B1 → 売上!C1 → A1）。いつまでも答えが出ないので、どれか1つを直して、輪を切ってください']);
  assert.deepEqual(t.why('売上', 'C1')[0], '集計!A1:A1');
  assert.match(t.why('売上', 'C1')[1], /（C1 → 集計!A1 → B1 → C1）/);
  assert.match(t.why('集計', 'B1')[1], /^B1 の式が、B1 自身を使っています/);
  assert.match(t.why('集計', 'A2')[1], /^A1 のエラー/);
  t.type('売上', 'C1', '1');
  assert.deepEqual([t.get('集計', 'A1'), t.get('集計', 'A2')], ['2', '2']);
});

test('交互に1万個つながっても落ちない', () => {
  const t = start({ a: {}, b: {} });
  const N = 10000;
  t.run('setCells', 'a', { cells: Array.from({ length: N - 1 }, (_, i) => [i, 0, makeCell(null, `=b!A${i + 1}+1`)]) });
  t.run('setCells', 'b', { cells: Array.from({ length: N - 1 }, (_, i) => [i, 0, makeCell(null, `=a!A${i + 2}+1`)]) });
  assert.equal(t.get('a', 'A1'), String(2 * (N - 1)));
  t.type('a', `A${N}`, '=a!A1');
  assert.equal(t.get('b', 'A1'), '#循環!');
});

test('読む所は、シートごとに分かれる', () => {
  const t = start({ a: { A1: '=B1+b!B1+SUM(b!A1:A2)+なし!A1' }, b: {} });
  const { cells, ranges } = readsOf(parseFormula('=B1+b!B1+SUM(b!A1:A2)+なし!A1'), t.book.named('a'));
  assert.deepEqual([...cells], [t.book.named('a').keyOf(0, 1), t.book.named('b').keyOf(0, 1)]);
  assert.deepEqual(ranges.map(({ top, bottom }) => [top, bottom]), [[t.book.named('b').base, t.book.named('b').base + 1]]);
});

// ---- シートの操作 ----

test('名前を変えると、全シートの式が直る', () => {
  const t = start({ 集計: { A1: '=売上!B2 + SUM( 売上！B2:B3 )', A2: "='売上'!$B$2&\"売上!B2\"", A3: '=B1', A4: '=売上2!A1' }, 売上: { B2: '3', B4: '=売上!B2+B2' } });
  t.there(() => t.run('renameSheet', '売上', { title: '4月 売上' }));
  assert.deepEqual(['A1', 'A2', 'A3', 'A4'].map((n) => t.formula('集計', n)), ["='4月 売上'!B2 + SUM( '4月 売上'!B2:B3 )", "='4月 売上'!$B$2&\"売上!B2\"", '=B1', '=売上2!A1']);
  assert.deepEqual([t.formula('4月 売上', 'B4'), t.get('4月 売上', 'B4'), t.get('集計', 'A1')], ["='4月 売上'!B2+B2", '6', '6']);
});

test('なかった名前に変えて取り消しても、前からあった式は変わらない', () => {
  const t = start({ 集計: { A1: '=売上!A1', A2: '=表!A1' }, 表: { A1: '8' } });
  t.there(() => t.run('renameSheet', '表', { title: '売上' }));
  assert.deepEqual([t.get('集計', 'A1'), t.get('集計', 'A2'), t.formula('集計', 'A2')], ['8', '8', '=売上!A1']);
  t.history.undo();
  assert.deepEqual([t.formula('集計', 'A1'), t.formula('集計', 'A2')], ['=売上!A1', '=表!A1']);
});

test('消すと #REF! になり、取り消すと戻る', () => {
  const t = start({ 集計: { A1: '=売上!B2+1', A2: '=SUM(売上!B2:B9,1)', A3: '=A1', A4: '=集計!A5', A5: '2' }, 売上: { B2: '3', B3: '=集計!A5' } });
  t.there(() => t.run('deleteSheet', '売上'));
  assert.deepEqual(['A1', 'A2', 'A4'].map((n) => t.formula('集計', n)), ['=#REF!+1', '=SUM(#REF!,1)', '=集計!A5']);
  assert.deepEqual(['A1', 'A2', 'A3', 'A4'].map((n) => t.get('集計', n)), ['#REF!', '#REF!', '#REF!', '2']);
  assert.match(t.why('集計', 'A1')[1], /シートごと消えたか/);
  t.history.undo();
  t.type('集計', 'A5', '9');
  assert.equal(t.get('集計', 'A2'), '13');
  assert.equal(t.get('売上', 'B3'), '9', '戻ったシートの式も、つながっている');
});

test('並べ替えても、答えは変わらない', () => {
  const t = start({ 集計: { A1: '=売上!A1' }, 売上: { A1: '1' } });
  t.there(() => t.run('moveSheet', '売上', { at: 0 }));
  t.type('売上', 'A1', '2');
  assert.equal(t.get('集計', 'A1'), '2');
});

// ---- 行と列 ----

test('行や列を足すか消すと、ほかのシートの式も直る。同じ番地でも、別のシートを指すものは変えない', () => {
  const t = start({ 集計: { A1: '=売上!B5', A2: '=SUM(売上!B2:B5)', A3: '=B5', A4: '=売上!A1', A9: '=売上!C5' }, 売上: { B2: '1', B5: '2', C5: '3', D1: '=集計!A9+B5+売上!B5' } });
  t.there(() => t.run('insertRows', '売上', { at: 3, count: 2 }));
  const read = (...names) => names.map((n) => t.formula('集計', n));
  assert.deepEqual(read('A1', 'A2', 'A3', 'A4', 'A9'), ['=売上!B7', '=SUM(売上!B2:B7)', '=B5', '=売上!A1', '=売上!C7']);
  assert.equal(t.formula('売上', 'D1'), '=集計!A9+B7+売上!B7');
  t.type('売上', 'B4', '10');
  assert.equal(t.get('集計', 'A2'), '13');
  t.there(() => t.run('deleteCols', '売上', { at: 2, count: 1 }));
  assert.deepEqual(read('A1', 'A9'), ['=売上!B7', '=#REF!']);
  t.there(() => t.run('deleteRows', '集計', { at: 5, count: 1 }));
  assert.equal(t.formula('売上', 'C1'), '=集計!A8+B7+売上!B7');
  assert.deepEqual(read('A1'), ['=売上!B7'], '自分のシートの行を消しても、よそを指す番地は変わらない');
});

test('式の文字が変わらない、ほかのシートの式も、新しい答えになる', () => {
  const t = start({ 集計: { A1: '=SUM(売上!A1:A10000)', A2: '=売上!A1' }, 売上: { A1: '1', A2: '2' } });
  assert.equal(t.get('集計', 'A1'), '3');
  t.run('insertRows', '売上', { at: 1, count: 1 });
  t.type('売上', 'A2', '5');
  assert.deepEqual([t.formula('集計', 'A1'), t.get('集計', 'A1'), t.get('集計', 'A2')], ['=SUM(売上!A1:A10000)', '8', '1']);
  const u = start({ 集計: { A1: '=売上!A1' }, 売上: { A1: '=A3', A3: '1', A4: '2' } });
  u.get('集計', 'A1');
  u.run('deleteRows', '売上', { at: 2, count: 1 });
  assert.equal(u.get('集計', 'A1'), '#REF!', '読んでいたセルの式だけが変わったとき');
});

// ---- コピーと切り取り ----

test('コピーでは、シートの名前はそのままで、番地がずれる', () => {
  const t = start({ 集計: { A1: '=売上!B2+売上!$B$2+C1' }, 売上: {} });
  const [a, b] = t.book.sheets;
  const block = copyBlock(a, at('A1'));
  t.run('setCells', '売上', { cells: pasteCells(b, block, at('B3'), at('A1')) });
  assert.equal(t.formula('売上', 'B3'), '=売上!C4+売上!$B$2+D3');
});

test('切り取って別のシートへ動かすと、全シートの式が追いかける', () => {
  const t = start({
    売上: { A1: '1', A2: '=A1+C1+売上!C1+別!A1+集計!A9', B9: '=A1+SUM(A1:A2)+SUM(A1:A3)', C1: '5' },
    集計: { A1: '=売上!A1', A2: '=SUM(売上!A1:A2)', A9: '100', D9: '=D3' },
    別: { A1: '=売上!A2+集計!A1+売上!C1' },
  });
  t.type('別', 'A1', '7');
  t.type('別', 'A2', '=売上!A2+集計!D4+売上!C1');
  t.there(() => t.move('売上', 'A1:A2', '集計', 'D3'));
  assert.deepEqual([t.formula('売上', 'A1'), t.formula('売上', 'A2')], [null, null]);
  assert.equal(t.formula('集計', 'D4'), '=D3+売上!C1+売上!C1+別!A1+集計!A9');
  assert.equal(t.formula('売上', 'B9'), '=集計!D3+SUM(集計!D3:D4)+SUM(A1:A3)');
  assert.deepEqual([t.formula('集計', 'A1'), t.formula('集計', 'A2'), t.formula('集計', 'D9')], ['=集計!D3', '=SUM(集計!D3:D4)', '=D3']);
  assert.equal(t.formula('別', 'A2'), '=集計!D4+集計!D4+売上!C1');
  assert.deepEqual([t.get('集計', 'D4'), t.get('集計', 'A2'), t.get('別', 'A2')], ['118', '119', '241']);
});

test('同じシートの中で動かしても、ほかのシートの式が追いかける', () => {
  const t = start({ 売上: { A1: '1', A5: '2' }, 集計: { B1: '=売上!A1', B2: '=SUM(売上!A1:A5)', B3: '=A1', B4: '=A5' } });
  t.there(() => t.move('売上', 'A5', '売上', 'A7'));
  assert.deepEqual(['B1', 'B2', 'B3', 'B4'].map((n) => t.formula('集計', n)), ['=売上!A1', '=SUM(売上!A1:A7)', '=A1', '=A5']);
  t.there(() => t.move('売上', 'A1', '売上', 'C3'));
  assert.deepEqual([t.formula('集計', 'B1'), t.formula('集計', 'B2')], ['=売上!C3', '=SUM(売上!A1:A7)']);
});

test('同じ番地のまま、別のシートへ動かす。書式も動く', () => {
  const t = start({ 売上: { A1: '1', B1: '=A1' }, 集計: { A1: '9' } });
  t.run('setStyle', '売上', { range: at('A1'), style: { bold: true } });
  t.there(() => t.move('売上', 'A1', '集計', 'A1'));
  assert.deepEqual([t.get('売上', 'A1'), t.get('集計', 'A1'), t.formula('売上', 'B1')], ['', '1', '=集計!A1']);
  assert.deepEqual(t.book.sheets.map((s) => s.styleAt(0, 0).bold), [false, true]);
});

test('切り取りを取り消すと元のシート、やり直すと動いた先のシートを見せる', () => {
  const t = start({ 売上: { A1: '1' }, 集計: { A5: '=売上!A1' }, 別: { A1: '=売上!A1' } });
  t.move('売上', 'A1', '集計', 'C3');
  assert.deepEqual(t.history.undo(), { sheet: 1, range: at('A1') });
  assert.deepEqual(t.history.redo(), { sheet: 2, range: at('C3') });
});

// ---- 画面のための部品 ----

test('日付の表示形式は、ほかのシートからも引き継ぐ', () => {
  const t = start({ 集計: {}, 売上: {} });
  const [a, b] = t.book.sheets;
  t.run('setCells', '売上', { cells: [[0, 0, enterCell(b, 0, 0, '2027/1/4')]] });
  t.run('setCells', '集計', { cells: [[0, 0, enterCell(a, 0, 0, '=売上!A1+1')], [1, 0, enterCell(a, 1, 0, '=なし!A1')]] });
  assert.equal(a.textAt(0, 0), '2027/1/5');
});

test('確定の動きは、2枚目のシートでも、つながった順に伝わる', () => {
  const t = start({ 集計: { A1: '1' }, 売上: { A1: '1', B1: '=A1', C1: '=B1', D1: '=集計!A1' } });
  const sheet = t.book.named('売上');
  const view = { top: 0, left: 0, bottom: 20, right: 9 };
  const before = looksIn(sheet, view);
  t.type('売上', 'A1', '2');
  const moving = rippleOf(sheet, view, before, [keyOf(0, 0)]);
  assert.deepEqual([...moving].map(([key, { step, from }]) => [key, step, from]).sort((a, b) => a[0] - b[0]), [[0, 0, null], [1, 1, 0], [2, 2, 1]]);
});

test('でたらめに操作しても、答えは、最初から計算し直したものと同じ。取り消すと全部戻る', () => {
  let seed = 11;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const names = ['a', '4 b', 'c'];
  const t = start({ a: {}, '4 b': {}, c: {} });
  const all = () => JSON.stringify(t.book.sheets.map((s) => [s.name, [...s.cellsIn({ top: 0, left: 0, bottom: 40, right: 20 })].map(([r, c, cell]) => [r, c, cell.formula, toText(s.get(r, c))])]));
  const first = all();
  const count = t.history.undos.length;
  const cell = () => `${'ABCD'[pick(4)]}${pick(6) + 1}`;
  const ref = () => ['', 'a!', "'4 b'!", 'c!'][pick(4)] + cell();
  for (let i = 0; i < 90; i++) {
    const { id, name } = t.book.sheets[pick(t.book.sheets.length)];
    const run = (command, rest) => t.history.run({ name: command, sheet: id, ...rest });
    const kind = pick(12);
    if (kind < 6) t.type(name, cell(), [String(pick(50)), `=${ref()}+1`, `=SUM(${ref()}:${cell()})+${ref()}`][pick(3)]);
    else if (kind === 6) run('insertRows', { at: pick(5), count: 1 });
    else if (kind === 7) run('deleteRows', { at: pick(5), count: 1 });
    else if (kind === 8) run('deleteCols', { at: pick(4), count: 1 });
    else if (kind === 9) t.move(name, cell(), t.book.sheets[pick(t.book.sheets.length)].name, cell());
    else if (kind === 10 && t.book.sheets.length > 1) run('deleteSheet');
    else {
      const free = names.find((n) => !t.book.named(n));
      if (free) t.history.run({ name: 'addSheet', title: free });
    }
    const now = all();
    t.book.relink();
    assert.equal(now, all(), `${i}回目`);
  }
  while (t.history.undos.length > count) {
    t.history.undo();
    const now = all();
    t.book.relink();
    assert.equal(now, all(), '取り消しの途中');
  }
  assert.equal(all(), first);
});
