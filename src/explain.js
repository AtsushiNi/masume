// 式の答えがどう出たかを調べる。エラーの説明と、式の木のパネルに使う

const MAX_TREE = 200;

/**
 * 計算しながら、途中の答えを全部残す。cause は、答えのエラーが生まれた所。from は、それが範囲なら、その中のセル
 * @typedef {{ text: string, root: Node, value: Value, values: Map<Node, Value>, cause: Node|null, from: { sheet: string|null, row: number, col: number }|undefined, loop: Place[]|null, noSheet?: boolean, reasons?: Map<Node, string> }} Report noSheet は、cause の指すシートがないこと。reasons は、関数が残した、直す所と理由
 * @param {string} text @param {ReadValue} read @param {Place[]|null} [loop] 番地が輪になっていれば、その道（Sheet.loopOf）
 * @returns {Report} @throws {ReadError}
 */
function inspectFormula(text, read, loop = null) {
  const root = parseFormula(text, Infinity);
  const values = new Map();
  if (loop) {
    // 計算はしていないので、式の全体と、輪へ続く番地にだけ答えを付ける
    const cause = [...refsIn(root)].find((ref) => reaches(ref, loop[1] ?? loop[0], loop[0].sheet)) ?? ungroup(root); // SUMIF が、書いた範囲より広く読んだときは、全体
    for (const node of [ungroup(root), cause]) values.set(node, ERRORS.LOOP);
    return { text, root, value: ERRORS.LOOP, values, cause, loop };
  }
  const places = new Map();
  const ignored = new Set();
  const note = (node, answer, from) => {
    values.set(node, answer);
    if (from) places.set(node, from);
  };
  note.ignore = (node) => ignored.add(ungroup(node));
  const reasons = new Map();
  note.because = (node, message) => reasons.set(node, message);
  const value = answerOf(root, read, note);
  const cause = value instanceof CellError ? causeOf(root, values, ignored) : null;
  const noSheet = !!cause?.sheet && !readerOf(cause, read);
  return { text, root, value, values, cause, from: places.get(cause), loop, noSheet, reasons };
}

/** エラーを、伝わってきたほうへ下りる。COUNT のように中のエラーを無視したところと、IFERROR などが受け止めたところ（ignored）へは下りない */
function causeOf(root, values, ignored) {
  for (let node = ungroup(root); ; ) {
    const next = childrenOf(node).map(ungroup).find((child) => values.get(child) instanceof CellError && !ignored.has(child));
    if (!next) return node;
    node = next;
  }
}

/** 番地か範囲が、その場所を含むか @param {Place} place @param {string} home 式のあるシートの名前 */
function reaches(ref, { sheet, row, col }, home) {
  if (!sameName(ref.sheet ?? home, sheet)) return false;
  const range = rangeOf(ref.type === 'range' ? ref : { from: ref, to: ref });
  return range !== ERRORS.REF && row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;
}

/** 輪の道を、A1 → B1 → A1 のように書く。ほかのシートのセルには、名前を付ける。長ければ途中を省く @param {Place[]} loop */
function loopText(loop) {
  const names = loop.map((place) => address(place.sheet === loop[0].sheet ? { ...place, sheet: null } : place));
  return [...(names.length > 5 ? [...names.slice(0, 4), '…'] : names), names[0]].join(' → ');
}

/** エラーの理由と、直す所の位置 @param {Report} report @returns {{ message: string, start: number, end: number }|null} エラーでなければ null */
function explainError({ text, value, values, cause, from, loop, noSheet, reasons }) {
  if (!cause) return null;
  const at = ({ start, end }, message) => ({ message, start, end });
  if (loop) {
    const self = address({ ...loop[0], sheet: null });
    if (loop.length === 1) return at(cause, `${self} の式が、${self} 自身を使っています。いつまでも答えが出ないので、ほかのセルを使う式に直してください`);
    return at(cause, `番地が輪になっています（${loopText(loop)}）。いつまでも答えが出ないので、どれか1つを直して、輪を切ってください`);
  }
  if (noSheet) return at(cause, `「${cause.sheet}」というシートはありません。シートの名前を確かめてください`);
  const source = shorten(text.slice(cause.start, cause.end));
  const origin = from ?? (cause.type === 'cell' && inTable(cause.row, cause.col) ? cause : null);
  if (origin) return at(cause, `${address(origin)} のエラー（${value.code}）が伝わっています。${address(origin)} を直すと、ここも直ります`);
  const wrong = cause.type === 'call' && cause.args.find((arg) => reasons.has(arg));
  if (wrong) return at(wrong.type === 'empty' ? cause : wrong, reasons.get(wrong));
  if (cause.type === 'error') {
    if (value === ERRORS.REF) return at(cause, `読んでいたセルが、行や列やシートごと消えたか、表の外へ出たので、番地がなくなりました。「${source}」を、正しい番地に書き直してください`);
    return at(cause, `式の中に、エラーの記号「${source}」が書いてあります。数や番地に書き直してください`);
  }
  if (value === ERRORS.REF) return at(cause, `「${source}」は表の外です。使えるのは A1 から ${colName(MAX_COLS - 1)}${MAX_ROWS} までです`);
  if (cause.type === 'range') return at(cause, '範囲は、SUM(A1:B3) のように、まとめて計算する関数の括弧の中に、そのまま書きます');
  if (value === ERRORS.DIV) {
    if (cause.name === 'AVERAGEIF') return at(cause, '条件に合う所に、平均する数がありません。条件と範囲を確かめてください');
    if (cause.type === 'call') return at(cause, '平均する数がありません。空のセルと、セルの中の文字は数えません');
    const divisor = ungroup(cause.right);
    if (cause.op === '/' && values.get(divisor) === null) return at(cause.right, `0で割っています。${address(divisor)} は空なので、0とみなします`);
    if (cause.op === '/') return at(cause.right, '0で割っています。割る数を、0でない数にしてください');
    return at(cause, '0を、マイナスの数で累乗しています。0で割るのと同じなので、答えがありません');
  }
  if (value === ERRORS.VALUE) {
    const asks = ['IF', 'AND', 'OR', 'NOT'].includes(cause.name); // 数ではなく、正しいか違うかを読む関数
    // SUM などは、セルの中の文字を飛ばすので、原因はじかに書いた値にある
    const skipsCells = cause.type === 'call' && functionNamed(cause.name).max === MAX_ARGS;
    const bad = childrenOf(cause).find((part) => (asks ? toCondition : toNumber)(values.get(part) ?? null) instanceof CellError && !(skipsCells && ungroup(part).type === 'cell'));
    if (!bad) return at(cause, '正しいか違うかを決めるものがありません。空のセルと、セルの中の文字は数えません');
    const shown = quoteValue(bad, values.get(bad));
    if (asks) return at(bad, `${shown}、正しいか違うかを決められません。A1>0 のような条件を書いてください`);
    return at(bad, `${shown}数として読めないので、計算できません`);
  }
  if (value === ERRORS.NUM) {
    const [a, b] = cause.op === '^' ? [cause.left, cause.right].map((part) => toNumber(values.get(part))) : [];
    if (a === 0 && b === 0) return at(cause, '0の0乗は、答えが決まっていません');
    if (a < 0 && !Number.isInteger(b)) return at(cause, 'マイナスの数を、小数で累乗しています。答えが、ふつうの数になりません');
    return at(cause, '答えが大きすぎます。扱えるのは、およそ 1.8E+308 までです');
  }
  if (cause.type === 'call' && value === ERRORS.NAME) {
    const near = similarFunctions(cause.name);
    return at(cause, `「${shorten(cause.name)}」という関数は、まだありません。${near.length ? `近い名前には、${near.join('、')} があります` : 'つづりを確かめてください'}`);
  }
  return at(cause, `「${source}」という名前はありません。文字として使うなら、"${source}" のように「"」で囲みます`);
}

/** つづりの近い関数。近い順に3つまで @param {string} name 大文字にそろえた名前 */
function similarFunctions(name) {
  const limit = Math.floor(name.length / 3);
  return Object.keys(FUNCTIONS)
    .filter((other) => Math.abs(other.length - name.length) <= limit)
    .map((other) => ({ other, steps: spellingSteps(name, other) }))
    .filter(({ steps }) => steps <= limit)
    .sort((a, b) => a.steps - b.steps)
    .slice(0, 3)
    .map(({ other }) => other);
}

/** 1文字ずつ足す、消す、替えるを、何回すれば同じつづりになるか */
function spellingSteps(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

/** $ を除いた番地。ほかのシートなら、名前を付ける */
function address({ sheet, row, col }) {
  return (sheet === null ? '' : sheetPrefix(sheet)) + colName(col) + (row + 1);
}

/** 「C1 の「あ」は」のような、文の始まり @param {Node} arg @param {Value} value argの答え */
function quoteValue(arg, value) {
  const node = ungroup(arg);
  return `${node.type === 'cell' ? `${address(node)} の` : ''}「${shorten(toText(value))}」は`;
}

function shorten(text) {
  const chars = [...text];
  return chars.length > 20 ? `${chars.slice(0, 20).join('')}…` : text;
}

function childrenOf(node) {
  if (node.type === 'binary') return [node.left, node.right];
  if (node.type === 'call') return node.args;
  return node.type === 'unary' || node.type === 'percent' ? [node.value] : [];
}

/**
 * 木を描く場所を決める。x は左からの列（親は子の真ん中）、depth は上からの段
 * @typedef {{ x: number, depth: number, label: string, value: string|null, isError: boolean, isCause: boolean, parent: TreeNode|null }} TreeNode
 * @param {Report} report @returns {{ nodes: TreeNode[], columns: number, rows: number }|null} 大きすぎれば null
 */
function layoutTree({ text, root, values, cause }) {
  const nodes = [];
  let columns = 0;
  let rows = 0;
  // 200個で止めるので、呼び出しも200より深くならない
  const add = (wrapped, parent, depth) => {
    if (nodes.length === MAX_TREE) return null;
    const node = ungroup(wrapped);
    const children = childrenOf(node);
    const answer = values.get(node);
    const isStep = node.type === 'call' || node.type === 'cell' || children.length > 0;
    const item = {
      x: 0,
      depth,
      label: node.type === 'empty' ? '（省略）' : node.type === 'percent' ? '%' : node.type === 'call' ? node.name : node.op ?? text.slice(node.start, node.end),
      value: isStep && answer !== undefined ? (answer === null ? '（空）' : toText(answer)) : null, // エラーで止まると、計算していない所が残る
      isError: answer instanceof CellError,
      isCause: node === cause,
      parent,
    };
    nodes.push(item);
    rows = Math.max(rows, depth + 1);
    const places = [];
    for (const child of children) {
      const place = add(child, item, depth + 1);
      if (!place) return null;
      places.push(place.x);
    }
    item.x = places.length ? (places[0] + places.at(-1)) / 2 : columns++;
    return item;
  };
  return add(root, null, 0) && { nodes, columns, rows };
}
