// 式の答えがどう出たかを調べる。エラーの説明と、式の木のパネルに使う

const MAX_TREE = 200;

/**
 * 計算しながら、途中の答えを全部残す。cause は、最初にエラーになった所
 * @typedef {{ text: string, root: Node, value: Value, values: Map<Node, Value>, cause: Node|null }} Report
 * @param {string} text @param {ReadValue} read @returns {Report} @throws {ReadError}
 */
function inspectFormula(text, read) {
  const root = parseFormula(text);
  const values = new Map();
  let cause = null;
  const value = answerOf(root, read, (node, answer) => {
    values.set(node, answer);
    if (answer instanceof CellError) cause ??= node;
  });
  return { text, root, value, values, cause };
}

/** エラーの理由と、直す所の位置 @param {Report} report @returns {{ message: string, start: number, end: number }|null} エラーでなければ null */
function explainError({ text, value, values, cause }) {
  if (!cause) return null;
  const at = ({ start, end }, message) => ({ message, start, end });
  const source = shorten(text.slice(cause.start, cause.end));
  if (cause.type === 'cell' && inTable(cause.row, cause.col)) {
    return at(cause, `${address(cause)} のエラー（${value.code}）が伝わっています。${address(cause)} を直すと、ここも直ります`);
  }
  if (value === ERRORS.REF) return at(cause, `「${source}」は表の外です。使えるのは A1 から ${colName(MAX_COLS - 1)}${MAX_ROWS} までです`);
  if (cause.type === 'range') return at(cause, '範囲は、SUM(A1:B3) のように、関数の括弧の中で使います');
  if (value === ERRORS.DIV) {
    const divisor = ungroup(cause.right);
    if (cause.op === '/' && values.get(divisor) === null) return at(cause.right, `0で割っています。${address(divisor)} は空なので、0とみなします`);
    if (cause.op === '/') return at(cause.right, '0で割っています。割る数を、0でない数にしてください');
    return at(cause, '0を、マイナスの数で累乗しています。0で割るのと同じなので、答えがありません');
  }
  if (value === ERRORS.VALUE) {
    const parts = cause.type === 'binary' ? [cause.left, cause.right] : [cause.value];
    const bad = parts.find((part) => toNumber(values.get(part)) instanceof CellError);
    const place = ungroup(bad).type === 'cell' ? `${address(ungroup(bad))} の` : '';
    return at(bad, `${place}「${shorten(toText(values.get(bad)))}」は数として読めないので、計算できません`);
  }
  if (value === ERRORS.NUM) {
    const [a, b] = cause.op === '^' ? [cause.left, cause.right].map((part) => toNumber(values.get(part))) : [];
    if (a === 0 && b === 0) return at(cause, '0の0乗は、答えが決まっていません');
    if (a < 0 && !Number.isInteger(b)) return at(cause, 'マイナスの数を、小数で累乗しています。答えが、ふつうの数になりません');
    return at(cause, '答えが大きすぎます。扱えるのは、およそ 1.8E+308 までです');
  }
  if (value === ERRORS.NAME) return at(cause, `「${source}」という名前はありません。文字として使うなら、"${source}" のように「"」で囲みます`);
  return at(cause, '関数を使う計算は、まだできません');
}

/** $ を除いた番地 */
function address({ row, col }) {
  return colName(col) + (row + 1);
}

function shorten(text) {
  const chars = [...text];
  return chars.length > 20 ? `${chars.slice(0, 20).join('')}…` : text;
}

/** 括弧は、木の形で分かるので出さない */
function ungroup(node) {
  while (node.type === 'group') node = node.value;
  return node;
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
