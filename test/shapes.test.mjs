import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, SHAPES, DESIGNS, lineEnds, handleOf, stretchedLine, floatAt, floatBox, wrapText, inkOn, paintShape } = load(
  'Book', 'History', 'SHAPES', 'DESIGNS', 'lineEnds', 'handleOf', 'stretchedLine', 'floatAt', 'floatBox', 'wrapText', 'inkOn', 'paintShape',
);

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  return {
    history, sheet, run,
    add(kind, more = {}) {
      const { w, h } = SHAPES[kind];
      run('addFloat', { float: { kind, w, h, place: { row: 4, col: 2, dx: 0, dy: 0 }, ...more } });
      return () => sheet.floats.at(-1);
    },
  };
}

test('どの図形も、はじめの大きさで置ける。文字と色は、取り消しで元に戻る', () => {
  const t = setup();
  for (const kind of Object.keys(SHAPES)) t.add(kind);
  assert.deepEqual(t.sheet.floats.map(({ kind }) => kind), ['rect', 'oval', 'line', 'arrow', 'balloon']);
  const box = t.add('rect');
  const before = box();
  t.run('setFloat', { id: before.id, change: { text: '要確認\n年末まで', stroke: '#b52a1f', fill: 'none', design: 'chiyo' } });
  assert.deepEqual([box().text, box().fill], ['要確認\n年末まで', 'none']);
  t.history.undo();
  assert.deepEqual(box(), before);
});

test('使えない設定は断る', () => {
  const t = setup();
  const bad = [['rect', { text: ' ' }], ['rect', { text: 'あ'.repeat(1001) }], ['rect', { stroke: 'red' }], ['rect', { fill: '#fff' }], ['rect', { flipX: true }], ['rect', { w: 10 }],
    ['line', { text: 'あ' }], ['line', { fill: '#ffffff' }], ['line', { w: 0, h: 0 }], ['line', { flipY: 1 }]];
  for (const [kind, more] of bad) assert.throws(() => t.add(kind, more), RangeError, `${kind} ${JSON.stringify(more).slice(0, 40)}`);
  assert.equal(t.sheet.floats.length, 0);
});

test('線の終わりを動かすと、始まりは動かず、向きが変わる', () => {
  const t = setup();
  const line = t.add('arrow');
  const ends = () => lineEnds(floatBox(t.sheet, line()), line());
  const [x1, y1, x2, y2] = ends();
  assert.deepEqual([x2 - x1, y2 - y1], [120, 0]);
  const cases = [[x1 + 80, y1 + 40], [x1 - 90, y1 + 30], [x1 - 60, y1 - 70], [x1 + 50, y1 - 50], [x1, y1 + 60]];
  for (const to of cases) {
    t.run('setFloat', { id: line().id, change: stretchedLine(t.sheet, line(), ...to) });
    assert.deepEqual(ends(), [x1, y1, ...to]);
    assert.deepEqual(handleOf(floatBox(t.sheet, line()), line()), { x: to[0], y: to[1] });
  }
  t.run('setFloat', { id: line().id, change: stretchedLine(t.sheet, line(), x1 - 100, y1 + 3) });
  assert.deepEqual([line().h, line().flipX, 'flipY' in line()], [0, true, false], 'ほとんど水平なら、そろえる');
  assert.equal(stretchedLine(t.sheet, line(), x1 + 5, y1 + 5), null, '短すぎる');
  t.run('setFloat', { id: line().id, change: stretchedLine(t.sheet, line(), -500, -500) });
  assert.deepEqual(ends(), [x1, y1, 0, 0], '表の外へは出ない');
});

test('線は、線の近くを押したときだけ選ばれる', () => {
  const t = setup();
  const line = t.add('line', { w: 100, h: 100, flipY: true });
  const { x, y } = floatBox(t.sheet, line());
  assert.equal(floatAt(t.sheet, x + 50, y + 54)?.id, line().id);
  assert.equal(floatAt(t.sheet, x - 3, y + 104)?.id, line().id, '端の少し外');
  assert.equal(floatAt(t.sheet, x + 10, y + 10), null, '四角の中でも、線から遠い');
  const flat = t.add('line');
  assert.equal(floatAt(t.sheet, x + 40, y - 5)?.id, flat().id, '高さのない線も押せる');
});

test('文字は幅で折り返し、単語は途中で切らない', () => {
  const wrap = (text, width = 5) => wrapText(text, width, (part) => [...part].length);
  assert.deepEqual(wrap('年末に見直す'), ['年末に見直', 'す']);
  assert.deepEqual(wrap('a bcd efg'), ['a bcd', 'efg']);
  assert.deepEqual(wrap('一\n\n二'), ['一', '', '二']);
  assert.deepEqual(wrap('abcdefgh'), ['abcde', 'fgh']);
  assert.deepEqual(wrap('あabcdefgh'), ['あabcd', 'efgh']);
  assert.deepEqual(wrap('あい', 0.5), ['', 'あ', 'い'].filter(Boolean));
});

test('暗い塗りの上の文字は、白', () => {
  assert.deepEqual(['#2b2527', '#232a36', '#fbe8b0', '#ffffff'].map((fill) => inkOn(fill, '#111111')), ['#ffffff', '#ffffff', '#111111', '#111111']);
});

test('どのデザインでも、線と塗りの色が使われる', () => {
  const night = { paper: '#000001', ink: '#eeeeee', accent: '#000002', pen: '#000003' };
  const theme = { paper: '#ffffff', ink: '#111111', accent: '#112233', font: '', night };
  const draw = (shape) => {
    const used = { fill: new Set(), stroke: new Set(), texts: [] };
    const g = new Proxy({ fill: () => used.fill.add(g.fillStyle), stroke: () => used.stroke.add(g.strokeStyle), measureText: (text) => ({ width: text.length * 14 }), fillText: (text) => used.texts.push([text, g.fillStyle]) }, { get: (to, name) => to[name] ?? (() => {}) });
    paintShape(g, { x: 0, y: 0, w: 120, h: 56 }, { id: 1, ...shape }, theme);
    return { fill: [...used.fill], stroke: [...used.stroke], texts: used.texts };
  };
  for (const design of Object.keys(DESIGNS)) {
    const isNight = design === 'night';
    for (const kind of ['rect', 'oval', 'balloon']) {
      assert.deepEqual(draw({ kind, design, text: '要確認' }), { fill: [isNight ? night.paper : '#ffffff'], stroke: [isNight ? night.accent : '#112233'], texts: [['要確認', isNight ? '#ffffff' : '#111111']] }, `${design} ${kind}`);
      assert.deepEqual(draw({ kind, design, text: 'あ', stroke: '#aa0000', fill: 'none' }), { fill: [], stroke: ['#aa0000'], texts: [['あ', '#111111']] });
    }
    assert.deepEqual(draw({ kind: 'arrow', design }).stroke, [isNight ? night.pen : '#112233']);
  }
});
