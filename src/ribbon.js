// タブ付きの道具の並び。タブ、枠、ボタンの置き方だけを決める。本物のExcelの配置に合わせ、絵は全部このために描いた

/**
 * kind は形。big は絵の下に名前、named は絵の右に名前、icon は絵だけ、pick は選ぶ欄
 * face は絵。PICTURES の名前か、そのまま出す文字。name の改行は、そこで折る
 * tool は押したときの道具の名前（Input.useTool）。なければ「ますめにはありません」と出して、灰色にする
 * more は、押すとメニューが開くか。toggle は、押した印が付くか。bar は、絵の下に色を見せるか。key は Ctrl / Cmd と押すキー
 * @typedef {{ kind: 'big'|'named'|'icon'|'pick', face: string, name: string, tool?: string, season?: string, more?: boolean, toggle?: boolean, bar?: boolean, key?: string, width?: number }} RibbonItem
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
};

const itemOf = (kind) => (face, name, tool, more = {}) => ({ kind, face, name, tool, ...more });
const bigItem = itemOf('big');
const namedItem = itemOf('named');
const iconItem = itemOf('icon');
const pickItem = itemOf('pick');
const MORE = { more: true };
const TOGGLE = { toggle: true };

/** @type {{ name: string, groups: RibbonGroup[] }[]} */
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
      { name: 'クリップボード', parts: [bigItem('貼', '貼り付け'), [[namedItem('切', '切り取り')], [namedItem('写', 'コピー')], [namedItem('刷', '書式のコピー')]]] },
      {
        name: 'フォント',
        parts: [[
          [pickItem('游ゴシック', '文字の種類', undefined, { width: 100 }), pickItem('11', '文字の大きさ', 'size', { width: 54 }), iconItem('大', '大きくする'), iconItem('小', '小さくする')],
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
          [iconItem('円', '通貨'), iconItem('％', 'パーセント'), iconItem('，', '桁区切り'), iconItem('.00', '小数の桁を増やす', 'more'), iconItem('.0', '小数の桁を減らす', 'less')],
        ]],
      },
      { name: 'スタイル', parts: [bigItem('条', '条件付き\n書式', 'rules', MORE), bigItem('表', 'テーブルの\n書式', undefined, MORE), bigItem('型', 'セルの\nスタイル', undefined, MORE)] },
      { name: 'セル', parts: [[[namedItem('挿', '挿入', 'insert', MORE)], [namedItem('削', '削除', 'delete', MORE)], [namedItem('幅', '高さと幅', undefined, MORE)]]] },
      {
        name: '編集',
        parts: [
          [[namedItem('計', 'オートSUM')], [namedItem('続', 'フィル', undefined, MORE)], [namedItem('消', 'クリア', undefined, MORE)]],
          bigItem('並', '並べ替えと\nフィルター', 'sort', MORE), bigItem('探', '検索と\n置き換え', 'find', { key: 'F' }),
        ],
      },
    ],
  },
  { name: '挿入', groups: [{ name: '図', parts: [bigItem('shapes', 'グラフと\n図形', 'chart', MORE)] }] },
  {
    name: '表示',
    groups: [
      { name: '動き', parts: [bigItem('演', '演出', 'motion', TOGGLE)] },
      { name: '季節', parts: [['桜', '春', 'spring'], ['青楓', '夏', 'summer'], ['紅葉', '秋', 'autumn'], ['雪', '冬', 'winter']].map(([face, name, season]) => bigItem(face, name, undefined, { ...TOGGLE, season })) },
    ],
  },
];

/** 枠の中のボタンを、段をほどいて並べる @param {RibbonGroup} group */
const ribbonItems = ({ parts }) => parts.flat(2);

/** 押せるか @param {RibbonItem} each */
const isReady = ({ tool, season }) => Boolean(tool ?? season);

/** 乗せたときに出る文 @param {RibbonItem} each */
function ribbonTitle({ name, key, ...rest }) {
  const label = name.replace('\n', '');
  if (!isReady(rest)) return `${label}（ますめにはありません）`;
  return key ? `${label}（Ctrl / Cmd + ${key}）` : label;
}
