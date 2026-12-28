import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
import { build } from '../build.mjs';

const { Sheet, History, readInput } = load('Sheet', 'History', 'readInput');

test('数字として読めるものは数値になる', () => {
  const cases = [['480', 480], ['-3.5', -3.5], ['.5', 0.5], ['1,234,567', 1234567], ['４８０', 480], [' 12 ', 12]];
  for (const [text, want] of cases) assert.equal(readInput(text), want, text);
});

test('数字でないものは、打ったままの文字になる', () => {
  for (const text of ['あおば商店', '12個', '1,23', '1.2.3', '-', 'ＡＢＣ']) assert.equal(readInput(text), text);
});

test('空白だけなら、空のセルになる', () => {
  assert.equal(readInput(''), null);
  assert.equal(readInput('　 '), null);
});

test('取り消しと、やり直し', () => {
  const sheet = new Sheet();
  const history = new History(sheet);
  history.run({ name: 'setCell', row: 0, col: 0, value: 480 });
  history.run({ name: 'setCell', row: 0, col: 0, value: 'あ' });
  history.undo();
  assert.equal(sheet.get(0, 0), 480);
  history.undo();
  assert.equal(sheet.get(0, 0), null);
  assert.equal(history.undo(), false);
  history.redo();
  assert.equal(sheet.get(0, 0), 480);
  history.run({ name: 'setCell', row: 0, col: 0, value: 1 });
  assert.equal(history.redo(), false, '新しい操作のあとは、やり直せない');
});

test('空にしたセルは、場所を取らない', () => {
  const sheet = new Sheet();
  sheet.set(9999, 99, 1);
  sheet.set(9999, 99, null);
  assert.equal(sheet.cells.size, 0);
  assert.throws(() => sheet.set(10000, 0, 1), /表の外/);
});

test('完成品は1個のHTMLで、通信を禁止している', () => {
  const html = build();
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /\/\*(CSS|JS)\*\//);
});
