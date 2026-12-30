import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Book, History, makeCell, enterCell, heightFor, lineHeight, textTop, wrappedLines, wrapText, canSpread, pasteCells, textToBlock, textMeter, ROW_H, MAX_ROWS } = load(
  'Book', 'History', 'makeCell', 'enterCell', 'heightFor', 'lineHeight', 'textTop', 'wrappedLines', 'wrapText', 'canSpread', 'pasteCells', 'textToBlock', 'textMeter', 'ROW_H', 'MAX_ROWS',
);

function setup() {
  const book = new Book();
  const history = new History(book);
  const [sheet] = book.sheets;
  const run = (name, more) => history.run({ name, sheet: sheet.id, ...more });
  const box = (top, left, bottom = top, right = left) => ({ top, left, bottom, right });
  return {
    book, history, sheet, run, box,
    type: (row, col, text) => run('setCells', { cells: [[row, col, enterCell(sheet, row, col, text)]] }),
    style: (style, ...place) => run('setStyle', { range: box(...place), style }),
    tall: (row) => sheet.rowInfo.sizeOf(row),
  };
}
const rows = (n) => heightFor(null, n);
const LONG = 'あいうえおかきくけこ'; // 幅104では、全角が6文字（84ピクセル）まで入る

test('折り返すと行が高くなり、取り消すと戻る', () => {
  assert.deepEqual([rows(1), rows(2), rows(3)], [ROW_H, 46, 66]);
  const t = setup();
  t.type(1, 1, LONG);
  assert.equal(t.tall(1), ROW_H);
  t.style({ wrap: true }, 1, 1);
  assert.deepEqual([t.tall(1), t.sheet.rowInfo.startOf(3)], [rows(2), ROW_H * 2 + rows(2)]);
  t.type(1, 1, LONG + LONG);
  assert.equal(t.tall(1), rows(4), '中身を変えても合う');
  t.type(1, 1, '短い');
  assert.equal(t.tall(1), ROW_H);
  t.history.undo();
  t.history.undo();
  assert.equal(t.tall(1), rows(2));
  t.history.undo();
  assert.equal(t.tall(1), ROW_H);
  assert.equal(t.sheet.rowInfo.size, 0, '高さは、決めたことに入らない');
});

test('列の幅、文字の大きさ、結合、手で決めた高さ', () => {
  const t = setup();
  t.type(1, 1, LONG);
  t.style({ wrap: true }, 1, 1);
  t.run('setColInfo', { sizes: [[1, 200]] });
  assert.equal(t.tall(1), ROW_H);
  t.history.undo();
  assert.equal(t.tall(1), rows(2));
  t.style({ fontSize: 22 }, 1, 1);
  assert.equal(t.tall(1), heightFor(22, 4));
  t.history.undo();
  t.run('mergeCells', { range: t.box(1, 1, 1, 2) });
  assert.equal(t.tall(1), ROW_H, '横の結合は、全体の幅で折り返す');
  t.history.undo();
  t.run('mergeCells', { range: t.box(1, 1, 4, 1) });
  assert.equal(t.tall(1), ROW_H, '縦の結合は、数えない');
  t.history.undo();
  t.run('setRowInfo', { sizes: [[1, 30]] });
  t.type(1, 1, LONG + LONG);
  assert.equal(t.tall(1), 30);
});

test('行や列のまるごとの折り返しと、数', () => {
  const t = setup();
  t.type(1, 1, LONG);
  t.type(2, 1, '12345678901234567890');
  t.style({ wrap: true }, 0, 1, MAX_ROWS - 1, 1);
  assert.deepEqual([0, 1, 2].map(t.tall), [ROW_H, rows(2), ROW_H], '数は折り返さない');
  t.history.undo();
  t.style({ wrap: true }, 1, 0, 1, 99);
  assert.equal(t.tall(1), rows(2));
  t.run('insertRows', { at: 0, count: 1 });
  assert.deepEqual([t.tall(1), t.tall(2)], [ROW_H, rows(2)]);
});

test('式の答えが変わると、高さも変わる。ほかのシートを読んでいても同じ', () => {
  const t = setup();
  t.run('addSheet', { title: '別' });
  const other = t.book.sheets[1];
  const put = (text) => t.history.run({ name: 'setCells', sheet: other.id, cells: [[0, 0, makeCell(text)]] });
  t.type(1, 1, '=別!A1');
  t.style({ wrap: true }, 1, 1);
  assert.equal(t.tall(1), ROW_H);
  put(LONG);
  assert.equal(t.tall(1), rows(2));
  put(LONG + LONG);
  assert.equal(t.tall(1), rows(4));
  t.history.undo();
  assert.equal(t.tall(1), rows(2));
  t.history.run({ name: 'deleteSheet', sheet: other.id });
  assert.equal(t.tall(1), ROW_H);
  t.history.undo();
  assert.equal(t.tall(1), rows(2));
});

test('改行のある文字を入れると、折り返しが付く。外したあとで直しても、付け直さない', () => {
  const t = setup();
  t.type(0, 0, '一\n二\n三');
  assert.deepEqual([t.sheet.get(0, 0), t.sheet.styleAt(0, 0).wrap, t.tall(0)], ['一\n二\n三', true, rows(3)]);
  t.history.undo();
  assert.deepEqual([t.sheet.getCell(0, 0), t.tall(0)], [null, ROW_H]);
  t.history.redo();
  t.style({ wrap: false }, 0, 0);
  t.type(0, 0, '一\n二');
  assert.deepEqual([t.sheet.styleAt(0, 0).wrap, t.tall(0)], [false, ROW_H]);
  const cells = pasteCells(t.sheet, textToBlock('"あ\nい"\t5'), t.box(4, 0, 4, 1));
  t.run('setCells', { cells });
  assert.deepEqual([t.sheet.styleAt(4, 0).wrap, t.sheet.styleAt(4, 1).wrap, t.tall(4)], [true, false, rows(2)], 'ほかのソフトの文字も同じ');
  t.type(6, 0, '=1+\n2');
  assert.deepEqual([t.sheet.get(6, 0), t.sheet.styleAt(6, 0).wrap], [3, false]);
});

test('折り返すセルは、隣へはみ出さない', () => {
  const t = setup();
  t.type(1, 1, LONG + LONG);
  assert.equal(canSpread(t.sheet, 1, 1), true);
  t.style({ wrap: true }, 1, 1);
  assert.equal(canSpread(t.sheet, 1, 1), false);
});

test('上下の寄せ。入りきらなければ、始めの行から見せる', () => {
  const line = lineHeight(null);
  assert.deepEqual(['top', 'middle', null].map((v) => textTop(v, 100, 40, line)), [3, 30, 57]);
  assert.deepEqual(['top', 'middle', null].map((v) => textTop(v, ROW_H, line, line)), [3, 3, 3], 'ふつうの高さでは、どれも同じ');
  assert.deepEqual(['top', 'middle', null].map((v) => textTop(v, 50, 80, line)), [3, 3, 3]);
  assert.equal(textTop(null, 10, line, line), (10 - line) / 2, '低い行では、1行目の真ん中が見える');
  const t = setup();
  for (const style of [{ valign: 'bottom' }, { valign: 1 }, { wrap: null }, { wrap: 'true' }]) assert.throws(() => t.style(style, 0, 0));
});

test('句読点と括弧、離せない記号、とても長い文字', () => {
  const wrap = (text, width) => wrapText(text, width, (part) => [...part].length);
  assert.deepEqual(wrap('あいうえ、おか', 4), ['あいう', 'え、おか']);
  assert.deepEqual(wrap('あいう「えお」', 4), ['あいう', '「えお」']);
  assert.deepEqual(wrap('。。。。。。', 4), ['。。。。', '。。']);
  assert.deepEqual(wrap('かか\u3099か\u3099', 3), ['かか\u3099', 'か\u3099'], '濁点だけが次の行へ行かない');
  assert.equal(wrappedLines('あ'.repeat(32767), 104, new Book().styles.list[0]).length, Math.ceil(32767 / 6));
});

test('同じ折り返しは、測り直さない', () => {
  const { widthOf } = textMeter;
  let count = 0;
  textMeter.widthOf = (...args) => (count++, widthOf(...args));
  const style = new Book().styles.list[0];
  wrappedLines('鶴亀鶴亀', 60, style);
  wrappedLines('鶴亀鶴亀', 60, style);
  wrappedLines('亀鶴', 90, style);
  textMeter.widthOf = widthOf;
  assert.equal(count, 2);
});
