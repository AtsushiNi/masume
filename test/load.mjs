// 画面に触らないファイルだけを読み込み、名前を指定して取り出す（テスト専用）
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { CORE } from '../build.mjs';

export function load(...names) {
  const code = CORE.map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
  return runInThisContext(`(() => {'use strict';\n${code}\nreturn { ${names.join(', ')} };})()`);
}
