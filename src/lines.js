// 行の並びと列の並び。1つずつ高さや幅が違っても、位置と番号をすぐに引ける

const COL_W = 104;
const ROW_H = 26;
/** 幅と高さの限り。隠した行や列だけは 0 になる */
const MIN_SIZE = 10;
const MAX_SIZE = 2000;

/** 番号から LineInfo を引く表に、位置の計算を足したもの。決めたことのある行や列だけを持つ。大きさは、画面のピクセル */
class Lines extends Map {
  /** @param {number} count 全部の数 @param {number} normal ふつうの大きさ */
  constructor(count, normal) {
    super();
    this.count = count;
    this.normal = normal;
    this.edges = null;
    /** フィルターで隠れた番号。情報（LineInfo）には入れない @type {ReadonlySet<number>} */
    this.filtered = new Set();
    /** 決めていないときの大きさ。中身で決まらなければ null @type {(n: number) => number|null} */
    this.autoOf = () => null;
    /** 番号の情報が変わったときに呼ぶ。全部なら null @type {(n: number|null) => void} */
    this.changed = () => {};
  }

  /** 位置を数え直す。自動の大きさが変わったときも呼ぶ */
  recount() {
    this.edges = null;
  }

  set(n, info) {
    this.edges = null;
    this.changed(n);
    return super.set(n, info);
  }

  delete(n) {
    this.edges = null;
    this.changed(n);
    return super.delete(n);
  }

  clear() {
    this.edges = null;
    this.changed(null);
    super.clear();
  }

  /** 手で隠したか、フィルターで隠れたか */
  isHidden(n) {
    return this.get(n)?.hidden === true || this.filtered.has(n);
  }

  /** n から step の向きに進んだ、最初の隠れていない番号。なければ null @param {1|-1} step */
  nextShown(n, step) {
    let to = n + step;
    while (to >= 0 && to < this.count && this.isHidden(to)) to += step;
    return to >= 0 && to < this.count ? to : null;
  }

  /** 並びの中の、見えている番号 @returns {number[]} */
  shownIn(first, last) {
    const out = [];
    for (let n = first; n <= last; n++) if (!this.isHidden(n)) out.push(n);
    return out;
  }

  /** 並びの中の、手で隠した番号。すぐ前とすぐ後ろに続くものも入れる。端の行や列を隠しても、となりから出せるように @returns {number[]} */
  hiddenNear(first, last) {
    let [from, to] = [first, last];
    while (from > 0 && this.isHidden(from - 1)) from--;
    while (to < this.count - 1 && this.isHidden(to + 1)) to++;
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((n) => this.get(n)?.hidden);
  }

  /** 隠した行や列の大きさは 0 */
  sizeOf(n) {
    const info = this.get(n);
    if (info?.hidden || this.filtered.has(n)) return 0;
    return info?.size ?? this.autoOf(n) ?? this.normal;
  }

  /** n番の始まりの位置。count 番なら、全体の終わり */
  startOf(n) {
    if (!this.edges) {
      this.edges = new Uint32Array(this.count + 1);
      for (let i = 0; i < this.count; i++) this.edges[i + 1] = this.edges[i] + this.sizeOf(i);
    }
    return this.edges[n];
  }

  get total() {
    return this.startOf(this.count);
  }

  /** その位置にある番号。前へはみ出したら -1、後ろなら count */
  at(position) {
    if (position < 0) return -1;
    if (position >= this.total) return this.count;
    let next = firstFrom(this.edges, position);
    if (this.edges[next] !== position) return next - 1;
    while (this.edges[next + 1] === position) next++; // 隠した行や列は、押せない
    return next;
  }

  /** その位置から near 以内に、終わりの線がある番号。重なれば、手前の行や列。なければ null */
  edgeNear(position, near) {
    const n = this.at(position);
    const before = n > 0 && position - this.startOf(n) < near ? this.nextShown(n, -1) : null;
    if (before !== null) return before;
    return n >= 0 && n < this.count && this.startOf(n + 1) - position <= near ? n : null;
  }
}
