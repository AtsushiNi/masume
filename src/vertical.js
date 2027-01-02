// 縦書き。1文字ずつ下へ積み、行は右から左へ進む。決めるのは置き方だけで、画面には触らない

/** 文字を積む間かく。ピクセル @param {number|null} fontSize */
const letterHeight = (fontSize) => Math.ceil(fontPixel(fontSize) * 1.1);

const TURNED = /^[ー〜～…‥―—–−\-=＝:：（）()「」『』【】〔〕［］[\]｛｝{}〈〉《》<>＜＞→←]/; // 向きが変わる文字
const POINTS = /^[、。，．]/; // 右上に付く文字
const SMALL_KANA = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/; // 少し右上に寄る文字

/** 縦に置くときの、文字の向きとずれ。ずれは、文字の大きさを1とする @returns {{ isTurned: boolean, dx: number, dy: number }} */
function verticalForm(letter) {
  const shift = POINTS.test(letter) ? 0.6 : SMALL_KANA.test(letter) ? 0.1 : 0;
  return { isTurned: TURNED.test(letter), dx: shift, dy: shift ? -shift : 0 };
}

/** 縦の行に分ける。始めの行が、一番右 @param {number} [most] 1行に入る文字の数。折り返さなければ、いくつでも @returns {string[][]} */
function verticalLines(text, most = Infinity) {
  return text.split(/\r\n?|\n/).flatMap((paragraph) => {
    const letters = lettersOf(paragraph);
    if (letters.length <= most) return [letters];
    return Array.from({ length: Math.ceil(letters.length / most) }, (_, i) => letters.slice(i * most, (i + 1) * most));
  });
}

/** 折り返さずに縦に書いたときの、行の高さ。ふつうの高さより低くはしない @param {number|null} fontSize */
const verticalHeight = (text, fontSize) => Math.min(MAX_SIZE, Math.max(heightFor(fontSize), Math.max(...verticalLines(text).map((line) => line.length)) * letterHeight(fontSize) + LINE_PAD * 2));

/** 高さ h のセルで、1行に入る文字の数。折り返さなければ、いくつでも @param {Style} style */
const lettersIn = (style, h) => (style.wrap ? Math.max(1, Math.floor((h - LINE_PAD * 2) / letterHeight(style.fontSize))) : Infinity);
