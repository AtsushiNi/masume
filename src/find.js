// 検索と置き換え。どのセルに合うかと、置き換えたあとのセルを決める。画面での動き方は、ここでは決めない

/**
 * 探すもの。isExact なら、大文字と小文字、全角と半角の英数字と記号を区別する。isWhole なら、セルの全体が同じもの
 * @typedef {{ word: string, isExact?: boolean, isWhole?: boolean }} FindQuery
 * @typedef {{ sheet: Sheet, row: number, col: number }} FoundCell
 */

/** 区別しない文字をそろえる。文字の数は変えない（置き換える所を、元の文字で数えるため） */
function foldText(text) {
  const half = toHalf(text);
  const low = half.toLowerCase();
  // 小文字にすると長くなる文字が、まれにある
  return low.length === half.length ? low : Array.from({ length: half.length }, (_, i) => (half[i].toLowerCase().length === 1 ? half[i].toLowerCase() : half[i])).join('');
}

/** 文字が合うかを答える関数を作る @param {FindQuery} query @returns {(text: string) => boolean} */
function finderOf({ word, isExact = false, isWhole = false }) {
  if (!word) return () => false;
  const want = isExact ? word : foldText(word);
  return (text) => {
    if (text.length < want.length || (isWhole && text.length !== want.length)) return false;
    const seen = isExact ? text : foldText(text);
    return isWhole ? seen === want : seen.includes(want);
  };
}

/** 合う所を全部替えた文字 @param {string} text @param {FindQuery} query @param {string} to */
function replacedText(text, { word, isExact = false, isWhole = false }, to) {
  if (isWhole) return to;
  const [seen, want] = isExact ? [text, word] : [foldText(text), foldText(word)];
  let out = '';
  let done = 0;
  for (let at = seen.indexOf(want); at >= 0; at = seen.indexOf(want, done)) {
    out += text.slice(done, at) + to;
    done = at + want.length;
  }
  return out + text.slice(done);
}

/** シートの中の、合うセル。左上から右へ、下へ。見えている文字か、打ち直すときの文字（式など）に合えばよい @param {Sheet} sheet @param {FindQuery} query @returns {{ shown: FoundCell[], hidden: number }} hidden は、隠れた行か列にある数 */
function findCells(sheet, query) {
  const fits = finderOf(query);
  const shown = [];
  let hidden = 0;
  if (!query.word) return { shown, hidden };
  for (const [row, col, cell] of sheet.cellsIn(bandOf('row', 0, MAX_ROWS))) {
    if (cell.value === null && !cell.formula) continue;
    if (!fits(sheet.textAt(row, col)) && !fits(editText(sheet, row, col))) continue;
    if (sheet.rowInfo.isHidden(row) || sheet.colInfo.isHidden(col)) hidden++;
    else shown.push({ sheet, row, col });
  }
  return { shown, hidden };
}

/** いまのセルの次か前の、合うセルの番号。終わりまで行ったら、反対の端へ戻る @param {FoundCell[]} found シートの並びの順 @param {FoundCell} from @param {1|-1} step @returns {number} なければ -1 */
function nextFound(book, found, from, step) {
  const placeOf = ({ sheet, row, col }) => (book.placeOf(sheet.id) * MAX_ROWS + row) * MAX_COLS + col;
  const here = placeOf(from);
  if (!found.length) return -1;
  if (step > 0) return Math.max(0, found.findIndex((each) => placeOf(each) > here));
  const before = found.findLastIndex((each) => placeOf(each) < here);
  return before < 0 ? found.length - 1 : before;
}

/**
 * 1つのセルを置き換えたもの。打ち直したのと同じに読む
 * @param {FoundCell} place @param {FindQuery} query @param {string} to
 * @returns {{ cell: Cell|null, problem: null } | { problem: 'answer'|'formula' }} answer は、式の答えや桁区切りのように、見えているだけの文字に合ったもの。formula は、式として読めなくなるもの
 */
function replacedCell({ sheet, row, col }, query, to) {
  const text = editText(sheet, row, col);
  if (!finderOf(query)(text)) return { problem: 'answer' };
  try {
    return { cell: enterCell(sheet, row, col, replacedText(text, query, to)), problem: null };
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return { problem: 'formula' };
  }
}

/** 置き換えられないものを、文にする @param {{ place: FoundCell, problem: 'answer'|'formula' }[]} skipped @returns {string} なければ空 */
function skippedText(skipped) {
  const labels = { answer: '式の答えや桁区切りなので、元の式か値を直してください', formula: '式として読めなくなるので、変えていません' };
  return Object.entries(labels).flatMap(([problem, label]) => {
    const places = skipped.filter((each) => each.problem === problem).map(({ place }) => placeText([place.row, place.col]));
    return places.length ? [`${places.slice(0, MAX_PLACES).join('、')}${places.length > MAX_PLACES ? ` など${places.length.toLocaleString('ja-JP')}個` : ''}は、${label}。`] : [];
  }).join('');
}

/** 全部を置き換える命令の並び。まとめて1回分の取り消しにするのは、呼ぶ側 @param {FoundCell[]} found @returns {{ commands: object[], count: number, skipped: { place: FoundCell, problem: 'answer'|'formula' }[] }} */
function replaceCommands(found, query, to) {
  const cells = new Map();
  const skipped = [];
  let count = 0;
  for (const place of found) {
    const { sheet, row, col } = place;
    const { cell, problem } = replacedCell(place, query, to);
    if (problem) skipped.push({ place, problem });
    else if (!sameCell(cell, sheet.getCell(row, col))) {
      if (!cells.has(sheet.id)) cells.set(sheet.id, []);
      cells.get(sheet.id).push([row, col, cell]);
      count++;
    }
  }
  return { commands: Array.from(cells, ([sheet, list]) => ({ name: 'setCells', sheet, cells: list })), count, skipped };
}
