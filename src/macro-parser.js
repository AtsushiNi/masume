// ますめ語の1行の字句を、何をするかの木にする。表は見ないので、見出しや行が本当にあるかは、動かすときに調べる

/**
 * どこを変えるか。start と end は、その行の文字の中での位置
 * @typedef {{ start: number, end: number } & ({ type: 'row', row: number } | { type: 'cells', range: Range } | { type: 'column', name: string })} MacroTarget
 *
 * 入れるもの。typed は、セルに打ったときと同じに読む（数、日付、= で始まる式）。text は、そのままの文字
 * @typedef {{ type: 'typed'|'text', text: string, start: number, end: number }} MacroValue
 *
 * 1つの文。語順と言い換えが違っても、意味が同じなら同じ木になる。color は「黄」のような名前
 * @typedef {{ start: number, end: number } & (
 *   { type: 'fill', target: MacroTarget, color: string } | { type: 'bold', target: MacroTarget } | { type: 'put', target: MacroTarget, value: MacroValue } |
 *   { type: 'sort', target: MacroTarget, descending: boolean } | { type: 'use', sheet: { name: string, start: number, end: number } }
 * )} Statement
 *
 * 言葉のまとまりと、そのあとの助詞。kind は、target、color、bold、order、value、sheet、table か、まだ何か決まらない name
 * @typedef {{ kind: string, start: number, end: number, particle: WordToken|null, [more: string]: any }} Phrase
 */

/** 文が読めない理由。fix があれば、start から end までを、これに替えると直る */
class MacroReadError extends ReadError {
  constructor(message, { start, end }, fix = null) {
    super(message, start, end);
    this.fix = fix;
  }
}

/** 動詞ごとの、文に書けるものと、見本 */
const VERBS = {
  する: { kinds: ['target', 'color', 'bold', 'value'], example: '4行目 を 黄色に する' },
  塗る: { kinds: ['target', 'color'], example: '4行目 を 黄色に 塗る' },
  入れる: { kinds: ['target', 'value'], example: 'B2 に 500 を 入れる' },
  並べる: { kinds: ['target', 'order', 'table'], example: '「金額」の列 を 大きい順に 並べる' },
  使う: { kinds: ['sheet'], example: '「売上」シート の 表 を 使う' },
};
const COLOR_NAMES = Object.keys(MACRO_WORDS.color).join('、');
/** 知らない言葉に「に」が付いているとき、代わりに書けるもの */
const HINTS = { する: `見た目には、「太字」と色（${COLOR_NAMES}）が使えます。`, 塗る: `色は、${COLOR_NAMES}が使えます。`, 入れる: '入れる所は、B2 のような番地で書きます。', 並べる: '並べ方は、「大きい順」か「小さい順」です。' };
/** それだけでは、何を指すか決まらない言葉 */
const ALONE = {
  行: '行は、「4行目」のように、表の左端の番号で書きます。',
  列: '列は、「「金額」の列」のように、見出しの名前で書きます。',
  シート: 'シートは、「「売上」シート」のように、名前で書きます。',
  セル: 'セルは、「B2」のように、番地で書きます。',
};
/** 打ち間違いを直すときに見比べる言葉。短い言葉は、別の言葉と区別できないので入れない */
const LONG_WORDS = Object.values(MACRO_WORDS).flatMap((words) => Object.values(words).flat()).map((word) => word.replace(' ', '')).filter((word) => word.length > 2);
const VALUE_TYPES = ['number', 'string', 'name', 'error', 'op', 'open', 'close', 'comma'];

class MacroParser {
  /** @param {string} text 1行分 */
  constructor(text) {
    this.text = text;
    this.tokens = macroTokens(text);
    this.pos = 0;
  }

  get token() {
    return this.tokens[this.pos];
  }

  /** いまの字句か、いくつか先の字句が、その言葉か */
  isWord(type, value, ahead = 0) {
    const token = this.tokens[this.pos + ahead];
    return token?.type === type && (value === undefined || token.value === value);
  }

  slice({ start, end }) {
    return this.text.slice(start, end);
  }

  /** 理由の文に出す、打たれたままの文字。もう「」が付いていれば重ねない */
  quote(part) {
    const text = this.slice(part);
    return /^「[^「」]*」$/.test(text) ? text : `「${text}」`;
  }

  fail(message, part, fix = null) {
    throw new MacroReadError(message, part, fix);
  }

  /** @returns {Statement|null} 空の行なら null @throws {MacroReadError} */
  statement() {
    if (!this.tokens.length) return null;
    /** @type {Phrase[]} */
    this.phrases = [];
    while (this.token && this.token.type !== 'verb') this.phrases.push(this.phrase());
    const verb = this.token;
    if (!verb) this.noVerb();
    this.pos++;
    if (this.token) this.fail('1つの行には、文を1つだけ書きます。ここから次の行に分けてください。', { start: this.token.start, end: this.tokens.at(-1).end });
    this.verb = verb;
    this.check();
    const made = { する: () => this.change(), 塗る: () => this.paint(), 入れる: () => this.put(), 並べる: () => this.sort(), 使う: () => this.use() }[verb.value]();
    return { ...made, start: this.tokens[0].start, end: verb.end };
  }

  noVerb() {
    const strange = this.phrases.find(({ kind, isQuoted }) => kind === 'name' && !isQuoted);
    if (strange) this.unknown(strange);
    const last = this.tokens.at(-1);
    this.fail(`文の終わりに、${Object.keys(VERBS).map((word) => `「${word}」`).join('')}のどれかを書きます。例：${VERBS.する.example}`, last);
  }

  // ---- 言葉のまとまり

  /** @returns {Phrase} */
  phrase() {
    const thing = this.thing();
    const next = this.token;
    if (!next) return { ...thing, particle: null };
    if (next.type === 'verb') {
      if (thing.kind === 'name' && !thing.isQuoted) this.unknown({ ...thing, particle: null });
      this.fail(`${this.quote(thing)}のあとに、「を」や「に」がありません。例：${VERBS[next.value].example}`, thing);
    }
    if (next.type !== 'particle') this.unjoined(thing, next);
    this.pos++;
    if (['と', 'から', 'まで'].includes(next.value)) this.fail('1つの文で変えられる所は、いまは1つだけです。文を分けるか、続いたセルなら B2:B5 のように書いてください。', { start: thing.start, end: next.end });
    if (next.value === 'の' && !(thing.kind === 'target' && thing.target.type === 'column' && this.isWord('word') && this.isOrder())) {
      if (!this.token) this.fail(`${this.quote({ start: thing.start, end: next.end })}のあとが、ありません。`, next);
      if (this.token.type === 'unknown') this.unknown({ ...this.token, particle: null });
      this.fail(`${this.quote({ start: thing.start, end: this.token.end })}は、どこを指すのか決められません。「4行目」「B2」「「金額」の列」のどれかで書いてください。`, { start: thing.start, end: this.token.end });
    }
    return { ...thing, particle: next };
  }

  /** 言葉のすぐあとに、助詞も動詞もない */
  unjoined(thing, next) {
    if (next.type === 'unknown' && next.message) this.fail(next.message, next);
    if (thing.kind === 'name' && !thing.isQuoted) this.unknown({ ...thing, particle: null });
    if (thing.kind === 'target' && next.type === 'op') this.fail('式を入れるなら、始めに「=」を付けます。例：B2 に =A1*2 を 入れる', { start: thing.start, end: next.end });
    if (next.type === 'unknown') this.unknown({ ...next, particle: null });
    this.fail(`${this.quote(thing)}と${this.quote(next)}の間に、「を」や「に」がありません。`, next);
  }

  isOrder(ahead = 0) {
    return this.isWord('word', '大きい順', ahead) || this.isWord('word', '小さい順', ahead);
  }

  /** まとまりを1つ読む。助詞の手前まで */
  thing() {
    const token = this.token;
    const { type, value, start, end } = token;
    if (type === 'unknown' && token.message) this.fail(token.message, token);
    if (type === 'particle') this.fail(`${this.quote(token)}の前に、言葉がありません。`, token);
    if (type === 'quoted' || type === 'unknown' || type === 'name') return this.named();
    if (VALUE_TYPES.includes(type)) return this.value();
    this.pos++;
    if (type === 'row') return this.target({ type: 'row', row: token.row, start, end });
    if (type === 'cell' || type === 'range') return this.cells(token);
    if (type === 'color') return { kind: 'color', color: value, start, end };
    if (value === '太字') return { kind: 'bold', start, end };
    if (value === '大きい順' || value === '小さい順') return { kind: 'order', descending: value === '大きい順', start, end };
    if (value === '表') return { kind: 'table', start, end };
    if (value === 'セル' && (this.isWord('cell') || this.isWord('range'))) return this.cells(this.tokens[this.pos++], start);
    return this.fail(ALONE[value], token);
  }

  target(target) {
    return { kind: 'target', target, start: target.start, end: target.end };
  }

  /** 番地か範囲。「B2 の セル」も同じ */
  cells(token, start = token.start) {
    const { from, to } = token.type === 'range' ? token : { from: token, to: token };
    const range = { top: Math.min(from.row, to.row), left: Math.min(from.col, to.col), bottom: Math.max(from.row, to.row), right: Math.max(from.col, to.col) };
    if (!inTable(range.bottom, range.right)) this.fail(`${this.quote(token)}は、表の外です。表は、${cellName(MAX_ROWS - 1, MAX_COLS - 1)} までです。`, token);
    const skip = this.isWord('word', 'セル') ? 1 : this.isWord('particle', 'の') && this.isWord('word', 'セル', 1) ? 2 : 0;
    this.pos += skip;
    return this.target({ type: 'cells', range, start, end: this.tokens[this.pos - 1].end });
  }

  /** 名前で始まるもの。列、シートか、それだけでは何か決まらない名前。「」のない名前は、すぐあとの言葉で列と分かるときだけ受け取る */
  named() {
    const { type, value, start, end } = this.token;
    const isQuoted = type === 'quoted';
    const skip = this.isWord('particle', 'の', 1) ? 2 : 1;
    const to = (count) => {
      this.pos += count;
      return { start, end: this.tokens[this.pos - 1].end };
    };
    if (this.isWord('word', '列', skip)) {
      const isLetters = type === 'name' && /^[A-Z]{1,3}$/i.test(value) && colIndex(value) < MAX_COLS;
      const whole = { start, end: this.tokens[this.pos + skip].end };
      if (isLetters) this.fail(`列は、見出しの名前で書きます。見出しが「${value}」なら、「${value}」の列 と書いてください。`, whole, `「${value}」の列`);
      return this.target({ type: 'column', name: value, ...to(skip + 1) });
    }
    if (skip === 2 && this.isOrder(2)) return this.target({ type: 'column', name: value, ...to(1) });
    if (isQuoted && this.isWord('word', 'シート', skip)) {
      const more = this.isWord('particle', 'の', skip + 1) && this.isWord('word', '表', skip + 2) ? 2 : 0;
      return { kind: 'sheet', name: value, ...to(skip + 1 + more) };
    }
    if (isQuoted && skip === 2 && this.isWord('word', '表', 2)) return { kind: 'sheet', name: value, ...to(3) };
    if (type === 'name') return this.value();
    this.pos++;
    return { kind: 'name', name: value, isQuoted, start, end };
  }

  /** 入れるもの。「=」で始まれば式で、ほかは、数や日付か、"" で囲んだ文字 */
  value() {
    const first = this.token;
    const isFormula = first.type === 'op' && first.value === '=';
    const types = [...VALUE_TYPES, 'unknown', ...(isFormula ? ['cell', 'range', 'quoted'] : [])];
    const from = this.pos;
    while (this.token && types.includes(this.token.type)) {
      if (this.token.type === 'unknown' && this.token.message) this.fail(this.token.message, this.token);
      this.pos++;
    }
    const tokens = this.tokens.slice(from, this.pos);
    const place = { start: first.start, end: tokens.at(-1).end };
    const text = this.slice(place);
    const made = (type, content) => ({ kind: 'value', value: { type, text: content, ...place }, ...place });
    if (tokens.length === 1 && first.type === 'string') return made('text', first.value);
    if (isFormula) {
      const strange = tokens.find(({ type }) => type === 'unknown' || type === 'quoted');
      if (strange) this.fail(`式の中の${this.quote(strange)}は読めません。式には、B2 のような番地を書きます。`, strange);
      try {
        parseFormula(text);
      } catch (e) {
        if (!(e instanceof ReadError)) throw e;
        this.fail(e.message, { start: place.start + e.start, end: place.start + e.end });
      }
      return made('typed', text);
    }
    if (typeof readTyped(text).value !== 'string') return made('typed', text);
    // 数でも日付でもない。文字のつもりか、式のつもりか、決められない
    const isWords = tokens.some(({ type }) => type === 'unknown' || type === 'name') && !tokens.some(({ type }) => type === 'string' || type === 'open');
    if (isWords) return { kind: 'name', name: text, isQuoted: false, ...place };
    return this.fail('このままでは読めません。計算するなら、始めに「=」を付けます。例：B2 に =A1*2 を 入れる', place);
  }

  // ---- 何をする文か

  /** どの動詞にも共通の、読めない所 */
  check() {
    const { value: verb } = this.verb;
    const { kinds, example } = VERBS[verb];
    for (const phrase of this.phrases) {
      const { kind, particle } = phrase;
      if (kind === 'name') this.settle(phrase);
      else if (verb === '入れる' && particle.value === 'を') this.checkPut(phrase);
      if (!kinds.includes(phrase.kind)) this.fail(`「${verb}」の文では、${this.quote(phrase)}は使えません。例：${example}`, phrase);
    }
  }

  /** 何か決まらない名前を、動詞から決める。1つに決まらなければ聞く */
  settle(phrase) {
    const { name, isQuoted, particle } = phrase;
    const { value: verb } = this.verb;
    // 並べ替えに書く名前は、列のほかにない
    if (isQuoted && verb === '並べる') return Object.assign(phrase, this.target({ type: 'column', name, start: phrase.start, end: phrase.end }));
    if (verb === '入れる' && particle.value === 'を') {
      const text = `"${name.replaceAll('"', '""')}"`;
      return this.fail(`${this.quote(phrase)}という文字を入れるなら、${text} と書きます。`, phrase, text);
    }
    if (!isQuoted) return this.unknown(phrase);
    if (verb === '使う') return this.fail(`「${name}」シート のことですか？`, phrase, `「${name}」シート`);
    return this.fail(`「${name}」の列 のことですか？`, phrase, `「${name}」の列`);
  }

  /** 「入れる」の前の「を」。色や番地では、意味が2つある */
  checkPut(phrase) {
    const text = this.slice(phrase);
    if (phrase.kind === 'color' || phrase.kind === 'bold') this.fail(`「${text}」という文字を入れるなら、"${text}" と書きます。見た目を変えるなら、「B2 を ${text}に する」と書きます。`, phrase);
    if (phrase.kind === 'target' && phrase.target.type === 'cells' && this.phrases.some((other) => other !== phrase && other.kind === 'target')) this.fail(`${text} の値を使うなら、=${text} と書きます。入れる所なら、「${text} に」と書きます。`, phrase, `=${text}`);
  }

  /** 知らない言葉 */
  unknown({ name, value, start, end, particle }) {
    const word = name ?? value;
    const part = { start, end };
    const near = word.length > 2 ? nearName(word, LONG_WORDS) : null;
    if (near) this.fail(`「${word}」は読めません。「${near}」のことですか？`, part, near);
    if (particle && 'をは'.includes(particle.value)) this.fail(`「${word}」は読めません。「${word}」の列 のことですか？ 名前は「」で囲みます。`, part, `「${word}」の列`);
    const isHow = particle && 'にくで'.includes(particle.value);
    const verb = this.tokens.find(({ type }) => type === 'verb')?.value;
    return this.fail(`「${word}」は、ますめ語にない言葉です。${(isHow && HINTS[verb]) || '見出しやシートの名前なら、「」で囲みます。'}`, part);
  }

  /**
   * 種類に合うまとまりを1つ取り出し、助詞を確かめる
   * @param {string[]} kinds @param {string} particles 使える助詞。1つ目が、直すときの見本 @param {string} missing ないときの理由
   */
  take(kinds, particles, missing) {
    const found = this.phrases.filter(({ kind }) => kinds.includes(kind));
    if (!found.length) this.fail(`${missing}例：${VERBS[this.verb.value].example}`, { start: this.tokens[0].start, end: this.verb.end });
    if (found.length > 1) this.fail(`1つの文に書けるのは、${this.quote(found[0])}か${this.quote(found[1])}の、どちらか1つです。文を分けてください。`, found[1]);
    const [phrase] = found;
    const { particle } = phrase;
    if (!particles.includes(particle.value)) this.fail(`${this.quote(phrase)}のあとの${this.quote(particle)}は、「${particles[0]}」と書きます。`, particle, particles[0]);
    return phrase;
  }

  change() {
    const how = this.take(['color', 'bold', 'value'], this.phrases.some(({ kind }) => kind === 'value') ? 'に' : 'にく', 'どう変えるのかが、ありません。');
    const { target } = this.take(['target'], 'をは', 'どこを変えるのかが、ありません。');
    if (how.kind === 'value') return this.putInto(target, how.value);
    return how.kind === 'color' ? { type: 'fill', target, color: how.color } : { type: 'bold', target };
  }

  /** 「4行目 を 黄色に 塗る」と「4行目 に 黄色を 塗る」 */
  paint() {
    const isColorFirst = this.phrases.some(({ kind, particle }) => kind === 'color' && particle.value === 'を');
    const { color } = this.take(['color'], isColorFirst ? 'を' : 'にでく', '何色に塗るのかが、ありません。');
    const { target } = this.take(['target'], isColorFirst ? 'にへは' : 'をは', 'どこを塗るのかが、ありません。');
    return { type: 'fill', target, color };
  }

  put() {
    const { value } = this.take(['value'], 'を', '何を入れるのかが、ありません。');
    return this.putInto(this.take(['target'], 'にへは', 'どこに入れるのかが、ありません。').target, value);
  }

  putInto(target, value) {
    if (target.type !== 'cells') this.fail(`入れる所は、B2 のような番地で書きます。例：${VERBS.入れる.example}`, target);
    return { type: 'put', target, value };
  }

  /** 「表 を 「金額」の 大きい順に 並べる」とも書ける */
  sort() {
    const table = this.phrases.find(({ kind }) => kind === 'table');
    if (table && !'をは'.includes(table.particle.value)) this.take(['table'], 'を', '');
    const { target } = this.take(['target'], 'をはでの', 'どの列で並べるのかが、ありません。');
    if (target.type !== 'column') this.fail(`並べ替えの基準は、「金額」の列 のように、見出しの名前で書きます。`, target);
    const { descending } = this.take(['order'], 'にで', '「大きい順」か「小さい順」かが、ありません。');
    return { type: 'sort', target, descending };
  }

  use() {
    const { name, start, end } = this.take(['sheet'], 'を', 'どのシートの表を使うのかが、ありません。');
    return { type: 'use', sheet: { name, start, end } };
  }
}

/** ますめ語の1行を読む @param {string} text @returns {Statement|null} 空の行なら null @throws {MacroReadError} */
function parseSentence(text) {
  return new MacroParser(text).statement();
}

/**
 * ますめ語の全部の行を読む。読めない行があっても、ほかの行は読む
 * line は1から数えた行番号。problem は読めない理由で、その中の位置は、その行の文字の中で数える
 * @param {string} text @returns {{ line: number, text: string, statement: Statement|null, problem: MacroReadError|null }[]}
 */
function readMacro(text) {
  return text.split(/\r\n|\r|\n/).map((each, i) => {
    const read = { line: i + 1, text: each, statement: null, problem: null };
    try {
      read.statement = parseSentence(each);
    } catch (e) {
      if (!(e instanceof MacroReadError)) throw e;
      read.problem = e;
    }
    return read;
  });
}

/** 行番号を付けた、理由の文 */
function lineProblem(line, { message }) {
  return `${line}行目：${message}`;
}
