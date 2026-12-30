// 「">=100"」や「"りんご*"」のような条件を読み、合うセルを探す

/** 条件の文字に書いた、比べる相手。数、真偽、エラーの記号として読めれば、そのものにする @returns {number|string|boolean|CellError} */
function wantedOf(text) {
  const n = toNumber(text);
  if (typeof n === 'number') return n;
  if (/^(true|false)$/i.test(text)) return /true/i.test(text);
  return Object.values(ERRORS).find(({ code }) => code === text.toUpperCase()) ?? text;
}

/** 条件に合うかを答える関数を作る @param {Value} criterion @returns {(value: Value) => boolean} */
function criterionOf(criterion) {
  let op = '=';
  let want = criterion ?? 0; // 空のセルを条件にすると、0 とみなす
  if (typeof criterion === 'string') {
    const [, sign, text] = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(criterion);
    if (!text) {
      if (!sign) return (value) => value === null || value === '';
      if (sign === '=') return (value) => value === null;
      return (value) => sign === '<>' && value !== null;
    }
    op = sign ?? '=';
    want = wantedOf(text);
  }
  if (op !== '=' && op !== '<>') {
    // 大小は、同じ種類のものだけを比べる
    return (value) => typeof value === typeof want && value !== null && !(value instanceof CellError) && COMPARE[op](compareValues(value, want));
  }
  const same = sameAs(want);
  return op === '=' ? same : (value) => !same(value);
}

/** @param {number|string|boolean|CellError} want @returns {(value: Value) => boolean} */
function sameAs(want) {
  if (typeof want === 'string') {
    const matches = patternOf(want);
    return (value) => typeof value === 'string' && matches(value);
  }
  if (typeof want !== 'number') return (value) => value === want;
  const rounded = round15(want);
  return (value) => {
    const n = typeof value === 'string' ? toNumber(value) : value; // 文字として入った数も、同じ数とみなす
    return typeof n === 'number' && round15(n) === rounded;
  };
}

/**
 * 文字の型。* は何文字でも、? は1文字に合う。~ を前に付けると、ただの文字になる。大文字と小文字は区別しない
 * @param {string} pattern @returns {(text: string) => boolean}
 */
function patternOf(pattern) {
  const ANY = 0;
  const ONE = 1;
  const parts = [];
  const chars = [...pattern.toLowerCase()];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '~' && '*?~'.includes(chars[i + 1] ?? ' ')) parts.push(chars[++i]);
    else parts.push(chars[i] === '*' ? ANY : chars[i] === '?' ? ONE : chars[i]);
  }
  if (!parts.includes(ANY) && !parts.includes(ONE)) {
    const plain = parts.join('');
    return (text) => text.toLowerCase() === plain;
  }
  return (text) => {
    const letters = [...text.toLowerCase()];
    let at = 0;
    let part = 0;
    let star = -1; // 最後に通った * の場所と、そのとき合わせていた文字
    let from = 0;
    while (at < letters.length) {
      if (parts[part] === ANY) {
        star = part++;
        from = at;
      } else if (part < parts.length && (parts[part] === ONE || parts[part] === letters[at])) {
        part++;
        at++;
      } else if (star >= 0) {
        // 合わなくなったら、最後の * に1文字多く持たせて、やり直す
        part = star + 1;
        at = ++from;
      } else return false;
    }
    while (parts[part] === ANY) part++;
    return part === parts.length;
  };
}

/** エラーを答えにして、その理由を残す @param {Node} arg 直す所 */
function fail(note, arg, error, message) {
  note?.because?.(arg, message);
  return error;
}

/** 番地か範囲で渡されたもの @typedef {{ node: CellToken|RangeToken, range: Range, reader: ReadValue }} Area */

/** @param {Node} arg @returns {Area|CellError} 番地でも範囲でもなければ #VALUE! */
function areaOf(arg, read, note) {
  const node = ungroup(arg);
  if (node.type !== 'cell' && node.type !== 'range') {
    const value = evaluate(arg, read, note);
    return value instanceof CellError ? value : fail(note, arg, ERRORS.VALUE, 'ここには、A1:A10 のような範囲か番地を書きます');
  }
  const range = refRange(node);
  const reader = readerOf(node, read);
  if (range !== ERRORS.REF && reader) return { node, range, reader };
  note?.(node, ERRORS.REF);
  return ERRORS.REF;
}

/** 番地も、1つだけの範囲とみなす @param {CellToken|RangeToken} node @returns {Range|CellError} */
function refRange(node) {
  return rangeOf(node.type === 'range' ? node : { from: node, to: node });
}

/**
 * 条件に全部合う所を順に見る。visit がエラーを返したら、そこでやめる
 * @param {Node[]} pairs 範囲、条件、範囲、条件… @param {Range|null} size 大きさをそろえる相手
 * @param {(down: number, right: number) => CellError|undefined} visit 左上からいくつ目か @returns {CellError|undefined}
 */
function eachMatch(pairs, size, read, note, visit) {
  const tests = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const area = areaOf(pairs[i], read, note);
    if (area instanceof CellError) return area;
    const { top, left, bottom, right } = area.range;
    size ??= area.range;
    if (bottom - top !== size.bottom - size.top || right - left !== size.right - size.left) {
      return fail(note, pairs[i], ERRORS.VALUE, '範囲の大きさがそろっていません。どの範囲も、同じ行の数と列の数にしてください');
    }
    const criterion = evaluateCatching(pairs[i + 1], read, note);
    if (criterion.escaped) return criterion.value;
    tests.push({ reader: area.reader, top, left, fits: criterionOf(criterion.value) });
  }
  for (let down = 0; down <= size.bottom - size.top; down++) {
    for (let right = 0; right <= size.right - size.left; right++) {
      if (!tests.every(({ reader, top, left, fits }) => fits(reader(top + down, left + right)))) continue;
      const error = visit(down, right);
      if (error) return error;
    }
  }
}

/** 条件に合う所の数をまとめる @param {Area} area 足すほう。左上だけを使う @returns {Value} */
function sumMatches(pairs, area, size, read, note, finish) {
  const { node, reader, range } = area;
  let total = 0;
  let count = 0;
  const error = eachMatch(pairs, size, read, note, (down, right) => {
    const [row, col] = [range.top + down, range.left + right];
    if (!inTable(row, col)) return;
    const value = reader(row, col);
    if (value instanceof CellError) {
      note?.(node, value, { sheet: node.sheet, row, col });
      return value;
    }
    if (typeof value !== 'number') return;
    total += value;
    count++;
  });
  if (error) return error;
  const answer = finish(total, count);
  return answer instanceof CellError || Number.isFinite(answer) ? answer : ERRORS.NUM;
}

/** SUMIF と AVERAGEIF。足す範囲は、本家と同じく左上だけを使い、大きさは調べる範囲に合わせる */
function sumIf(name, finish) {
  return {
    min: 2,
    max: 3,
    usage: `${name}(調べる範囲, 条件, ${name === 'SUMIF' ? '足す' : '平均する'}範囲)`,
    run([where, criterion, what = where], read, note) {
      const area = areaOf(what, read, note);
      return area instanceof CellError ? area : sumMatches([where, criterion], area, null, read, note, finish);
    },
    // 書いた範囲より広く読むことがある。そこが変わったときも、計算し直せるように
    alsoReads([where, , what]) {
      const [like, node] = [where, what ?? where].map(ungroup);
      if (![like, node].every(({ type }) => type === 'cell' || type === 'range')) return [];
      const [size, start] = [like, node].map(refRange);
      if (size === ERRORS.REF || start === ERRORS.REF) return [];
      const to = { row: Math.min(MAX_ROWS - 1, start.top + size.bottom - size.top), col: Math.min(MAX_COLS - 1, start.left + size.right - size.left) };
      return [{ ...node, type: 'range', from: { row: start.top, col: start.left }, to }];
    },
  };
}

/** COUNTIF と COUNTIFS @returns {Value} */
function countMatches(pairs, read, note) {
  let count = 0;
  return eachMatch(pairs, null, read, note, () => void count++) ?? count;
}
