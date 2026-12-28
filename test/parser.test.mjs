import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { parseFormula, parseTokens, tokenize, ReadError, colName } = load('parseFormula', 'parseTokens', 'tokenize', 'ReadError', 'colName');

/** 木を、まとまりが分かる文字に縮める。計算の順番を [ ] で、書かれた括弧を ( ) で表す */
function show(n) {
  switch (n.type) {
    case 'number': return String(n.value);
    case 'string': return JSON.stringify(n.value);
    case 'boolean': return n.value ? 'TRUE' : 'FALSE';
    case 'cell': return `${n.absCol ? '$' : ''}${colName(n.col)}${n.absRow ? '$' : ''}${n.row + 1}`;
    case 'range': return `${show(n.from)}:${show(n.to)}`;
    case 'name': return n.name;
    case 'empty': return '_';
    case 'group': return `(${show(n.value)})`;
    case 'unary': return `[${n.op}${show(n.value)}]`;
    case 'percent': return `[${show(n.value)}%]`;
    case 'binary': return `[${show(n.left)}${n.op}${show(n.right)}]`;
    case 'call': return `${n.name}(${n.args.map(show).join(',')})`;
  }
  throw new Error(`知らない種類です：${n.type}`);
}
const same = (cases) => {
  for (const [text, want] of cases) assert.equal(show(parseFormula(text)), want, text);
};
const fails = (text, piece, start, message) => {
  assert.throws(() => parseFormula(text), (e) => {
    assert.ok(e instanceof ReadError, `${text}: ${e.stack}`);
    assert.equal(e.start, start, `${text}: ${e.message}`);
    assert.equal(text.slice(e.start, e.end), piece, text);
    assert.match(e.message, message);
    return true;
  });
};

test('値を読む', () => {
  same([['=1.5', '1.5'], ['="あ"', '"あ"'], ['=true', 'TRUE'], ['=ＦＡＬＳＥ', 'FALSE'], ['=$B$2', '$B$2'], ['=A1:B$3', 'A1:B$3'], ['=単価', '単価']]);
});

test('優先順位は本家と同じ', () => {
  same([
    ['=1+2*3', '[1+[2*3]]'], ['=1*2+3', '[[1*2]+3]'], ['=2*3^4', '[2*[3^4]]'],
    ['="a"&1+2', '["a"&[1+2]]'], ['=1+2&"a"', '[[1+2]&"a"]'],
    ['=1&2=12', '[[1&2]=12]'], ['=1<2+3', '[1<[2+3]]'],
    ['=(1+2)*3', '[([1+2])*3]'],
  ]);
});

test('同じ強さなら左から。べき乗も左から', () => {
  same([
    ['=1-2-3', '[[1-2]-3]'], ['=8/4*2', '[[8/4]*2]'], ['=2^3^2', '[[2^3]^2]'],
    ['=1<2<>3', '[[1<2]<>3]'], ['="a"&"b"&"c"', '[["a"&"b"]&"c"]'], ['=1<=2>=3=4>5', '[[[[1<=2]>=3]=4]>5]'],
  ]);
});

test('符号は、べき乗と%より先に付く', () => {
  same([
    ['=-2^2', '[[-2]^2]'], ['=0-2^2', '[0-[2^2]]'], ['=2^-1', '[2^[-1]]'], ['=1--2', '[1-[-2]]'],
    ['=-+-1', '[-[+[-1]]]'], ['=-A1*2', '[[-A1]*2]'], ['=-(1+2)', '[-([1+2])]'],
    ['=50%', '[50%]'], ['=-50%', '[[-50]%]'], ['=5%%', '[[5%]%]'], ['=2^50%', '[2^[50%]]'], ['=1+50%*2', '[1+[[50%]*2]]'],
  ]);
});

test('関数の呼び出しを木にする', () => {
  same([
    ['=SUM(A1:B3)', 'SUM(A1:B3)'], ['=sum(1, 2+3)', 'SUM(1,[2+3])'], ['=NOW()', 'NOW()'], ['=TRUE()', 'TRUE()'],
    ['=IF(A1>1,"大",MAX(1,2))*2', '[IF([A1>1],"大",MAX(1,2))*2]'],
    ['=IF(A1,,3)', 'IF(A1,_,3)'], ['=IF(A1,2,)', 'IF(A1,2,_)'], ['=-ROUND(1.5,0)%', '[[-ROUND(1.5,0)]%]'],
    ['＝ＳＵＭ（１，２）×３', '[SUM(1,2)*3]'],
  ]);
});

test('木のどの部分にも、元の文字での位置がある', () => {
  const text = '= ( 1+ 2 )*SUM(A1 ,, -3%)';
  const piece = (n) => text.slice(n.start, n.end);
  const tree = parseFormula(text);
  assert.equal(piece(tree), '( 1+ 2 )*SUM(A1 ,, -3%)');
  assert.equal(piece(tree.left), '( 1+ 2 )');
  assert.equal(piece(tree.left.value), '1+ 2');
  assert.equal(piece(tree.right), 'SUM(A1 ,, -3%)');
  assert.deepEqual(tree.right.args.map(piece), ['A1', '', '-3%']);
  assert.equal(piece(tree.right.args[2].value), '-3');
});

test('括弧の間違いは、その括弧の位置と理由が出る', () => {
  fails('=(1+2', '(', 1, /閉じる「\)」がありません/);
  fails('=((1+2)', '(', 1, /閉じる/);
  fails('=3*SUM(1,2', 'SUM(', 3, /SUM.*閉じる「\)」がありません/);
  fails('=SUM(', 'SUM(', 1, /SUM.*閉じる/);
  fails('=（1+2', '（', 1, /「（」.*閉じる/);
  fails('=1+2)', ')', 4, /「\)」.*「\(」がありません/);
  fails('=)', ')', 1, /「\(」がありません/);
  fails('=1*()', '()', 3, /括弧の中/);
});

test('足りない値は、演算子の位置と理由が出る', () => {
  fails('=1+', '+', 2, /「\+」のあと/);
  fails('=1＋', '＋', 2, /「＋」のあと/);
  fails('=-', '-', 1, /「-」のあと/);
  fails('=(1+)', '+', 3, /「\+」のあと/);
  fails('=(1+', '+', 3, /「\+」のあと/);
  fails('=SUM(1+,2)', '+', 6, /「\+」のあと/);
  fails('=1+*2', '*', 3, /「\*」の前/);
  fails('=*2', '*', 1, /「\*」の前/);
  fails('=%', '%', 1, /「%」の前/);
  fails('=(*2)', '*', 2, /「\*」の前/);
});

test('そのほかの読めない式も、位置と理由が出る', () => {
  fails('=', '', 1, /式がありません/);
  fails('= ', '', 2, /式がありません/);
  fails('=1 2', '2', 3, /「1」と「2」の間/);
  fails('=4行目', '行目', 2, /「4」と「行目」の間/);
  fails('=2(3)', '(', 2, /「2」と「\(」の間/);
  fails('=SUM(1 2)', '2', 7, /の間/);
  fails('=5%3', '3', 3, /「%」と「3」の間/);
  fails('=1,2', ',', 2, /「,」.*関数/);
  fails('=(1,2)', ',', 3, /「,」.*関数/);
  fails('=,', ',', 1, /「,」.*関数/);
  fails('=1+@', '@', 3, /使えない文字/);
});

test('字句の並びからも読める（ますめ語が使う）', () => {
  const text = '金額 = 単価 × 数量';
  const tokens = tokenize(text).slice(2);
  assert.equal(show(parseTokens(tokens, text)), '[単価*数量]');
});

test('深すぎる式と長すぎる式は、落ちずに断る', () => {
  const nest = (n) => `=${'('.repeat(n)}1${')'.repeat(n)}`;
  assert.equal(parseFormula(nest(64)).type, 'group');
  fails(nest(65), '(', 65, /64/);
  fails(`=${'SUM('.repeat(5000).slice(0, 8000)}`, 'SUM(', 1 + 64 * 4, /64/);
  assert.throws(() => parseFormula(`=${'1+'.repeat(5000)}1`), /8192/);
  assert.equal(parseFormula(`=${'1+'.repeat(4000)}1`).type, 'binary');
  assert.equal(parseFormula(`=${'-'.repeat(8000)}1`).type, 'unary');
});
