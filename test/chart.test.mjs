import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, enterCell, tokenize, chartPlan, chartData, chartScale, chartTitle, ticksOf, tickText, pieProblem, pieSlices, plainNumber, paintChart, runMove, writeXlsx, saveReportOf, MAX_ROWS, DESIGNS, typedRefs } = load(
  'Book', 'History', 'enterCell', 'tokenize', 'chartPlan', 'chartData', 'chartScale', 'chartTitle', 'ticksOf', 'tickText', 'pieProblem', 'pieSlices', 'plainNumber', 'paintChart', 'runMove', 'writeXlsx', 'saveReportOf', 'MAX_ROWS', 'DESIGNS', 'typedRefs',
);

/** 'A1:B2' を範囲にする */
const at = (name) => {
  const [token] = tokenize(name);
  const { from, to } = token.type === 'range' ? token : { from: token, to: token };
  return { top: from.row, left: from.col, bottom: to.row, right: to.col };
};
const SCENE = [
  ['顧客', '単価', '数量', '金額'],
  ['あおば商店', '480', '120', '=B2*C2'], ['港デザイン', '35', '2000', '=B3*C3'], ['北山工務店', '2200', '14', '=B4*C4'],
  ['ひなた書房', '160', '750', '=B5*C5'], ['川辺印刷', '28', '1500', '=B6*C6'], ['みどり園芸', '650', '40', '=B7*C7'],
  ['合計', '', '', '=SUM(D2:D7)'],
];

function setup(rows = SCENE) {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more, to = sheet) => history.run({ name, sheet: to.id, ...more });
  const type = (name, text, to = sheet) => {
    const { top, left } = at(name);
    run('setCells', { cells: [[top, left, enterCell(to, top, left, text)]] }, to);
  };
  rows.forEach((row, r) => row.forEach((text, c) => text && run('setCells', { cells: [[r, c, enterCell(sheet, r, c, text)]] })));
  const plan = (name, active = name.split(':')[0]) => {
    const { top: row, left: col } = at(active);
    return chartPlan(sheet, at(name), { row, col });
  };
  return {
    book, history, sheet, run, type, plan,
    /** 選んだ所のグラフを置く */
    draw(name, to = sheet, refs = plan(name).refs) {
      run('addFloat', { float: { kind: 'chart', type: 'bar', place: { row: 1, col: 6, dx: 0, dy: 0 }, w: 400, h: 300, refs } }, to);
      return () => to.floats[0];
    },
    undoable(action) {
      const whole = () => book.sheets.map(({ name, floats }) => [name, floats]);
      const before = whole();
      const count = history.undos.length;
      action();
      const after = whole();
      assert.equal(history.undos.length, count + 1, '取り消しは1回分');
      for (let i = 0; i < 2; i++) {
        history.undo();
        assert.deepEqual(whole(), before, '取り消し');
        history.redo();
        assert.deepEqual(whole(), after, 'やり直し');
      }
    },
  };
}
const oneSeries = (heading, names, name, values) => ({ heading, names, series: [{ name, values }] });
const AMOUNTS = oneSeries('=A1', '=A2:A7', '=D1', '=D2:D7');

test('場面の表で、金額のセルを1つ選ぶと、合計を除いた金額のグラフになる', () => {
  const t = setup();
  assert.deepEqual(t.plan('D3').refs, AMOUNTS);
  assert.deepEqual(t.plan('D3').range, at('A1:D8'));
  const data = chartData(t.sheet, AMOUNTS);
  assert.deepEqual([data.title, data.problem], ['顧客ごとの金額', null]);
  assert.deepEqual(data.names, ['あおば商店', '港デザイン', '北山工務店', 'ひなた書房', '川辺印刷', 'みどり園芸']);
  assert.deepEqual(data.series, [{ name: '金額', values: [57600, 70000, 30800, 120000, 42000, 26000], texts: ['57,600', '70,000', '30,800', '120,000', '42,000', '26,000'] }]);
  t.type('B2', '500');
  assert.equal(chartData(t.sheet, AMOUNTS).series[0].values[0], 60000);
});

test('選び方ごとの、読む所', () => {
  const t = setup();
  assert.deepEqual(t.plan('D1:D7').refs, AMOUNTS, '1列だけ');
  assert.deepEqual(t.plan('D2:D7').refs, AMOUNTS, '見出しを選ばなくても、すぐ上にあれば使う');
  assert.deepEqual(t.plan(`D1:D${MAX_ROWS}`).refs, AMOUNTS, '列のまるごと');
  const two = [{ name: '=B1', values: '=B2:B7' }, { name: '=C1', values: '=C2:C7' }];
  assert.deepEqual(t.plan('A1:C7').refs, { heading: '=A1', names: '=A2:A7', series: two });
  assert.deepEqual(t.plan('B1:C7').refs, { heading: '=A1', names: '=A2:A7', series: two }, '名前は、左の列から探す');
  assert.equal(t.plan('A3').refs.series.length, 3, '名前のセルなら、全部の数の列');
  assert.equal(chartData(t.sheet, t.plan('A1:C7').refs).title, '顧客ごとの単価と数量');
});

test('見出しや名前がない表、日付や年が名前の表、横に長い表', () => {
  const bare = setup([['3'], ['5'], ['4']]);
  assert.deepEqual(bare.plan('A1:A3').refs, oneSeries(null, null, null, '=A1:A3'));
  const data = chartData(bare.sheet, bare.plan('A1:A3').refs);
  assert.deepEqual([data.title, data.names, data.series[0].name], ['グラフ', ['1', '2', '3'], '数1']);
  const days = setup([['日', '客数'], ['2027/1/4', '10'], ['2027/1/5', '12']]);
  assert.deepEqual(days.plan('A1:B3').refs, oneSeries('=A1', '=A2:A3', '=B1', '=B2:B3'));
  assert.deepEqual(chartData(days.sheet, days.plan('A1:B3').refs).names, ['2027/1/4', '2027/1/5']);
  const years = setup([['', '売上', '費用'], ['2025', '10', '8'], ['2026', '12', '9']]);
  assert.deepEqual(years.plan('A1:C3').refs, { heading: null, names: '=A2:A3', series: [{ name: '=B1', values: '=B2:B3' }, { name: '=C1', values: '=C2:C3' }] });
  const wide = setup([['店', '1月', '2月', '3月'], ['東', '1', '2', '3'], ['西', '4', '5', '6']]);
  const { refs } = wide.plan('A1:D3');
  assert.deepEqual(refs, { heading: null, names: '=B1:D1', series: [{ name: '=A2', values: '=B2:D2' }, { name: '=A3', values: '=B3:D3' }] });
  assert.deepEqual([chartData(wide.sheet, refs).title, chartData(wide.sheet, refs).names], ['東と西', ['1月', '2月', '3月']]);
});

test('グラフにできない所は、理由を返す', () => {
  const t = setup();
  assert.match(t.plan('A2:A7').problem, /数がありません/);
  assert.match(t.plan('J20').problem, /数がありません/);
  const many = setup(Array.from({ length: 9 }, (_, r) => Array.from({ length: 8 }, (_, c) => String(r + c))));
  assert.match(many.plan('A1:H9').problem, /6つまで.*8つ/);
  assert.equal(many.plan('A1:F9').problem, null);
});

test('空、文字、エラーの所は棒がなく、表示形式は棒の数にも付く', () => {
  const t = setup([['a', '10%'], ['b', ''], ['c', '文字'], ['d', '=1/0'], ['e', '-25%']]);
  const data = chartData(t.sheet, oneSeries(null, '=A1:A5', null, '=B1:B5'));
  assert.deepEqual([data.series[0].values, data.series[0].texts, data.format], [[0.1, null, null, null, -0.25], ['10%', '', '', '', '-25%'], '0%']);
  assert.equal(chartData(t.sheet, oneSeries(null, null, null, '=A1:A5')).problem, 'グラフにする数がありません');
  assert.deepEqual([1234.567, 0.33333, 0, -2, 1e-9].map(plainNumber), ['1,234.57', '0.333', '0', '-2', '0.000000001']);
});

test('目盛りは、きりがよく、0 と全部の数を含む', () => {
  const ticks = (...values) => {
    const scale = chartScale({ series: [{ values }] });
    return ticksOf(scale).map((n) => tickText(n, scale.step, null));
  };
  assert.deepEqual(ticks(57600, 120000, null), ['0', '50,000', '100,000', '150,000']);
  assert.deepEqual(ticks(10), ['0', '2.5', '5.0', '7.5', '10.0']);
  assert.deepEqual(ticks(-30, 50), ['-40', '-20', '0', '20', '40', '60']);
  assert.deepEqual(ticks(-5, -8), ['-8', '-6', '-4', '-2', '0']);
  assert.deepEqual(ticks(0, 0), ['0', '1']);
  assert.deepEqual(ticks(0.0003), ['0', '0.0001', '0.0002', '0.0003']);
  for (const values of [[1e300, -1e300], [9e307], [5e-300], [0.1, 0.7], [99.99], [100], [1, 3, 1e6]]) {
    const { low, high, step } = chartScale({ series: [{ values }] });
    assert.ok(low <= Math.min(0, ...values) && high >= Math.max(...values) && (high / step - low / step) <= 8, String(values));
  }
  assert.deepEqual([tickText(0.025, 0.025, '0%'), tickText(-5000, 5000, '"¥"#,##0')], ['2.5%', '-¥5,000']);
});

test('円は、7つ以上なら大きい5つを残して「その他」にまとめる', () => {
  const data = (...values) => ({ names: values.map((_, i) => 'abcdefghij'[i]), series: [{ name: 'n', values, texts: values.map(String) }] });
  const cut = (...values) => pieSlices(data(...values)).map(({ name, items }) => `${name}${items.join('')}`);
  assert.deepEqual(cut(5, 1, 4, 2, 6, 3), ['a0', 'b1', 'c2', 'd3', 'e4', 'f5'], '6つなら、そのまま');
  assert.deepEqual(cut(5, 1, 4, 2, 6, 3, 7), ['a0', 'c2', 'e4', 'f5', 'g6', 'その他13']);
  assert.deepEqual(cut(5, 0, 4, null, 6, 3, 7), ['a0', 'c2', 'e4', 'f5', 'g6'], '0 と空は数えない');
  assert.deepEqual(cut(1, 1, 1, 1, 1, 1, 1, 1), ['a0', 'b1', 'c2', 'd3', 'e4', 'その他567']);
});

test('マイナス、0だけ、2つ以上の並びは、円にできない', () => {
  const problem = (...series) => pieProblem({ names: ['東', '西'], series: series.map((values, i) => ({ name: ['売上', '費用'][i], values, texts: values.map(String) })) });
  assert.equal(problem([1, 0]), null);
  assert.match(problem([3, -2]), /西 -2.*棒グラフなら/);
  assert.match(problem([0, null]), /全部の数が0/);
  assert.match(problem([1, 2], [3, 4]), /2つ（売上、費用）/);
});

test('種類は、取り消せて、知らない種類は断る', () => {
  const t = setup();
  const chart = t.draw('D3');
  t.undoable(() => t.run('setFloat', { id: chart().id, change: { type: 'pie' } }));
  assert.equal(chart().type, 'pie');
  assert.throws(() => t.run('setFloat', { id: chart().id, change: { type: 'radar' } }), RangeError);
});

test('題は、見出しから作る', () => {
  assert.deepEqual([
    chartTitle('月', ['売上']), chartTitle('', ['売上', '費用']), chartTitle('月', ['a', 'b', 'c', 'd']), chartTitle('月', ['']), chartTitle('', ['']),
  ], ['月ごとの売上', '売上と費用', '月ごとの比較', '月ごとの数', 'グラフ']);
});

test('行と列の追加と削除で、読む所も一緒に直る', () => {
  const t = setup();
  const chart = t.draw('D3');
  t.undoable(() => t.run('insertRows', { at: 4, count: 1 }));
  assert.deepEqual([chart().refs, chart().place.row], [oneSeries('=A1', '=A2:A8', '=D1', '=D2:D8'), 1]);
  t.history.undo();
  t.undoable(() => t.run('insertCols', { at: 0, count: 1 }));
  assert.deepEqual([chart().refs, chart().place.col], [oneSeries('=B1', '=B2:B7', '=E1', '=E2:E7'), 7]);
  t.history.undo();
  t.undoable(() => t.run('deleteCols', { at: 3, count: 1 }));
  assert.deepEqual(chart().refs, oneSeries('=A1', '=A2:A7', '=#REF!', '=#REF!'));
  assert.equal(chartData(t.sheet, chart().refs).problem, 'グラフの元のセルが、なくなりました');
});

test('ほかのシートを読むグラフも、足す、名前を変える、消す、切り取るで直る', () => {
  const t = setup();
  t.run('addSheet', { title: '図' });
  const second = t.book.sheets[1];
  const chart = t.draw('D3', second, oneSeries('=シート1!A1', '=シート1!A2:A7', '=シート1!D1', '=シート1!D2:D7'));
  assert.equal(chartData(second, chart().refs).title, '顧客ごとの金額');
  t.undoable(() => t.run('insertRows', { at: 4, count: 1 }));
  assert.equal(chart().refs.names, '=シート1!A2:A8');
  t.history.undo();
  t.undoable(() => t.run('renameSheet', { title: '4月 売上' }));
  assert.equal(chart().refs.names, "='4月 売上'!A2:A7");
  t.history.undo();
  t.undoable(() => t.run('deleteSheet', {}));
  assert.equal(chart().refs.names, '=#REF!');
  t.history.undo();
  t.undoable(() => runMove(t.history, t.sheet, at('A1:D8'), at('F3')));
  assert.equal(chart().refs.names, '=シート1!F4:F9');
  t.history.undo();
  t.undoable(() => runMove(t.history, t.sheet, at('A1:D8'), at('A1'), second));
  assert.equal(chartData(second, chart().refs).series[0].values[3], 120000);
});

test('並べ替えると、棒の順も変わる', () => {
  const t = setup();
  const chart = t.draw('D3');
  t.run('sortRows', { range: at('A2:D7'), col: 3, descending: true });
  assert.deepEqual(chartData(t.sheet, chart().refs).names.slice(0, 2), ['ひなた書房', '港デザイン']);
});

test('読む所のないグラフは作れず、保存では知らせる', () => {
  const t = setup();
  const bad = [{ ...AMOUNTS, series: [] }, { ...AMOUNTS, names: 'A1' }, { ...AMOUNTS, series: [{ name: null, values: null }] }];
  for (const refs of bad) assert.throws(() => t.draw('D3', t.sheet, refs), RangeError);
  t.draw('D3');
  assert.deepEqual(saveReportOf(null, writeXlsx(t.book).losses), [{ title: 'グラフと図形', lines: ['グラフ：シート1!G2'] }]);
});

/** 塗った四角だけを覚える、にせの描く先 */
function fakeCanvas() {
  const rects = [];
  const texts = [];
  const g = new Proxy({ fillRect: (...box) => rects.push([g.fillStyle, ...box]), fillText: (text, x, y) => texts.push([text, x, y]), measureText: (text) => ({ width: text.length * 7 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) }, { get: (to, name) => to[name] ?? (() => {}) });
  return { g, rects, texts };
}

test('棒の高さは、数の割合と同じ。マイナスは 0 の線から下へ', () => {
  const theme = { accent: '#112233', hues: ['#a00000', '#00a000'], paper: '#ffffff' };
  const draw = (series, intro = 1, type = 'bar', design) => {
    const data = { title: '題', names: ['a', 'b', 'c'], series: series.map((values) => ({ name: 'n', values, texts: values.map(String) })), format: null, problem: null };
    const scale = chartScale(data);
    const { g, rects, texts } = fakeCanvas();
    const marks = paintChart(g, { x: 0, y: 0, w: 500, h: 300 }, { type, design }, { data, ...scale, values: series, intro }, theme);
    return { bars: rects.filter(([color]) => [theme.accent, ...theme.hues].includes(color) && rects.length), marks, texts };
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} と ${b}`);
  const { bars, marks } = draw([[100, 50, -25]]);
  const [a, b, c] = bars.map(([, , y, , h]) => ({ y, h }));
  near(b.h, a.h / 2);
  near(c.h, a.h / 4);
  near(a.y + a.h, b.y + b.h);
  near(c.y, a.y + a.h);
  assert.deepEqual(marks.map(({ tip }) => tip()), ['a　100', 'b　50', 'c　-25']);
  const minus = draw([[-10, -5, -1]]).bars.map(([, , y, , h]) => [y, h]);
  near(minus[1][1], minus[0][1] / 2);
  near(minus[0][0], minus[2][0]);
  assert.equal(draw([[100, 50, 25]], 0).bars.length, 0, '描き始めは、棒がない');
  const two = draw([[1, null, 3], [2, 2, 2]]);
  assert.deepEqual([two.marks.length, two.bars.filter(([color]) => color === theme.hues[1]).length], [5, 4], '2つ目の棒3本と、凡例');
  // どのデザインでも、棒は同じ高さで、説明も同じ
  for (const design of Object.keys(DESIGNS)) {
    for (const type of ['bar', 'line', 'pie']) assert.deepEqual(draw([[100, 50, 25]], 1, type, design).marks.map(({ tip }) => tip()), draw([[100, 50, 25]], 1, type).marks.map(({ tip }) => tip()), `${design} ${type}`);
  }
  // 折れ線と円も、同じ数で説明が出る
  assert.deepEqual(draw([[1, null, 3], [2, 2, 2]], 1, 'line').marks.map(({ tip }) => tip()).slice(0, 3), ['a　n　1', 'c　n　3', 'a　n　2']);
  const pie = draw([[1, null, 3]], 1, 'pie');
  assert.deepEqual(pie.marks.map(({ tip }) => tip()), ['a　1　25.0%', 'c　3　75.0%']);
  assert.deepEqual(pie.texts.map(([text]) => text).sort(), ['25.0%', '4', '75.0%', 'a', 'c', '合計', '題'].sort());
  assert.deepEqual([pie.marks[0].isAt(250 + 60, 170 - 30), pie.marks[1].isAt(250 - 70, 170 + 20), pie.marks[1].isAt(250, 170)], [true, true, false], '1時の向きと、9時の向きと、真ん中');
  assert.ok(draw([[1, -1, 3]], 1, 'pie').texts.some(([text]) => text.startsWith('マイナスの数（b -1）')), '描いたあとでマイナスになったら、理由を出す');
});

test('デザインと題は、1回で取り消せる。知らないデザインと、空の題は断る', () => {
  const t = setup();
  const chart = t.draw('D3');
  const { id } = chart();
  for (const design of Object.keys(DESIGNS)) t.run('setFloat', { id, change: { design } });
  t.undoable(() => t.run('setFloat', { id, change: { design: 'sumi', title: '年末のまとめ' } }));
  t.undoable(() => t.run('setFloat', { id, change: { title: undefined } }));
  assert.equal('title' in chart(), false);
  for (const change of [{ design: 'x' }, { design: 'toString' }, { title: ' ' }, { title: 3 }]) assert.throws(() => t.run('setFloat', { id, change }), RangeError);
});

test('打ち直した範囲を、読む所にする', () => {
  const t = setup();
  t.run('addSheet', { title: '4月 売上' });
  const read = (names, series, more = {}, refs = AMOUNTS) => typedRefs(t.sheet, { type: 'bar', refs, ...more }, { names, series: series.map(([values, name = '']) => ({ values, name })) });
  assert.equal(read('A2:A7', [['D2:D7', 'D1'], ['', '']]).refs, AMOUNTS, '変えなければ、元のまま');
  assert.deepEqual(read('A2:A7', [['Ｂ２：ｂ７', '$B$1']]).refs, oneSeries('=A1', '=A2:A7', '=B1', '=B2:B7'), '全角、小文字、$ はそろえる');
  assert.deepEqual(read('A3:A5', [['D3:D5', 'D1']]).refs, oneSeries('=A2', '=A3:A5', '=D1', '=D3:D5'), '項目を変えたら、すぐ上の文字を見出しにする');
  assert.deepEqual(read('A2:A7', [['D2:D7', 'D1'], ['=C2:C7', '']]).refs.series[1], { name: '=C1', values: '=C2:C7' }, '足した並びの名前は、すぐ上の見出し');
  assert.deepEqual(read('', [['D2:D7', '']]).refs, oneSeries(null, null, null, '=D2:D7'));
  assert.deepEqual(read('A2:A7', [['', ''], ['B2:B7', 'B1']]).refs, oneSeries('=A1', '=A2:A7', '=B1', '=B2:B7'), '空にした並びは、なくなる');
  const problem = (...given) => read(...given).problem;
  assert.match(problem('A2:A7', [['D2:D', 'D1']]), /番地として読めません/);
  assert.match(problem('A2:A7', [['あ"', 'D1']]), /番地として読めません/);
  assert.match(problem('A2:A7', [['5月!D2:D7', 'D1']]), /シートはありません/);
  assert.match(problem('A2:A7', [['XX2:XX7', 'D1']]), /表の外/);
  assert.match(problem('A2:A7', [['B2:D7', 'D1']]), /1つの列か、1つの行/);
  assert.match(problem('A2:A7', [['', '']]), /1つもありません/);
  assert.match(problem('A2:A7', [['D2:D7', 'D1'], ['', 'C1']]), /2つ目の並びに、数の範囲がありません/);
  assert.match(problem('A2:A7', [['A2:A7', 'D1']]), /数がありません/);
  assert.match(problem('A2:A7', [['D2:D7', 'D1'], ['C2:C7', '']], { type: 'pie' }), /1つの並びだけ/);
  assert.match(problem('A2:A7', [["'4月 売上'!D2:D7", 'D1']]), /数がありません/, 'ほかのシートも読める');
});
