// 行の並びと列の並び。1つずつ高さや幅が違っても、位置と番号をすぐに引ける

const COL_W = 104;
const ROW_H = 26;
/** 幅と高さの限り。0（隠した行や列）は、まだない */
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

  sizeOf(n) {
    return this.get(n)?.size ?? this.autoOf(n) ?? this.normal;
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
    const next = firstFrom(this.edges, position);
    return this.edges[next] === position ? next : next - 1;
  }

  /** その位置から near 以内に、終わりの線がある番号。重なれば、手前の行や列。なければ null */
  edgeNear(position, near) {
    const n = this.at(position);
    if (n > 0 && position - this.startOf(n) < near) return n - 1;
    return n >= 0 && n < this.count && this.startOf(n + 1) - position <= near ? n : null;
  }
}
