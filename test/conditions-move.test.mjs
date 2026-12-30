import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, enterCell, lookAt, tokenize, copyBlock, pasteRange, pasteChange, runMove, clearedRules, withoutRange, joinedRanges, rangesText, typedRanges, ruleText, ruleFields, typedRule, NEW_RULES } = load(
  'Book', 'History', 'enterCell', 'lookAt', 'tokenize', 'copyBlock', 'pasteRange', 'pasteChange', 'runMove', 'clearedRules', 'withoutRange', 'joinedRanges', 'rangesText', 'typedRanges', 'ruleText', 'ruleFields', 'typedRule', 'NEW_RULES',
);
const RED = '#ff0000';
const BLUE = '#0000ff';
const all = (text) => typedRanges(text).ranges;
const at = (text) => all(text)[0];

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more, to = sheet) => history.run({ name, sheet: to.id, ...more });
  const list = (of = sheet) => of.rules.map((rule) => [rangesText(rule.ranges), ...(rule.values ?? [])].join(' '));
  const t = {
    book, history, sheet, run, list,
    type: (place, text, to = sheet) => {
      const { top, left } = at(place);
      run('setCells', { cells: [[top, left, enterCell(to, top, left, text)]] }, to);
    },
    rules: (...rules) => run('setRules', { rules }),
    /** 取り消し1回で戻り、やり直せること */
    once: (act) => {
      const state = () => JSON.stringify(book.sheets.map((each) => [each.rules, [...each.cellsIn(at('A1:Z60'))]]));
      const before = state();
      const count = history.undos.length;
      act();
      const after = state();
      assert.equal(history.undos.length, count + 1);
      history.undo();
      assert.equal(state(), before);
      history.redo();
      assert.equal(state(), after);
    },
    copy: (from, to, target = sheet) => {
      const block = copyBlock(sheet, at(from));
      const range = pasteRange(block, at(to));
      t.once(() => run('changeMerges', pasteChange(target, block, range, at(from)), target));
    },
    move: (from, to, target = sheet) => t.once(() => runMove(history, sheet, at(from), at(to), target)),
    hits: (range, of = sheet) => {
      const { top, left, bottom, right } = at(range);
      const out = [];
      for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) if (lookAt(of, row, col).fill === RED) out.push(rangesText([{ top: row, left: col, bottom: row, right: col }]));
      return out.join();
    },
  };
  return t;
}
const over = (ranges, value = '=10', style = { fill: RED }) => ({ kind: 'cell', op: '>', values: [value], ranges: all(ranges), style });
const top = (ranges, count = 1) => ({ kind: 'rank', op: 'top', count, ranges: all(ranges), style: { fill: RED } });

test('範囲をくり抜く、つなげる', () => {
  assert.equal(rangesText(withoutRange(all('B2:D4'), at('C3'))), 'B2:D2, B3, D3, B4:D4');
  assert.equal(rangesText(withoutRange(all('B2:D4'), at('A1:Z9'))), '');
  const far = all('B2:D4');
  assert.equal(withoutRange(far, at('F1')), far);
  assert.equal(rangesText(joinedRanges(all('A1:A3, A4, B1:B4, D1'))), 'D1, A1:B4'.split(', ').reverse().join(', '));
});

test('コピーして貼ると、条件も付く。同じ条件は1つのまま', () => {
  const t = setup();
  t.rules(over('A1:A3'));
  for (const place of ['A1', 'C5']) t.type(place, '50');
  t.copy('A1:A3', 'C1');
  assert.deepEqual(t.list(), ['A1:A3, C1:C3 =10']);
  t.copy('A1', 'A4:A9');
  assert.deepEqual(t.list(), ['C1:C3, A1:A9 =10']);
  assert.equal(t.hits('A1:D9'), 'A1,C1,A4,A5,A6,A7,A8,A9');
  t.copy('F1', 'A2');
  assert.deepEqual(t.list(), ['C1:C3, A1, A3:A9 =10'], '条件のないセルを貼ると、先の条件は消える');
});

test('四角を繰り返して貼ると、しま模様の所にだけ付く', () => {
  const t = setup();
  t.rules(over('A1:B1'), over('B2', '=5'));
  t.copy('A1:B2', 'D1:G4');
  assert.deepEqual(t.list(), ['A1:B1, D1:G1, D3:G3 =10', 'B2, E2, G2, E4, G4 =5']);
});

test('$ のない番地は、コピーした先から見た所を指す', () => {
  const t = setup();
  t.rules(over('B2:B5', '=A2'), over('B2:B5', '=$F$1', { color: BLUE }));
  t.copy('B2:B5', 'D3');
  assert.deepEqual(t.list(), ['B2:B5, D3:D6 =A2', 'B2:B5, D3:D6 =$F$1']);
  t.copy('B5', 'A1');
  assert.deepEqual(t.list(), ['A1 =#REF!', 'B2:B5, D3:D6 =A2', 'B2:B5, D3:D6, A1 =$F$1'], '左に何もない所へ貼っても、元の条件は壊れない');
});

test('ほかのシートへ貼ると、そこに条件ができる。強さの順は同じ', () => {
  const t = setup();
  t.run('addSheet', { title: '別' });
  const other = t.book.named('別');
  t.rules(over('A1:A3', '=1'), over('A1:A3', '=2', { color: BLUE }), top('A1:A3'));
  t.run('setRules', { rules: [over('F1', '=2', { color: BLUE }), over('F1', '=9')] }, other);
  t.copy('A1:A2', 'B2', other);
  assert.deepEqual(t.list(other), ['B2:B3 =1', 'F1, B2:B3 =2', 'B2:B3', 'F1 =9']);
  t.copy('A1:A2', 'F1', other);
  assert.deepEqual(t.list(other), ['B2:B3, F1:F2 =1', 'B2:B3, F1:F2 =2', 'F1:F2', 'B2:B3']);
  assert.equal(t.list().length, 3);
});

test('順位と重なりは、写した元の条件にだけつながる', () => {
  const t = setup();
  t.rules(top('A1:A3'), top('B1:B3'));
  t.copy('B1:B3', 'D1');
  assert.deepEqual(t.list(), ['A1:A3', 'B1:B3, D1:D3']);
  t.run('fill', { source: at('A1:A3'), range: at('A1:A9') });
  assert.deepEqual(t.list(), ['A1:A9', 'B1:B3, D1:D3']);
});

test('切り取ると、条件も動く。読む番地は、動いたセルだけを追いかける', () => {
  const t = setup();
  t.rules(over('B2:B5', '=$F$1'), over('B2:B5', '=A2', { color: BLUE }));
  for (const place of ['A2', 'A3', 'F1']) t.type(place, '1');
  t.move('B2:B5', 'D3');
  assert.deepEqual(t.list(), ['D3:D6 =$F$1', 'D3:D6 =A2']);
  t.move('A2:A5', 'H2');
  assert.deepEqual(t.list(), ['D3:D6 =$F$1', 'D3:D6 =H2'], '読む列が全部動いた');
  t.move('H2:H3', 'J2');
  assert.deepEqual(t.list()[1], 'D3:D6 =H2', '一部だけでは、1つの条件のまま直せない');
  t.move('F1', 'F9');
  assert.deepEqual(t.list()[0], 'D3:D6 =$F$9');
  t.move('D3:D4', 'A1');
  assert.deepEqual(t.list(), ['D5:D6, A1:A2 =$F$9', 'A1:A2 =H2', 'D5:D6 =H4']);
});

test('上のセルと比べる条件は、まとめて動かしても、上のセルと比べる', () => {
  const t = setup();
  t.rules(over('A2:A5', '=A1'));
  t.move('A2:A5', 'C2');
  assert.deepEqual(t.list(), ['C2:C5 =C1']);
  t.move('C1:C5', 'E3');
  assert.deepEqual(t.list(), ['E4:E7 =E3']);
  t.move('E4', 'G4');
  assert.deepEqual(t.list(), ['G4 =E3', 'E5:E7 =E4'], '1つだけ動かすと、元のセルを見続ける');
});

test('重なる所へ動かしても、先の条件は、動いた条件に替わる', () => {
  const t = setup();
  t.rules(over('A1:A4'), over('A1:B9', '=5', { color: BLUE }));
  t.move('A1:A4', 'A3');
  assert.deepEqual(t.list(), ['A3:A6 =10', 'B1:B6, A7:B9, A3:A6 =5']);
  t.move('H1:H4', 'A3');
  assert.deepEqual(t.list(), ['B1:B6, A7:B9 =5']);
});

test('ほかのシートへ切り取ると、残ったセルを読む番地に、シートの名前が付く', () => {
  const t = setup();
  t.run('addSheet', { title: '別' });
  const other = t.book.named('別');
  t.run('setRules', { rules: [over('A1', '=シート1!$F$1')] }, other);
  t.rules(over('B2:B5', '=$A2'), over('C2:C5', '=B2', { color: BLUE }));
  t.move('B2:B5', 'B2', other);
  assert.deepEqual([t.list(), t.list(other)], [['C2:C5 =別!B2'], ['B2:B5 =シート1!$A2', 'A1 =シート1!$F$1']]);
  t.move('F1', 'F3', other);
  assert.deepEqual(t.list(other), ['B2:B5 =シート1!$A2', 'A1 =別!$F$3']);
  assert.equal(t.history.undo().sheet, other.id);
});

test('動かしても、範囲の端が動けば、数える範囲は伸び縮みする', () => {
  const t = setup();
  t.rules({ kind: 'formula', values: ['=COUNTIF($A$1:$A$5,A1)>1'], ranges: all('A1:A5'), style: { fill: RED } });
  t.move('A5', 'A8');
  assert.deepEqual(t.list(), ['A1:A4, A8 =COUNTIF($A$1:$A$8,A1)>1']);
});

test('オートフィルでも、条件が続く。上と左へ引いても、元の条件は壊れない', () => {
  const t = setup();
  t.rules(over('C5', '=B5'), over('C6', '=1'));
  t.once(() => t.run('fill', { source: at('C5:C6'), range: at('C5:C9') }));
  assert.deepEqual(t.list(), ['C5, C7, C9 =B5', 'C6, C8 =1']);
  t.once(() => t.run('fill', { source: at('C5:C6'), range: at('C2:C6') }));
  assert.deepEqual(t.list(), ['C5, C7, C9, C3 =B3', 'C6, C8, C2, C4 =1']);
  t.once(() => t.run('fill', { source: at('C5'), range: at('A5:C5') }));
  assert.deepEqual(t.list(), ['A5:B5 =#REF!', 'C5, C7, C9, C3 =B3', 'C6, C8, C2, C4 =1']);
});

test('空のセルでも、条件だけが写る。並べ替えと、ほかのソフトの文字では、条件は動かない', () => {
  const t = setup();
  t.rules(over('A1:A3'));
  t.copy('A1:A3', 'E1');
  t.move('E1:E3', 'G1');
  assert.deepEqual(t.list(), ['A1:A3, G1:G3 =10']);
  ['20', '5', '30'].forEach((text, i) => t.type(`A${i + 1}`, text));
  t.run('sortRows', { range: at('A1:A3'), col: 0 });
  assert.deepEqual([t.list(), t.hits('A1:A3')], [['A1:A3, G1:G3 =10'], 'A2,A3']);
  assert.equal(t.history.undo().range.bottom, 1);
});

test('範囲から外す。残りの範囲の式は、同じ所を指す', () => {
  const t = setup();
  t.rules(over('B2:B5', '=A2'));
  t.run('setRules', { rules: clearedRules(t.sheet, at('B1:B3')) });
  assert.deepEqual(t.list(), ['B4:B5 =A4']);
  assert.equal(clearedRules(t.sheet, at('F1')), null);
});

test('長い列でも、待たせない', () => {
  const t = setup();
  t.rules(over('A1'), over('B2'));
  const start = performance.now();
  t.run('fill', { source: at('A1:B2'), range: at('A1:B10000') });
  assert.ok(performance.now() - start < 3000);
  assert.equal(t.sheet.rules.length, 2);
});

const colors = { inks: [{ label: '赤', color: '#b52a1f' }], fills: [{ label: '赤', color: '#f5cbc6' }] };
const formOf = (sheet, rule, ranges) => Object.fromEntries(ruleFields(sheet, rule, ranges, colors).map(({ name, value }) => [name, value]));

test('打ったものが、条件になる', () => {
  const t = setup();
  const make = (label, typed) => {
    const { start } = NEW_RULES.find((each) => each.label === label);
    const { rule, problem } = typedRule(start, { ...formOf(t.sheet, start, all('A1:A5')), ...typed });
    if (problem) return problem;
    t.rules(rule);
    return ruleText(t.sheet, t.sheet.rules[0]);
  };
  assert.equal(make('より大きい', { first: '１，０００' }), '1000 より大きい');
  assert.deepEqual(t.sheet.rules[0].style, { color: '#b52a1f', fill: '#f5cbc6' });
  assert.equal(make('等しい', { first: 'りんご"' }), 'りんご" と等しい');
  assert.equal(make('等しい', { first: '＝$E$1*2' }), '=$E$1*2 と等しい');
  assert.equal(make('2つの値の間', { first: '10%', second: '-5' }), '0.1 と -5 の間');
  assert.equal(make('文字を含む', { text: '株' }), '「株」を含む');
  assert.equal(make('重なる値', {}), '重なっている値');
  assert.equal(make('上位と下位', { op: 'bottom', count: '２０', unit: '%' }), '下位20%');
  assert.equal(make('式で決める', { first: '$A1>5' }), '式 =$A1>5');
  for (const [label, typed, want] of [
    ['より大きい', {}, /値を打って/], ['2つの値の間', { first: '1' }, /値を打って/], ['より大きい', { first: '=1+' }, /式を読めません/], ['文字を含む', {}, /文字を打って/], ['式で決める', { first: ' ' }, /値を打って/],
    ['上位と下位', { count: '0' }, /1000まで/], ['上位と下位', { count: '1.5' }, /整数/], ['上位と下位', { count: '101', unit: '%' }, /100まで/],
    ['重なる値', { ranges: 'りんご' }, /範囲として読めません/], ['重なる値', { ranges: 'A1:ZZ9' }, /表の外/], ['重なる値', { ranges: '' }, /範囲を打って/], ['重なる値', { ranges: '別!A1' }, /範囲として/],
    ['重なる値', { fill: '', color: '' }, /どれかを選んで/],
  ]) assert.match(make(label, typed), want);
});

test('直す欄には、いまの条件が入る。触らずに決めれば、変わらない', () => {
  const t = setup();
  t.run('setStyle', { range: at('B1:B9'), style: { format: 'yyyy/m/d' } });
  const box = { ranges: all('B2:B5, D2') };
  for (const rule of [
    { kind: 'cell', op: 'between', values: ['=46391', '=46400'] }, { kind: 'cell', op: '=', values: ['="りんご"'] }, { kind: 'cell', op: '<>', values: ['="12"'] }, { kind: 'cell', op: '=', values: ['="=A1"'] }, { kind: 'cell', op: '>', values: ['=$E$1'], stops: true },
    { kind: 'cell', op: '=', values: ['=" 空白 "'] }, { kind: 'cell', op: '=', values: ['=""'] }, { kind: 'cell', op: '>', values: ['=-1.5'] }, { kind: 'formula', values: ['=$C2>100'] }, { kind: 'text', op: 'ends', text: '様' }, { kind: 'blank', op: 'not' }, { kind: 'error', op: 'is' },
    { kind: 'repeat', op: 'unique' }, { kind: 'rank', op: 'top', count: 10, percent: true },
  ]) {
    const { ranges, style: _style, ...rest } = { ...rule, ...box };
    for (const style of [{ fill: '#123456', italic: true }, { fill: null, color: null, bold: false }, { bold: true }]) {
      t.rules({ ...rest, ranges, style });
      const [own] = t.sheet.rules;
      const { rule: next, problem } = typedRule(own, formOf(t.sheet, own, own.ranges));
      assert.equal(problem, null);
      assert.deepEqual({ ...next }, { ...own });
    }
  }
  t.rules({ kind: 'cell', op: '>', values: ['=46391'], ...box, style: { bold: true } });
  assert.equal(ruleText(t.sheet, t.sheet.rules[0]), '2027/1/4 より大きい');
});
