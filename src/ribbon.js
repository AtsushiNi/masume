// タブ付きの道具の並び。タブ、枠、ボタンの置き方だけを決める。本物のExcelの配置に合わせ、絵は全部このために描いた

/**
 * kind は形。big は絵の下に名前、named は絵の右に名前、icon は絵だけ、pick は選ぶ欄
 * face は絵。PICTURES の名前か、そのまま出す文字。name の改行は、そこで折る
 * tool は押したときの道具の名前（Input.useTool）。なければ「ますめにはありません」と出して、灰色にする
 * more は、押すとメニューが開くか。toggle は、押した印が付くか。bar は、絵の下に色を見せるか。key は Ctrl / Cmd と押すキー
 * later は、これから作るものか。灰色で「まだ動きません」と出す
 * @typedef {{ kind: 'big'|'named'|'icon'|'pick', face: string, name: string, tool?: string, season?: string, more?: boolean, toggle?: boolean, bar?: boolean, key?: string, width?: number, later?: boolean }} RibbonItem
 * parts の中の配列は、縦に積む段。その中の配列が、1段に並ぶボタン
 * @typedef {{ name: string, parts: (RibbonItem|RibbonItem[][])[] }} RibbonGroup
 */

/** 線の絵。20×20 の中に引く線 */
const PICTURES = {
  left: 'M3 5h14M3 9h9M3 13h14M3 17h9',
  center: 'M3 5h14M5.5 9h9M3 13h14M5.5 17h9',
  right: 'M3 5h14M8 9h9M3 13h14M8 17h9',
  top: 'M3 3h14M6 7h8M6 11h8',
  middle: 'M6 6h8M3 10h14M6 14h8',
  bottom: 'M6 9h8M6 13h8M3 17h14',
  outdent: 'M9 5h8M9 10h8M9 15h8M6 7l-3 3 3 3',
  indent: 'M9 5h8M9 10h8M9 15h8M3 7l3 3-3 3',
  wrap: 'M3 5h14M3 10h11a3 3 0 010 6h-3m2-2l-2 2 2 2M3 16h4',
  merge: 'M3 4h14v12H3zM3 10h3m11 0h-3M6 8l2 2-2 2M14 8l-2 2 2 2',
  grid: 'M3 3h14v14H3zM10 3v14M3 10h14',
  shapes: 'M3 3h8v8H3zM13 8a4.5 4.5 0 11-4.5 5',
  undo: 'M8 4L4 8l4 4M4 8h8a4 4 0 010 8H8',
  redo: 'M12 4l4 4-4 4M16 8H8a4 4 0 000 8h4',
  bars: 'M3 17h14M5.5 17V9M10 17V4M14.5 17v-6',
  polyline: 'M3 15l4-6 4 3 6-8',
  pie: 'M10 3a7 7 0 107 7h-7zM13 2.5A6 6 0 0117.5 7H13z',
  up: 'M6 16V4m-3 3l3-3 3 3M12 6h5l-5 8h5',
  down: 'M6 4v12m-3-3l3 3 3-3M12 6h5l-5 8h5',
  funnel: 'M3 4h14l-5.5 7v6l-3-2v-4z',
  freeze: 'M3 3h14v14H3zM3 7h14M7 3v14',
  tree: 'M10 4v4M10 8L5 12M10 8l5 4M5 12v4M15 12v4',
};

const itemOf = (kind) => (face, name, tool, more = {}) => ({ kind, face, name, tool, ...more });
const bigItem = itemOf('big');
const namedItem = itemOf('named');
const iconItem = itemOf('icon');
const pickItem = itemOf('pick');
const MORE = { more: true };
const TOGGLE = { toggle: true };
const LATER = { later: true };
const FIND = bigItem('探', '検索と\n置き換え', 'find', { key: 'F' });

/** タブの左に、いつも出ているもの */
const QUICK = [iconItem('undo', '元に戻す', 'undo', { key: 'Z' }), iconItem('redo', 'やり直す', 'redo', { key: 'Shift + Z' })];

/** isSeal は、朱色で見せるタブか @type {{ name: string, isSeal?: boolean, groups: RibbonGroup[] }[]} */
const RIBBON = [
  {
    name: 'ファイル',
    groups: [
      { name: 'ファイル', parts: [bigItem('開', '開く', 'open', { key: 'O' }), bigItem('保', '保存', 'save', { key: 'S' }), bigItem('新', '新しい表'), bigItem('刷', '印刷')] },
      { name: '知らせ', parts: [bigItem('知', '入らなかった\nもの', 'report')] },
    ],
  },
  {
    name: 'ホーム',
    groups: [
      { name: 'クリップボード', parts: [bigItem('貼', '貼り付け', 'paste', { key: 'V' }), [[namedItem('切', '切り取り', 'cut', { key: 'X' })], [namedItem('写', 'コピー', 'copy', { key: 'C' })], [namedItem('刷', '書式のコピー')]]] },
      {
        name: 'フォント',
        parts: [[
          [pickItem('游ゴシック', '文字の種類', undefined, { width: 100 }), pickItem('11', '文字の大きさ', 'size', { width: 54 }), iconItem('大', '大きくする', 'larger'), iconItem('小', '小さくする', 'smaller')],
          [
            iconItem('太', '太字', 'bold', { ...TOGGLE, key: 'B' }), iconItem('斜', '斜体', 'italic', { ...TOGGLE, key: 'I' }), iconItem('下', '下線', 'underline', { ...TOGGLE, key: 'U' }),
            iconItem('grid', '罫線', 'lines', { ...MORE, bar: true }), iconItem('塗', '塗りつぶしの色', 'fill', { ...MORE, bar: true }), iconItem('字', '文字の色', 'color', { ...MORE, bar: true }), iconItem('仮', 'ふりがな', undefined, MORE),
          ],
        ]],
      },
      {
        name: '配置',
        parts: [[
          [iconItem('top', '上に寄せる', 'top', TOGGLE), iconItem('middle', '上下の真ん中', 'middle', TOGGLE), iconItem('bottom', '下に寄せる', 'bottom', TOGGLE), iconItem('縦', '縦書き', 'vertical', TOGGLE), namedItem('wrap', '折り返す', 'wrap', TOGGLE)],
          [iconItem('left', '左に寄せる', 'left', TOGGLE), iconItem('center', '中央に寄せる', 'center', TOGGLE), iconItem('right', '右に寄せる', 'right', TOGGLE), iconItem('outdent', '字下げを減らす'), iconItem('indent', '字下げを増やす'), namedItem('merge', '結合', 'merge', TOGGLE)],
        ]],
      },
      {
        name: '数値',
        parts: [[
          [pickItem('標準', '表示形式', 'format', { width: 136 })],
          [iconItem('円', '通貨', 'yen', { key: 'Shift + 4' }), iconItem('％', 'パーセント', 'percent', { key: 'Shift + 5' }), iconItem('，', '桁区切り', 'comma', { key: 'Shift + 1' }), iconItem('.00', '小数の桁を増やす', 'more'), iconItem('.0', '小数の桁を減らす', 'less')],
        ]],
      },
      { name: 'スタイル', parts: [bigItem('条', '条件付き\n書式', 'rules', MORE), bigItem('表', 'テーブルの\n書式', undefined, MORE), bigItem('型', 'セルの\nスタイル', undefined, MORE)] },
      { name: 'セル', parts: [[[namedItem('挿', '挿入', 'insert', MORE)], [namedItem('削', '削除', 'delete', MORE)], [namedItem('幅', '高さと幅', 'lineSize', MORE)]]] },
      {
        name: '編集',
        parts: [
          [[namedItem('計', 'オートSUM', 'sum')], [namedItem('続', 'フィル', 'extend', MORE)], [namedItem('消', 'クリア', 'clear', MORE)]],
          bigItem('並', '並べ替えと\nフィルター', 'sort', MORE), FIND,
        ],
      },
    ],
  },
  {
    name: '挿入',
    groups: [
      { name: '図', parts: [bigItem('画', '画像'), bigItem('shapes', '図形', 'shapes', MORE), bigItem('印', 'アイコン')] },
      { name: 'グラフ', parts: [bigItem('bars', '棒', 'bar'), bigItem('polyline', '折れ線', 'line'), bigItem('pie', '円', 'pie'), bigItem('柄', 'デザイン', 'design', MORE)] },
    ],
  },
  {
    name: '数式',
    groups: [
      {
        name: '関数ライブラリ',
        parts: [
          bigItem('関', '関数の\n挿入'), bigItem('計', 'オート\nSUM', 'sum'),
          ...[['財', '財務'], ['論', '論理'], ['文', '文字列'], ['日', '日付'], ['探', '検索と\n行列'], ['数', '数学']].map(([face, name]) => bigItem(face, name, undefined, MORE)),
        ],
      },
      { name: '式を調べる', parts: [bigItem('tree', '式の木', 'tree', TOGGLE), bigItem('元', '参照元の\nトレース'), bigItem('先', '参照先の\nトレース')] },
    ],
  },
  {
    name: 'データ',
    groups: [
      {
        name: '並べ替えとフィルター',
        parts: [
          [[iconItem('up', '昇順', 'ascending')], [iconItem('down', '降順', 'descending')]],
          bigItem('並', '並べ替え', 'sort', MORE), bigItem('funnel', 'フィルター', 'toggleFilter', { ...TOGGLE, key: 'Shift + L' }),
          [[namedItem('消', 'クリア', 'showAll')], [namedItem('再', '再適用', 'refilter')]],
        ],
      },
      { name: '検索', parts: [FIND] },
    ],
  },
  {
    name: '表示',
    groups: [
      { name: 'ウィンドウ', parts: [bigItem('freeze', '見出しの\n固定', 'freeze', MORE), bigItem('隠', '行と列を\n隠す', 'hide', MORE), bigItem('割', '分割')] },
      { name: '動き', parts: [bigItem('演', '演出', 'motion', TOGGLE)] },
      { name: '季節', parts: [['桜', '春', 'spring'], ['青楓', '夏', 'summer'], ['紅葉', '秋', 'autumn'], ['雪', '冬', 'winter']].map(([face, name, season]) => bigItem(face, name, undefined, { ...TOGGLE, season })) },
    ],
  },
  { name: 'ますめ語', isSeal: true, groups: [{ name: 'ますめ語', parts: [bigItem('書', '新しく\n書く', undefined, LATER), bigItem('動', '動かす', undefined, LATER), bigItem('録', '操作を\n記録', undefined, LATER), bigItem('覧', '一覧', undefined, LATER)] }] },
];

/** 枠の中のボタンを、段をほどいて並べる @param {RibbonGroup} group */
const ribbonItems = ({ parts }) => parts.flat(2);

/** 押せるか @param {RibbonItem} each */
const isReady = ({ tool, season }) => Boolean(tool ?? season);

/** 乗せたときに出る文 @param {RibbonItem} each */
function ribbonTitle({ name, key, later, ...rest }) {
  const label = name.replace('\n', '');
  if (!isReady(rest)) return `${label}（${later ? 'まだ動きません' : 'ますめにはありません'}）`;
  return key ? `${label}（Ctrl / Cmd + ${key}）` : label;
}
