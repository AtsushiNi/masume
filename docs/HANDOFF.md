# 引き継ぎ

環境やアカウントを替えるときに読む。終えるたびに書き直し、古い内容は残さない。

最終更新：2027-01-03（44日目のタスクは全部済。本人の確認待ち）

## いまの状態

- 7日目「表になった」の本人の確認に合格（2026-12-29）。1日目も合格
- 土台の設計は6つとも案Aに決定（`DESIGN.md`）
- `npm run check` と `node tools/browser-check.mjs`は通っている（画面なしのChrome。Macと、Linuxのクラウド環境で確認）。クラウド環境では、`exec /opt/pw-browsers/chromium --no-sandbox "$@"` とだけ書いた実行ファイルを作り、`CHROME=` に渡す（約1分）
- 12日目「式が読めた」のタスクは全部済で、本人の確認に合格（2026-12-29）。`main` に取り込み済み
- 18-1 済。`=B2*C2` が計算でき、元の値を変えると答えも変わる。空のセルは0、表の外は #REF!。答えは LibreOffice と比べた
- 流れ：`readCell(文字)` がセルを作る（`sheet.js`）。`sheet.get` が、式のセルなら `sheet.answers.get`（`recalc.js`）を呼び、中で `parseFormula`（`parser.js`、中で `lexer.js`）と `answerOf`（`calc.js`）を使って答えを出し、覚える
- 18-2 済。つながったセルの答えだけを捨て、次に読まれたときに、読むセルから順に計算する。1万個つながっても落ちない。時間は `SPEC.md` の「測った時間」
- 18-3 済。輪の中のセルは「#循環!」になり、選ぶと `A1 → B1 → A1` のように輪の道が出る。輪は `Answers.compute` が計算の順番を決めながら見つける。道は `sheet.loopOf(行, 列)` で取り出す
- 18-4 済。SUM、AVERAGE、COUNT、COUNTA、MIN、MAX、IF、ROUND が使える（`functions.js`）。足すときは `FUNCTIONS` に1つ書く。数が合うかは、読むときに `parser.js` が確かめる
- 18-5 済。式をコピーすると番地がずれ（`shiftFormula`）、切り取ると、読んでいた式が追いかける（`followFormula`、どちらも `refs.js`）。動かすのは `runMove`（`clipboard.js`）で、取り消しは1回分。1万個でも約0.05秒
- 18-6 済。18日目「セルがつながった」のタスクは全部済で、本人の確認に合格（2026-12-29）。`main` に取り込み済み。場面は `test/scene.test.mjs` と画面の試験で、346400 になることまで確かめた
- 24-1 済。範囲の端だけを切り取って動かすと、範囲が伸び縮みする（`refs.js` の `pullEdge` と `followFormula`）。端を範囲の中へ動かすと縮むことは、Microsoft のコミュニティの投稿でも確かめた
- 24-2 済。書式の一覧は `book.styles`（`styles.js`）。命令 `setStyle` は `{ bold: true }` のように変える項目だけを渡す。見た目は `sheet.styleAt(行, 列)` で読む（セル、行、列の順）。描画までつながっているが、付けるボタンはまだない（24-8）
- 24-3 済。表示形式は書式の `format` に、`#,##0` のような記号で持つ（`format.js`。よく使うものは `FORMATS`）。画面の文字は `sheet.textAt(行, 列)`。日付は通し番号の数
- 24-4 済。幅と高さは、行と列の情報の `size`。命令は `setRowInfo` と `setColInfo`（`sizes: [[番号, 大きさ]]`、null でふつうに戻す）。位置は `Lines`（`lines.js`）が数える。見出しで行や列をまるごと選べる
- 24-5 済。命令は `insertRows`、`deleteRows`、`insertCols`、`deleteCols`（`at` と `count`）。中身は `spliceLines`（`splice.js`）と `spliceFormula`（`refs.js`）。はみ出すかは `overflows` で先に調べられる
- 24-6 済。見出しの右クリックとキーで、選んだ数だけ足したり消したりできる。メニューは `Menu`（`view.js`）、操作は `Input.splice`。`Menu` はほかのメニューにも使える
- 24-7 済。表の上に数式バー（`#bar`。番地は `#address`、入力欄は `#formula`）。編集は1つだけで、セルの欄とバーの文字をそろえる。いま打っているほうは `Input.field`
- 24-8 済（並びは 44-1 で作り直した）。操作は `Input.useTool(道具の名前)` に集め、ボタンもキーも同じものを通る。選択肢は `Input.styleChoices`、表示形式の一覧は `FORMAT_CHOICES`（`format.js`）
- 24-9 済。色、文字、余白の値は、`style.css` の先頭の `:root` に集めた。季節で変わる5つ（`--accent`、`--accent-soft`、`--accent-tint`、`--wash`、`--line`）は、そのすぐ下に季節ごとに並ぶ。切り替えは `SeasonPicker`（`view.js`）が `<html data-season>` を変え、`THEME` を読み直す。Canvasの色は、描くたびに `THEME` から読む（変数に取っておかない）
- 和紙は `paintWashi`（`season.js`）が640pxの1枚を描き、`layWashi` が `--washi` に入れて `body` の背景に並べる。風景の所で見える。明るさの差は `test/season.test.mjs` が全部の季節で確かめる
- 24-10 済。風景の絵は `paintScene`、筆の線は `paintBrush`（どちらも `scenery.js`）。高さは `Scenery`（`view.js`）が `--scene-h` を変え、そのたびに `Input.paint` を呼んで、同じコマで表を描き直す。遅らせると、表が消えて見える
- 24-11 済。選択枠は `View.drawBrushFrame`。引いている途中は `isStroking` が真で、`Input.paint` が次のコマも描く。長い枠は、`paintBrush` の `seen` で見える所だけを描く。動きを入れるかは `Motion`（`view.js`）の `isOn` を見る。これから足す動きも、必ずこれに従う。ブラウザに覚えさせるときは `remember` と `recall` を使う
- 24-12 済。確定したときの動きは、順番を `rippleOf`（`ripple.js`、画面に触らない）が決め、`View.draw` がにじみ（`paintBlot`）と線（`drawTrails`）を描く。始めるのは `Input.setCells` だけ。`sheet.get` はいつも新しい値で、前の値を見せるのは絵だけ。`history.version` が変わると、残りは捨てる
- 24-13 済。24日目「それらしくなった」のタスクは全部済で、本人の確認に合格（2026-12-29）。`main` に取り込み済み。場面は `test/scene.test.mjs` と画面の試験で、346,400 と、行を足したあとの 376,400 まで確かめた。四季の写真は `docs/look.html` と見比べて、合っていた（舞う花びらなどは、`TASKS.md` の「余裕があれば」）
- 30-1 済。シートの命令は `addSheet`、`deleteSheet`、`renameSheet`、`moveSheet`。シートの名前は `title`（`name` は命令の名前）、場所は `at`。名前が使えるかは `nameProblem`（`book.js`）で先に調べられ、理由の文が返る。新しい名前は `freeName`
- 30-2 済。`=売上!B2` や `='4月 売上'!B2:B9` が計算でき、シートの操作、行と列、切り取りで、全シートの式が直る。試験は `test/cross.test.mjs`。答えと直り方は LibreOffice 24.2 と比べた
- 30-3 済。下の帯の見出しは `SheetTabs`、紙めくりは `Leaf`（どちらも `view.js`。絵は `scenery.js` の `paintLeaf`）。シートを切り替えるのは `Input.openSheet` だけで、選んだ所とスクロールは `Input.places` が覚える
- 30-4 済。`openXlsx(バイト列)`（`xlsx.js`）が、シートの名前と並びまで読んだ `Xlsx` を返す。ZIPは `zip.js`。開けないときは `FileError`（理由の文が `message`）
- 30-5 済。`readXlsx(xlsx)`（`xlsx-cells.js`）が、値と式を入れた新しい `Book` を返す。一緒に、`lost`（シートなど）、`losses`（理由とシートごとの、セルの一覧）、`cuts`（省いた行と列の数）も返す
- 30-6 済。書式は `XlsxStyles`（`xlsx-styles.js`）が、番号ごとに `looks`（ますめの書式と、入らない書式の名前）へ直す。濃淡は `tintColor`、表示形式は `toFormat`。行と列の書式と大きさは `XlsxCells.setLine`
- 30-7 済。xlsxを画面から開ける。入り口は `FileDoor`、知らせと確かめの箱は `Notice`（どちらも `view.js`）、流れは `Input.openFile`、取り替えは `Input.showBook` と `History.reset`。知らせの文は `reportOf`（`report.js`、画面に触らない）が作る
- 30-8 済。xlsxで保存できる。`writeXlsx(book, 見ているシート)`（`xlsx-write.js`、画面に触らない）が `{ bytes, losses }` を返す。式は `fileFormula` が本家の書き方に直し、ZIPは `packZip`（`zip.js`）。流れは `Input.save`、名前と知らせは `saveName` と `saveReportOf`（`report.js`）、ダウンロードは `FileDoor.download`、朱印は `Stamp`
- 30-9 済。結合の一覧は `sheet.merges`（`Merges`、`merges.js`）。`at(行, 列)` が結合の範囲、`covers` が隠れたセルか、`touching(範囲)` がかかる結合を返す。命令は `mergeCells` と `unmergeCells`（中身は `changeMerges`）。先に調べるのは `mergeProblem`（できない理由）と `lostByMerge`（消えるセル）
- 30-10 済。結合が1つのセルとして描かれ、選べ、動ける。画面での大きさは `view.area(行, 列)`（`view.rect` は、結合を見ない1セル分）。選択は `Selection`（`selection.js`）が、`selection.sheet` の結合を見て広げる。
- 30-11 済。結合が、行と列の追加と削除、コピー、切り取りで一緒に動く。行と列は `spliceMerge`（`merges.js`）で、範囲の番地と同じ `splicedEnds` を使う。貼り付けは `pasteChange` が作るものを、命令 `changeMerges` に渡す。できない理由は `pasteProblem`、`cutProblem`、`moveProblem`（`clipboard.js`）で先に調べる。試験は `test/merge-move.test.mjs`
- 30-12 済。道具の「結合」で、結合と解除ができる（`Input.toggleMerge`）。xlsxの結合は `XlsxCells.readMerges` が読み、`sheetXml` が書く。保存したファイルの結合は、LibreOffice 24.2 でも正しく読めた
- 30-13 済。30日目「xlsxが開いた」のタスクは全部済で、本人の確認に合格（2026-12-30）。`main` に取り込み済み。通しの試験は `test/scene.test.mjs` と画面の試験。使うのは `test/files/scene.xlsx` で、`scene.fods` を `soffice --headless --convert-to xlsx` で変換したもの。ますめが保存したファイルも、LibreOffice 24.2 で答え、日付、結合が合った
- 37-1 済。IFERROR、AND、OR、NOT、SUMIF、SUMIFS、COUNTIF、COUNTIFS、AVERAGEIF、COUNTBLANK、ISNUMBER、ISBLANK が使える（`functions.js`）。条件の読み方は `criterionOf`（`criteria.js`）で、値を渡すと合うかを答える。条件付き書式とフィルターでも使える
- 37-2 済。VLOOKUP、XLOOKUP、INDEX、MATCH（`lookup.js`）と、ROUNDUP、ROUNDDOWN、INT、MOD、ABS、CEILING、FLOOR が使える。数だけを受け取る関数は `onNumbers` で1行で足せる。探す列の写しと索引は `Line` が作り、`Answers.memos` に置いて、どこかのセルが変わったら全部捨てる
- 37-3 済。LEFT、RIGHT、MID、LEN、TRIM、CONCAT、CONCATENATE、TEXT、TODAY、DATE、YEAR、MONTH、DAY、WEEKDAY、EOMONTH が使える（`texts.js`）。TEXT は `toFormat`（`xlsx-styles.js`）と `formatValue` をそのまま使う。TODAY の答えは `Answers.today` にあり、日が変わると、次に `mark` が呼ばれたときに TODAY を使う式（`daily`）を計算し直す。答えが日付になる関数を足したら `DATE_MAKERS` に入れる
- 37-4 済。長い文字が、空いている隣の上まではみ出す。どの列まで使うかは `spreadOf`、画面の外から入ってくる文字は `spreadingInto`（どちらも `spread.js`、画面に触らない）。描くものは、先に `View.shownValues` が全部集め、線を消してから `drawValue` が描く。寄せは `alignOf` で決める
- 37-5 済。罫線は、書式の `lineTop`、`lineRight`、`lineBottom`、`lineLeft` に `'thin #c00000'` の形で持つ（`borders.js`。種類は `LINE_KINDS`、読むのは `readLine`）。描く線は `linesIn` が決め、`View.drawLine` が引く。隣のセルの線とぶつかると強いほうが出るので、線を消すときは、隣のセルの同じ所の線も消さないと残る（命令 `setLines` がする）。保存した13種類の線は、LibreOffice でも読めた
- 37-6 済。道具の「線」で罫線を引ける。命令は `setLines`（`lines: { bottom: 'double', across: null }` のように、変える辺だけ）で、書式の変え方は `lineSteps`、引き方の一覧は `LINE_CHOICES`（どちらも `borders.js`）。画面は `Input.openLines` と `Input.setLines`、次に引く線は `Input.pen`。メニューの項目には `picture` で小さな絵を付けられる
- 37-7 済。道具の「並」で並べ替えができる。命令は `sortRows`（`range` は見出しを含まない）。範囲、見出し、合計の行の見つけ方は `sortPlan`、断る理由は `sortProblem`、ひとかたまりの表は `regionAt`（どれも `sort.js`、画面に触らない）。`regionAt` と `looksLikeHeader` は、フィルターとグラフでも使える
- 37-8 済。命令 `fill`（`source` がもとの範囲、`range` は引っ張ったあとの全体、`series: false` なら写すだけ）で、続きの中身が入る。中身は `filledCells`、断る理由は `fillProblem`（`fill.js`、画面に触らない）。続く文字の一覧は `WORD_LISTS`
- 37-9 済。選択枠の右下の角（`View.cornerOf`、`isCornerAt`）を引くと、中身が続く。引いている間は `Input.drag.source` がもとの範囲、`View.filling` が入る範囲で、放すと `Input.fill`。ダブルクリックの終わりの行は `fillEnd`（`fill.js`）。Ctrl/Cmd + D と R は `Input.fillByKey`。ドラッグを始めるのは `Input.startDrag` で、端での送りも付いてくる
- 37-10 済。グラフと図形の土台。並びは `sheet.floats`（後ろから順。書き換えず、差し替える）で、命令は `addFloat`、`setFloat`（`change` は変える項目だけ）、`deleteFloat`、`orderFloat`。場所と大きさの計算は `floats.js`（画面に触らない）、描くのは `View.drawFloats`、操作は `Input` の「浮かぶもの」。種類を足すときは `FLOAT_KINDS` に、名前、一番小さい大きさ、描き方を書き、`Input.addFloat({ kind, w, h, … })` で置く。保存では「入らないもの」として知らせる
- 37-11 済。道具の「図」でグラフができる。読む所は `float.refs` に、式と同じ文字（`=D2:D7`）で持つ。行と列、シートの操作、切り取りで直すのは `rewriteFloat`（`floats.js`）と `Book.changedFloats`。選んだ所から読む所を決めるのは `chartPlan`、数と題は `chartData`、目盛りは `chartScale`（`chart.js`、画面に触らない）。描くのは `paintChart`（`chart-paint.js`）で、目盛りは `paintAxes`、棒は `paintBars` と `paintBar`。動きは `View.chartLook` が、前の形といまの形の間を作る。マウスを乗せる所は、描いたときに返る `marks`。
- 37-12 済。グラフの種類は `float.type`（`bar`、`line`、`pie`。名前は `CHART_TYPES`）。道具の「図」は、グラフを選んでいれば設定、いなければ新しく作る（`Input.openFigures`）。右クリックでも替えられる。円の切り方は `pieSlices`、できない理由は `pieProblem`（`chart.js`）、描くのは `paintLines` と `paintPie`。楕円に沿う筆は `paintBrushArc`（`scenery.js`）で、丸い図形にも使える
- 37-13 済。デザインは `float.design`（`fude`、`sumi`、`chiyo`、`plain`、`night`。名前は `DESIGNS`、読むのは `designOf`。なければ筆）。色は `designTheme(THEME, design)` で替え（夜だけが違う。色は `style.css` の `--night-…`）、棒は `paintBar`、柄は `paintPattern`、選ぶときの絵は `paintSample`（どれも `designs.js`、画面に触らない）。選ぶメニューは `Input.openDesigns(float, x, y)` で、図形にもそのまま使える。題は `float.title`（なければ自動）。題と範囲を打つ箱は `Input.editChart` と `Notice.form`、打った番地を読むのは `typedRefs`（`chart.js`）
- 37-14 済。図形は `shapes.js`（画面に触らない）。種類は `SHAPES`（`rect`、`oval`、`line`、`arrow`、`balloon`）で、`FLOAT_KINDS` にも同じ名前で入る。設定は `text`、`stroke`、`fill`（`'none'` なら塗らない）、`design`、線の向きの `flipX` と `flipY`。線は `w` か `h` が 0 になることがある。端を引いた形は `stretchedLine`、つかむ角は `handleOf`、押せる所は種類ごとの `isHit`。足すのも設定も、道具の「図」（`data-tool="chart"`、`Input.openFigures`）。文字を打つ欄は `Note`（`view.js`、`#note`）で、`Input.commit` が一緒に終える。幅で折り返す `wrapText` は、セルの折り返し（37-16）にも使える
- 37-15 済。書式に `italic`、`underline`、`fontSize`（ポイント。null なら 11）を足した。画面での大きさは `fontPixel`、1行入る高さは `heightFor`（`styles.js`）、書体は `fontOf(style)`（`view.js`）。セルの文字を測るか描くときは、必ず `fontOf` を使う。行の高さは `sheet.heightOf(行)` が中身から決め、`Lines.sizeOf` は「手で決めた高さ、中身で決まる高さ、ふつうの高さ」の順に見る。覚えた高さは `sheet.forgetHeight(行)` で捨てる（セルの書式、行と列の情報、結合が変わったときは、もう呼んでいる）。折り返し（37-16）で文字の中身や列幅も高さに関わるようになったら、`heightOf` に足し、`setCell` で値が変わったときも捨てる。文字の幅を測るのは画面の仕事なので、測る関数を渡す形にする。保存したファイルの大きさ、斜体、下線は、LibreOffice でも読めた（行の高さは、開いたソフトが文字に合わせて決め直す）
- 37-16 済。書式に `wrap`（折り返す）と `valign`（`'top'`、`'middle'`、null は下）を足した。折り返しは `wrap.js`（画面に触らない）の `wrappedLines(文字, セルの幅, 書式)` で、描くのも行の高さもこれを使い、前の答えを覚えている。文字の幅は `textMeter.widthOf` で測り、画面では `view.js` が本物の書体に替える（テストでは全角1、半角0.5）。文字の始まる高さは `textTop`。行の高さは `sheet.heightOf`。式の答えで決めた行は `sheet.answerRows` に入り、どこかのセルが変わると `Answers.mark` が捨てる。改行のある文字に折り返しを付けるのは `withFormat`。セルの編集欄と数式バーは `<textarea>` になった（改行は `Input.breakLine`、欄を広げるのは `Input.place`）。画面の試験の `pressAt` は、どの部分でも使える所へ移した。保存した折り返しと寄せは、LibreOffice でも読めた
- 37-17 済。表示形式が「;」の区切り、色、`_x`、会計の形、千円単位、「文字」（`@`）を読む。読むのは `readFormat`（`format.js`。いちばん上が正の数の書き方で、`minus`、`zero`、`text` が付く）、画面の文字と色と左右に分ける所は `formatLook`、文字だけなら `formatValue`。xlsxの書き方をそろえるのは `toFormat`。文字の値も表示形式で変わることがあるので、画面に出すときは `cell.value` ではなく `sheet.textAt` を使う。書き方は LibreOffice の TEXT と比べ、保存したものも LibreOffice で読めた
- `Menu` は、動いていないマウスの知らせで選び直さない（止まっているマウスの下に開くと、キーで選んだ項目が変わっていた）
- 37-18 済。条件付き書式は `sheet.rules`（強い順。書き換えず、並びごと差し替える）で、命令は `setRules`。形と判定は `conditions.js`（画面に触らない）の `Rule` と `meetsRule`。番地は `anchorOf(範囲)` のセルから見て書く。画面での見た目は `lookAt(sheet, 行, 列)` で、答えは表が変わるまで `Answers.memos` に覚える。見た目を描くときは `styleAt` ではなく `lookAt` を使い、書式を変えるときは `styleAt` を使う。行と列、シートの操作では `spliceRule`、`rewriteRule`、`Book.changedRules` が直す。xlsxで読むのは `XlsxCells.readRules`、`readRule`、`readDxf`、書くのは `rulesXml` と `dxfOf`。判定と保存したものは LibreOffice と比べた。
- 37-19 済。条件付き書式を画面で付け、直し、消せる。入り口は `Input.openRules`、打つ欄は `ruleFields` と `typedRule`（`conditions-form.js`、画面に触らない）。`Notice.form` に、選ぶ欄（`choices`）、欄を隠す `when`、見本（`lookOf`）を足した。コピー、オートフィル、切り取りの動きは `conditions-move.js` の `pastedRules`、`filledRules`、`movedRules`。セルと一緒に変えるときは、命令 `changeMerges` の `rules` に並びの全部を渡す。条件がある四角（Block）は `rules` を持つ。同じ条件は1つにまとめ、まとめると番地が表の外へ出るときは分ける
- 37-20 済。見出しの固定は `sheet.frozen`（`{ rows, cols }`。`freeze.js`）で、命令は `setFrozen`。画面は `View.panes()` が最大4つの枠（`Pane`）に分け、`inPanes` の中では `rect` が、その枠の送り（`by`）で位置を返す。だから、またぐものも枠ごとに同じ描き方でよい。いま効いている固定は `view.frozen`（窓が小さいと 0）。表の上に描くものを足すときは、`draw` の `inPanes` の中に入れる。`view.seen()` は範囲の並びになった
- 37-21 済。隠した行と列は、`LineInfo` の `hidden`（隠しているときだけ持つ）で、命令は `setHidden`。`Lines.sizeOf` が 0 を返すので、位置を使う所はそのままでよい。進むときは `Lines.nextShown` か `stepFrom`（`selection.js`）、出すものを探すのは `Lines.hiddenNear`。描く、数える、動かすものを足すときは、`isHidden` を見る。フィルター（37-22）で隠す行は、手で隠した行と分けて持つ必要がある（コピーに入れない、解除で戻す）ので、`Lines.isHidden` に両方を見せるとよい
- 37-22 済。フィルターは `sheet.filter`（範囲、列ごとの条件、隠した行。`filter.js`、画面に触らない）で、命令は `setFilter`。隠した行は `LineInfo` ではなく `rowInfo.filtered` に入り、`Lines.isHidden` は手で隠した行と両方を見る。手で隠した行だけなら `get(n)?.hidden`。画面の印は `View.filterMark`、メニューは `Input.openFilter`、値の一覧は `ValueList` と `Notice.pick`。範囲を変える操作を足すときは、`shownRanges` で隠れた行をよけるかを決める。隠れた行が何千もあることがあるので、描く所では `shownIn` を使う。隠れた行を除いたコピーの四角は `from` を持つ。保存したフィルターは LibreOffice でも読めた。
- 37-23 済。検索と置き換えは `find.js`（画面に触らない）。合うセルは `findCells`、次は `nextFound`、置き換える命令の並びは `replaceCommands`（中は `setCells`。まとめるのは呼ぶ側）。窓は `Finder`（`view.js`、`#find`）、流れは `Input.openFind`、`findNext`、`replaceOne`、`replaceAll`。窓の中で打っている間は `finder.field` があるので、`Input.refocus` がフォーカスを取り返さない
- 画面の試験で「4つの枠の絵」がたまに落ちていたのは、比べる途中で風景の高さが動いたため。送るのと描くのを、ひと続きにして直した
- 37-24 済。通しの試験は `test/scene.test.mjs` と、画面の試験の「37日目の場面」。本物のExcelのファイルでの結果は `SPEC.md` の「答え合わせの方法」の下。同じ確かめ方をするときは、`XlsxCells.prototype.putFormula` を包んで、保存されていた答えを取っておき、`sheet.get` と比べる
- 37-25 済。「縮めて表示」は書式の `shrink`。大きさを決めるのは `shrunkPoint`（`styles.js`、画面に触らない）、描くときに当てはめるのは `View.shrunkStyle`。入り切りは「大」のメニューと、Ctrl/Cmd + 1
- 37-26 済。縦書きは書式の `vertical`。行の分け方、文字の向き、行の高さは `vertical.js`（画面に触らない）、描くのは `View.drawVertical`。本人の合格のあとに足したもので、`main` にはまだ入っていない
- 44-1 済。道具の並びは `RIBBON`（`ribbon.js`、画面に触らない）に書き、`Toolbar`（`view.js`）がボタンにする。`tool` のない項目は、自動で灰色になり「ますめにはありません」と出る。機能を作ったら、`tool` の名前を書いて `Input.useTool` に足すだけでつながる。同じ道具が、いくつかのタブにあってよい（`tools.buttons.get(名前)` は配列）。押した印は `tools.press`、使えるかは `tools.enable`。灰色は `aria-disabled` で、`disabled` は使わない（押すと入力欄からフォーカスが外れるため）。窓が狭いときは `Toolbar.fit` が枠を詰める
- 44-2 済。タブは7つ。「元に戻す」「やり直す」は `QUICK`。選んだセルの書式のほかで変わる道具（戻せるか、絞っているか、図形を選んでいるか）は、`Input.showTools` がまとめて直す。並べ替えは `sortTarget`（範囲と列、だめなら理由）と `sortBy`、絞り直しは `refilter`。「ますめ語」の4つは `later: true` で灰色。動くようにするときは、`tool` を書いて `later` を外す
- 44-3 済。たたむのは `Toolbar.fold`。`<html data-folded>` が `--panel-h` を0にするので、表や数式バーの位置は CSS だけでそろう。高さが変わると `tools.changed` が、同じコマで表を描き直す。キーの操作は `Toolbar.onKey`、表へ戻るのは `tools.left`。画面の試験では、ページを読み直すので、道具の試験を一番初め（場面の表を作る前）に置いてある
- 44-4 済。オートSUMの範囲は `autosum.js`（画面に触らない）の `sumRange`（1つのセル）と `sumPlan`（何個も）、画面は `Input.sum` と `typeSum`。確かめてもらっている間は `Input.summing` があり、足す範囲を `view.copied` の破線で囲む。クリアは `clearContents`（Delete キーと同じ）と、命令 `clearStyles`。フィルは `fillByKey(向き, 反対からか)`、高さと幅は `typeSize` と `fitLines`。コピーの中身を作るのは `take`、貼るのは `paste(文字)` で、キーとボタンが同じものを通る。ボタンは `navigator.clipboard` を使い、断られたら `guideKey`。画面の試験では、これを置き換えて、本物のクリップボードに書かない
- 44-5 済。ますめ語の1行を字句に分けるのは `macroTokens(1行)`（`macro-lexer.js`、画面に触らない）。言葉と言い換えは `MACRO_WORDS` に足す。読めなくても投げず、そこが `unknown` になる（理由が分かれば `message` が付く）ので、色分けにもそのまま使える。`lexer.js` は、字句を1つ読む部品（`numberAt`、`symbolAt`、`refAt`、`tokenAt`）に分け、両方から使う。式の部分は、字句を切り出して `parseTokens` に渡せる（試験あり）
- 44-6 済。文が使う表は `findTable(book, { sheet, row, col }, シートの名前か null)`（`macro-table.js`、画面に触らない）。返るのは、全体（`range`）、見出し（`header`）、中身（`body`）、途中の小計（`subtotal`）。列は `tableColumn(表, 名前)`、行は `tableRow(表, 行)`、絞り込みで隠れた行をよけた列の中身は `shownCells(表, 列)`。だめなら `MacroError`（理由は `message`、［直す］に使う名前は `fix`）。文の中の位置は持たないので、呼ぶ側で付ける。並べ替える文（44-8）では、`body` を `sortProblem` で調べ、`subtotal` があれば断る
- `regionAt`（`sort.js`）が、1万行6列の表で約1.8秒かかっていたのを、約0.01秒にした。並べ替えとフィルターのボタンも速くなる
- エラーのセルを選ぶと説明が出る。式のセルを選ぶと、画面の下の角に「式の木」のパネルが出る。中身は `inspectFormula`、`explainError`、`layoutTree`（`explain.js`）、描くのは `TreePanel`（`view.js`）
- 答えは LibreOffice と比べた。わざと違えたものは `SPEC.md` の仮決めにあり、Web版のExcelで確かめるとよい
- 残した版は `releases/`（1、7、12、18、24、30、37日目）

- 44-7 済。1行を木にするのは `parseSentence(1行)`、全部の行は `readMacro(文字)`（`macro-parser.js`、画面に触らない）。木は `fill`（`color` は「黄」のような名前）、`bold`、`put`、`sort`、`use` の5つで、変える所は `target`（`row`、`cells`、`column`）。表は見ないので、見出しや行があるかは、動かすときに `tableColumn` などで調べる。読めない行は `problem`（`MacroReadError`）に理由が入り、`fix` は `start` から `end` までと入れ替える文字（`MacroError` の `fix` は名前だけなので、列なら「」で囲む）。`put` の `value` は、`typed` なら `enterCell` に渡し、`text` ならそのままの文字を入れる（`"001"` を数にしない）。文を足すときは `VERBS` と `statement` に書く。色の名前から色へは、`THEME.fills` の名前が同じだが、「白」だけない（塗りをなくす）
- 44-8 済。動かすのは `runMacro(history, 文字, { sheet, row, col }, THEME.fills)`（`macro-run.js`、画面に触らない）。動けば `steps`（行番号、種類、シートの番号、変えた範囲。44-10 の筆はこれを見る）、だめなら何も変えずに `problem`（`line` と、`MacroReadError` の `error`。位置は、その行の文字の中）。見せる文は `lineProblem(line, error)`。「使う」は、その表の中のセルを選んでいるのと同じにするだけ。最後に行番号を渡すと、その行だけを動かす（上の一番近い「使う」は効く）
- 44-9 済。右の欄は `MacroPanel`（`view.js`、`#macro`）、動かすのは `Input.runMacro(行番号か null)`。色の付いた文字（`ol`）の上に、透明な文字の `textarea` を重ねてある。折り返しを合わせるため、字の大きさ、余白、行の高さは必ず両方そろえる。太字は、全角だけの動詞にしか使わない（幅が変わらないため）。開くと `<html data-macro>` が `--side-w` を変え、`#scroller` が狭くなるだけで、表の位置は `view.js` が数え直す。画面の右端に何か置くときは `--side-w` を足す。答えと印は `macro.tell(文, problem)`。44-10 では、`Input.runMacro` の `steps` から塗る順を決め、動いている行は `MacroPanel.draw` の `li` に印を付ける（見本は `docs/look.html` の `li.now`）
- 44-10 済。筆の順番は `sweepOf(シート, 見えている範囲, 動かす前の fillsIn, steps)`（`sweep.js`、画面に触らない）。文を後ろから順にたどり、並べ替えなら `steps` の `rows`（あとの行から、元の行）で元の場所へ戻る。描くのは `View.drawSweeps`、始めるのは `Input.runMacro` だけ。塗り終わっていないセルの色は `sweptFill`（塗る前の色）で、シートの中身はもう新しい。`history.version` が変わると、残りは捨てる。欄の印は `MacroPanel.mark`。塗る文を足したら、`steps` に `color` を入れる
- 44-11 済。44日目のタスクは全部済で、本人の確認待ち。場面は `test/scene.test.mjs` と、画面の試験の 4 の「44日目の場面」で、4つの文が順に動き、合計が 348,800 になり、1回で戻ることまで確かめた
## 次にやること

**本人の番**：`TASKS.md` の44日目の「確認の手順」と、「判断待ち」の6つの質問。答えが出るまで、自動で進められるタスクはない（51日目は、44日目の本人の確認のあとで始める）。

37日目は、本人の確認に合格（2027-01-02）。道具の配置とますめ語の始めの文は、本人が決めた（2027-01-02、`SPEC.md` の「44日目に決めたこと」）

- `day-37` の 37-26（縦書き）は `main` に入っていない。44日目が合格したときに、一緒に取り込む

見た目は、本人と決めた（2026-12-29）。見本は `docs/look-input.html` と `docs/look.html`、決めたことは `SPEC.md` の「見た目」。

式の部品を使うときの注意：

- 位置は、どれも `=` を含めた文字の中の位置。編集欄とそのまま合う
- 読めないと `ReadError`（`message`、`start`、`end`）を投げる
- 演算子は半角にそろえてある（`×` は `*`、`≦` は `<=`）。関数の名前は、木では大文字にそろえてある
- `(1+2)` は `group` として木に残る。計算では中身をそのまま使い、パネルには出さない
- セルの中身（`cell.value`）は、式では null。画面やコピーでは `sheet.get` と `toText` を使う
- 式の木と、式が読む所は `Answers.formulas` に覚えている（`readsOf` が取り出す）。計算で読まずに終わる枝のセルも入る。守ることは「答えのある式が読む式には、必ず答えがある」
- 輪の中のセルを `inspectFormula` で調べるときは、`loopOf` の結果も渡す。渡さないと、伝わってきたエラーとして説明される
- 累計（`=SUM(A$1:A1)`）が1万行あり、コピーなどで全部を読むと約2.4秒かかる。見えている所だけなら 0.1秒以下なので、そのままにした。ますめ語が全部を読むようなら、考え直す
- 理由を出す箱は `#message`（`input.js` の `explain`）。エラーの説明（`tell`）も同じ箱を使う。編集中は `explain`、選んだだけなら `tell`
- 関数は、計算していない木を受け取る（IF が、選ばなかったほうを計算しないため）。範囲は `rangeOf` で四角にでき、`eachValue` が中の値を順に渡す。関数の外の範囲は #VALUE!
- エラーの原因は、答えから木を下りて探す（`causeOf`）。エラーを受け止める関数は、`evaluateCatching` で計算する。`note.ignore` に渡した所へは下りない
- 番地か範囲でないと困る関数は、`areaOf` で受け取る。関数だけが知っている理由は、`fail(note, 直す所, エラー, 説明)` で残すと、そのまま画面に出る。式に書いてある所のほかも読む関数は、`alsoReads` にその範囲を書く。書かないと、そこが変わっても計算し直さない
- 式の計算には、セルの値を読む関数 `read(行, 列)` を渡す。セルの式には `answerOf`（空なら0にする）、途中の計算には `evaluate`（空は null のまま）を使う
- 番地を書き換えるときは `rewriteRefs`（`refs.js`）を使う。コピー、切り取り、追加と削除の3つが、この上にある
- `pasteCells` は、元の範囲を渡したときだけ番地をずらす。ほかのソフトの文字には渡さない
- `runMove` の最後に、動かす先のシートを渡せる。`Input` の `clip.sheet` が、切り取った元のシート
- 番地の字句と木の `sheet` は、書いてあるシートの名前（なければ null）。どのシートを指すかは `pointsTo`、読むのは `readerOf`、書くときは `sheetPrefix`。番地を扱うものを足したら、`sheet` を見落とさない
- 全シートの式を直すときは `book.rewritten` で変わるセルを集め、`book.putCells` で書く。返ってくるのは元のセルなので、「元に戻す命令」に入れる
- 命令 `setCells` の `follow: true` は、つられて直した式の印。取り消しで選ぶ範囲に入らない
- セルに入ったあとの式は、上限なしの `parseFormula(式, Infinity)` で読む。ずれて8192文字を超えることがあるため
- 長い式の木は左に深い。`evaluate` は再帰せずに左をたどる。木をたどるものを新しく作るときも、同じ注意が要る
- ますめ語からは、1つの式になる字句だけを切り出して `parseTokens(字句, 元の文字)` に渡す
- 式の中の `#REF!` などのエラーの記号は読む（`error` の字句）。`#循環!` は読まない。`売上!#REF!` も、1つのエラーの字句として読む。本家のファイルに出ることがある `#REF!A1` は読めない（xlsxでは、保存されていた答えが入る）
- `cell.style` は、番号か null。null は「行か列の書式に従う」。0 は「書式なし」と決めたもので、意味が違う。`cell.style` をじかに見た目に使わない
- 値を書き換えるときは `withStyle(新しいセル, 元のセルのstyle)` で書式を引き継ぐ。`null` を書くと書式も消える
- 打ち込みは `enterCell`（書式と表示形式も決める）、編集欄に出す文字は `editText` を使う。数式バーも同じものを使う。`readCell` は書式のないセルを作るだけ
- 画面やほかのソフトに出す文字は `textAt`。`toText` は、式の中で文字につなぐときの形（日付は通し番号）
- 書式の項目を足すときは、`styles.js` の `STYLE_ITEMS` に1行足す
- 行と列の情報（`LineInfo`）は `sheet.rowInfo` と `sheet.colInfo` にあり、`setCells` の `rows`、`cols` で変える。項目を足すときは `withInfo` と `sameInfo` も直す。`rowInfo` と `colInfo` は `Map` を広げた `Lines` で、書き換えると位置を数え直す
- 画面の位置は `view.rect`、`view.cellAt`、見出しは `view.headAt`、境目は `view.gripAt` で調べる。幅が一定だと思って計算しない。位置は全部、画面の左上から数える。表の始まりは `view.top`、セルの始まりは `view.bodyTop`（固定があるときに、そのセルが見える四角は `view.roomOf(行, 列)`）、下の端は `view.bottom`。表の上に道具を足すときは、`style.css` の `#scroller` の `inset`（いまは `--scene-h`、`--tools-h`、`--bar-h` の和。下は `--foot-h`。`#leaf` も同じ値）を変えれば、ほかはそろう。上の高さは動くので、位置を変数に取っておかない。メニューをセルの下に出すときは、先に `scenery.settle()` を呼ぶ。`getImageData` だけは、`view.top` を引く
- 列や行をまるごとコピーした四角だけが `cols`、`rows` を持つ。貼るときは、結合も行と列も入る `pasteChange` を使う
- 答えは全部のシートで1つ（`book.answers`。`sheet.answers` も同じもの）。シートを縦に積んだ1つの表とみなすので、場所は `sheet.keyOf(行, 列)` で数える。1枚の中だけの `keyOf` と混ぜない。行や列を足すか消す、シートを足す、消す、名前を変えると、新しいものに替わる（`book.relink`）。`answers` を変数に取っておかない
- 範囲を持つ設定（条件付き書式、フィルター、グラフ）を足したら、`spliceLines` でも動かす
- 編集を始めたり終えたりするのは `editCurrent`、`commit`、`end`。フォーカスを戻すときは `editor` ではなく `field` へ。バーにフォーカスがあるのは、バーで編集している間だけ
- `History.undo` と `redo` が返す場所の `range` は、シートの操作だけなら null。`sheet` は、いつも今あるシート。`Input.show` が、このシートへ画面を移す
- 消したシートは、元に戻す命令が `Sheet` をそのまま持っている。直したほかのシートの式は、`formulas` に元のセルを持つ
- `Book.named` は、大文字と小文字を区別せずにシートを探す
- いま見ているシートは `Input.sheet` と `View.sheet`。変えるのは `openSheet` だけ。Book を丸ごと取り替えるのは `showBook` だけ。前のシートは消えていてもよいが、描こうとすると落ちる（答えの一覧にないため）
- xlsxの部品は `xlsx.xml(名前)` で木にし、`elements(木, 要素の名前)` で取り出す。シートの部品は `sheets[].path`、文字や書式の部品は `parts.get('sharedStrings')` など。`sheets[].isHidden`、`is1904`、`lost`（読めなかったもの）もある
- xlsxのテストは、`DOMParser` の代わりに `test/xml.mjs` を渡す。要素の `attributes`、`children`、`textContent` など、使う所だけがある。壊れたZIPは `test/zip.mjs` で作る。本物の `DOMParser` では、画面の試験で確かめる
- シートのXMLは、`RowSieve` が1万行より後ろを抜いてから、木にする。`sheetData` のほか（`cols`、`mergeCells` など）は、前も後ろも残る。大きい部品は `zip.read` ではなく `zip.flow` で少しずつ読む
- `losses` の `cells` は、行や列のまるごとなら `[行, null]` や `[null, 列]`
- 保存していない変更があるかは、`history.version` と `Input.savedVersion` が違うかで見る。開いたファイルの読んだ結果は `Input.opened`、名前は `Input.fileName`、伝え終えた一覧は `Input.agreed`
- セルや書式の項目を足したら、`xlsx-write.js` にも書く。`test/xlsx-write.test.mjs` の `whole` に足せば、保存して開き直しても同じかを確かめられる
- `selection.active` は読むだけ（結合の左上）。動かすのは `moveTo`、`select`、`move`、`advance`。1つのセルか1つの結合だけを選んでいるかは `selection.isSingle`。`range()` の高さと幅が1かどうかで見分けない
- 行や列のまるごとの選択は、結合の途中で切れることがある（広げない決まり）。切り取りは `cutProblem` が断る
- 結合に隠れたセルは、中身を持たない決まり。`setCells` は断るが、`sheet.setCell` と `book.putCells` は調べないので、命令の中で使うときは自分で守る。結合を残したまま貼るのは、1つのセルと文字だけ（`keepsMerges`）
- xlsxから式を読むときに外した `_xlfn.` などの印は、`fileFunction` が付け直す。本家に新しい関数が増えたら `NEW_FUNCTIONS` に足す
- フォーカスを戻すときは `Input.refocus`。シートの名前を打っている間は、その欄へ戻す
- 画面の試験で道具を押すときは `__tool('[data-tool=…]')` で探す。ほかのタブにあれば、先にそのタブを開く。季節は `#tools [data-season=…]`。`<html>` も同じ印を持つ
- 画面の試験で、ファイルを開いたあとの Book は `__b` ではなく `__i.book`。`Notice` が出ている間は、`ev` ではなく `raw` を使うと確実
- 画面の試験で `__h.undos.length` の増え方を見るときは、上限の100に届いていないか気を付ける。届いていれば、先に古いものを捨てる
- 画面の試験は `node tools/browser-check.mjs 1` から `5`（3 は浮かぶもの、4 はファイルと性能、5 は「ますめ語」の欄）に分けられる。5つを同時に動かすと約80秒。`npm run check` は、これと同時に動かさない（時間を測るテストが、混んで落ちる）。番号がなければ全部（約3分）。どれも、ほかの部分が作る表には頼らない
- 画面の試験の `ev` は、風景が落ち着くのを待ってから調べる。動いている途中を見るときは `raw` を使う
- CSSの変数に、長いデータURLを入れない。それを背景に使う箱が出ている間、1コマが 16.7 から 33〜67 ミリ秒に延びた。和紙は `URL.createObjectURL` の短い名前で渡している
- メニューは、開いてもフォーカスを入力欄に残す。`refresh` を呼ぶと閉じるので、開くのは `refresh` のあと

## 気づいたこと

- 人が確かめること（44日目）：筆が行を塗る速さと濃さが好みか。本物の日本語変換で、文を打って確定し、Ctrl/Cmd + Enter で動かせるか。MacとWindowsの書体で、欄の色の付いた文字と、打つ位置がずれないか
- 人が確かめること（44日目）：MacとWindowsの普段のブラウザで、HTMLファイルを直接開いて、貼り付けのボタンが動くか（許可を聞かれるか、断られたときに案内が出るか。クラウドのChromeでは、許可あり、なしの両方で動いた）。オートSUMの範囲の選び方が、本家と同じ感覚か
- 人が確かめること（44日目）：MacとWindowsで、F10 と Ctrl/Cmd + F1 が、ブラウザやOSに取られないか。灰色のボタンに乗せたとき、文が出るか
- 人が確かめること：実物のMacとWindowsのキーボード（日本語配列も）で、行を足すキーと消すキーが効き、ブラウザの拡大縮小が動かないか。数式バーでの本物の日本語変換（試験は模擬）、Cmd + 1 がブラウザのタブの切り替えに取られず、Ctrl + Shift + 数字も効くか。シートの切り替え（Mac の Option + ↓、Windows の Alt + PageDown）と、名前を日本語変換で打つこと
- 人が確かめること（37日目）：罫線のキー（Ctrl/Cmd + Shift + `&` と `_`）が、日本語配列のWindowsとMacで効くか。罫線のあるExcelのファイルを開いて、線の種類と色が合うか
- 人が確かめること（37日目）：選択枠の角が、つかみやすい大きさか。Ctrl/Cmd + D と R が、ブラウザのブックマークや読み直しに取られないか
- 人が確かめること（37日目）：オートフィルで、数の文字、月末の日付、差のそろわない数の続きが、本家と同じになるか
- 人が確かめること（37日目）：グラフ（棒、折れ線、円）の見た目と動きが、5つのデザインとも見本と合うか。いろいろな表で、選んだ所から思ったとおりのグラフになるか
- 道具は高さ130px（タブ32、中身98）。「ホーム」は、幅1000ピクセルの窓では名前をほとんど省いて、ちょうど入る。書体で幅が変わるので、MacとWindowsの幅1000でも全部見えるか、人が確かめる
- 人が確かめること（37日目）：Ctrl/Cmd + I と U が、本物のブラウザで、ページのソースなどに取られないか。いろいろな書類で、大きい文字の行の高さが本家に近いか
- 人が確かめること（37日目）：図形の文字を、日本語変換で打てるか。Mac の Option + Enter と、Windows の Alt + Enter で改行できるか
- 人が確かめること（37日目）：セルと数式バーで、Mac の Option + Enter と Windows の Alt + Enter で改行できるか。日本語変換が、編集欄を `<textarea>` に替えたあとも崩れないか。高くした行の文字が下に付くのが、好みに合うか（30日目までは真ん中）
- 人が確かめること（37日目）：条件付き書式のあるファイルを保存して、本物のExcelで直す案内が出ずに開けるか。ほかのシートを読む条件があるときも（本家は別の場所に書くので、特に）
- 人が確かめること（37日目）：検索の欄に、本物の日本語変換で打って Enter で確定したとき、次へ進んでしまわないか。Ctrl + H が、Windowsのブラウザで履歴を開かないか
- 人が確かめること（37日目）：フィルターのキー（Ctrl/Cmd + Shift + L）が、ブラウザに取られないか。フィルターのあるファイルを本物のExcelで開いて、直す案内が出ず、条件が残っているか。本家で日付を絞ったファイルが、同じ行だけで開くか
- 人が確かめること（37日目）：並べ替えで、式の番地と罫線が、本家と同じになるか
- 人が確かめること（30日目）：本物のExcelで作ったファイルを開いて、色、列幅、知らせの文が合うか。デスクトップからファイルを落として開けるか。ますめで保存したファイルを本物のExcelで開いて、直す案内が出ず、答え、色、列幅が合うか（XLOOKUP や LET の式も）
- 画面なしのChromeは、警告（alert）を出したあと描画を止める。アプリの不具合ではない
- 試験に「1/4」のような年のない日付を使うときは、今年の日付になることに気を付ける。年が明けて、`npm run check` が落ちたことがある（2027-01-02 に直した）
- 画面の試験で、絵を画素で比べるとき：Chromeは、画素を初めて読まれたあとに描き方を切り替え、端の濃さが変わる（Macで確認）。一度読んで描き直してから比べる（`patch` がそうしている）。窓の高さで見える行数も違うので、値と行番号を取り違えない
- 画面の試験は、つないである画面の細かさ（1倍か2倍）で動く。Macでは画面を替えると変わる。`SCALE=1` と `SCALE=2` で決められるので、画素を見る試験を足したら両方で通す。4つを同時に動かすと、図形の所（438行目あたり）でメニューが見つからずに止まったことが1回ある。同じ所だけで3回やり直すと通った
- 画面の試験で、メニューが勝手に閉じて落ちたことが1回だけある（130回近く繰り返しても再現せず）。窓がフォーカスを失ったためとみて、試験中はフォーカスを保つようにした。また起きたら、「メニューを閉じたもの」という行に原因が出る

## 環境の用意

- 必要なのは Node だけ（20 で確認）。`npm install` は要らない
- 画面の試験には Chrome が要る。Mac 以外では `CHROME=/path/to/chrome` で場所を渡す。Linuxで root として動かすときは `--no-sandbox` が要るので、`exec chromium --no-sandbox "$@"` と書いた小さなシェルスクリプトを渡す
