// セルの中の折り返しと、上下の寄せ。描くときと、行の高さを決めるときに、同じ計算を使う

const CELL_PAD = 6; // 文字の左右のすき間。style.css の --pad と同じ
const LINE_PAD = 3; // 文字の上下のすき間
const MAX_WRAPS = 20000; // 折り返しを覚えておく数

/** 文字の幅を測るもの。画面では view.js が、本物の書体で測るものに替える。画面のないテストでは、全角を1、半角を半分とみなす */
const textMeter = {
  /** @param {string} letter @param {Style} style */
  widthOf: (letter, style) => fontPixel(style.fontSize) * (/^[\x00-\x7f]/.test(letter) ? 0.5 : 1),
};

/** 1行の高さ。ピクセル @param {number|null} fontSize */
const lineHeight = (fontSize) => Math.ceil(fontPixel(fontSize) * 1.4);

/** その大きさの文字が、lines 行入る行の高さ。ふつうの高さより低くはしない @param {number|null} fontSize */
const heightFor = (fontSize, lines = 1) => Math.min(MAX_SIZE, Math.max(ROW_H, lineHeight(fontSize) * lines + LINE_PAD * 2));

/** 高さ h のセルの中で、文字の始まる位置。入りきらなければ、始めの行を見せる @param {Style['valign']} valign @param {number} total 全部の行の高さ @param {number} line 1行の高さ */
function textTop(valign, h, total, line) {
  if (total > h - LINE_PAD * 2) return Math.min(LINE_PAD, (h - line) / 2);
  return { top: LINE_PAD, middle: (h - total) / 2 }[valign] ?? h - LINE_PAD - total;
}

/**
 * 幅に収まるように、行に分ける。英字の単語は、できるだけ途中で切らない。「、」や「」」は行の始めに、「「」は行の終わりに置かない
 * @param {(text: string) => number} widthOf @returns {string[]}
 */
function wrapText(text, width, widthOf) {
  return text.split(/\r\n?|\n/).flatMap((paragraph) => {
    const lines = [];
    let line = '';
    let used = 0; // いまの行の幅。長い文字でも速いように、足していく
    const add = (part) => {
      const more = widthOf(part);
      if (used + more <= width) {
        line += part;
        used += more;
      } else if (part.length > 1 && more > width && lettersOf(part).length > 1) for (const letter of lettersOf(part)) add(letter); // 1行に入らない単語
      else {
        if (line) lines.push(line.trimEnd());
        line = part.trimStart();
        used = line ? more : 0;
      }
    };
    for (const part of paragraph.match(/[「『（【〔［｛〈《]*(?:[\p{Script=Latin}\p{N}'’.,_-]+|[\s\S]\p{M}*)[、。，．・：；！？）」』】〕］｝〉》ー々]*/gu) ?? []) add(part);
    return [...lines, line.trimEnd()];
  });
}

/** 1文字ずつ。濁点などの付く記号は、前の文字と分けない */
const lettersOf = (text) => text.match(/[\s\S]\p{M}*/gu) ?? [];

const letterWidths = new Map(); // 書体ごとの、文字の幅
const wraps = new Map(); // 前に決めた折り返し

/** 幅 w のセルに書く行。折り返さない文字は、1行 @param {string} text @param {number} w セルの幅 @param {Style} style @returns {string[]} */
function wrappedLines(text, w, style) {
  const font = `${style.bold} ${style.italic} ${style.fontSize}`;
  const key = `${font} ${w} ${text}`;
  const known = wraps.get(key);
  if (known) return known;
  if (!letterWidths.has(font)) letterWidths.set(font, new Map());
  const widths = letterWidths.get(font);
  const widthOfLetter = (letter) => {
    let width = widths.get(letter);
    if (width === undefined) widths.set(letter, (width = textMeter.widthOf(letter, style)));
    return width;
  };
  const widthOf = (part) => (part.length === 1 ? widthOfLetter(part) : lettersOf(part).reduce((sum, letter) => sum + widthOfLetter(letter), 0));
  const lines = wrapText(text, Math.max(1, w - CELL_PAD * 2 - 1), widthOf); // 1 は、セルの間の線
  if (wraps.size >= MAX_WRAPS) wraps.clear();
  wraps.set(key, lines);
  return lines;
}
