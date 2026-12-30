// 条件付き書式を、貼り付け、切り取り、オートフィルに合わせて動かす。同じ条件は、できるだけ1つにまとめておく

/**
 * 動かしている途中の条件。values は、from のセルから見て書いた式。ranges は、空になることもある
 * old は、いまのシートにある元の条件。seen は、写す元のシート（番号が home）で見えていた所
 * @typedef {{ rule: Rule, ranges: readonly Range[], from: { row: number, col: number }, values?: readonly string[], old: Rule|null, home?: number, seen?: Range[] }} RulePiece
 */

const cornerOf = ({ top, left }) => ({ row: top, col: left });
const sharedRange = (a, b) => ({ top: Math.max(a.top, b.top), left: Math.max(a.left, b.left), bottom: Math.min(a.bottom, b.bottom), right: Math.min(a.right, b.right) });

/** 四角を1つくり抜いた残り @param {readonly Range[]} ranges @param {Range} hole @returns {readonly Range[]} かからなければ、元のまま */
function withoutRange(ranges, hole) {
  if (!ranges.some((range) => overlap(range, hole))) return ranges;
  return ranges.flatMap((range) => {
    if (!overlap(range, hole)) return [range];
    const { top, bottom } = sharedRange(range, hole);
    return [{ ...range, bottom: hole.top - 1 }, { ...range, top, bottom, right: hole.left - 1 }, { ...range, top, bottom, left: hole.right + 1 }, { ...range, top: hole.bottom + 1 }]
      .filter((part) => part.top <= part.bottom && part.left <= part.right);
  });
}

/** 合わせると四角になるものを、つなげる @param {readonly Range[]} ranges @returns {Range[]} */
function joinedRanges(ranges) {
  const fits = (a, b) => (a.left === b.left && a.right === b.right && a.top <= b.bottom + 1 && b.top <= a.bottom + 1)
    || (a.top === b.top && a.bottom === b.bottom && a.left <= b.right + 1 && b.left <= a.right + 1) || contains(a, b) || contains(b, a);
  const out = [];
  for (let range of ranges) {
    for (let i; (i = out.findIndex((other) => fits(other, range))) >= 0; ) range = boundsOf([out.splice(i, 1)[0], range]);
    out.push(range);
  }
  return out;
}

/** 四角の中の part を、range に繰り返し並べたときの場所。はみ出す分は切る @param {Range} part @param {Range} source もとの四角 @param {{ top: number, left: number }} origin 繰り返しの始まり */
function tiledRanges(part, source, range, origin) {
  const spans = (low, high) => {
    const size = source[high] - source[low] + 1;
    const [first, last] = [part[low] - source[low], part[high] - source[low]];
    if (first === 0 && last === size - 1) return [[range[low], range[high]]];
    const out = [];
    for (let n = origin[low] - Math.ceil((origin[low] - range[low]) / size) * size; n <= range[high]; n += size) {
      const span = [Math.max(n + first, range[low]), Math.min(n + last, range[high])];
      if (span[0] <= span[1]) out.push(span);
    }
    return out;
  };
  const cols = spans('left', 'right');
  return spans('top', 'bottom').flatMap(([top, bottom]) => cols.map(([left, right]) => ({ top, left, bottom, right })));
}

/** 範囲にかかる条件と、かかる所 @param {Sheet} sheet @param {Range} range @returns {{ rule: Rule, seen: Range[] }[]} */
function copyRules(sheet, range) {
  return sheet.rules.map((rule) => ({ rule, seen: rule.ranges.filter((each) => overlap(each, range)).map((each) => sharedRange(each, range)) })).filter(({ seen }) => seen.length);
}

/** シートの条件を、動かせる形にする。holes の所からは外す @param {Sheet} sheet @param {readonly Range[]} holes @returns {RulePiece[]} */
function rulePieces(sheet, holes) {
  return sheet.rules.map((rule) => ({ rule, old: rule, from: anchorOf(rule.ranges), values: rule.values, ranges: holes.reduce(withoutRange, rule.ranges) }));
}

/** 範囲と式のほかが、同じ条件か @param {Rule} a @param {Rule} b */
function sameSettings(a, b) {
  const text = ({ kind, op, text, count, percent, stops, style }) => JSON.stringify([kind, op, text, count, !!percent, !!stops, Object.entries(style).sort()]);
  return text(a) === text(b);
}

/** 2つを1つにまとめる。まとめると意味が変わるなら null @param {RulePiece} piece @param {RulePiece} other @returns {RulePiece|null} */
function joinedPiece(piece, other) {
  if (!piece.ranges.length) return piece.old === other.rule ? { ...other, old: piece.old } : null;
  if (!sameSettings(piece.rule, other.rule)) return null;
  const ranges = joinedRanges([...piece.ranges, ...other.ranges]);
  if (!piece.values) return { ...piece, ranges };
  const from = anchorOf(ranges);
  const values = rebased(piece, piece.from, from);
  // 戻しても同じなら、表の端で #REF! になっていない
  const fits = ({ values: own, from: to }) => rebased({ values }, from, to).every((text, i) => sameLetters(text, own[i]));
  return fits(piece) && fits(other) ? { ...piece, ranges, from, values } : null;
}

/**
 * 写したか動かした条件を、シートの条件に入れる。強さの順は保つ
 * 重なりと順位は、範囲の全部で決まるので、元の条件にだけつなげる
 * @param {Sheet} sheet @param {RulePiece[]} pieces シートの条件。書き換える @param {RulePiece[]} added 強い順
 */
function placePieces(sheet, pieces, added) {
  let at = 0;
  for (const piece of added) {
    const isSource = ({ old }) => old !== null && (old === piece.rule || (piece.home === sheet.id && piece.seen.every((part) => old.ranges.some((range) => contains(range, part)))));
    const isSurvey = piece.rule.kind === 'repeat' || piece.rule.kind === 'rank';
    const join = (allows) => pieces.findIndex((other, i) => i >= at && allows(other) && joinedPiece(other, piece));
    let i = join(isSource);
    if (i < 0 && !isSurvey) i = join(() => true);
    if (i < 0) pieces.splice((i = at), 0, piece);
    else pieces[i] = joinedPiece(pieces[i], piece);
    at = i + 1;
  }
}

/** 命令に渡す、新しい並び。変わらなければ null @param {Sheet} sheet @param {RulePiece[]} pieces @returns {Rule[]|null} */
function rulesFrom(sheet, pieces) {
  const rules = pieces.filter(({ ranges }) => ranges.length).map(({ rule, old, ranges, from, values }) => {
    const next = values ? rebased({ values }, from, anchorOf(ranges)) : undefined;
    if (old && JSON.stringify([ranges, next]) === JSON.stringify([old.ranges, old.values])) return old;
    return { ...rule, ranges, ...(next ? { values: next } : {}) };
  });
  return rules.length === sheet.rules.length && rules.every((rule, i) => rule === sheet.rules[i]) ? null : rules;
}

/** 範囲から条件を外したあとの並び。変わらなければ null @param {Sheet} sheet @param {Range} range */
function clearedRules(sheet, range) {
  return rulesFrom(sheet, rulePieces(sheet, [range]));
}

/** コピーした四角を貼ったあとの並び。先の条件は、四角の条件に替わる。変わらなければ null @param {Sheet} sheet @param {Block} block @param {Range} range */
function pastedRules(sheet, block, range) {
  if (!block.styled || (!block.rules && !sheet.rules.length)) return null;
  const pieces = rulePieces(sheet, [range]);
  const { home, source, found } = block.rules ?? { found: [] };
  placePieces(sheet, pieces, found.map(({ rule, seen }) => {
    const from = cornerOf(slide(boundsOf(seen), range.top - source.top, range.left - source.left));
    return { rule, old: null, home, seen, from, values: rebased(rule, anchorOf(rule.ranges), from), ranges: joinedRanges(seen.flatMap((part) => tiledRanges(part, source, range, range))) };
  }));
  return rulesFrom(sheet, pieces);
}

/** オートフィルのあとの並び。もとの範囲の条件を、残りへ写す。変わらなければ null @param {Sheet} sheet @param {Range} source @param {Range} range */
function filledRules(sheet, source, range) {
  if (!sheet.rules.length) return null;
  const rest = withoutRange([range], source);
  const pieces = rulePieces(sheet, rest);
  placePieces(sheet, pieces, rest.flatMap((side) => copyRules(sheet, source).map(({ rule, seen }) => {
    const ranges = joinedRanges(seen.flatMap((part) => tiledRanges(part, source, side, source)));
    const from = ranges.length ? anchorOf(ranges) : cornerOf(source);
    return { rule, old: null, home: sheet.id, seen, from, values: rebased(rule, anchorOf(rule.ranges), from), ranges };
  })).filter(({ ranges }) => ranges.length));
  return rulesFrom(sheet, pieces);
}

/**
 * セルを切り取って動かしたときの、条件の式。動いたセルを指す番地は、追いかける
 * $ のない番地はセルごとに違う所を指すので、範囲の始まりと終わりのセルから見て決める
 * @param {RulePiece} piece ranges と from は、動く前の場所 @param {{ source: Range, rows: number, cols: number, from: Sheet, to: Sheet }} trip @param {Sheet} home 条件のあるシート @param {boolean} rides 条件も一緒に動くか
 */
function followedValues(piece, trip, home, rides) {
  if (!piece.values || !piece.ranges.length) return piece.values;
  const { source, rows, cols, from, to } = trip;
  const isAway = from !== to;
  const { top, left, bottom, right } = boundsOf(piece.ranges);
  const views = [[top, left], [bottom, right]].map(([row, col]) => [row - piece.from.row, col - piece.from.col]);
  const seenFrom = (cell, [down, across]) => ({ ...cell, row: cell.absRow ? cell.row : cell.row + down, col: cell.absCol ? cell.col : cell.col + across });
  const viewed = (ref, view) => (ref.type === 'range' ? { ...ref, from: seenFrom(ref.from, view), to: seenFrom(ref.to, view) } : seenFrom(ref, view));
  const isFixed = (ref) => (ref.type === 'range' ? [ref.from, ref.to] : [ref]).every(({ absRow, absCol }) => absRow && absCol);
  const isHere = (ref) => pointsTo(ref, from, home);
  const move = ({ row, col }) => ({ row: row + rows, col: col + cols });
  return piece.values.map((text) => {
    // どのセルからも同じ所を指す番地は、セルの式と同じ。範囲の端だけが動いても、伸び縮みする
    const fixed = isAway ? text : followFormula(text, source, rows, cols, (ref) => isHere(ref) && isFixed(ref));
    return rewriteRefs(fixed, (ref) => {
      if (!isHere(ref) || (!isAway && isFixed(ref))) return null;
      const isHit = (view) => isInside(viewed(ref, view), source);
      const isOwn = rides && ref.sheet === null; // 条件と一緒に、シートも移る番地
      if (rides ? views.some(isHit) : views.every(isHit)) return isAway && !isOwn ? { move, sheet: to.name } : { move };
      return isAway && isOwn ? { sheet: from.name } : null;
    });
  });
}

/** 切り取って動かしたあとの、全部のシートの並び。変わるシートだけ @param {Book} book @param {{ source: Range, rows: number, cols: number, from: Sheet, to: Sheet }} trip @returns {Map<number, Rule[]>} */
function movedRules(book, trip) {
  const { source, rows, cols, from: home, to } = trip;
  const riding = copyRules(home, source).map(({ rule, seen }) => {
    const from = cornerOf(boundsOf(seen));
    const piece = { rule, old: null, home: home.id, seen, from, values: rebased(rule, anchorOf(rule.ranges), from), ranges: seen };
    return { ...piece, values: followedValues(piece, trip, home, true), from: { row: from.row + rows, col: from.col + cols }, ranges: seen.map((part) => slide(part, rows, cols)) };
  });
  const changes = new Map();
  for (const sheet of book.sheets) {
    const holes = [...(sheet === home ? [source] : []), ...(sheet === to ? [slide(source, rows, cols)] : [])];
    const pieces = rulePieces(sheet, holes).map((piece) => ({ ...piece, values: followedValues(piece, trip, sheet, false) }));
    if (sheet === to) placePieces(sheet, pieces, riding);
    const rules = rulesFrom(sheet, pieces);
    if (rules) changes.set(sheet.id, rules);
  }
  return changes;
}
