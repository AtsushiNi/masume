// 式の答えがどう出たかを調べる。エラーの説明と、式の木のパネルに使う

const MAX_TREE = 200;

/**
 * 計算しながら、途中の答えを全部残す。cause は、答えのエラーが生まれた所。from は、それが範囲なら、その中のセル
 * @typedef {{ text: string, root: Node, value: Value, values: Map<Node, Value>, cause: Node|null, from: { row: number, col: number }|undefined, loop: number[]|null }} Report
 * @param {string} text @param {ReadValue} read @param {number[]|null} [loop] 番地が輪になっていれば、その道（Answers.loopOf）
 * @returns {Report} @throws {ReadError}
 */
function inspectFormula(text, read, loop = null) {
  const root = parseFormula(text, Infinity);
  const values = new Map();
  if (loop) {
    // 計算はしていないので、式の全体と、輪へ続く番地にだけ答えを付ける
    const cause = [...refsIn(root)].find((ref) => reaches(ref, loop[1] ?? loop[0]));
    for (const node of [ungroup(root), cause]) values.set(node, ERRORS.LOOP);
    return { text, root, value: ERRORS.LOOP, values, cause, loop };
  }
  const places = new Map();
  const value = answerOf(root, read, (node, answer, from) => {
    values.set(node, answer);
    if (from) places.set(node, from);
  });
  const cause = value instanceof CellError ? causeOf(root, values) : null;
  return { text, root, value, values, cause, from: places.get(cause), loop };
}

/** エラーを、伝わってきたほうへ下りる。COUNT のように、中のエラーを無視したところへは下りない */
function causeOf(root, values) {
  for (let node = root; ; ) {
    const next = (node.type === 'group' ? [node.value] : childrenOf(node)).find((child) => values.get(child) instanceof CellError);
    if (!next) return node;
    node = next;
  }
}

/** 番地か範囲が、その場所を含むか */
function reaches(ref, key) {
  const { cells, ranges } = readsOf(ref);
  const [row, col] = [Math.floor(key / MAX_COLS), key % MAX_COLS];
  return cells.has(key) || ranges.some(({ top, left, bottom, right }) => row >= top && row <= bottom && col >= left && col <= right);
}

/** 輪の道を、A1 → B1 → A1 のように書く。長ければ途中を省く */
function loopText(loop) {
  const names = loop.map((key) => address({ row: Math.floor(key / MAX_COLS), col: key % MAX_COLS }));
  return [...(names.length > 5 ? [...names.slice(0, 4), '…'] : names), names[0]].join(' → ');
}

/** エラーの理由と、直す所の位置 @param {Report} report @returns {{ message: string, start: number, end: number }|null} エラーでなければ null */
function explainError({ text, value, values, cause, from, loop }) {
  if (!cause) return null;
  const at = ({ start, end }, message) => ({ message, start, end });
  if (loop) {
    const [self] = loopText(loop).split(' ');
    if (loop.length === 1) return at(cause, `${self} の式が、${self} 自身を使っています。いつまでも答えが出ないので、ほかのセルを使う式に直してください`);
    return at(cause, `番地が輪になっています（${loopText(loop)}）。いつまでも答えが出ないので、どれか1つを直して、輪を切ってください`);
  }
  const source = shorten(text.slice(cause.start, cause.end));
  const origin = cause.type === 'cell' && inTable(cause.row, cause.col) ? cause : from;
  if (origin) return at(cause, `${address(origin)} のエラー（${value.code}）が伝わっています。${address(origin)} を直すと、ここも直ります`);
  if (cause.type === 'error') {
    if (value === ERRORS.REF) return at(cause, `読んでいたセルの番地が、表の外へ出てなくなりました。「${source}」を、正しい番地に書き直してください`);
    return at(cause, `式の中に、エラーの記号「${source}」が書いてあります。数や番地に書き直してください`);
  }
  if (value === ERRORS.REF) return at(cause, `「${source}」は表の外です。使えるのは A1 から ${colName(MAX_COLS - 1)}${MAX_ROWS} までです`);
  if (cause.type === 'range') return at(cause, '範囲は、SUM(A1:B3) のように、まとめて計算する関数の括弧の中に、そのまま書きます');
  if (value === ERRORS.DIV) {
    if (cause.type === 'call') return at(cause, '平均する数がありません。空のセルと、セルの中の文字は数えません');
    const divisor = ungroup(cause.right);
    if (cause.op === '/' && values.get(divisor) === null) return at(cause.right, `0で割っています。${address(divisor)} は空なので、0とみなします`);
    if (cause.op === '/') return at(cause.right, '0で割っています。割る数を、0でない数にしてください');
    return at(cause, '0を、マイナスの数で累乗しています。0で割るのと同じなので、答えがありません');
  }
  if (value === ERRORS.VALUE) {
    // SUM などは、セルの中の文字を飛ばすので、原因はじかに書いた値にある
    const skipsCells = cause.type === 'call' && functionNamed(cause.name).max === MAX_ARGS;
    const bad = childrenOf(cause).find((part) => toNumber(values.get(part) ?? null) instanceof CellError && !(skipsCells && ungroup(part).type === 'cell'));
    const place = ungroup(bad).type === 'cell' ? `${address(ungroup(bad))} の` : '';
    const shown = `${place}「${shorten(toText(values.get(bad)))}」は`;
    if (cause.name === 'IF') return at(bad, `${shown}、正しいか違うかを決められません。A1>0 のような条件を書いてください`);
    return at(bad, `${shown}数として読めないので、計算できません`);
  }
  if (value === ERRORS.NUM) {
    const [a, b] = cause.op === '^' ? [cause.left, cause.right].map((part) => toNumber(values.get(part))) : [];
    if (a === 0 && b === 0) return at(cause, '0の0乗は、答えが決まっていません');
    if (a < 0 && !Number.isInteger(b)) return at(cause, 'マイナスの数を、小数で累乗しています。答えが、ふつうの数になりません');
    return at(cause, '答えが大きすぎます。扱えるのは、およそ 1.8E+308 までです');
  }
  if (cause.type === 'call' && value === ERRORS.NAME) return at(cause, `「${cause.name}」という関数は、まだありません。使えるのは ${Object.keys(FUNCTIONS).join('、')} です`);
  return at(cause, `「${source}」という名前はありません。文字として使うなら、"${source}" のように「"」で囲みます`);
}

/** $ を除いた番地 */
function address({ row, col }) {
  return colName(col) + (row + 1);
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
