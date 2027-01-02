import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { RIBBON, PICTURES, ribbonItems, isReady, ribbonTitle } = load('RIBBON', 'PICTURES', 'ribbonItems', 'isReady', 'ribbonTitle');
const groupsOf = (tab) => RIBBON.find(({ name }) => name === tab).groups;
const all = RIBBON.flatMap(({ groups }) => groups.flatMap(ribbonItems));

test('ホームの枠は、本物と同じ順に並ぶ', () => {
  assert.deepEqual(groupsOf('ホーム').map(({ name }) => name), ['クリップボード', 'フォント', '配置', '数値', 'スタイル', 'セル', '編集']);
  assert.deepEqual(ribbonItems(groupsOf('ホーム')[1]).map(({ name }) => name), ['文字の種類', '文字の大きさ', '大きくする', '小さくする', '太字', '斜体', '下線', '罫線', '塗りつぶしの色', '文字の色', 'ふりがな']);
});

test('ない機能は、乗せるとそう出る。あるものには、キーが出る', () => {
  const find = (name) => all.find((each) => each.name === name);
  assert.equal(ribbonTitle(find('ふりがな')), 'ふりがな（ますめにはありません）');
  assert.equal(isReady(find('ふりがな')), false);
  assert.equal(ribbonTitle(find('太字')), '太字（Ctrl / Cmd + B）');
  assert.equal(ribbonTitle(find('条件付き\n書式')), '条件付き書式');
});

test('前の道具は、どれかのタブに全部ある', () => {
  const tools = new Set(all.map(({ tool }) => tool));
  for (const tool of ['open', 'save', 'report', 'bold', 'italic', 'underline', 'size', 'wrap', 'vertical', 'top', 'middle', 'bottom', 'color', 'fill', 'rules', 'lines', 'left', 'center', 'right', 'merge', 'sort', 'chart', 'format', 'less', 'more', 'motion']) assert.ok(tools.has(tool), tool);
  assert.deepEqual(all.flatMap(({ season }) => season ?? []), ['spring', 'summer', 'autumn', 'winter']);
});

test('線の絵の名前は、全部にある', () => {
  for (const { face, name } of all) assert.ok(PICTURES[face] || !/^[a-z]/.test(face), `${name}: ${face}`);
});
