import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './load.mjs';

const { SEASONS, seasonOf, SCENES, staysSlim } = load('SEASONS', 'seasonOf', 'SCENES', 'staysSlim');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** その季節に効く、:root の値 */
function valuesOf(season) {
  const values = {};
  for (const [, selector, body] of css.matchAll(/(:root[^{]*)\{([^}]*)\}/g)) {
    if (!selector.split(',').some((s) => s.trim() === ':root' || s.trim() === `:root[data-season='${season}']`)) continue;
    for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) values[name] = value.trim();
  }
  return values;
}

/** @returns {number[]} 赤、緑、青、濃さ（0〜1） */
function parse(color) {
  const hex = color.match(/^#([0-9a-f]{6})$/);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const rgb = color.match(/^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/);
  assert.ok(rgb, `読めない色：${color}`);
  return [...rgb.slice(1, 4).map(Number), rgb[4] / 100];
}

/** 下の色に、上の色を重ねる */
const over = (top, under) => [...[0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])), 1];

const brightness = (color) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
  const c = color[i] / 255;
  return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
}, 0);

/** 明るさの差（WCAG の計算）。1〜21 */
function contrast(a, b) {
  const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

test('月から季節を決める', () => {
  assert.deepEqual([1, 2, 3, 5, 6, 8, 9, 11, 12].map(seasonOf), ['winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter']);
});

test('風景は、季節の全部にある', () => assert.deepEqual(Object.keys(SCENES), SEASONS));

test('風景は、少し送ったら細くなり、一番上でだけ戻る', () => {
  let slim = false;
  assert.deepEqual([0, 10, 24, 25, 10, 1, 0, 10, 100].map((y) => (slim = staysSlim(slim, y))), [false, false, false, true, true, true, false, false, true]);
});

test('明るさの差の計算が合っている', () => {
  assert.equal(contrast(parse('#000000'), parse('#ffffff')), 21);
  assert.equal(contrast(parse('#767676'), parse('#ffffff')).toFixed(2), '4.54');
});

test('季節ごとに、色が違う', () => {
  for (const name of ['accent', 'accent-soft', 'accent-tint', 'wash', 'line']) {
    assert.equal(new Set(SEASONS.map((s) => valuesOf(s)[name])).size, 4, name);
  }
});

for (const season of SEASONS) {
  test(`文字と背景の明るさの差が 4.5 倍以上（${season}）`, () => {
    const values = valuesOf(season);
    const color = (name) => {
      const value = values[name];
      const other = value.match(/^var\(--([\w-]+)\)$/);
      return other ? color(other[1]) : parse(value);
    };
    const check = (label, ink, ground) => {
      const ratio = contrast(ink, ground);
      assert.ok(ratio >= 4.5, `${label} が ${ratio.toFixed(2)} 倍`);
    };
    const tools = over(color('veil'), color('wash'));
    const grounds = { paper: color('paper'), wash: color('wash'), head: color('head'), soft: color('accent-soft'), tools, tint: over(color('accent-tint'), color('paper')) };
    for (const [name, ground] of Object.entries(grounds)) {
      check(`文字と ${name}`, color('ink'), ground);
      check(`薄い文字と ${name}`, color('ink-soft'), ground);
    }
    const night = color('night-paper');
    for (const name of ['night-ink', 'night-ink-soft', 'night-accent']) check(name, color(name), night);
    for (const hue of values['night-hues'].split(/\s*,\s*/)) assert.ok(contrast(parse(hue), night) >= 3, `夜の ${hue}`);

    check('選んだ見出し', color('accent'), grounds.soft);
    check('数式バーの「式」', color('accent'), grounds.paper);
    check('エラー', color('error'), grounds.paper);
    check('木のエラー', color('error'), grounds.tools);
    check('印を付けた文字', color('paper'), color('error'));

    const list = (name) => values[name].split(',').map((item) => item.trim().split(' '));
    for (const [name, ink] of list('inks')) if (name !== '白') check(`文字の色の${name}`, parse(ink), grounds.paper);
    for (const [name, fill] of list('fills')) check(`塗りの${name}`, name === '黒' ? color('paper') : color('ink'), parse(fill));
  });
}
