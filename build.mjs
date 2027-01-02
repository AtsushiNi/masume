// src/ のファイルを1個のHTMLにまとめる。外部の道具は使わない。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(root, 'src', name), 'utf8');

// 読み込む順番。画面に触らないものを先に並べる
export const CORE = ['sheet.js', 'lines.js', 'borders.js', 'styles.js', 'vertical.js', 'wrap.js', 'merges.js', 'spread.js', 'format.js', 'book.js', 'commands.js', 'selection.js', 'clipboard.js', 'lexer.js', 'parser.js', 'calc.js', 'refs.js', 'splice.js', 'floats.js', 'freeze.js', 'conditions.js', 'conditions-move.js', 'conditions-form.js', 'sort.js', 'autosum.js', 'fill.js', 'criteria.js', 'filter.js', 'lookup.js', 'texts.js', 'functions.js', 'recalc.js', 'ripple.js', 'explain.js', 'zip.js', 'xlsx.js', 'xlsx-styles.js', 'xlsx-cells.js', 'xlsx-write.js', 'report.js', 'find.js', 'chart.js', 'season.js', 'scenery.js', 'designs.js', 'chart-paint.js', 'shapes.js', 'ribbon.js', 'macro-lexer.js', 'macro-table.js', 'macro-parser.js', 'macro-run.js', 'sweep.js'];
export const FILES = [...CORE, 'view.js', 'input.js', 'main.js'];

// 使ってはいけないもの。見つけたらビルドを止める
const BANNED = [
  [/\beval\s*\(|\bnew\s+Function\b/, 'eval / new Function'],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, '通信'],
  [/^\s*import\s|\bimport\s*\(|\brequire\s*\(/m, '外部の読み込み'],
  [/<script[^>]+src=|<link\b|@import|url\(\s*['"]?https?:/i, '外部ファイルの参照'],
];

export function build() {
  const js = FILES.map((name) => `// ---- ${name} ----\n${read(name)}`).join('\n');
  const css = read('style.css');
  const page = read('index.html');
  for (const [name, text] of [['JavaScript', js], ['CSS', css], ['HTML', page]]) {
    for (const [pattern, label] of BANNED) {
      if (pattern.test(text)) throw new Error(`ルール違反：${name} に「${label}」があります`);
    }
  }
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (pkg.dependencies || pkg.devDependencies) throw new Error('ルール違反：package.json に外部の部品があります');
  return page
    .replace('/*CSS*/', () => css)
    .replace('/*JS*/', () => `'use strict';{\n${js}\n}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = build();
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist/index.html'), html);
  console.log(`dist/index.html  ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB`);

  const i = process.argv.indexOf('--release');
  if (i > 0) {
    const label = process.argv[i + 1];
    if (!label) throw new Error('例：npm run release -- 07');
    const d = new Date();
    const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const out = join(root, 'releases', `${date}_${label}.html`);
    if (existsSync(out)) throw new Error(`すでにあります：${out}`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, html);
    console.log(`保存しました：${out}`);
  }
}
