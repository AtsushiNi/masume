import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';
import { makeZip } from '../test/zip.mjs';

// 本物のChromeを画面なしで動かし、キー操作と描画を確かめる（開発専用。完成品には入らない）
// SCALE=1 か SCALE=2 を付けると、画面の細かさを決められる（なければ、つないである画面と同じ）
// 使い方：node tools/browser-check.mjs　Chromeの場所が違うときは CHROME=/path/to/chrome を付ける
// 本物のクリップボードには書かない。日本語変換は模擬なので、最後は人が確かめる
const part=process.argv[2]; // 1〜5 なら、その部分だけ。5つを同時に動かすと、早く終わる。3 は浮かぶもの（グラフと図形）、4 はファイルと性能、5 は「ますめ語」の欄。なければ全部
const D=mkdtempSync(join(tmpdir(),'masume-'));
const hook='new Input($(';
const page=build();
if(!page.includes(hook))throw new Error('main.js の形が変わりました');
writeFileSync(D+'/probe.html',page.replace(hook,'window.__tool=s=>{const q=document.querySelector(s),p=q.closest("[role=tabpanel]");if(p?.hidden)document.querySelector("[aria-controls="+p.id+"]").click();return q};window.__b=book;window.__h=bookHistory;window.__s=selection;window.makeCellX=makeCell;window.LINE_KINDSX=LINE_KINDS;window.toTextX=toText;window.openXlsxX=openXlsx;window.readXlsxX=readXlsx;window.writeXlsxX=writeXlsx;window.paintWashiX=paintWashi;window.paintSceneX=paintScene;window.__i=new Input($('));
// 言語の設定がないLinuxでは、日本語の名前のファイルが「download」になるので、文字の種類を渡す
const p=spawn(process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new',...(process.env.SCALE?['--force-device-scale-factor='+process.env.SCALE]:[]),'--remote-debugging-pipe','--no-first-run','--user-data-dir='+mkdtempSync(D+'/prof-'),'--window-size=1000,1004','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe'],env:{...process.env,LC_ALL:process.env.LC_ALL||'C.UTF-8'}});
setTimeout(()=>{console.log('TIMEOUT');p.kill();process.exit(1)},part?180000:300000);
let id=0,buf='',sid;const wait=new Map();
p.stdio[4].on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\0'))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);if(m.method==='Runtime.exceptionThrown')console.log('EXC',JSON.stringify(m.params.exceptionDetails).slice(0,400));if(m.method==='Page.javascriptDialogOpening'){console.log('DIALOG',m.params.message);send('Page.handleJavaScriptDialog',{accept:true})}const w=wait.get(m.id);if(w){wait.delete(m.id);m.error?w[1](new Error(JSON.stringify(m.error))):w[0](m.result)}}});
const send=(method,params={})=>new Promise((a,b)=>{wait.set(++id,[a,b]);p.stdio[3].write(JSON.stringify({id,method,params,...(sid?{sessionId:sid}:{})})+'\0')});
const {targetInfos}=await send('Target.getTargets');const t=targetInfos.find(x=>x.type==='page');
sid=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true})).sessionId;
await send('Page.enable');await send('Runtime.enable');
// 試験中にほかの窓を触っても、フォーカスが外れたことにしない（外れると、アプリは正しくメニューを閉じる）
await send('Emulation.setFocusEmulationEnabled',{enabled:true});
await send('Page.navigate',{url:'file://'+D+'/probe.html'});await new Promise(r=>setTimeout(r,800));
const raw=async e=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value};
// 位置を調べる前に、風景の高さが落ち着くのを待つ
const ev=async e=>{await raw(`(async()=>{for(let i=0;i<100&&window.__i&&!__i.scenery.isHeld()&&(__i.scenery.isMoving||!__i.isShown());i++)await new Promise(r=>setTimeout(r,10))})()`);return raw(e)};
const VK={F1:112,F10:121,i:73,u:85,F11:122,PageDown:34,PageUp:33,End:35,Enter:13,Tab:9,Escape:27,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,F2:113,Delete:46,z:90,c:67,x:88,y:89,o:79,s:83};
const key=async(k,mod=0,commands)=>{const o={key:k,code:k,windowsVirtualKeyCode:VK[k],modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o,...(commands?{commands}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
const type=async s=>{for(const ch of s)await send('Input.dispatchKeyEvent',{type:'keyDown',text:ch,key:ch})};
const mouse=(type,x,y,o={})=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,...o});
const st=()=>ev(`JSON.stringify({a:[__s.active.row,__s.active.col],r:Object.values(__s.range()),n:__h.undos.length,mode:__i.mode})`);
const get=(r,c)=>ev(`__b.sheets[0].get(${r},${c})`);
const shot=async n=>{await new Promise(r=>setTimeout(r,150));writeFileSync(`${D}/${n}.png`,Buffer.from((await send('Page.captureScreenshot')).data,'base64'))};
let bad=0;const ok=(n,g,w)=>{const s=JSON.stringify(g)===JSON.stringify(w);if(!s)bad++;console.log(s?'ok ':'NG ',n,s?'':JSON.stringify(g)+' want '+JSON.stringify(w))};
// 選んだ季節は、開き直しても残る。覚えた文字が壊れていたら、今日の季節
const reopen=async s=>{await ev(`localStorage.setItem('masume-season','${s}')`);await send('Page.reload');await new Promise(r=>setTimeout(r,500));return ev(`document.documentElement.dataset.season`)};
const today=await ev(`document.documentElement.dataset.season`);ok('開き直しても、選んだ季節',[await reopen('summer'),await reopen('autumn'),await reopen('?')],['summer','autumn',today]);
await ev(`localStorage.removeItem('masume-season')`);
// 道具をたたむ。表、入力欄、固定、浮かぶもの、紙めくりがずれない
if(!part||part==='1'){const fits=()=>raw(`(()=>{const b=id=>document.getElementById(id).getBoundingClientRect(),v=__i.view,a=__s.active,q=v.rect(a.row,a.col),e=b('editor'),g=b('grid'),s=b('scroller');return[b('scenery').bottom===b('tools').top,b('tools').bottom===b('bar').top,b('bar').bottom===s.top,g.top===s.top&&v.top===s.top,Math.abs(g.height-v.scroller.clientHeight)<1,e.left===q.x&&e.top===q.y].every(Boolean)})()`);
const landed=()=>raw(`(async()=>{for(let i=0;i<200&&!document.getElementById('leaf').hidden;i++)await new Promise(r=>setTimeout(r,10));return document.getElementById('leaf').hidden})()`);
const click=async(r,c,o)=>{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(${r},${c}))`));await mouse('mousePressed',q.x+40,q.y+12,o);await mouse('mouseReleased',q.x+40,q.y+12,o)};
const folded=()=>ev(`[__i.tools.isFolded,document.getElementById('tools').offsetHeight,localStorage.getItem('masume-tools')]`),open=[false,130,'open'],shut=[true,32,'folded'],pressTab=async(name,count=1)=>{const q=await ev(`(()=>{const q=[...document.querySelectorAll('#tools [role=tab]')].find(b=>b.textContent==='${name}').getBoundingClientRect();return[q.x+12,q.y+12]})()`);for(let c=1;c<=count;c++){await mouse('mousePressed',...q,{clickCount:c});await mouse('mouseReleased',...q,{clickCount:c})}},tabNow=()=>ev(`document.querySelector('#tools [aria-selected=true]').textContent`),folder=async()=>{const q=await ev(`(()=>{const q=document.querySelector('#tools .folder').getBoundingClientRect();return[q.x+10,q.y+10]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
await click(2,1);ok('はじめは、ひらいている',[await folded(),await fits()],[open,true]);await folder();ok('「たたむ」で1段',[await folded(),await fits(),await ev(`document.querySelector('#tools .folder').textContent+document.activeElement.id`)],[shut,true,'ひらくeditor']);await shot('folded');
await type('12');await key('F1',2);ok('打っている途中でも、Ctrl+F1 でひらく',[await folded(),await fits(),JSON.parse(await st()).mode,await ev('__i.editor.value')],[open,true,'type','12']);await key('F1',4);ok('Cmd+F1 でたたむ',[await folded(),await fits()],[shut,true]);await key('Escape');
await pressTab('データ');ok('たたんでいても、タブを押すとひらく',[await folded(),await tabNow()],[open,'データ']);await pressTab('データ',2);ok('ダブルクリックでたたむ',await folded(),shut);await pressTab('ホーム',2);ok('もう一度でひらく',[await folded(),await tabNow()],[open,'ホーム']);
// 固定、グラフ、紙めくり
await ev(`(__i.addSheet(),null)`);await landed();await ev(`(()=>{const s=__i.sheet.id;__h.run({name:'setFrozen',sheet:s,frozen:{rows:1,cols:1}});__h.run({name:'addFloat',sheet:s,float:{kind:'rect',w:120,h:56,place:{row:3,col:2,dx:0,dy:0}}});__i.refresh()})()`);await click(5,1);
const where=()=>ev(`(()=>{const v=__i.view,f=v.floatArea(__i.sheet.floats[0]),q=v.rect(5,1);return[f.y-v.top,q.y-v.top,v.bodyTop-v.top,v.top]})()`),wide=await where();await folder();const low=await where();ok('固定と図形も、一緒に98px上がる',[low.slice(0,3),wide[3]-low[3],await fits()],[wide.slice(0,3),98,true]);
await raw(`(__i.stepSheet(-1),null)`);ok('紙めくりは、表と同じ所',await raw(`(()=>{const[a,b]=['leaf','scroller'].map(i=>document.getElementById(i).getBoundingClientRect());return[a.top===b.top,a.height===b.height,document.getElementById('leaf').hidden]})()`),[true,true,false]);await landed();
await send('Page.reload');await new Promise(r=>setTimeout(r,500));ok('開き直しても、たたんだまま',[await folded(),await fits()],[shut,true]);await folder();ok('ひらくと、中身も入る',[await folded(),await fits(),await tabNow()],[open,true,'ホーム']);
// キーだけで使う
const at=()=>ev(`document.activeElement.ariaLabel??document.activeElement.textContent`);await type('5');await key('F10');ok('F10 で、確定してタブへ',[await at(),await get(0,0)],['ホーム',5]);await key('ArrowRight');ok('右のタブへ',[await at(),await tabNow()],['挿入','挿入']);await key('ArrowLeft');await key('ArrowLeft');await key('ArrowLeft');ok('端をこえると、反対の端へ',await tabNow(),'ますめ語');await key('ArrowRight');await key('ArrowRight');
const stepTo=async name=>{for(let i=0;i<9&&await at()!==name;i++)await key('ArrowRight')};await key('ArrowDown');ok('下で、最初のボタンへ',await at(),'貼り付け');await stepTo('コピー');await key('ArrowRight');ok('右で、灰色を飛ばして次のボタンへ',await at(),'文字の大きさ');await stepTo('太字');const press=async()=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})};await press();ok('Enterで押すと、表に戻る',[await ev(`__i.sheet.styleAt(0,0).bold`),await ev('document.activeElement.id'),JSON.parse(await st()).a,await get(0,0)],[true,'editor',[0,0],5]);
await key('F10');await key('ArrowDown');await stepTo('文字の大きさ');await press();ok('メニューも、キーで選べる',await ev(`[document.getElementById('menu').hidden,document.activeElement.id]`),[false,'editor']);await key('ArrowDown');await key('Enter');ok('選んだ大きさになる',await ev(`__i.sheet.styleAt(0,0).fontSize`),12);await key('F10');await key('ArrowDown');await key('ArrowUp');ok('上で、タブに戻る',await at(),'ホーム');await key('Escape');ok('Escで表へ',await ev('document.activeElement.id'),'editor');await key('F10');await key('Tab');ok('Tabでも表へ',[await ev('document.activeElement.id'),JSON.parse(await st()).a],['editor',[0,0]]);await key('F10');await click(3,1);await type('7');await key('Enter');ok('セルを押せば、そのまま打てる',await get(3,1),7);
// 狭い窓
const room=async w=>{await send('Emulation.setDeviceMetricsOverride',{width:w,height:900,deviceScaleFactor:0,mobile:false});await new Promise(r=>setTimeout(r,150));return ev(`(()=>{const p=document.querySelector('#panel-1'),n=s=>p.querySelectorAll(s).length;return[p.scrollWidth<=p.clientWidth,n('.tight:not(.tiny)'),n('.tiny')]})()`)};const sizes={};for(const w of[1700,1250,1000])sizes[w]=await room(w);ok('広ければ省かず、狭いほど省き、どれも全部入る',[sizes[1700],sizes[1250][0]&&sizes[1250][1]>0&&sizes[1250][2]===0,sizes[1000][0]&&sizes[1000][2]>0,await fits()],[[true,0,0],true,true,true]);await send('Emulation.clearDeviceMetricsOverride');await send('Page.reload');await new Promise(r=>setTimeout(r,500))}
// 「ますめ語」の欄。自分で表を作り、最後に開き直すので、ほかの試験には響かない
if(!part||part==='5'){
const at=s=>ev(`(()=>{const q=document.querySelector('${s}').getBoundingClientRect();return[q.x+q.width/2,q.y+q.height/2]})()`),hit=async s=>{const q=await at(s);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},button=n=>hit(`#macro [data-macro=${n}]`),tool=async n=>{await ev(`(__tool('[data-tool=${n}]'),null)`);await hit(`[data-tool=${n}]`)};
const cell=async(r,c)=>{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(${r},${c}))`));await mouse('mousePressed',q.x+30,q.y+12);await mouse('mouseReleased',q.x+30,q.y+12)};
const fits=()=>raw(`(()=>{const b=id=>document.getElementById(id).getBoundingClientRect(),v=__i.view,a=__s.active,q=v.rect(a.row,a.col),e=b('editor'),g=b('grid'),s=b('scroller'),m=document.getElementById('macro').hidden?{left:innerWidth,top:s.top,bottom:s.bottom}:b('macro');return[m.left===s.right,m.top===s.top,m.bottom===s.bottom,b('bar').bottom===s.top,b('tools').right===innerWidth,g.top===s.top&&g.left===0,Math.abs(g.width-v.scroller.clientWidth)<1,e.left===q.x&&e.top===q.y].every(Boolean)})()`);
const say=()=>ev(`document.querySelector('#macro p').textContent`),active=()=>ev('document.activeElement.id||document.activeElement.ariaLabel'),fill=(r,c)=>ev(`__i.sheet.styleAt(${r},${c}).fill`),marks=()=>ev(`[...document.querySelectorAll('#macro .problem')].map(q=>q.textContent)`),words=()=>ev(`[...document.querySelectorAll('#macro li')].map(q=>[...q.children].map(s=>s.className).join())`);
// 透明な入力欄の文字と、色の付いた文字が、同じ所で折り返すか
const same=()=>raw(`(()=>{const t=document.querySelector('#macro textarea'),o=document.querySelector('#macro ol');const h=t.style.height;t.style.height='0';const a=t.scrollHeight,b=Math.round(o.lastChild.getBoundingClientRect().bottom-o.getBoundingClientRect().top);t.style.height=h;return[a===b||[a,b],t.offsetWidth===o.offsetWidth]})()`);
const line=async()=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})},write=t=>send('Input.insertText',{text:t});
await ev(`(()=>{const c=[];[['顧客','単価','数量','金額'],['あおば商店',480,120,57600],['港デザイン',35,2000,70000],['北山工務店',2200,14,30800],['ひなた書房',160,750,120000]].forEach((l,r)=>l.forEach((v,k)=>c.push([r,k,makeCellX(v)])));__h.run({name:'setCells',sheet:1,cells:c});__i.refresh()})()`);
await cell(1,1);ok('欄は、はじめは閉じている',[await ev(`document.getElementById('macro').hidden`),await fits()],[true,true]);
await tool('write');ok('「新しく書く」で開き、打てる。表と道具はずれない',[await ev(`document.getElementById('macro').hidden`),await active(),await fits()],[false,'ますめ語の文',true]);
await write('4行目 を 黄色に する');ok('言葉に色が付く',[await words(),await same()],[['name,,particle,,,particle,,verb'],[true,true]]);
await button('run');ok('動かす。選んだ所と、打つ所は変わらない',[await fill(3,0),await fill(3,3),await fill(3,4),await active(),JSON.parse(await st()).a,(await say()).startsWith('1個の文を動かしました')],['#fbe8b0','#fbe8b0',null,'ますめ語の文',[1,1],true]);await shot('macro');
// 塗る筆。途中の絵を見るため、始めた時刻を動かして、同じコマを描かせる。文字と線のない所（行の上のほう）の色を比べる
const frame=ms=>raw(`(()=>{const i=__i,v=i.view;if(!i.sweep)return null;i.sweep.start=performance.now()-${ms};i.paint();const k=v.canvas.width/v.scroller.clientWidth,at=c=>{const q=v.rect(3,c);return Array.from(v.g.getImageData(Math.round((q.x+q.w*.5)*k),Math.round((q.y-v.top+4)*k),1,Math.round(k)).data.slice(0,3))},blue=c=>at(c)[2];return{blue:[0,1,2,3].map(blue),line:document.querySelector('#macro .moving')?[...document.querySelectorAll('#macro li')].indexOf(document.querySelector('#macro .moving'))+1:null,busy:v.isSweeping}})()`);
const rest=()=>raw(`(async()=>{for(let i=0;i<300&&__i.sweep;i++)await new Promise(r=>setTimeout(r,10));return[__i.sweep,document.querySelector('#macro .moving')]})()`);
await rest();await tool('undo');await cell(1,1);await hit('#macro > :nth-child(2)');await raw(`(__i.runMacro(),null)`);{const[a,b,c]=[await frame(0),await frame(130),await frame(519)];ok('筆は左から右へ塗る。動いている行が分かる',[a.blue,a.line,b.blue[0]<230,b.blue[3],c.blue.every(q=>q<235),await fill(3,3)],[[255,255,255,255],1,true,255,true,'#fbe8b0']);await raw(`(__i.sweep.start=performance.now()-260,null)`);await shot('macro-brush')}
ok('乾くと、ふつうの塗りになり、印も消える',[await rest(),await raw(`(()=>{const v=__i.view,q=v.rect(3,1),k=v.canvas.width/v.scroller.clientWidth;return Array.from(v.g.getImageData(Math.round((q.x+q.w*.5)*k),Math.round((q.y-v.top+4)*k),1,1).data.slice(0,3))})()`)],[[null,null],[251,232,176]]);
await raw(`(__i.runMacro(),null)`);await cell(2,2);await type('9');ok('塗っている間も、すぐ打てる',[await raw('__i.sweep!==null'),JSON.parse(await st()).mode],[true,'type']);await key('Enter');ok('表が変わったら、残りは見せない',await raw(`(__i.paint(),[__i.sweep,document.querySelector('#macro .moving'),__i.sheet.get(2,2)])`),[null,null,9]);await tool('undo');
await tool('motion');await raw(`(__i.runMacro(),null)`);ok('「演出」を切ると、すぐ塗る',await raw(`[__i.sweep,__i.view.isSweeping]`),[null,false]);await tool('motion');
ok('5千行の列を塗っても、コマが落ちない',await raw(`(async()=>{const i=__i,t=document.querySelector('#macro textarea'),was=t.value;i.addSheet();const s=i.sheet;__h.run({name:'setCells',sheet:s.id,cells:Array.from({length:5000},(_,r)=>['名','数','計'].map((h,c)=>[r,c,makeCellX(r?r:h)])).flat()});i.selection.select(1,1);i.refresh();t.value='A2:C5000 を 赤く する';i.runMacro();const costs=[];while(i.sweep){const a=performance.now();i.paint();i.view.g.getImageData(0,0,1,1);costs.push(performance.now()-a);await new Promise(requestAnimationFrame)}costs.sort((a,b)=>a-b);window.__costs=[costs.length,costs[costs.length>>1],costs.at(-1)];__h.undo();__h.undo();__h.undo();i.openSheet(__b.sheets[0]);i.refresh();t.value=was;i.macro.tell('');return costs.length>10&&costs[costs.length>>1]<16})()`),true);console.log('   塗る1コマ（数、中央値、最大 ミリ秒）',JSON.stringify(await raw('__costs')));await raw(`(async()=>{for(let i=0;i<200&&!document.getElementById('leaf').hidden;i++)await new Promise(r=>setTimeout(r,10))})()`);await cell(1,1);await hit('#macro > :nth-child(2)');await raw(`(()=>{const q=document.querySelector('#macro textarea');q.setSelectionRange(q.value.length,q.value.length)})()`);
let n=JSON.parse(await st()).n;await line();await write('ぴかぴか を 赤くする');ok('打っている途中の行には、印を付けない',await marks(),[]);await line();ok('次の行へ移ると、読めない所に印が付く',[await marks(),(await say()).startsWith('2行目：「ぴかぴか」')],[['ぴかぴか'],true]);await write('「金額」の列 を 大きい順に 並べる');await shot('macro-problem');
await button('run');ok('読めない行があれば、何も変えない',[JSON.parse(await st()).n,await get(1,0),(await say()).includes('何も変えていません')],[n,'あおば商店',true]);
await button('line');ok('「この行だけ」は、打っている行を動かす',[JSON.parse(await st()).n,await get(1,0),(await say()).startsWith('3行目を動かしました')],[n+1,'ひなた書房',true]);
await key('z',4,['undo']);ok('欄の中の取り消しは、文に効く',[JSON.parse(await st()).n,await ev(`document.querySelector('#macro textarea').value.includes('並べる')`)],[n+1,false]);await tool('undo');ok('道具の「元に戻す」は、表に効く',[await get(1,0),await active()],['あおば商店','ますめ語の文']);
const put=t=>raw(`(()=>{const q=document.querySelector('#macro textarea');q.focus();q.value=${JSON.stringify(t)};q.dispatchEvent(new Event('input'));q.setSelectionRange(q.value.length,q.value.length)})()`);
await put('4行目を白くする\n「金学」の列 を 太字に する');await key('Enter',2);ok('Ctrl+Enter でも動く。ない見出しにも印が付く',[await marks(),await fill(3,0),(await say()).includes('「金額」のことですか')],[['「金学」'],'#fbe8b0',true]);
// 日本語変換
await put('');await send('Input.imeSetComposition',{text:'よんぎょうめ',selectionStart:6,selectionEnd:6});ok('変換中は、入力欄の文字をそのまま見せる',await ev(`[document.querySelector('#macro .composing')!==null,getComputedStyle(document.querySelector('#macro textarea')).color]`),[true,'rgb(43, 37, 39)']);await shot('macro-ime');await write('4行目');await write(' を 赤くする');ok('確定すると、色が付く',[await ev(`[document.querySelector('#macro .composing')===null,document.querySelector('#macro textarea').value]`),await words()],[[true,'4行目 を 赤くする'],['name,,particle,,,particle,verb']]);
await key('Enter',2);ok('赤くなる',await fill(3,0),'#f5cbc6');
// 長い文は折り返し、長いマクロは欄の中で送る
await put('B2:B5 に "とても長い文字を入れると、欄の中で折り返して、行の番号は1つだけ出る abcdefghijklmnopqrstuvwxyz" を 入れる\n\n（かっこ）「ーー」、、。。 x x x x x x x x x x x x x x x x x x x x x x x\n'+'4行目 を 黄色に する\n'.repeat(40));ok('折り返しても、2つの文字が重なる',await same(),[true,true]);await shot('macro-long');ok('欄の中だけが送られる',await raw(`(()=>{const q=document.querySelector('#macro > :nth-child(2)');return[q.scrollHeight>q.clientHeight,document.scrollingElement.scrollTop,document.getElementById('macro').scrollTop]})()`),[true,0,0]);
// 表との行き来
await cell(2,2);await type('77');ok('表を押せば、そのまま打てる',[await active(),JSON.parse(await st()).mode],['editor','type']);await hit('#macro > :nth-child(2)');ok('欄を押すと、確定して移る',[await active(),await get(2,2)],['ますめ語の文',77]);await key('Escape');ok('Esc で表へ戻る',[await active(),JSON.parse(await st()).a],['editor',[2,2]]);
await type('=1+');await hit('#macro > :nth-child(2)');ok('読めない式は、直すまで移らない',[await active(),JSON.parse(await st()).mode],['editor','edit']);await key('Escape');
await put('消えない文');await tool('motion');await tool('motion');await button('close');ok('閉じると、表が元の幅に戻る',[await ev(`document.getElementById('macro').hidden`),await active(),await fits()],[true,'editor',true]);
await ev(`(__i.addSheet(),null)`);await ev(`(__i.stepSheet(-1),null)`);await tool('run');ok('「動かす」でも開く。文は残っている',[await ev(`document.querySelector('#macro textarea').value`),await fits(),await marks()],['消えない文',true,['消えない文']]);
await put('');await button('run');ok('空なら、書くように言う',(await say()).startsWith('文を書いてから'),true);
await send('Emulation.setDeviceMetricsOverride',{width:600,height:700,deviceScaleFactor:0,mobile:false});await new Promise(r=>setTimeout(r,150));ok('窓が狭くても、半分は表',[await fits(),await ev(`document.getElementById('macro').offsetWidth`)],[true,300]);await send('Emulation.clearDeviceMetricsOverride');
await send('Page.reload');await new Promise(r=>setTimeout(r,500))}
const rows=[['顧客','単価','数量'],['あおば商店','480','120'],['港デザイン','35','2000'],['北山工務店','2200','14'],['ひなた書房','160','750'],['川辺印刷','28','1500'],['みどり園芸','650','40']];
for(const r of rows){for(let c=0;c<3;c++){await type(r[c]);await key(c<2?'Tab':'Enter')}}
ok('表の打ち込み',[await get(6,0),await get(6,2),JSON.parse(await st()).a],['みどり園芸',40,[7,0]]);
await shot('table');
await key('ArrowUp',4);ok('Cmd+↑',JSON.parse(await st()).a,[6,0]);
await key('ArrowUp',4+8);ok('Cmd+Shift+↑',JSON.parse(await st()).r,[0,0,6,0]);
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(3,2))`));await mouse('mousePressed',100,await ev(`__i.view.bodyTop+12`));await mouse('mouseMoved',q.x+40,q.y+12);await mouse('mouseReleased',q.x+40,q.y+12)}
ok('ドラッグ',JSON.parse(await st()).r,[0,0,3,2]);
await shot('range');
// 実際のコピーのキーで copy が届くか。中継前に止めるので、本物のクリップボードには書かない
await ev(`window.__c=[];for(const t of['copy','cut'])addEventListener(t,e=>{if(e.isTrusted){__c.push(t);e.stopImmediatePropagation()}},true)`);
await key('c',4,['copy']);await key('x',4,['cut']);ok('copy/cut が届く',await ev('__c'),['copy','cut']);
const clip=(t,data)=>ev(`(()=>{const d=window.__d??=new DataTransfer();${data!==undefined?`d.setData('text/plain',${JSON.stringify(data)});`:''}__i.editor.dispatchEvent(new ClipboardEvent('${t}',{clipboardData:d,bubbles:true,cancelable:true}));return d.getData('text/plain')})()`);
ok('コピーの文字',await clip('copy'),'顧客\t単価\t数量\nあおば商店\t480\t120\n港デザイン\t35\t2000\n北山工務店\t2200\t14');
const click=async(r,c,o)=>{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(${r},${c}))`));await mouse('mousePressed',q.x+40,q.y+12,o);await mouse('mouseReleased',q.x+40,q.y+12,o)};
let n=JSON.parse(await st()).n;
await click(8,1);await clip('paste');ok('貼り付け',[await get(8,1),await get(11,3),JSON.parse(await st()).n-n],['顧客',14,1]);
await shot('paste');
await key('z',4);ok('Cmd+Z',[await get(8,1),await get(11,3),await get(0,0)],[null,null,'顧客']);
await key('z',2+8);ok('Ctrl+Shift+Z',await get(11,3),14);await key('z',2);ok('Ctrl+Z',await get(11,3),null);await key('y',2);ok('Ctrl+Y',await get(11,3),14);await key('z',2);
await click(0,0);await key('ArrowDown',4+8);await clip('cut');await click(1,0);n=JSON.parse(await st()).n;await clip('paste');
ok('重なる切り取り',[await get(0,0),await get(1,0),await get(7,0),JSON.parse(await st()).n-n],[null,'顧客','みどり園芸',1]);
await key('z',4);ok('切り取りの取り消し',[await get(0,0),await get(6,0),await get(7,0)],['顧客','みどり園芸',null]);
await click(3,1);await key('F2');await type('5');await key('ArrowLeft');ok('F2中の矢印はセルを動かさない',JSON.parse(await st()).a,[3,1]);await key('Escape');ok('Escで取りやめ',await get(3,1),2200);
await click(3,1,{clickCount:1});{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(3,1))`));for(const c of[1,2]){await mouse('mousePressed',q.x+40,q.y+12,{clickCount:c});await mouse('mouseReleased',q.x+40,q.y+12,{clickCount:c})}}
ok('ダブルクリックで編集',[JSON.parse(await st()).mode,await ev('__i.editor.value')],['edit','2200']);await key('Escape');
// 日本語変換
await click(9,0);await send('Input.imeSetComposition',{text:'みな',selectionStart:2,selectionEnd:2});await shot('ime');
await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',windowsVirtualKeyCode:229});ok('変換中のEnterで動かない',JSON.parse(await st()).a,[9,0]);
await send('Input.insertText',{text:'港'});await key('Enter');ok('変換して確定',[await get(9,0),JSON.parse(await st()).a],['港',[10,0]]);
await click(0,0);await send('Input.imeSetComposition',{text:'あ',selectionStart:1,selectionEnd:1});await send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});ok('変換の取りやめで値が消えない',[JSON.parse(await st()).mode,await get(0,0)],[null,'顧客']);
await click(9,0);await key('Delete');ok('Delete',await get(9,0),null);
// 式
const formula=(r,c)=>ev(`__b.sheets[0].getCell(${r},${c})?.formula??null`),msg=()=>ev(`(()=>{const m=document.getElementById('message');return m.hidden?null:[m.querySelector('mark').textContent,m.lastChild.textContent]})()`);
await click(12,0);await type('=1+2');await key('Enter');ok('式の答え',[(await get(12,0)),await formula(12,0),JSON.parse(await st()).a],[3,'=1+2',[13,0]]);
await click(12,0);await key('F2');ok('F2で元の式',await ev('__i.editor.value'),'=1+2');await key('Escape');
await click(13,0);await type('=(1+2');await key('Enter');ok('読めない式は理由を出して編集を続ける',[await msg(),JSON.parse(await st()).a,JSON.parse(await st()).mode,await get(13,0)],[['(','「(」を閉じる「)」がありません'],[13,0],'edit',null]);
await shot('message');
await click(3,1);ok('ほかのセルを押しても、編集を続ける',[JSON.parse(await st()).a,await ev('__i.editor.value')],[[13,0],'=(1+2']);
await type(')');ok('直し始めると理由が消える',await msg(),null);await type('*3');await key('Enter');ok('直せば確定する',[await get(13,0),await msg()],[9,null]);
await type('=(1');await key('Enter');await key('Escape');ok('理由が出ていてもEscで取りやめ',[await get(14,0),await msg(),JSON.parse(await st()).mode],[null,null,null]);
await click(12,0);await key('ArrowDown',8);ok('式のコピーの文字は答え',await clip('copy'),'3\n9');await click(12,2);await clip('paste');ok('式の貼り付け',[await formula(12,2),await get(13,2)],['=1+2',9]);await key('z',4);ok('式の貼り付けの取り消し',[await get(12,2),await get(12,0)],[null,3]);
await click(14,0);for(const f of['=1/3','=1/0','=1=1','=A1','=200000/3']){await type(f);await key('Enter')}await shot('formula');
// エラーの説明と、式の木
const panel=()=>ev(`(()=>{const t=document.getElementById('tree');return t.hidden?null:[...t.querySelectorAll('g')].map(g=>[...g.children].slice(1).map(x=>x.textContent).join(''))})()`);
const box=id=>ev(`(()=>{const q=document.getElementById('${id}').getBoundingClientRect();return[q.left,q.top,q.right,q.bottom]})()`);
await click(15,0);ok('エラーのセルを選ぶと説明が出る',[await msg(),await panel()],[['0','0で割っています。割る数を、0でない数にしてください'],[]]);
{const q=await box('tree');await mouse('mousePressed',q[0]+20,q[1]+12);await mouse('mouseReleased',q[0]+20,q[1]+12)}
ok('木のパネルを開く',[await panel(),await ev('document.activeElement.id'),JSON.parse(await st()).a],[['/#DIV/0!','1','0'],'editor',[15,0]]);await shot('tree-error');
await click(16,0);ok('エラーでなければ説明は消える',[await msg(),await panel()],[null,['== TRUE','1','1']]);
await click(15,0);await key('ArrowDown',8);ok('範囲を選んでいる間は説明を出さない',await msg(),null);
await click(15,0);await key('F2');ok('編集を始めると説明は消える',await msg(),null);await key('Escape');ok('取りやめると、また出る',(await msg())?.[0],'0');
await ev(`__i.view.scroller.scrollTo(0,2000)`);await shot('scrolled');ok('セルが画面の外なら、説明も隠れる',await ev(`getComputedStyle(document.getElementById('message')).visibility`),'hidden');await ev(`__i.view.scroller.scrollTo(0,0)`);
await click(0,0);await click(12,7);await type('=(1+2)*3-10/4');await key('Enter');await key('ArrowUp');{const q=await box('tree'),c=JSON.parse(await ev(`JSON.stringify(__i.view.rect(12,7))`));ok('木は、選んだセルに重ならない',[q[2]<=c.x,await panel()],[true,['-= 6.5','*= 9','+= 3','1','2','3','/= 2.5','10','4']])}await shot('tree');
await key('Delete');ok('式を消すとパネルも消える',await panel(),null);await key('z',4);ok('取り消すとパネルも戻る',(await panel())?.length,9);
await type('=1'+'+1'.repeat(150));await key('Enter');await key('ArrowUp');ok('大きすぎる木は描かない',await ev(`document.querySelector('#tree>div').textContent`),'式が大きいので、木を描けません（200個まで）');await key('z',4);
// 本人の確認と同じ手順
await ev(`__i.view.scroller.scrollTo(0,0)`);await click(0,4);await type('=(1+2)*3');await key('Enter');await type('=1/0');await key('Enter');await type('=(1+2');await key('Enter');
ok('本人の確認：読めない式の直し方',await msg(),['(','「(」を閉じる「)」がありません']);await shot('confirm');await key('Escape');
await key('ArrowUp');ok('本人の確認：9 と、エラーの説明',[await get(0,4),(await msg())?.[1]],[9,'0で割っています。割る数を、0でない数にしてください']);
// 番地
await click(1,3);await type('=B2*C2');await key('Enter');ok('番地の計算',await get(1,3),57600);
await click(1,1);await type('500');await key('Enter');ok('元の値を変えると答えも変わる',await get(1,3),60000);await key('z',4);ok('取り消すと答えも戻る',await get(1,3),57600);
await click(2,3);await type('=B2/B20');await key('Enter');await key('ArrowUp');ok('空のセルで割った説明',await msg(),['B20','0で割っています。B20 は空なので、0とみなします']);await shot('reference');
// 循環
const text=(r,c)=>ev(`toTextX(__b.sheets[0].get(${r},${c}))`);
await click(4,3);await type('=D5');await key('Enter');await key('ArrowUp');ok('自分を読む式の説明',[await text(4,3),(await msg())?.[0],(await msg())?.[1].startsWith('D5 の式が、D5 自身を使っています')],['#循環!','D5',true]);await shot('loop-self');
await type('=D6');await key('Enter');await type('=D5+1');await key('Enter');await key('ArrowUp');ok('輪の説明',[await text(4,3),await text(5,3),(await msg())?.[0],(await msg())?.[1].includes('（D6 → D5 → D6）')],['#循環!','#循環!','D5',true]);await shot('loop');
await type('7');await key('Enter');await key('ArrowUp');ok('輪を切ると元に戻る',[await get(4,3),await get(5,3),await msg()],[7,7,null]);
// 関数
await click(7,1);await type('=SUM(B2:B7)');await key('Enter');ok('合計',await get(7,1),3553);
await click(1,1);await type('1480');await key('Enter');ok('元の値を変えると合計も変わる',await get(7,1),4553);await key('z',4);
await click(8,1);await type('=SUM(B2:E3)');await key('Enter');await key('ArrowUp');ok('範囲の中のエラーの説明',await msg(),['B2:E3','E2 のエラー（#DIV/0!）が伝わっています。E2 を直すと、ここも直ります']);await shot('function');
await type('=ROUND(1)');await key('Enter');ok('渡すものが足りない',(await msg())?.[0],'ROUND(1)');await shot('arguments');await key('Escape');
// 式のコピーと切り取り
await click(1,3);await clip('copy');await click(2,3);{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(4,3))`));await mouse('mousePressed',q.x+40,q.y+12,{modifiers:8});await mouse('mouseReleased',q.x+40,q.y+12,{modifiers:8})}
n=JSON.parse(await st()).n;await clip('paste');ok('式のコピーで番地がずれる',[await formula(1,3),await formula(2,3),await formula(4,3),await get(3,3),JSON.parse(await st()).n-n],['=B2*C2','=B3*C3','=B5*C5',30800,1]);await shot('copy-formula');
await click(1,1);await clip('cut');await click(1,6);await key('ArrowDown',8);n=JSON.parse(await st()).n;await clip('paste');ok('切り取ると、読んでいた式が追う',[await formula(1,3),await get(1,3),await get(1,1),await get(1,6),await get(2,6),JSON.parse(await st()).r,JSON.parse(await st()).n-n],['=G2*C2',57600,null,480,null,[1,6,1,6],1]);await shot('cut-formula');
await key('z',4);ok('切り取りは1回で戻る',[await formula(1,3),await get(1,1),await get(1,6)],['=B2*C2',480,null]);
await click(1,3);await clip('copy');await click(0,3);await clip('paste');await click(1,3);await clip('copy');await click(1,0);const was=await get(1,0);await clip('paste');ok('表の外へずれた番地の説明',[await formula(1,0),(await msg())?.[0]],['=#REF!*#REF!','#REF!']);await shot('ref-error');await key('z',4);ok('戻る',await get(1,0),was);
// 18日目の場面。まわりを片付けて、本人の確認と同じ手順で作る
const sweep=async(r1,c1,r2,c2)=>{await ev(`(()=>{__s.select({top:${r1},left:${c1},bottom:${r2},right:${c2}});__i.refresh()})()`);await key('Delete')};
await sweep(0,3,40,12);await sweep(7,0,40,12);
await click(0,3);await type('金額');await key('Enter');await type('=B2*C2');await key('Enter');
await click(1,3);await clip('copy');await click(2,3);for(let i=0;i<4;i++)await key('ArrowDown',8);await clip('paste');
await click(7,0);await type('合計');await key('Enter');await click(7,3);await type('=SUM(D2:D7)');await key('Enter');
const amounts=()=>ev(`Array.from({length:7},(_,i)=>__b.sheets[0].get(i+1,3))`);
ok('場面：金額と合計',await amounts(),[57600,70000,30800,120000,42000,26000,346400]);await click(7,3);await shot('scene18-before');
await click(1,1);await type('500');await key('Enter');ok('場面：単価を変えると、金額と合計が変わる',await amounts(),[60000,70000,30800,120000,42000,26000,348800]);await click(7,3);await shot('scene18-after');
await key('z',4);ok('場面：取り消すと戻る',(await amounts()).at(-1),346400);
// 紙めくりが終わるのを待つ
const landed=()=>raw(`(async()=>{for(let i=0;i<200&&!document.getElementById('leaf').hidden;i++)await new Promise(r=>setTimeout(r,10));return document.getElementById('leaf').hidden})()`);
const pressAt=async(id,x=20)=>{const q=await box(id);await mouse('mousePressed',q[0]+x,q[1]+12);await mouse('mouseReleased',q[0]+x,q[1]+12)};
if(!part||part==='1'){
// 書式。道具の並びは 24-8 なので、命令で付ける
{const style=(top,left,bottom,right,style)=>ev(`(()=>{__h.run({name:'setStyle',sheet:1,range:{top:${top},left:${left},bottom:${bottom},right:${right}},style:${JSON.stringify(style)}});__i.refresh()})()`);
const at=(r,c)=>ev(`JSON.stringify(__b.sheets[0].styleAt(${r},${c}))`).then(JSON.parse);
// 画面に描いた色。セルの左上の、文字のない所
const ink=(r,c)=>ev(`(()=>{const q=__i.view.rect(${r},${c}),s=devicePixelRatio;__i.view.draw();return[...__i.view.g.getImageData((q.x+3)*s,(q.y-__i.view.top+4)*s,1,1).data].slice(0,3)})()`);
await click(9,1);const base=JSON.parse(await st()).n;
await style(0,0,0,3,{bold:true,fill:'#ffe08a',align:'center'});await style(0,5,9999,5,{fill:'#cfe8ff'});await style(1,1,1,1,{color:'#c00000'});
ok('塗りが描かれる',[await ink(0,0),await ink(12,5),await ink(12,6)],[[255,224,138],[207,232,255],[255,255,255]]);await shot('style');
await click(1,1);await type('500');await key('Enter');ok('打ち直しても書式が残る',[await get(1,1),(await at(1,1)).color],[500,'#c00000']);
await click(1,1);await key('Delete');ok('Deleteでは書式が残る',[await get(1,1),(await at(1,1)).color],[null,'#c00000']);
await click(0,0);await clip('copy');await click(9,1);await clip('paste');ok('コピーで書式も付く',[await get(9,1),(await at(9,1)).bold],['顧客',true]);
await click(9,1);await clip('cut');await click(10,1);await clip('paste');ok('切り取りで書式も動く',[(await at(9,1)).bold,(await at(10,1)).bold],[false,true]);
while(JSON.parse(await st()).n>base)await key('z',4);ok('書式も全部取り消せる',[(await at(0,0)).fill,(await at(20,5)).fill,await get(1,1)],[null,null,480])}
// 表示形式と日付
{const n0=JSON.parse(await st()).n,shown=(r,c)=>ev(`__b.sheets[0].textAt(${r},${c})`);
await click(9,1);for(const f of['2027/1/4','=B10+30','=B11-B10','1/4','2027/2/29','12.3%','¥1,000','=-1']){await type(f);await key('Enter')}
ok('打った日付と、足し算',[await shown(9,1),await shown(10,1),await shown(11,1),await shown(12,1),await shown(13,1),await shown(14,1),await shown(15,1)],['2027/1/4','2027/2/3','30','1月4日','2027/2/29','12.30%','¥1,000']);
await ev(`(()=>{for(const [r,c,b,f] of [[1,3,7,'#,##0'],[16,1,16,'yyyy/m/d']])__h.run({name:'setStyle',sheet:1,range:{top:r,left:c,bottom:b,right:c},style:{format:f}});__i.refresh()})()`);
ok('桁区切りの合計',await shown(7,3),'346,400');await shot('format');
await click(9,1);await key('F2');ok('日付の編集',await ev('__i.editor.value'),'2027/1/4');await key('Enter');ok('開いて閉じても日付のまま',await shown(9,1),'2027/1/4');
while(JSON.parse(await st()).n>n0)await key('z',4)}
const HY=()=>ev(`__i.view.top+10`); // 列の見出しの高さ
// 列幅と行の高さ
{const n0=JSON.parse(await st()).n,rect=(r,c)=>ev(`JSON.stringify(__i.view.rect(${r},${c}))`).then(JSON.parse),widths=(...c)=>ev(`${JSON.stringify(c)}.map(c=>__b.sheets[0].colInfo.sizeOf(c))`),heights=(...r)=>ev(`${JSON.stringify(r)}.map(r=>__b.sheets[0].rowInfo.sizeOf(r))`);
const drag=async(x,y,dx,dy,drop=true)=>{await mouse('mousePressed',x,y);await mouse('mouseMoved',x+dx/2,y+dy/2);await mouse('mouseMoved',x+dx,y+dy);if(drop)await mouse('mouseReleased',x+dx,y+dy)};
const twice=async(x,y)=>{for(const c of[1,2]){await mouse('mousePressed',x,y,{clickCount:c});await mouse('mouseReleased',x,y,{clickCount:c})}};
const press=async(x,y,o)=>{await mouse('mousePressed',x,y,o);await mouse('mouseReleased',x,y,o)};
const cursor=async(x,y)=>{await mouse('mouseMoved',x,y,{button:'none',buttons:0});return ev(`__i.view.scroller.style.cursor`)};
let q=await rect(0,1);ok('境目でマウスの形が変わる',[await cursor(q.x+2,await HY()),await cursor(q.x+50,await HY()),await cursor(20,(await rect(3,0)).y-1),await cursor(q.x+50,130)],['col-resize','default','row-resize','']);
await drag(q.x-2,await HY(),60,0,false);await shot('width-drag');ok('動かしている間は変えない',await widths(0),[104]);await mouse('mouseReleased',q.x+58,await HY());
ok('ドラッグで列幅が変わる',[await widths(0,1),JSON.parse(await st()).n-n0],[[164,104],1]);
q=await rect(3,0);await drag(20,q.y-1,5,34);ok('ドラッグで行の高さが変わる',await heights(1,2,3),[26,60,26]);
// 幅が違っても、描いた所、押した所、入力欄がそろう
await click(4,2);ok('押した所のセル',JSON.parse(await st()).a,[4,2]);
ok('入力欄がセルに重なる',await ev(`(()=>{const e=__i.editor.getBoundingClientRect(),q=__i.view.rect(4,2);return[e.x-q.x,e.y-q.y,q.w-e.width,q.h-e.height]})()`),[0,0,1,1]);
await ev(`(()=>{__h.run({name:'setStyle',sheet:1,range:{top:4,left:2,bottom:4,right:2},style:{fill:'#ffe08a'}});__i.refresh()})()`);
ok('描いた所',await ev(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(4,2),at=(x,y)=>v.g.getImageData(x*s,(y-v.top)*s,1,1).data[2];v.draw();return[at(q.x+4,q.y+5),at(q.x+q.w-6,q.y+5),at(q.x+q.w+3,q.y+5),at(q.x+4,q.y+q.h+4)]})()`),[138,138,255,255]);
await shot('sizes');
q=await rect(0,1);await drag(q.x-1,await HY(),-400,0);ok('細くしすぎない',await widths(0),[10]);await click(1,1);await press((await rect(1,0)).x+5,(await rect(1,0)).y+10);await key('F2');ok('細い列でも読める大きさで編集する',await ev(`__i.editor.offsetWidth`),103);await shot('narrow');await key('Escape');
q=await rect(0,1);await twice(q.x-1,await HY());{const w=(await widths(0))[0];ok('ダブルクリックで中身に合う',w>70&&w<110,true)}await shot('fit');
q=await rect(0,1);n=JSON.parse(await st()).n;await press(q.x-1,await HY());await drag(q.x-1,await HY(),80,0,false);await key('Escape');await mouse('mouseReleased',q.x+79,await HY());ok('押しただけや、Escでは変わらない',JSON.parse(await st()).n,n);
q=await rect(3,0);await twice(20,q.y-1);ok('行のダブルクリックでふつうの高さ',await heights(2),[26]);
// 見出しでまるごと選ぶ
const center=async(r,c)=>{const q=await rect(r,c);return[q.x+q.w/2,q.y+q.h/2]};
await ev(`__i.view.scroller.scrollTo(0,3000)`);await press((await center(0,1))[0],await HY());ok('列をまるごと選ぶ。画面は動かない',[JSON.parse(await st()).r,await ev(`__i.view.scroller.scrollTop`)],[[0,1,9999,1],3000]);
await key('ArrowRight',8);ok('Shift+→で列を足す',[JSON.parse(await st()).r,await ev(`__i.view.scroller.scrollTop`)],[[0,1,9999,2],3000]);await ev(`__i.view.scroller.scrollTo(0,0)`);await shot('columns');
await drag((await rect(0,2)).x-1,await HY(),30,0);ok('選んだ列が全部同じ幅になる',await widths(1,2,3),[134,134,104]);
await twice((await rect(0,3)).x-1,await HY());{const[a,b]=await widths(1,2);ok('選んだ列が、それぞれ中身に合う',a<134&&b<134&&a>20&&b>20,true)}
await mouse('mousePressed',20,(await center(2,0))[1]);await mouse('mouseMoved',300,(await center(4,0))[1]);await mouse('mouseReleased',300,(await center(4,0))[1]);ok('行の見出しのドラッグ',JSON.parse(await st()).r,[2,0,4,99]);await shot('rows');
await press(20,(await center(6,0))[1],{modifiers:8});ok('Shiftで行を広げる',JSON.parse(await st()).r,[2,0,6,99]);
await press(20,await HY());ok('左上の角で全部',JSON.parse(await st()).r,[0,0,9999,99]);
await click(8,0);await type('=(1');await press((await center(0,2))[0],await HY());ok('読めない式を打っていたら、選ばせない',[JSON.parse(await st()).mode,JSON.parse(await st()).a],['edit',[8,0]]);await key('Escape');
// 最後の列を広げても、端まで見える
await ev(`(()=>{__h.run({name:'setColInfo',sheet:1,sizes:[[99,600],[50,1500]]});__s.moveTo(0,99);__i.view.reveal(__s.active);__i.refresh()})()`);ok('広げた最後の列が見える',await ev(`(()=>{const q=__i.view.rect(0,99);return q.x+q.w-__i.view.scroller.clientWidth})()`),0);
await ev(`(()=>{__s.moveTo(0,50);__i.view.reveal(__s.active);__i.refresh()})()`);ok('画面より広い列は、左の端を見せる',(await rect(0,50)).x,46);await ev(`__i.view.scroller.scrollTo(0,0)`);
// 全部の列を細くすると、表の右に余白が出る
await ev(`(()=>{__h.run({name:'setColInfo',sheet:1,sizes:Array.from({length:100},(_,i)=>[i,10])});__i.refresh()})()`);await shot('all-narrow');
await key('z',4);while(JSON.parse(await st()).n>n0)await key('z',4);ok('幅と高さも全部取り消せる',[await widths(0,1,2,99),await heights(2)],[[104,104,104,104],[26]]);await ev(`__i.view.scroller.scrollTo(0,0)`)}
// 行と列の追加と削除
{const n0=JSON.parse(await st()).n,rect=(r,c)=>ev(`JSON.stringify(__i.view.rect(${r},${c}))`).then(JSON.parse);
const head=async(axis,n,o={})=>{const q=await rect(axis==='row'?n:0,axis==='col'?n:0),x=axis==='col'?q.x+q.w/2:20,y=axis==='row'?q.y+q.h/2:await HY();await mouse('mousePressed',x,y,o);await mouse('mouseReleased',x,y,o)};
const right={button:'right',buttons:2},menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent)})()`);
const pick=async i=>{const q=await ev(`(()=>{const q=document.getElementById('menu').children[${i}].getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
// 記号のキーは、配列ごとに届き方が違う
const sign=async(k,code,vk,mod)=>{const o={key:k,code,windowsVirtualKeyCode:vk,modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
const count=async()=>JSON.parse(await st()).n-n0;
await ev(`__i.view.scroller.scrollTo(0,0)`);await click(0,0);await head('row',3,right);ok('見出しの右クリックで選び、メニューが出る',[await menu(),JSON.parse(await st()).r,await ev('document.activeElement.id')],[['上に1行追加','1行を削除','1行を隠す','見出しの固定…'],[3,0,3,99],'editor']);await shot('menu');
await pick(0);ok('行を足すと、合計の範囲が広がる',[await formula(8,3),await get(8,3),await get(3,0),await get(4,0),await menu(),JSON.parse(await st()).r,await count()],['=SUM(D2:D8)',346400,null,'北山工務店',null,[3,0,3,99],1]);
await click(3,1);await type('100');await key('Tab');await type('3');await key('Tab');await type('=B4*C4');await key('Enter');ok('足した行も合計に入る',await get(8,3),346700);await shot('inserted');
while(await count()>0)await key('z',4);ok('取り消し',[await formula(7,3),await get(3,0)],['=SUM(D2:D7)','北山工務店']);
await head('row',2);await head('row',4,{modifiers:8});await head('row',3,right);ok('選んだ中を右クリックすると、選んだ数だけ',await menu(),['上に3行追加','3行を削除','3行を隠す','見出しの固定…']);await key('ArrowDown');await key('ArrowDown');await key('Enter');
ok('メニューをキーで選んで3行を消す',[await formula(4,3),await get(4,3),await get(2,0),await count()],['=SUM(D2:D4)',125600,'川辺印刷',1]);await key('z',4);ok('消した行が戻る',[await get(2,0),await get(7,3)],['港デザイン',346400]);
await head('col',1);await sign('+','Equal',187,2+8);ok('Ctrl+Shift++ で列を足す',[await formula(1,4),await get(1,1),await get(1,2)],['=C2*D2',null,480]);
await sign('-','Minus',189,2);ok('Ctrl+- で列を消す',[await formula(1,3),await get(1,1)],['=B2*C2',480]);
await sign('=','Equal',187,4+8);ok('MacのCmd+Shift+=',await get(1,2),480);await key('z',4);await sign(';','Semicolon',186,4+8);ok('Macの日本語配列の Cmd+Shift+;',await get(1,2),480);await sign('-','Minus',189,4);ok('Cmd+-',await get(1,1),480);
await sign('-','Minus',189,4);ok('列を消すと #REF! が出る',[await formula(1,3-1),await text(7,2)],['=#REF!*B2','#REF!']);await shot('deleted-col');await key('z',4);ok('#REF! も戻る',[await formula(1,3),await get(7,3)],['=B2*C2',346400]);
await click(2,1);await key('ArrowDown',8);const before=await count();await sign('+','Equal',187,4+8);ok('セルを選んでいるときは、行か列かを聞く',[await menu(),await count()-before],[['上に2行追加','左に1列追加'],0]);await shot('menu-cell');await key('Escape');ok('Escで閉じる',[await menu(),JSON.parse(await st()).r],[null,[2,1,3,1]]);
await sign('+','Equal',187,4+8);await key('Enter');ok('そのまま Enter で行を足す',[await get(4,0),await count()-before],['港デザイン',1]);await key('z',4);
await head('row',3,right);await type('あ');ok('打ち始めるとメニューは閉じる',[await menu(),JSON.parse(await st()).mode],[null,'type']);await key('Escape');
await head('row',3,right);await click(9,1);ok('ほかの所を押すと閉じる',[await menu(),JSON.parse(await st()).a],[null,[9,1]]);
await click(8,0);await type('=(1');await head('row',3,right);ok('読めない式を打っていたら、メニューを出さない',[await menu(),JSON.parse(await st()).mode],[null,'edit']);await key('Escape');
await click(9,0);await type('あ');await sign('-','Minus',189,4);ok('打っている間は、行を消さない',[JSON.parse(await st()).mode,await menu()],['type',null]);await key('Escape');
while(await count()>0)await key('z',4)}
// 書式の道具の並び
{const n0=JSON.parse(await st()).n,count=async()=>JSON.parse(await st()).n-n0,at=(r,c)=>ev(`JSON.stringify(__b.sheets[0].styleAt(${r},${c}))`).then(JSON.parse),shown=(r,c)=>ev(`__b.sheets[0].textAt(${r},${c})`);
const tool=async(name,o)=>{const q=await ev(`(()=>{const q=__tool('[data-tool=${name}]').getBoundingClientRect();return[q.x+10,q.y+10]})()`);await mouse('mousePressed',...q,o);await mouse('mouseReleased',...q,o)};
const tools=()=>ev(`(()=>{const t=n=>__tool('[data-tool='+n+']');return[...['bold','left','center','right'].filter(n=>t(n).getAttribute('aria-pressed')==='true'),t('format').textContent]})()`);
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[m.getAttribute('aria-label'),m.children.length,m.querySelector('[aria-checked=true]')?.textContent??null]})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent===${JSON.stringify(label)}).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const chord=async(k,code,vk,mod)=>{const o={key:k,code,windowsVirtualKeyCode:vk,modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
await click(0,0);await key('ArrowRight',8);await key('ArrowRight',8);await key('ArrowRight',8);
await tool('bold');ok('太字のボタン',[(await at(0,0)).bold,(await at(0,3)).bold,await tools(),await count(),JSON.parse(await st()).r,await ev('document.activeElement.id')],[true,true,['bold','標準'],1,[0,0,0,3],'editor']);
await tool('center');ok('中央のボタン',[(await at(0,2)).align,await tools()],['center',['bold','center','標準']]);await tool('right');await tool('right');ok('もう一度押すと、寄せが戻る',[(await at(0,2)).align,await tools()],[null,['bold','標準']]);await tool('center');
await tool('fill');ok('塗りのメニュー',await menu(),['塗り',10,'なし']);await shot('tools-fill');await tool('fill');ok('同じ道具をもう一度押すと閉じる',await menu(),null);
await tool('fill');await tool('color');ok('ほかの道具を押すと、そのメニューに替わる',await menu(),['文字の色',9,'自動']);await pick('青');await tool('fill');await pick('黄');ok('色と塗り',[(await at(0,1)).color,(await at(0,1)).fill,await menu()],['#1f5a96','#fbe8b0',null]);
await tool('fill');ok('いまの色に印が付く',await menu(),['塗り',10,'黄']);await key('Escape');
await click(1,1);ok('選んだセルの状態が出る',await tools(),['標準']);await click(0,0);ok('戻ると、また出る',await tools(),['bold','center','標準']);
await click(1,3);for(let i=0;i<6;i++)await key('ArrowDown',8);await tool('format');await pick('桁区切り');ok('桁区切りの合計',[await shown(7,3),await tools()],['346,400',['桁区切り']]);await click(9,1);await shot('tools');
await click(7,3);await tool('more');await tool('more');ok('小数の桁を増やす',[await shown(7,3),await tools()],['346,400.00',['桁区切り']]);await tool('less');ok('減らす',await shown(7,3),'346,400.0');
await click(9,1);await type('12.345');await key('Enter');await key('ArrowUp');await tool('less');ok('標準のまま減らすと、見えている桁から',await shown(9,1),'12.35');
await type('5');await tool('bold');ok('打っている途中で押すと、確定してから付く',[await get(9,1),(await at(9,1)).bold,JSON.parse(await st()).mode],[5,true,null]);
await type('=(1');const before=await count();await tool('bold');ok('読めない式なら、付けずに編集を続ける',[await count()-before,JSON.parse(await st()).mode,(await at(9,1)).bold,(await msg())!==null],[0,'edit',true,true]);await tool('fill');ok('メニューも出さない',await menu(),null);await key('Escape');
// キー
await click(10,1);await type('0.5');await key('Enter');await key('ArrowUp');await chord('b','KeyB',66,2);ok('Ctrl+B',(await at(10,1)).bold,true);await chord('b','KeyB',66,4);ok('Cmd+B で戻る',(await at(10,1)).bold,false);
const looks=[];for(const[k,code,vk]of[['%','Digit5',53],['$','Digit4',52],['#','Digit3',51],['!','Digit1',49],['~','Backquote',192]]){await chord(k,code,vk,2+8);looks.push((await at(10,1)).format)}ok('Ctrl+Shift+数字で表示形式',looks,['0%','"¥"#,##0','yyyy/m/d','#,##0',null]);
await chord('1','Digit1',49,4);ok('Cmd+1 で書式のメニュー',[await menu(),await count()>0],[['書式',25,null],true]);await shot('tools-menu');for(let i=0;i<5;i++)await key('ArrowDown');await key('Enter');ok('メニューから、塗りのメニューへ',await menu(),['塗り',10,'なし']);await key('ArrowDown');await key('Enter');ok('キーだけで塗れる',[(await at(10,1)).fill,await menu()],['#fbe8b0',null]);
await type('あ');await chord('b','KeyB',66,2);ok('打っている間のCtrl+Bは、書式を変えない',[JSON.parse(await st()).mode,(await at(10,1)).bold],['type',false]);await key('Escape');
// 選べるものが、全部書式として通る
ok('選択肢は全部使える',await ev(`(()=>{let n=0;const was=__h.undos.length;for(const t of['color','fill','format'])for(const i of __i.styleChoices(t,__b.sheets[0].styleAt(10,1)).items){i.run();n++}while(__h.undos.length>was)__h.undo();__i.refresh();return n})()`),30);
// 列をまるごと塗る
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(0,5))`));await mouse('mousePressed',q.x+40,await HY());await mouse('mouseReleased',q.x+40,await HY())}n=await count();const cells=()=>ev(`[...__b.sheets[0].cellsIn({top:0,left:5,bottom:9999,right:5})].length`);await tool('fill');await pick('緑');ok('列をまるごと塗っても、セルは増えない',[(await at(9000,5)).fill,await cells(),await count()-n],['#d3e6cc',0,1]);await shot('tools-column');
// タブと、ホームの新しい道具
{const pressed=()=>ev(`[...document.querySelectorAll('#panel-1 [aria-pressed=true]')].map(b=>b.ariaLabel).join()`),openTab=async name=>{const q=await ev(`(()=>{const q=[...document.querySelectorAll('#tools [role=tab]')].find(b=>b.textContent==='${name}').getBoundingClientRect();return[q.x+12,q.y+12]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},shownTab=()=>ev(`[...document.querySelectorAll('#tools [role=tabpanel]')].filter(p=>!p.hidden).map(p=>document.getElementById(p.getAttribute('aria-labelledby')).textContent+document.querySelectorAll('#tools [aria-selected=true]').length).join()`),menuLabels=()=>raw(`[...document.getElementById('menu').children].map(l=>l.textContent)`);
await click(11,1);ok('何も付けていないセルは、下に寄せる',await pressed(),'下に寄せる');for(const t of['italic','underline','top','vertical','wrap'])await tool(t);ok('押した印',await pressed(),'斜体,下線,上に寄せる,縦書き,折り返す');await tool('top');ok('上をもう一度押すと、下に戻る',await pressed(),'斜体,下線,下に寄せる,縦書き,折り返す');for(const t of['italic','underline','vertical','wrap'])await tool(t);
await tool('size');await pick('18');ok('大きさが欄に出る',await ev(`__tool('[data-tool=size]').textContent`),'18');
await tool('insert');ok('挿入のメニュー',await menuLabels(),['上に1行追加','左に1列追加','シートを追加']);await tool('insert');ok('もう一度押すと、挿入も閉じる',await menu(),null);const m=await count();await tool('insert');await pick('上に1行追加');ok('行が入る',[await count()-m,(await at(12,1)).fontSize],[1,18]);await tool('delete');await pick('1行を削除');ok('行が消える',(await at(11,1)).fontSize,18);
await type('=1+');const grey=await ev(`(()=>{const b=document.querySelector('[aria-label=ふりがな]'),q=b.getBoundingClientRect();return[q.x+10,q.y+10,b.title,b.ariaDisabled]})()`),was=await count();await mouse('mousePressed',grey[0],grey[1]);await mouse('mouseReleased',grey[0],grey[1]);ok('ない機能は、押しても編集が続くだけ',[grey[2],grey[3],JSON.parse(await st()).mode,await ev('__i.editor.value+document.activeElement.id'),await count()-was,await menu()],['ふりがな（ますめにはありません）','true','type','=1+editor',0,null]);
await openTab('表示');ok('編集中にタブを替えても、続く',[await shownTab(),JSON.parse(await st()).mode,await ev('__i.editor.value+document.activeElement.id')],['表示1','type','=1+editor']);await shot('tab-view');await key('Escape');
const treeWas=await ev(`!document.querySelector('#tree>div').hidden`),gray=t=>ev(`__tool('[data-tool=${t}]').ariaDisabled==='true'`);const u=await count();await click(11,1);await type('77');await key('Enter');ok('やり直すものがなければ、灰色',[await gray('undo'),await gray('redo')],[false,true]);await tool('undo');ok('戻すボタン',[await get(11,1),await gray('redo'),await count()-u],[null,false,0]);await tool('redo');ok('やり直すボタン',await get(11,1),77);await tool('undo');
await type('=(1');await tool('undo');ok('読めない式を打っていれば、戻さずに編集を続ける',[JSON.parse(await st()).mode,await count()-u],['edit',0]);await key('Escape');
await click(1,1);const column=()=>ev(`[1,2,3,4,5,6].map(r=>__b.sheets[0].get(r,1))`),first=await column();await tool('descending');ok('降順のボタン',await column(),[2200,650,480,160,35,28]);await tool('ascending');ok('昇順のボタン',await column(),[28,35,160,480,650,2200]);await tool('undo');await tool('undo');ok('1回ずつ戻る',await column(),first);
ok('絞っていなければ、クリアは灰色',[await gray('showAll'),await gray('refilter')],[true,true]);await tool('toggleFilter');ok('フィルターの押した印',await ev(`[__tool('[data-tool=toggleFilter]').ariaPressed,__i.sheet.filter!==null]`),['true',true]);await ev(`(__i.refilter([{col:1,values:['480']}]),null)`);ok('絞ると使える',[await gray('showAll'),await gray('refilter'),await ev(`__i.sheet.filter.rows.length`)],[false,false,6]);await shot('tab-data');await tool('showAll');ok('クリアで、全部の行が出る',await ev(`[__i.sheet.filter.rows.length,__i.sheet.filter.columns.length]`),[0,0]);await tool('toggleFilter');while(await count()>u)await tool('undo');
await click(7,3);await tool('tree');ok('式の木のボタン',await ev(`[__tool('[data-tool=tree]').ariaPressed,document.querySelector('#tree>div').hidden]`),[treeWas?'false':'true',treeWas]);await tool('tree');
await tool('freeze');ok('固定のメニュー',(await menu())[0],'見出しの固定');await tool('freeze');ok('固定も、もう一度押すと閉じる',await menu(),null);await tool('hide');ok('隠すメニュー',(await menuLabels()).slice(0,1),['1行を隠す']);await key('Escape');
// 44-4：オートSUM、フィル、クリア、大きさ、表示形式、高さと幅、クリップボード
{const u=await count(),undo=async()=>{while(await count()>u)await tool('undo')},cell=(r,c)=>ev(`__i.sheet.getCell(${r},${c})?.formula??__i.sheet.get(${r},${c})`),drag=async(a,b)=>{const[p,q]=JSON.parse(await ev(`JSON.stringify([__i.view.rect(${a}),__i.view.rect(${b})])`));await mouse('mousePressed',p.x+30,p.y+12);await mouse('mouseMoved',q.x+30,q.y+12);await mouse('mouseReleased',q.x+30,q.y+12)},range=async()=>JSON.parse(await st()).r,pair=()=>ev(`[__i.editor.value,__i.bar.value,__i.mode,__i.editor.value.slice(__i.editor.selectionStart,__i.editor.selectionEnd)]`);
await click(7,1);await tool('sum');ok('オートSUMは、式を見せて待つ',[await pair(),await cell(7,1),await count()-u,await ev(`(__i.paint(),Object.values(__i.view.copied))`)],[['=SUM(B2:B7)','=SUM(B2:B7)','edit','B2:B7'],null,0,[1,1,6,1]]);await shot('autosum');await key('Enter');ok('Enterで入る',[await cell(7,1),await get(7,1),await ev(`(__i.paint(),__i.view.copied)`)],['=SUM(B2:B7)',3553,null]);
await click(7,1);await tool('sum');await type('C2:C7');ok('打つと、範囲が替わる',[(await pair())[0],await ev(`(__i.paint(),__i.view.copied)`)],['=SUM(C2:C7)',null]);await key('Escape');ok('Escなら、元のまま',await cell(7,1),'=SUM(B2:B7)');await undo();
await click(7,1);await tool('sum');await tool('sum');ok('もう一度押しても確定',[await cell(7,1),JSON.parse(await st()).mode],['=SUM(B2:B7)',null]);await undo();await click(14,5);await tool('sum');ok('数がなければ、中を空ける',(await pair())[0],'=SUM()');await key('Escape');
await click(11,1);await type('=1+');await tool('sum');ok('式の途中なら、打つ所に足す',await ev(`[__i.editor.value,__i.editor.selectionStart,__i.bar.value]`),['=1+SUM()',7,'=1+SUM()']);await type('B2:B3');await key('Enter');ok('続けて打てる',await get(11,1),516);await undo();
await drag('1,0','6,2');await tool('sum');ok('何列も選ぶと、すぐ下にまとめて入る。名前の列には入らない',[await cell(7,0),await cell(7,1),await cell(7,2),await count()-u,await range()],['合計','=SUM(B2:B7)','=SUM(C2:C7)',1,[1,0,7,2]]);await undo();
// フィル
await ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:[[11,1,makeCellX(3)],[12,2,makeCellX(9)]]}),null)`);await drag('11,1','13,1');await tool('extend');ok('フィルのメニュー',(await menuLabels()).slice(0,4),['下へ写す','右へ写す','上へ写す','左へ写す']);await pick('下へ写す');ok('下へ',[await cell(12,1),await cell(13,1)],[3,3]);await drag('11,1','12,2');await tool('extend');await pick('左へ写す');ok('左へ',[await cell(11,1),await cell(12,1),await range()],[null,9,[11,1,12,2]]);await click(11,2);await tool('extend');await pick('上へ写す');ok('1つなら、下のセルから写す',await cell(11,2),9);await undo();
await ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:[[1,4,makeCellX(1)],[2,4,makeCellX(2)]]}),null)`);await drag('1,4','2,4');await tool('extend');const last=(await menuLabels())[4];ok('となりの列の終わりまで',/^\d+行目まで続ける/.test(last),true);await pick(last);ok('並びが続く',[await cell(3,4),await cell(6,4)],[3,6]);await undo();
// クリア
const look=()=>ev(`(()=>{const s=__i.sheet,t=s.styleAt(11,1);return[s.get(11,1),t.bold,t.fill,s.merges.list.size]})()`),base=await ev(`__i.sheet.merges.list.size`),make=()=>ev(`(()=>{const sheet=__i.sheet.id,range={top:11,left:1,bottom:11,right:2};__h.begin();__h.run({name:'setCells',sheet,cells:[[11,1,makeCellX(5)]]});__h.run({name:'setStyle',sheet,range,style:{bold:true,fill:'#fbe8b0'}});__h.run({name:'mergeCells',sheet,range});__h.end();__i.refresh()})()`);
for(const[label,want]of[['全部',[null,false,null,base]],['書式だけ（色、罫線、結合など）',[5,false,null,base]],['中身だけ',[null,true,'#fbe8b0',base+1]]]){await make();await click(11,1);const c=await count();await tool('clear');await pick(label);ok('クリア：'+label,[await look(),await count()-c],[want,1]);await undo()}
// 大きさと表示形式
await click(11,1);await type('0.5');await key('Enter');await click(11,1);const size=()=>ev(`__tool('[data-tool=size]').textContent`);await tool('larger');await tool('larger');const big=await size();for(let i=0;i<3;i++)await tool('smaller');ok('文字を大きく、小さく',[big,await size()],['24','16']);const faces=[];for(const t of['percent','yen','comma']){await tool(t);faces.push(await shown(11,1))}ok('パーセント、通貨、桁区切り',faces,['50%','¥1','1']);await undo();
// 高さと幅
const sizes=()=>ev(`[__i.sheet.rowInfo.sizeOf(11),__i.sheet.rowInfo.sizeOf(12),__i.sheet.colInfo.sizeOf(1)]`),was=await sizes();await drag('11,1','12,1');await tool('lineSize');ok('高さと幅のメニュー',await menuLabels(),['行の高さ…','行の高さを中身に合わせる','列の幅…','列の幅を中身に合わせる']);await pick('行の高さ…');ok('いまの高さが入っている',await raw(`document.querySelector('dialog input').value`),String(was[0]));const put=v=>raw(`(async()=>{const i=document.querySelector('dialog input');i.value=${JSON.stringify(v)};i.closest('dialog').querySelector('.main').click();await new Promise(r=>setTimeout(r,50));return document.querySelector('dialog').open?document.querySelector('dialog [role=alert]').textContent:null})()`);
ok('使えない数は、理由を出す',[await put('5'),await put('')],Array(2).fill('10から2000までの、小数のない数を入れてください。'));await shot('line-size');ok('全角でも決められる',[await put('４０'),await sizes()],[null,[40,40,was[2]]]);await tool('lineSize');await pick('行の高さを中身に合わせる');await tool('lineSize');await pick('列の幅…');await put('150');ok('高さは戻り、幅が変わる',await sizes(),[was[0],was[1],150]);await tool('lineSize');await pick('列の幅を中身に合わせる');ok('中身に合う幅',(await sizes())[2]!==150,true);await undo();ok('大きさも、取り消せる',await sizes(),was);
// クリップボード。本物には書かないよう、置き換えて試す
await ev(`(()=>{window.__board={text:'',refuses:false};const may=f=>async v=>{if(__board.refuses)throw new DOMException('','NotAllowedError');return f(v)};Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:may(v=>{__board.text=v}),readText:may(()=>__board.text)}})})()`);
await click(7,3);const total=await cell(7,3);await drag('1,1','2,2');await tool('copy');ok('コピーのボタン',await ev(`(__i.paint(),[__board.text,Object.values(__i.view.copied)])`),['480\t120\n35\t2000',[1,1,2,2]]);await click(11,1);await tool('paste');ok('貼り付けのボタン',[await cell(11,1),await cell(12,2),await range(),await count()-u],[480,2000,[11,1,12,2],1]);
await tool('cut');await click(13,1);await tool('paste');ok('切り取りのボタンは、動かす',[await cell(11,1),await cell(13,1),await cell(14,2)],[null,480,2000]);await ev(`(__board.text='=1+1\\t外',null)`);await click(11,1);await tool('paste');ok('ほかのソフトの文字も貼れる',[await get(11,1),await get(11,2)],[2,'外']);await undo();
const told=()=>raw(`(()=>{const d=document.querySelector('dialog');const t=d.open?d.textContent:null;if(d.open)d.close();return t})()`);await ev(`(__board.refuses=true,null)`);await click(11,1);await tool('paste');const no=await told();await tool('copy');const no2=await told();ok('ブラウザが断ったら、キーを案内する',[/\+ V なら、貼り付けができます/.test(no),/\+ C なら、コピーができます/.test(no2),await ev(`__i.clip`),await count()-u,await ev(`document.activeElement.id`)],[true,true,null,0,'editor']);await ev(`(delete navigator.clipboard,null)`);ok('表は元のまま',await cell(7,3),total)}
ok('ますめ語は、できたものから使える',await ev(`[...document.querySelectorAll('#panel-6 button')].map(b=>b.title)`),['新しく書く','動かす','操作を記録（まだ動きません）','一覧（まだ動きません）']);
const wide=[];for(const t of await ev(`[...document.querySelectorAll('#tools [role=tab]')].map(b=>b.textContent)`)){await openTab(t);wide.push(await ev(`(()=>{const p=document.querySelector('#tools [role=tabpanel]:not([hidden])');return p.scrollWidth<=p.clientWidth&&p.scrollHeight<=p.clientHeight})()`))}ok('幅1000で、どのタブも全部見える',wide.every(Boolean),true);await openTab('ホーム')}
while(await count()>0)await key('z',4);ok('全部取り消せる',[await at(0,0),await shown(7,3),await tools()],[await ev('__b.styles.list[0]'),'346400',['標準']])}
await click(9,1); // 表の下の、何もない所から始める
// 季節と和紙
{const season=()=>ev(`[document.documentElement.dataset.season,[...document.querySelectorAll('#tools [data-season]')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.ariaLabel).join()]`);
const months=await ev(`new Date().getMonth()+1`);ok('はじめは、今日の季節',(await season())[0],['winter','spring','summer','autumn'][Math.floor(months%12/3)]);
const press=async name=>{const q=await ev(`(()=>{const q=__tool('#tools [data-season=${name}]').getBoundingClientRect();return[q.x+15,q.y+15]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
// 列の見出しの地、選んだ列の見出し、選択枠。Canvasの点と、CSSの値を比べる
const colors=()=>ev(`(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);const v=__i.view,s=devicePixelRatio,at=(x,y)=>'#'+[...v.g.getImageData(Math.floor(x*s),Math.floor((y-v.top)*s),1,1).data].slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join(''),q=v.rect(1,1),css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim(),rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)),near=(a,b)=>rgb(a).every((n,i)=>Math.abs(n-rgb(b)[i])<90);await new Promise(r=>setTimeout(r,300));return[at(v.rect(0,3).x+8,v.top+5)===css('--wash'),at(q.x+8,v.top+5)===css('--accent-soft'),[1,2,3].some(i=>near(at(q.x+30,q.y-i),css('--accent'))),css('--accent')]})()`);
await click(1,1);n=JSON.parse(await st()).n;
for(const[name,label,accent]of[['spring','春','#a83c60'],['summer','夏','#17656d'],['autumn','秋','#a03a14'],['winter','冬','#34465c']]){await press(name);ok(label+'に替わる',[await season(),await colors(),await ev(`document.activeElement.id`)],[[name,label],[true,true,true,accent],'editor']);await shot('season-'+name)}
ok('季節は、表の中身を変えない',JSON.parse(await st()).n,n);
await click(9,1);await type('=1+');await press('autumn');ok('打っている途中で替えても、編集が続く',[JSON.parse(await st()).mode,await ev(`__i.editor.value`),(await season())[1]],['type','=1+','秋']);await key('Escape');
ok('選んだ季節を覚える',await ev(`localStorage.getItem('masume-season')`),'autumn');
ok('絵だけのボタンにも、全部に名前がある',await ev(`[...document.querySelectorAll('#tools button:not([role=tab],.folder)')].filter(b=>!b.ariaLabel||!b.title.startsWith(b.ariaLabel)).length`),0);
ok('道具が画面に収まる',await ev(`(()=>{const t=document.getElementById('tools');return t.scrollWidth<=t.clientWidth&&t.scrollHeight<=t.clientHeight})()`),true);
// 継ぎ目：右端と左端、下端と上端の差が、中ほどの隣どうしの差と変わらない
const seam=await ev(`(()=>{const N=640,c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d');g.fillStyle='#f8f1f0';g.fillRect(0,0,N,N);const t=performance.now();paintWashiX(g,N);const d=g.getImageData(0,0,N,N).data,ms=performance.now()-t,p=(x,y)=>d[(y*N+x)*4+2],diff=(a,b,v)=>{let s=0;for(let i=0;i<N;i++)s+=Math.abs(v?p(a,i)-p(b,i):p(i,a)-p(i,b));return s/N};const inner=v=>{let s=0;for(let i=20;i<620;i+=20)s+=diff(i,i+1,v);return s/30};return{x:diff(N-1,0,true)/inner(true),y:diff(N-1,0,false)/inner(false),ms}})()`);
console.log('和紙',JSON.stringify(seam));ok('和紙の継ぎ目が見えない',[seam.x<1.5,seam.y<1.5],[true,true]);
await ev(`document.getElementById('scroller').style.visibility='hidden'`);await shot('washi');await ev(`document.getElementById('scroller').style.visibility=''`);
}
// 風景
{const high=()=>ev(`document.getElementById('scenery').offsetHeight`),to=y=>ev(`__i.view.scroller.scrollTo(0,${y})`),n0=JSON.parse(await st()).n;
// 風景、道具、バー、表がすき間なく並び、Canvasと入力欄がその中に合っているか
const fits=()=>raw(`(()=>{const b=id=>document.getElementById(id).getBoundingClientRect(),v=__i.view,a=__s.active,q=v.rect(a.row,a.col),e=b('editor'),g=b('grid'),s=b('scroller');return[b('scenery').bottom===b('tools').top,b('tools').bottom===b('bar').top,b('bar').bottom===s.top,g.top===s.top&&v.top===s.top,Math.abs(g.height-v.scroller.clientHeight)<1,e.left===q.x&&e.top===q.y].every(Boolean)})()`);
await to(0);await click(3,1);ok('はじめの高さ',[await high(),await fits()],[116,true]);await shot('scenery');
await to(20);ok('わずかに送っただけなら、そのまま',await high(),116);
// 動いている途中の全部のコマで、位置が合い、表が描かれている
const watch=y=>raw(`(async()=>{const v=__i.view,s=devicePixelRatio,b=id=>document.getElementById(id).getBoundingClientRect(),hs=[],bad=[];v.scroller.scrollTo(0,${y});for(let i=0;i<40;i++){await new Promise(requestAnimationFrame);await new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)});const h=b('scenery').height,g=b('grid');hs.push(h);const px=(x,y)=>v.g.getImageData(x*s,(y-v.top)*s,1,1).data[3];if(g.top!==b('scroller').top||v.top!==g.top||Math.abs(g.height-v.scroller.clientHeight)>=1||!px(5,v.top+5)||!px(300,v.bottom-3))bad.push([i,h,g.top,v.top,g.height,v.scroller.clientHeight])}const steps=hs.map((h,i)=>i?h-hs[i-1]:0);return{end:hs.at(-1),middle:new Set(hs.filter(h=>h>58&&h<116)).size,oneWay:steps.every(d=>d<=0)||steps.every(d=>d>=0),bad}})()`);
let w=await watch(200);ok('下へ送ると細くなる',[w.end,w.middle>2,w.oneWay,w.bad],[58,true,true,[]]);ok('細いときの位置',await fits(),true);await shot('scenery-slim');
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(12,2))`));await click(12,2);ok('細いとき、押したセルが選ばれる',[JSON.parse(await st()).a,await fits()],[[12,2],true]);await key('F2');ok('編集欄の位置',[await fits(),q.y>0],[true,true]);await key('Escape');
await mouse('mousePressed',q.x+20,await ev(`__i.view.top+10`),{button:'right',buttons:2});await mouse('mouseReleased',q.x+20,await ev(`__i.view.top+10`),{button:'right'});ok('メニューは押した所に出る',await ev(`(()=>{const m=document.getElementById('menu').getBoundingClientRect();return[m.left,m.top-__i.view.top]})()`),[q.x+20,10]);await key('Escape');
const y=await ev(`__i.view.top+10`);await mouse('mousePressed',q.x-1,y);await mouse('mouseMoved',q.x+29,y);await mouse('mouseReleased',q.x+29,y);ok('境目のドラッグ',await ev(`__b.sheets[0].colInfo.sizeOf(1)`),134);await key('z',4)}
ok('行き来しても、ばたつかない',await raw(`(async()=>{const s=__i.view.scroller,hs=new Set;for(const y of[10,1,30,5,24,26,2,40]){s.scrollTo(0,y);for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);hs.add(document.getElementById('scenery').offsetHeight)}return[...hs]})()`),[58]);
w=await watch(0);ok('一番上に戻すと戻る',[w.end,w.middle>2,w.oneWay,w.bad],[116,true,true,[]]);ok('戻ったあとの位置',await fits(),true);
// 途中で向きが変わっても、終わりは合う
await raw(`(async()=>{const s=__i.view.scroller;for(const y of[200,0,200,0]){s.scrollTo(0,y);for(let i=0;i<5;i++)await new Promise(requestAnimationFrame)}})()`);ok('途中で引き返せる',[await high(),await fits()],[116,true]);
// 打ちながら
await click(5,1);await type('12');await raw(`__i.view.scroller.scrollTo(0,60)`);await new Promise(r=>setTimeout(r,120));ok('動いている途中も、編集欄が合う',await fits(),true);ok('編集は続く',[await high(),JSON.parse(await st()).mode,await ev(`__i.editor.value`)],[58,'type','12']);await key('Escape');await to(0);
// つかんでいる間は動かさない
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(4,1))`));await mouse('mousePressed',q.x+30,q.y+12);await raw(`__i.view.scroller.scrollTo(0,100)`);await new Promise(r=>setTimeout(r,400));const held=await high();await mouse('mouseReleased',q.x+30,q.y+12);ok('セルをつかんでいる間は待ち、放すと動く',[held,await high()],[116,58]);await to(0)}
// 画面の外のセルでキーを押しても、メニューが閉じない
await click(9,1);await to(3000);
await raw(`(()=>{const m=__i.menu,close=m.close;window.__closed=[];for(const n of['blur','resize'])addEventListener(n,()=>__closed.push(n));m.close=function(){if(this.isOpen)__closed.push(new Error().stack);close.call(this)}})()`);
await key('-',4);await new Promise(r=>setTimeout(r,400));{const why=await raw(`(()=>{delete __i.menu.close;return __closed})()`);if(why.length)console.log('メニューを閉じたもの',why)}
ok('画面の外から開いたメニューが、セルの下に残る',await ev(`(()=>{const m=document.getElementById('menu'),q=__i.view.rect(9,1);return[m.hidden,Math.round(m.getBoundingClientRect().top-q.y-q.h)]})()`),[false,4]);await key('Escape');await to(0);
await raw(`document.getElementById('scenery').querySelector('h1').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);{await mouse('mousePressed',100,50);await mouse('mouseReleased',100,50);ok('風景を押しても、入力欄のまま',await ev(`document.activeElement.id`),'editor')}
await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});w=await watch(200);ok('動きを減らす設定なら、すぐ変わる',[w.end,w.middle,w.bad],[58,0,[]]);await send('Emulation.setEmulatedMedia',{features:[]});await to(0);
console.log('風景を描く時間',await ev(`(()=>{const o=[];for(const s of['spring','summer','autumn','winter']){const c=document.createElement('canvas');c.width=1600;c.height=116;const g=c.getContext('2d');const t=performance.now();paintSceneX(g,1600,116,s,['#ffffff']);g.getImageData(0,0,1,1);o.push(s+' '+(performance.now()-t).toFixed(1))}return o.join('、')})()`));
ok('表の中身は変わらない',JSON.parse(await st()).n,n0)}
// 筆の選択枠と「演出」
{const n0=JSON.parse(await st()).n;await click(3,1);await new Promise(r=>setTimeout(r,350));
// 枠の4つの辺で、色の付いた点が何割あるか。上、右、下、左
const sides=`(()=>{const v=__i.view,s=devicePixelRatio,r=__s.range(),a=v.rect(r.top,r.left),b=v.rect(r.bottom,r.right),W=v.scroller.clientWidth,[x1,y1,x2,y2]=[a.x-2,a.y-2,b.x+b.w,b.y+b.h];const w=v.canvas.width,all=v.g.getImageData(0,0,w,v.canvas.height).data,dark=(x,y)=>{for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)if(all[(Math.round((y-v.top)*s+j)*w+Math.round(x*s+i))*4+1]<170)return 1;return 0};const inX=x=>Math.min(W,Math.max(43,x)),inY=y=>Math.min(v.bottom,Math.max(v.bodyTop-3,y)),f=(x,y,X,Y)=>{if(x===X&&(x<43||x>W)||y===Y&&(y<v.bodyTop-3||y>v.bottom))return null;if(x===X)[y,Y]=[inY(y),inY(Y)];else[x,X]=[inX(x),inX(X)];let n=0,k=0;for(let i=0;i<=40;i++){const px=x+(X-x)*i/40,py=y+(Y-y)*i/40;if(px<HEAD||py<v.bodyTop-3||px>W||py>v.bottom)continue;n++;k+=dark(px,py)}return n?k/n:null};return[f(x1,y1,x2,y1),f(x2,y1,x2,y2),f(x2,y2,x1,y2),f(x1,y2,x1,y1)]})()`.replace('HEAD','43');
const full=a=>a.every(n=>n===null||n>.6);await click(3,1);await new Promise(r=>setTimeout(r,350));ok('4つの辺が囲まれる',full(await ev(sides)),true);await shot('brush');
const move=(k,wait)=>raw(`(async()=>{const go=k=>__i.editor.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true})),f=()=>new Promise(requestAnimationFrame);const out=[];${k};await f();await f();out.push([${sides},__i.view.isStroking]);await new Promise(r=>setTimeout(r,${wait}));out.push([${sides},__i.view.isStroking]);return out})()`);
let w=await move(`go('ArrowDown')`,350);ok('選ぶと、短く引かれる',[w[0][0].some(n=>n<.3),w[0][1],full(w[1][0]),w[1][1]],[true,true,true,false]);
w=await move(`for(let i=0;i<6;i++){go(i%2?'ArrowUp':'ArrowDown');await f()}`,0);ok('続けて動く間は、すぐ囲む',[full(w[0][0]),w[0][1]],[true,false]);await new Promise(r=>setTimeout(r,350));
await click(0,0);await new Promise(r=>setTimeout(r,350));ok('左上の端でも、4つの辺が見える',full(await ev(sides)),true);await shot('brush-corner');
// 枠の内側に、線がかからない
await click(9,1);await new Promise(r=>setTimeout(r,350));ok('線は枠の外側',await ev(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(9,1),d=v.g.getImageData((q.x+1)*s,(q.y+1-v.top)*s,(q.w-4)*s,(q.h-4)*s).data;return d.every(n=>n===255)})()`),true);
// 演出の入り切り
const toggle=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=motion]').getBoundingClientRect();return[q.x+10,q.y+10]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);return ev(`[__tool('[data-tool=motion]').getAttribute('aria-pressed'),__i.scenery.motion.isOn,localStorage.getItem('masume-motion')]`)};
ok('演出を切る',await toggle(),['false',false,'off']);w=await move(`go('ArrowDown')`,0);ok('切ると、すぐ囲む',[full(w[0][0]),w[0][1]],[true,false]);
ok('切ると、風景もすぐ変わる',await raw(`(async()=>{__i.view.scroller.scrollTo(0,200);const hs=new Set;for(let i=0;i<20;i++){await new Promise(requestAnimationFrame);hs.add(document.getElementById('scenery').offsetHeight)}return[...hs].filter(h=>h>58&&h<116).length+':'+[...hs].at(-1)})()`),'0:58');await ev(`__i.view.scroller.scrollTo(0,0)`);
ok('入れ直す',await toggle(),['true',true,'on']);
await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await new Promise(r=>setTimeout(r,100));ok('OSの設定で止まる',await ev(`__tool('[data-tool=motion]').ariaPressed`),'false');await send('Emulation.setEmulatedMedia',{features:[]});await new Promise(r=>setTimeout(r,100));ok('OSの設定を戻すと入る',await ev(`__tool('[data-tool=motion]').ariaPressed`),'true');
// 広い範囲。スクロールしても、線の模様がその場でちらつかない
await ev(`__s.selectLines('col',1)`);await ev(`__i.view.scroller.scrollTo(0,130000)`);await new Promise(r=>setTimeout(r,350));await ev(`__i.refresh()`);await new Promise(r=>setTimeout(r,100));ok('列をまるごと選んでも、両側の線が見える',full(await ev(sides)),true);await shot('brush-column');
const strip=`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(0,1);return[...v.g.getImageData((q.x-4)*s,(300-v.top)*s,5*s,200*s).data]})()`;
for(const y of[130000,255000]){await ev(`__i.view.scroller.scrollTo(0,${y})`);await new Promise(r=>setTimeout(r,80));const a=await ev(`(()=>{__i.view.draw();return ${strip}})()`),b=await ev(`(()=>{__i.view.scroller.scrollTo(0,${y+40});__i.view.draw();return ${strip}})()`),scale=await ev('devicePixelRatio'),row=5*4*scale;let d=0,k=0;for(let i=0;i<150;i++)for(let j=0;j<row;j+=4){k++;if(Math.abs(a[(i+40*scale)*row+j]-b[i*row+j])>12)d++}ok('送っても模様が動かない '+y,d/k<.02,true)}
await ev(`__i.view.scroller.scrollTo(0,0)`);await click(9,1);ok('表の中身は変わらない',JSON.parse(await st()).n,n0)}
// 確定したときの動き。時刻を自分で決めて描き、その瞬間に出る文字と線を見る
{const n0=JSON.parse(await st()).n;await ev(`__i.view.scroller.scrollTo(0,0)`);await click(9,1);await new Promise(r=>setTimeout(r,350));
await raw(`(()=>{const v=__i.view,sheet=__b.sheets[0];window.__set=(r,c,x)=>{__i.setCells([[r,c,makeCellX(x)]]);__i.paint()};
window.__texts=()=>{const g=v.g,real=g.fillText,all=[];g.fillText=function(t,x,y){all.push([t,x,y]);return real.call(g,t,x,y)};try{v.draw()}finally{g.fillText=real}
return[[1,1],[1,3],[7,3]].map(([r,c])=>{const q=v.rect(r,c);return all.filter(([t,x,y])=>x>q.x&&x<q.x+q.w&&y>q.y&&y<q.y+q.h&&y>v.bodyTop).map(([t])=>t).join('|')})};
window.__at=ms=>{if(v.ripple)v.ripple.start=performance.now()-ms;return __texts()};
window.__pixels=()=>[...v.g.getImageData(0,0,v.canvas.width,v.canvas.height).data]})()`);
const sum=await get(7,3),paid=await get(1,3),next=sum-paid+500*120;
ok('順ににじみ、届くまでは前の値',await raw(`(()=>{__set(1,1,500);const out=[0,100,200,300,700].map(__at);__h.undo();__i.paint();return out})()`),[['500',paid,sum],['500',paid,sum],['500',500*120,sum],['500',500*120,next],['500',500*120,next]].map(a=>a.map(String)));
ok('動いている間も、答え、バー、コピーは新しい',await raw(`(()=>{__set(1,1,500);__s.moveTo(7,3);__i.refresh();__at(10);const d=new DataTransfer();__s.moveTo(1,3);__i.editor.dispatchEvent(new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true}));__i.clip=null;__s.moveTo(7,3);__i.refresh();const out=[__b.sheets[0].get(7,3),__i.bar.value,__i.view.isRippling,d.getData('text/plain'),__i.editor.getAttribute('aria-label')];__h.undo();__i.paint();__s.moveTo(9,1);__i.refresh();return out})()`),[next,'=SUM(D2:D7)',true,String(500*120),'セル D8 '+next]);
// 線。罫線のきわを通り、間のセルの数字の所は何も変わらない。Chromeは描き直すと文字の濃さを1だけ変えることがあるので、2までの差は同じとみなす
const line=await raw(`(()=>{const v=__i.view,s=devicePixelRatio,part=(r,c,a,b)=>{const q=v.rect(r,c);return[...v.g.getImageData((q.x+a)*s,(q.y+2-v.top)*s,(b-a)*s,(q.h-4)*s).data]};const w=v.rect(4,3).w,edge=()=>part(4,3,w-6,w-1),body=()=>[2,3,4,5,6].flatMap(r=>part(r,3,0,w-7)),same=(a,b)=>a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<=2),mid=()=>part(1,2,20,60);__at(9999);const none=[edge(),body(),mid()];
__set(1,1,500);__at(120);const a=[!same(edge(),none[0]),!same(mid(),none[2])];__at(290);const b=[!same(edge(),none[0]),same(body(),none[1])];__at(700);const c=[same(edge(),none[0]),same(body(),none[1]),v.isRippling];__h.undo();__i.paint();return[a,b,c]})()`);
ok('線が伝わり、数字に重ならず、消える',line,[[false,true],[true,true],[true,true,false]]);
// 写真
for(const ms of[60,190,290]){await raw(`(()=>{if(!__i.ripple)__set(1,1,500);__at(${ms});cancelAnimationFrame(__i.frame);__i.frame=0})()`);await new Promise(r=>setTimeout(r,60));writeFileSync(`${D}/ripple-${ms}.png`,Buffer.from((await send('Page.captureScreenshot',{clip:{x:0,y:0,width:640,height:480,scale:2}})).data,'base64'))}
await raw(`(()=>{__h.undo();__i.paint()})()`);
// 途中で表が変わったら、残りは見せない。どれも、いまの表をはじめから描いた絵と同じになる
const cuts={'取り消し':`__h.undo();__i.paint()`,'行の追加':`__h.run({name:'insertRows',sheet:1,at:3,count:1});__i.paint()`,'演出を切る':`__i.scenery.motion.isOn=false;__i.paint()`};
for(const[name,cut]of Object.entries(cuts))ok('途中で'+name,await raw(`(()=>{const v=__i.view,n=__h.undos.length;__set(1,1,500);__at(160);${cut};const a=__pixels(),moving=v.isRippling||__i.ripple!==null;v.ripple=null;v.draw();const b=__pixels();__i.scenery.motion.isOn=true;while(__h.undos.length>n)__h.undo();__i.paint();return[moving,a.every((x,i)=>x===b[i])]})()`),[false,true]);
ok('途中で次の入力',await raw(`(()=>{__set(1,1,500);__at(160);__set(1,1,600);const out=[__at(0),__at(700)];__h.undo();__h.undo();__i.paint();return out})()`),[['600',500*120,next],['600',600*120,next+100*120]].map(a=>a.map(String)));
const slip=await raw(`(async()=>{const v=__i.view,s=devicePixelRatio;const cut=()=>{const q=v.rect(7,3);return[...v.g.getImageData((q.x-60)*s,(q.y-20-v.top)*s,160*s,40*s).data]};const real=performance.now,t=real.call(performance);performance.now=()=>t;try{__set(1,1,500);__at(290);const a=cut();v.scroller.scrollTo(0,20);v.draw();const b=cut();return a.reduce((m,x,i)=>Math.max(m,Math.abs(x-b[i])),0)}finally{performance.now=real;v.scroller.scrollTo(0,0);__h.undo();__i.paint()}})()`);console.log('スクロールのずれ',slip);ok('途中でスクロールしても、文字と線が一緒に動く',slip<=12,true);
// 本物のキー。終わったら描くのをやめる
await click(1,1);await type('500');await key('Enter');ok('Enterのすぐあと',[await raw(`__i.ripple!==null||__i.view.isRippling`),await get(7,3),JSON.parse(await st()).a],[true,next,[2,1]]);await new Promise(r=>setTimeout(r,900));ok('終わると止まる',await raw(`[__i.ripple,__i.view.isRippling,__i.frame,__texts()]`),[null,false,0,['500',500*120,next].map(String)]);await key('z',4);ok('取り消しでは動かない',await raw(`__i.ripple`),null);
const press=()=>ev(`__tool('[data-tool=motion]').click()`);await click(9,1);await press();await raw(`__set(1,1,500)`);ok('演出を切ると、すぐ新しい値',await raw(`[__i.ripple,__texts()]`),[null,['500',500*120,next].map(String)]);await press();await key('z',4);
// 5万セルの貼り付け。演出の入り切りで、交互に測る
const paste=await raw(`(()=>{const m=__i.scenery.motion,mid=a=>a.sort((x,y)=>x-y)[a.length>>1],out={true:[],false:[]};for(let i=0;i<14;i++){m.isOn=i%2===0;const cells=[];for(let r=0;r<5000;r++)for(let c=20;c<30;c++)cells.push([r,c,makeCellX(r*c+i+1)]);__i.view.scroller.scrollLeft=20*104;const t=performance.now();__i.setCells(cells);__i.paint();out[m.isOn].push(performance.now()-t);if(__i.ripple)throw new Error('動いた')}m.isOn=true;for(let i=0;i<14;i++)__h.undo();__i.view.scroller.scrollLeft=0;__i.refresh();return[mid(out.true),mid(out.false)]})()`);console.log('5万セルを書いて描くまで（ミリ秒、7回の中央値） 演出 入',paste[0].toFixed(1),'切',paste[1].toFixed(1));ok('5万セルの貼り付けが遅くならない',paste[0]<paste[1]*1.5+10,true);
ok('表の中身は元のまま',JSON.parse(await st()).n,n0);await click(9,1)}
// 24日目の場面。撮影用の表を、ボタンとキーで仕上げ、途中に行を足す
{const n0=JSON.parse(await st()).n;await ev(`__i.view.scroller.scrollTo(0,0)`);
const tool=async name=>{const q=await box0(`[data-tool=${name}]`);await mouse('mousePressed',q[0]+10,q[1]+10);await mouse('mouseReleased',q[0]+10,q[1]+10)};
const box0=s=>ev(`(()=>{const q=__tool('${s}').getBoundingClientRect();return[q.x,q.y]})()`);
const chord=async(k,code,vk,mod)=>{const o={key:k,code,windowsVirtualKeyCode:vk,modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
const choose=async(a,z)=>{const[p,q]=JSON.parse(await ev(`JSON.stringify([__i.view.rect(${a}),__i.view.rect(${z})])`));await mouse('mousePressed',p.x+40,p.y+12);await mouse('mouseMoved',q.x+40,q.y+12);await mouse('mouseReleased',q.x+40,q.y+12)};
const row=r=>ev(`[0,1,2,3].map(c=>__b.sheets[0].textAt(${r},c))`),look=(r,c)=>ev(`(()=>{const{bold,fill,align,format}=__b.sheets[0].styleAt(${r},${c});return[bold,fill,align,format]})()`);
await click(7,0);await type('合計');await key('Enter');await click(0,3);await type('金額');await key('Enter');
await choose('0,0','0,3');await chord('b','KeyB',66,2);await tool('fill');await key('ArrowDown');await key('Enter');await choose('0,1','0,3');await tool('right');
await choose('1,1','7,3');await chord('!','Digit1',49,2+8);await choose('7,0','7,3');await chord('b','KeyB',66,2);
ok('24日目の場面：桁区切りの合計',[await row(1),await row(7)],[['あおば商店','480','120','57,600'],['合計','','','346,400']]);ok('24日目の場面：書式',[await look(0,1),await look(7,3)],[[true,'#fbe8b0','right',null],[true,null,null,'#,##0']]);
await click(7,3);
for(const s of['spring','summer','autumn','winter']){const q=await box0(`#tools [data-season=${s}]`);await mouse('mousePressed',q[0]+15,q[1]+15);await mouse('mouseReleased',q[0]+15,q[1]+15);await new Promise(r=>setTimeout(r,300));await shot('scene24-'+s)}
await click(4,1);await chord('-','Minus',189,2);await key('Escape');await ev(`(()=>{__s.selectLines('row',4);__i.refresh()})()`);await chord('+','Equal',187,2+8);await click(4,0);
for(const t of['夕凪食堂','1000','30','=B5*C5']){await type(t);await key('Tab')}
await new Promise(r=>setTimeout(r,900));ok('24日目の場面：足した行も、合計と桁区切りに入る',[await row(4),await row(8),await formula(8,3)],[['夕凪食堂','1,000','30','30,000'],['合計','','','376,400'],'=SUM(D2:D8)']);await shot('scene24-row');
while(JSON.parse(await st()).n>n0)await key('z',4);ok('24日目の場面：全部取り消せる',[await get(7,3),await look(0,1)],[346400,[false,null,null,null]]);await click(9,1)}
// 式の木と説明が出ていても、矢印の1コマが遅くならない
{const n0=JSON.parse(await st()).n;await click(9,1);await type('=1/0');await key('Enter');await key('ArrowUp');
const ms=await raw(`(async()=>{const fs=[];let l=await new Promise(requestAnimationFrame);for(let i=0;i<60;i++){__i.refresh();const n=await new Promise(requestAnimationFrame);fs.push(n-l);l=n}return[document.getElementById('tree').hidden,document.getElementById('message').hidden,fs.sort((a,b)=>a-b)[30]]})()`);console.log('木と説明が出ているときの1コマ',ms[2].toFixed(1));ok('木と説明が出ていても遅くならない',[ms[0],ms[1],ms[2]<25],[false,false,true]);ok('和紙が背景にある',await ev(`getComputedStyle(document.body).backgroundImage.startsWith('url("blob:')`),true);
while(JSON.parse(await st()).n>n0)await key('z',4);await click(9,1)}
// 数式バー
{const n0=JSON.parse(await st()).n,bar=()=>ev(`[document.getElementById('address').textContent,document.getElementById('formula').value]`),both=()=>ev(`[__i.editor.value,__i.bar.value,document.activeElement.id]`);
await click(7,3);ok('番地と式が出る',await bar(),['D8','=SUM(D2:D7)']);await shot('bar');await click(1,1);ok('値が出る',await bar(),['B2','480']);await click(9,6);ok('空のセル',await bar(),['G10','']);
await type('=1+');ok('セルに打つと、バーにも出る',await both(),['=1+','=1+','editor']);
await pressAt('formula',200);ok('打ちかけのままバーへ移れる',[await both(),JSON.parse(await st()).mode,await get(9,6)],[['=1+','=1+','formula'],'edit',null]);
await key('End');await type('2');ok('バーに打つと、セルにも出る',await both(),['=1+2','=1+2','formula']);await shot('bar-edit');
await pressAt('editor',60);await key('End');await type('0');ok('セルへ戻って続けられる',await both(),['=1+20','=1+20','editor']);
await pressAt('formula',200);await key('Enter');ok('バーで確定すると、下へ進む',[await get(9,6),JSON.parse(await st()).a,await both()],[21,[10,6],['','','editor']]);
await click(1,1);n=JSON.parse(await st()).n;await pressAt('formula',300);ok('バーを押すと編集が始まる',[await both(),JSON.parse(await st()).mode],[['480','480','formula'],'edit']);await key('Enter');ok('開いて閉じただけなら変えない',[await get(1,1),JSON.parse(await st()).n],[480,n]);
await click(1,1);await pressAt('formula',300);await type('9');await key('ArrowLeft');ok('バーの矢印は文字の中を動く',JSON.parse(await st()).a,[1,1]);await key('Escape');ok('バーのEsc',[await get(1,1),await bar(),await both()],[480,['B2','480'],['','480','editor']]);
await pressAt('formula',300);await type('0');await key('Tab');ok('バーのTab',[await get(1,1),JSON.parse(await st()).a,await bar()],[4800,[1,2],['C2','120']]);await key('z',4);ok('取り消すとバーも戻る',await bar(),['B2','480']);
await pressAt('formula',300);await type('1');await click(5,5);ok('ほかのセルを押すと確定する',[await get(1,1),JSON.parse(await st()).a,await both()],[4801,[5,5],['','','editor']]);await key('z',4);
// 読めない式
await click(9,6);await key('Delete');await pressAt('formula',300);await type('=(1+2');await key('Enter');ok('読めない式の説明は、バーでも同じ',[await msg(),await both(),JSON.parse(await st()).a],[['(','「(」を閉じる「)」がありません'],['=(1+2','=(1+2','formula'],[9,6]]);await shot('bar-message');
await click(3,3);ok('読めない間は、バーの編集を続ける',[await both(),JSON.parse(await st()).a],[['=(1+2','=(1+2','formula'],[9,6]]);await key('End');await type(')');ok('直し始めると説明が消える',await msg(),null);await key('Enter');ok('直せば確定する',await get(9,6),3);
// 日本語変換
await click(10,6);await pressAt('formula',300);await send('Input.imeSetComposition',{text:'みな',selectionStart:2,selectionEnd:2});ok('変換中の文字もそろう',await both(),['みな','みな','formula']);await shot('bar-ime');
await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',windowsVirtualKeyCode:229});ok('変換中のEnterで動かない',JSON.parse(await st()).a,[10,6]);
await send('Input.insertText',{text:'港'});ok('変換の確定',await both(),['港','港','formula']);await key('Enter');ok('続くEnterで入る',[await get(10,6),JSON.parse(await st()).a],['港',[11,6]]);
await pressAt('formula',300);await send('Input.imeSetComposition',{text:'かわ',selectionStart:2,selectionEnd:2});await click(12,6);ok('変換の途中でほかのセルを押しても、残らない',[await get(11,6),await get(12,6),await both(),JSON.parse(await st()).mode],['かわ',null,['','','editor'],null]);
await click(6,1);await pressAt('formula',300);await send('Input.imeSetComposition',{text:'かわ',selectionStart:2,selectionEnd:2});await click(6,2);ok('変換の残りが、次のセルのバーに入らない',[await get(6,1),await bar(),await both(),JSON.parse(await st()).mode],['650かわ',['C7','40'],['','40','editor'],null]);await key('z',4);
await click(1,3);await pressAt('formula',300);await send('Input.imeSetComposition',{text:'（か',selectionStart:2,selectionEnd:2});await click(5,5);ok('変換の途中で読めない式になったら、編集を続ける',[await both(),JSON.parse(await st()).mode,JSON.parse(await st()).a,(await msg())!==null],[['=B2*C2（か','=B2*C2（か','formula'],'edit',[1,3],true]);await send('Input.insertText',{text:'（か'});await key('Escape');ok('Escで元の式に戻る',[await bar(),await both()],[['D2','=B2*C2'],['','=B2*C2','editor']]);
await click(13,6);await send('Input.imeSetComposition',{text:'にし',selectionStart:2,selectionEnd:2});ok('セルの変換中も、バーにそろう',await both(),['にし','にし','editor']);await send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});ok('変換の取りやめ',[JSON.parse(await st()).mode,await bar()],[null,['G14','']]);
await click(6,1);await pressAt('address');ok('番地を押しても、何も起きない',[await both(),JSON.parse(await st()).mode],[['','650','editor'],null]);
while(JSON.parse(await st()).n>n0)await key('z',4)}
}
if(!part||part==='3'){
// 浮かぶもの：置く、つかんで動かす、角で大きさを変える、取りやめ、消す、前後の順、行と列、スクロール、シートの切り替え
{await ev(`(__i.addSheet(),null)`);await landed();await ev(`(__s.select({top:2,left:1,bottom:2,right:1}),__i.refresh(),null)`);
const floats=()=>ev(`JSON.stringify(__i.sheet.floats.map(({id,place:p,w,h})=>[id,p.row,p.col,p.dx,p.dy,w,h]))`).then(JSON.parse),area=i=>ev(`JSON.stringify(__i.view.floatArea(__i.sheet.floats[${i}]))`).then(JSON.parse),picked=()=>raw(`__i.view.pickedFloat?.id??null`),undos=()=>raw(`__h.undos.length`);
// 画面の点の色。紙か、差し色か
const dot=(x,y)=>ev(`(()=>{const v=__i.view,s=devicePixelRatio;v.draw();return[...v.g.getImageData(${x}*s,(${y}-v.top)*s,1,1).data].slice(0,3).join()})()`),accent=await raw(`(()=>{const c=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();return[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)).join()})()`);
const drag=async(x1,y1,x2,y2,drop=true)=>{await mouse('mousePressed',x1,y1);await mouse('mouseMoved',(x1+x2)/2,(y1+y2)/2);await mouse('mouseMoved',x2,y2);if(drop)await mouse('mouseReleased',x2,y2)};
await raw(`(__h.undos.length>50&&__h.undos.splice(0,40),null)`);let n=await undos();
await ev(`(__i.addFloat({kind:'rect',design:'plain',w:200,h:100}),null)`);let q=await area(0);const cell=JSON.parse(await ev(`JSON.stringify(__i.view.rect(2,1))`));
ok('選んだセルの右に置いて、選ぶ',[[q.x,q.y,q.w,q.h],await picked()===(await floats())[0][0],await undos()-n],[[cell.x+cell.w+20,cell.y,200,100],true,1]);ok('四角が描かれる',await dot(q.x+50,q.y),accent);await shot('float');
await mouse('mouseMoved',q.x+50,q.y+50,{button:'none',buttons:0});const c1=await raw(`__i.view.scroller.style.cursor`);await mouse('mouseMoved',q.x+q.w+4,q.y+q.h+4,{button:'none',buttons:0});ok('上のカーソル',[c1,await raw(`__i.view.scroller.style.cursor`)],['move','nwse-resize']);
n=await undos();const active=JSON.parse(await st()).a;await drag(q.x+50,q.y+50,q.x+187,q.y+131,false);ok('動かしている途中は、命令にしない',[(await area(0)).x,await raw(`__i.view.floating.w`),await undos()],[q.x,200,n]);await shot('float-moving');
await mouse('mouseReleased',q.x+187,q.y+131);let m=await area(0);ok('動かす',[m.x-q.x,m.y-q.y,m.w,m.h,await undos()-n,JSON.parse(await st()).a],[137,81,200,100,1,active]);
await drag(m.x+m.w+3,m.y+m.h+5,m.x+m.w+53,m.y+m.h+35);let r=await area(0);ok('角で大きさを変える',[r.x,r.y,r.w,r.h],[m.x,m.y,250,130]);
await drag(r.x+r.w+3,r.y+r.h+3,r.x-90,r.y-90);r=await area(0);ok('小さすぎる所で止まる',[r.w,r.h],[70,36]);await key('z',4);r=await area(0);ok('取り消し',[r.w,r.h,await picked()!==null],[250,130,true]);
n=await undos();await drag(r.x+50,r.y+50,r.x+90,r.y+90,false);await key('Escape');await mouse('mouseReleased',r.x+90,r.y+90);ok('Escで取りやめ',[(await area(0)).x,await undos(),await picked()!==null],[r.x,n,true]);
await mouse('mousePressed',r.x+50,r.y+50);await mouse('mouseReleased',r.x+50,r.y+50);ok('押しただけでは、変わらない',await undos(),n);
await mouse('mousePressed',r.x+50,r.y+50,{clickCount:2});await mouse('mouseReleased',r.x+50,r.y+50,{clickCount:2});ok('ダブルクリックで、下のセルを編集しない',JSON.parse(await st()).mode,null);
// 下のセルの中身を、まちがえて消さない
await click(2,1);ok('セルを押すと、選ぶのをやめる',await picked(),null);await type('残る');await key('Enter');await click(2,1);await mouse('mousePressed',r.x+50,r.y+50);await mouse('mouseReleased',r.x+50,r.y+50);
await key('Delete');ok('Deleteで、グラフや図形だけが消える',[(await floats()).length,await ev(`__i.sheet.get(2,1)`)],[0,'残る']);await key('z',4);ok('取り消すと戻って、選ばれる',[(await floats()).length,await picked()!==null],[1,true]);
await key('ArrowDown');ok('矢印は、セルへ戻る',[await picked(),JSON.parse(await st()).a],[null,[3,1]]);
await mouse('mousePressed',r.x+50,r.y+50);await mouse('mouseReleased',r.x+50,r.y+50);await type('5');ok('打つと、セルに入る',[await picked(),await ev(`[__i.mode,__i.editor.value]`)],[null,['type','5']]);await key('Escape');
// 前後の順
await ev(`(__i.addFloat({kind:'rect',design:'plain',w:120,h:60}),null)`);await ev(`(__i.changeFloat({id:__i.sheet.floats[1].id,place:__i.sheet.floats[0].place}),null)`);const[a,b]=(await floats()).map(f=>f[0]);r=await area(0);
const menu=async(x,y)=>{await mouse('mousePressed',x,y,{button:'right',buttons:2});await mouse('mouseReleased',x,y,{button:'right'});return raw(`[...document.querySelectorAll('#menu div')].map(d=>d.textContent).join()`)},pick=async label=>{const p=await raw(`(()=>{const d=[...document.querySelectorAll('#menu div')].find(d=>d.textContent==='${label}').getBoundingClientRect();return[d.left+10,d.top+8]})()`);await mouse('mouseMoved',...p,{button:'none',buttons:0});await mouse('mousePressed',...p);await mouse('mouseReleased',...p)};
ok('手前のもののメニュー',[await menu(r.x+30,r.y+30),await picked()],['文字を書く,デザイン：すっきり…,線の色：自動…,塗り：自動…,1つ後ろへ,一番後ろへ,削除',b]);await shot('float-menu');await pick('一番後ろへ');ok('後ろへ',[(await floats()).map(f=>f[0]),await menu(r.x+30,r.y+30),await picked()],[[b,a],'文字を書く,デザイン：すっきり…,線の色：自動…,塗り：自動…,1つ後ろへ,一番後ろへ,削除',a]);await pick('削除');ok('メニューで消す',(await floats()).map(f=>f[0]),[b]);
// 行と列、スクロール、シート
r=await area(0);await ev(`(__h.run({name:'insertRows',sheet:__i.sheet.id,at:0,count:2}),__h.run({name:'setColInfo',sheet:__i.sheet.id,sizes:[[0,150]]}),__i.refresh(),null)`);m=await area(0);ok('行を足すと、下のセルと一緒に動く。列を広げても、大きさは同じ',[m.y-r.y,m.x-r.x,m.w],[52,46,r.w]);
await ev(`__i.view.scroller.scrollTo(80,60)`);const s=await area(0);ok('スクロールしても、正しい所に描く',[m.x-s.x,await dot(s.x+30,s.y)],[80,accent]);await shot('float-scrolled');
await ev(`__i.view.scroller.scrollTo(0,300)`);await ev(`__i.view.scroller.scrollTo(0,__i.view.scroller.scrollTop+__i.view.floatArea(__i.sheet.floats[0]).y-__i.view.bodyTop+20)`);const h=await area(0);ok('見出しには、かぶらない',[await dot(h.x+30,await raw(`__i.view.bodyTop-6`))===accent,await raw(`__i.view.floatAt(${h.x+30},__i.view.bodyTop-6)`)],[false,null]);await shot('float-under-head');
await ev(`__i.view.scroller.scrollTo(0,3000)`);await ev(`(__i.changeFloat({id:${b},w:140}),null)`);await key('z',4);const back=await area(0);ok('取り消すと、見える所へ送る',back.y>=await raw(`__i.view.bodyTop`)&&back.y+back.h<=await raw(`__i.view.bottom`),true);
const at=await raw(`__i.book.placeOf(__i.sheet.id)`);await ev(`__i.view.scroller.scrollTo(0,0)`);const p=await area(0);await ev(`(__i.openSheet(__i.book.sheets[0]),null)`);const leaf=await raw(`(()=>{const o=__i.leaf.old,s=devicePixelRatio;return o&&[...o.getContext('2d').getImageData(${p.x+30}*s,(${p.y}-__i.view.top)*s,1,1).data].slice(0,3).join()})()`);ok('めくる紙にも写っている。別のシートには出ない',[leaf,await raw(`__i.sheet.floats.length`),await dot(p.x+30,p.y)===accent],[accent,0,false]);await landed();
await ev(`(__i.openSheet(__i.book.sheets[${at}]),null)`);await landed();ok('戻ると、同じ所にある',[await area(0),await dot(p.x+30,p.y),await picked()],[p,accent,null]);
// 画面の端の外まで引くと、送りながら動く
await mouse('mousePressed',p.x+30,p.y+30);const low=await raw(`__i.view.bottom+15`);await mouse('mouseMoved',p.x+30,low);for(let i=0;i<150&&(await raw(`__i.view.floating.place.row`))<60;i++)await new Promise(r=>setTimeout(r,20));await mouse('mouseReleased',p.x+30,low);ok('端の外では、送りながら動く',(await floats())[0][1]>=60,true);
await ev(`(__i.view.scroller.scrollTo(0,0),__i.deleteSheet(),null)`);await landed()}
// 図形：道具から足す、文字を打つ、線の端を動かす、色とデザイン
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__h.undos.splice(0,50),null)`);const menu=()=>raw(`[...document.querySelectorAll('#menu div')].map(d=>d.textContent+(d.getAttribute('aria-checked')==='true'?'✓':'')).join()`),pick=async label=>{const p=await raw(`(()=>{const d=[...document.querySelectorAll('#menu div')].find(d=>d.textContent==='${label}').getBoundingClientRect();return[d.left+10,d.top+8]})()`);await mouse('mouseMoved',...p,{button:'none',buttons:0});await mouse('mousePressed',...p);await mouse('mouseReleased',...p)},tool=async(name='shapes')=>{const p=await ev(`(()=>{const q=__tool('[data-tool=${name}]').getBoundingClientRect();return[q.left+10,q.top+10]})()`);await mouse('mousePressed',...p);await mouse('mouseReleased',...p)};
const last=()=>ev(`(()=>{const f=__i.sheet.floats.at(-1),{id,place,...rest}=f;return JSON.stringify({...rest,area:__i.view.floatArea(f)})})()`).then(JSON.parse),undos=()=>raw(`__h.undos.length`),note=()=>raw(`[document.activeElement.id,document.getElementById('note').hidden]`),pressAt=async(x,y,o)=>{await mouse('mousePressed',x,y,o);await mouse('mouseReleased',x,y,o)};
await click(1,1);await tool();ok('図形のメニュー',await menu(),'四角,丸,線,矢印,吹き出し');await shot('shape-menu');await pick('四角');let q=await last();ok('四角を置いて選ぶ',[q.kind,q.area.w,await raw(`__i.view.pickedFloat?.kind`)],['rect',120,'rect']);
let n=await undos();await pressAt(q.area.x+40,q.area.y+20);await pressAt(q.area.x+40,q.area.y+20,{clickCount:2});ok('ダブルクリックで、文字を打てる',await note(),['note',false]);await type('要確認');await key('Enter',1);await type('年末');await shot('shape-note');await key('Enter');
ok('Enterで決まる',[(await last()).text,await undos()-n,await note()],['要確認\n年末',1,['editor',true]]);await key('F2');await type('やめる');await key('Escape');ok('F2で直せて、Escで元のまま',[(await last()).text,await undos()-n],['要確認\n年末',1]);
await key('F2');await send('Input.insertText',{text:'得意先'});await click(6,1);ok('ほかを押しても決まり、セルに移る',[(await last()).text,JSON.parse(await st()).a,await note()],['得意先',[6,1],['editor',true]]);await type('7');await key('Enter');ok('そのあとは、セルに打てる',await ev(`__i.sheet.get(6,1)`),7);
await pressAt(q.area.x+40,q.area.y+20);await tool();ok('選んでいれば、設定が出る',await menu(),'文字を直す,デザイン：筆…,線の色：自動…,塗り：自動…,四角,丸,線,矢印,吹き出し');await pick('塗り：自動…');await pick('黄');await tool('lines');await pick('赤');ok('塗りと、線の色',[(await last()).fill,(await last()).stroke],['#fbe8b0','#b52a1f']);
await tool('design');ok('図形のデザインも、道具から選べる',await menu(),'筆✓,淡墨,千代紙,すっきり,夜');await key('Escape');await raw(`(__i.useTool('chart',20,300),null)`);ok('書式のメニューからは、グラフも図形も足せる',(await menu()).endsWith('グラフか図形を足す…'),true);await pick('グラフか図形を足す…');ok('足すものの一覧',await menu(),'棒グラフ,折れ線グラフ,円グラフ,四角,丸,線,矢印,吹き出し');await click(9,1);ok('何も選んでいなければ、デザインは灰色',await ev(`(b=>[b.ariaDisabled,b.title])(__tool('[data-tool=design]'))`),['true','デザイン（グラフか図形を選ぶと使えます）']);await tool();await pick('矢印');q=await last();const [ax,ay]=[q.area.x,q.area.y];n=await undos();
const pull=async(x1,y1,x2,y2)=>{await mouse('mousePressed',x1,y1);await mouse('mouseMoved',(x1+x2)/2,(y1+y2)/2);await mouse('mouseMoved',x2,y2);await mouse('mouseReleased',x2,y2)};
await pull(ax+120,ay,ax+90,ay-60);q=await last();ok('矢印の先を引くと、向きが変わる',[q.area,q.flipX??null,q.flipY??null,await undos()-n],[{x:ax,y:ay-60,w:90,h:60},null,true,1]);await pull(ax+90,ay-60,ax-40,ay+30);q=await last();ok('始まりを越えて、反対にも向く',[q.area,q.flipX??null,q.flipY??null],[{x:ax-40,y:ay,w:40,h:30},true,null]);await key('z',4);await key('z',4);ok('取り消しで、元の向き',await last().then(({area,flipX,flipY})=>[area,flipX??null,flipY??null]),[{x:ax,y:ay,w:120,h:0},null,null]);
await pull(ax+60,ay+3,ax+80,ay+43);ok('線の近くをつかんで動かす',(await last()).area,{x:ax+20,y:ay+40,w:120,h:0});await key('Escape');await pressAt(ax+60,ay+60);ok('線から離れた所は、セル',await raw(`__i.view.picked`),null);
// 5つのデザイン×5つの形を並べて、写真に撮る
await ev(`(()=>{const s=__i.sheet;__h.begin();for(const{id}of s.floats)__h.run({name:'deleteFloat',sheet:s.id,id});['fude','sumi','chiyo','plain','night'].forEach((design,r)=>{[['rect',120,56,'要確認'],['oval',150,64,'一番の得意先'],['balloon',150,60,'年末に見直す'],['arrow',100,50],['line',100,0]].forEach(([kind,w,h,text],c)=>__h.run({name:'addFloat',sheet:s.id,float:{kind,design,w,h,place:{row:1+r*4,col:[0,1,3,5,6][c],dx:[10,50,30,20,60][c],dy:kind==='line'?30:0},...(text?{text}:{}),...(kind==='arrow'?{flipY:true}:{})}}))});__h.end();__i.pick(s.floats[2].id);__i.refresh()})()`);await shot('shapes');for(const s of['spring','autumn'])await raw(`(__tool('#tools [data-season=${s}]').click(),null)`),await shot('shapes-'+s);await raw(`(__tool('#tools [data-season=winter]').click(),null)`);
console.log('図形が25個ある表の描画（ミリ秒、60回の中央値）',await raw(`(()=>{const v=__i.view,o=[];for(let i=0;i<60;i++){const a=performance.now();v.draw();v.g.getImageData(0,0,1,1);o.push(performance.now()-a)}return o.sort((a,b)=>a-b)[30].toFixed(2)})()`));
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 棒グラフ：場面の表から作る、描き始める動き、数を変えると棒が動く、演出を切る、系列が2つ、マイナス、狭い所
{await ev(`(__i.addSheet(),null)`);await landed();const fill=rows=>ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:${JSON.stringify(rows)}.flatMap((row,r)=>row.map((v,c)=>[r,c,typeof v==='string'&&v.startsWith('=')?makeCellX(null,v):makeCellX(v)]))}),__i.refresh(),null)`);
const wait=n=>new Promise(r=>setTimeout(r,n)),still=async()=>{for(let i=0;i<100&&await raw(`!!__i.frame||__i.view.isCharting`);i++)await wait(20)},press=async(label='棒グラフ')=>{const p=await ev(`(()=>{const q=__tool('[data-tool=${{棒グラフ:'bar',折れ線グラフ:'line',円グラフ:'pie'}[label]}]').getBoundingClientRect();return[q.left+10,q.top+10]})()`);await mouse('mousePressed',...p);await mouse('mouseReleased',...p);},menu=()=>raw(`[...document.querySelectorAll('#menu div')].map(d=>d.textContent+(d.getAttribute('aria-checked')==='true'?'✓':'')).join()`),pick=async label=>{const p=await raw(`(()=>{const d=[...document.querySelectorAll('#menu div')].find(d=>d.textContent==='${label}').getBoundingClientRect();return[d.left+10,d.top+8]})()`);await mouse('mouseMoved',...p,{button:'none',buttons:0});await mouse('mousePressed',...p);await mouse('mouseReleased',...p)};
const look=()=>raw(`(()=>{const c=__i.view.charts.get(__i.sheet.floats.at(-1).id);return{title:c.target.data.title,names:c.target.data.names.length,values:c.target.values,marks:c.marks.length}})()`);
// いま描いてある棒の高さ。棒の真ん中を上から下へ見て、色の続く長さを測る（目盛りの線は、1点だけなので入らない）
const tall=i=>raw(`(()=>{const v=__i.view,s=devicePixelRatio,c=v.charts.get(__i.sheet.floats.at(-1).id),q=v.floatArea(__i.sheet.floats.at(-1)),on=(n,f)=>Array.from({length:n|0},(_,k)=>k).filter(f),xs=on(q.w,k=>c.marks[${i}].isAt(q.x+k,q.y+q.h-60)),ys=on(q.h,k=>c.marks[${i}].isAt(q.x+xs[0],q.y+k)),m={x:q.x+xs[0],w:xs.length,y:q.y+ys[0],h:ys.length},d=v.g.getImageData((m.x+m.w/2-3)*s,(m.y-v.top)*s,6*s,(m.h-34)*s),w=d.width;let run=0,best=0;for(let y=0;y<d.height;y++){let n=0;for(let x=0;x<w;x++){const k=(y*w+x)*4;if(d.data[k]+d.data[k+1]+d.data[k+2]<718)n++}run=n===w?run+1:0;best=Math.max(best,run)}return best/s})()`);
await fill([['顧客','単価','数量','金額'],['あおば商店',480,120,'=B2*C2'],['港デザイン',35,2000,'=B3*C3'],['北山工務店',2200,14,'=B4*C4'],['ひなた書房',160,750,'=B5*C5'],['川辺印刷',28,1500,'=B6*C6'],['みどり園芸',650,40,'=B7*C7'],['合計',null,null,'=SUM(D2:D7)']]);
await click(2,3);const n=await raw(`__h.undos.length>=100?100:__h.undos.length+1`);await press();await wait(200);const early=await tall(3);await shot('chart-intro');await still();const full=await tall(3);
ok('金額のセルを選んで押すと、合計を除いた棒グラフ',[await look(),await raw(`__h.undos.length`),await raw(`__i.view.pickedFloat?.kind`)],[{title:'顧客ごとの金額',names:6,values:[[57600,70000,30800,120000,42000,26000]],marks:6},n,'chart']);ok('左から順に伸びる',early<full&&full>100,true);
{const a=await raw(`(()=>{const v=__i.view,q=v.floatArea(__i.sheet.floats[0]),t=v.rect(0,3);return[q.x>=t.x+t.w,q.x+q.w<=v.scroller.clientWidth]})()`);ok('表に重ならず、画面に収まる',a,[true,true])}
await click(9,0);await still();await shot('chart');const h0=await tall(0),h3=await tall(3);ok('棒の高さは、数の割合と同じ',Math.abs(h0/h3-57600/120000)<.03,true);
await click(1,1);await type('900');await key('Enter');await wait(90);const mid=await tall(0);await shot('chart-moving');await still();const h1=await tall(0);ok('単価を変えると、棒が動く',[h0<mid&&mid<h1,Math.abs(h1/await tall(3)-108000/120000)<.03],[true,true]);await shot('chart-changed');
await key('z',4);await still();ok('取り消すと、棒も戻る',Math.abs(await tall(0)-h0)<=1,true);
await raw(`(__tool('[data-tool=motion]').click(),null)`);await click(1,1);await type('900');await key('Enter');await raw(`(__i.paint(),null)`);ok('演出を切ると、すぐ変わる',[await raw(`__i.view.isCharting`),Math.abs(await tall(0)-h1)<=1],[false,true]);await key('z',4);
await click(4,3);await press();await raw(`(__i.paint(),null)`);ok('切っていれば、描き始めの動きもない',await raw(`__i.view.isCharting`),false);await key('Delete');await raw(`(__tool('[data-tool=motion]').click(),null)`);
{const p=await raw(`(()=>{const q=__i.view.floatArea(__i.sheet.floats[0]),{isAt}=__i.view.charts.get(__i.sheet.floats[0].id).marks[1];for(let x=q.x;;x++)if(isAt(x,q.y+200))return[x+20,q.y+200]})()`);await mouse('mouseMoved',...p,{button:'none',buttons:0});ok('乗せると、名前と数が出る',await raw(`[document.getElementById('tip').hidden,document.getElementById('tip').textContent]`),[false,'港デザイン　70,000']);await shot('chart-tip');await mouse('mouseMoved',60,400,{button:'none',buttons:0});ok('離れると消える',await raw(`document.getElementById('tip').hidden`),true)}
{const q=await ev(`JSON.stringify(__i.view.floatArea(__i.sheet.floats[0]))`).then(JSON.parse),right=async()=>{await mouse('mousePressed',q.x+30,q.y+60,{button:'right',buttons:2});await mouse('mouseReleased',q.x+30,q.y+60,{button:'right'})};
await right();ok('右クリックで、種類が選べる',await menu(),'棒グラフ✓,折れ線グラフ,円グラフ,デザイン：筆…,題と範囲…,削除');await pick('折れ線グラフ');await wait(300);await shot('chart-line-intro');await still();ok('折れ線に替える',[await raw(`__i.sheet.floats[0].type`),(await look()).marks],['line',6]);await shot('chart-line');
await press('円グラフ');await wait(300);await shot('chart-pie-intro');await still();ok('選んでいれば、道具でも替えられる',await raw(`[__i.sheet.floats.length,__i.sheet.floats[0].type]`),[1,'pie']);await shot('chart-pie');
{const p=await raw(`(()=>{const v=__i.view,q=v.floatArea(__i.sheet.floats[0]),{isAt}=v.charts.get(__i.sheet.floats[0].id).marks[3];for(let y=q.y+50;y<q.y+q.h;y+=3)for(let x=q.x;x<q.x+q.w;x+=3)if(isAt(x,y))return[x+6,y+6]})()`);await mouse('mouseMoved',...p,{button:'none',buttons:0});ok('円の説明',await raw(`document.getElementById('tip').textContent`),'ひなた書房　120,000　34.6%')}
await key('z',4);await key('z',4);ok('種類の取り消し',await raw(`__i.sheet.floats[0].type`),'bar');
// デザインと、題と範囲
await still();const heights=[await tall(0)];for(const[id,name]of[['sumi','淡墨'],['chiyo','千代紙'],['plain','すっきり'],['night','夜']]){const before=await raw(`__i.sheet.floats[0].design??'fude'`),was={fude:'筆',sumi:'淡墨',chiyo:'千代紙',plain:'すっきり'}[before];await right();await pick(`デザイン：${was}…`);if(id==='sumi')await shot('design-menu');ok('絵が5つと、いまの印',[await menu(),await raw(`document.querySelectorAll('#menu canvas').length`)],[['筆','淡墨','千代紙','すっきり','夜'].map(n=>n===was?n+'✓':n).join(),5]);await pick(name);await still();if(id!=='night')heights.push(await tall(0));await shot('design-'+id);for(const type of['line','pie']){await raw(`(__i.changeFloat({id:__i.sheet.floats[0].id,type:'${type}'}),null)`);await still();await shot(`design-${id}-${type}`)}await key('z',4);await key('z',4);await still();ok('デザインが替わる',await raw(`[__i.sheet.floats[0].design,__i.sheet.floats[0].type]`),[id,'bar'])}
ok('どのデザインでも、棒の高さは同じ',heights.every(h=>Math.abs(h-heights[0])<=3)||heights,true);for(let i=0;i<4;i++)await key('z',4);await still();ok('デザインの取り消し',await raw(`__i.sheet.floats[0].design??null`),null);
const field=(name,text)=>raw(`(()=>{const f=document.querySelector('#notice input[name=${name}]');f.focus();f.select()})()`).then(()=>send('Input.insertText',{text})),form=()=>raw(`[__i.notice.isOpen,document.querySelector('#notice [role=alert]')?.textContent.slice(0,14)]`);
await right();await pick('題と範囲…');ok('題の欄から打てる',await raw(`[document.activeElement.name,document.activeElement.placeholder,document.querySelector('#notice input[name=values0]').value]`),['title','顧客ごとの金額','D2:D7']);await send('Input.insertText',{text:'得意先の数量'});await field('values0','C2:D7');await key('Enter');ok('使えない範囲は、閉じずに理由',await form(),[true,'「C2:D7」は、縦にも横に']);await shot('chart-form');
await field('values0','ｃ2:c7');await key('Enter');await wait(50);await still();ok('題と範囲が変わる',[(await form())[0],await raw(`[__i.sheet.floats[0].title,__i.sheet.floats[0].refs.series[0].values]`),(await look()).values],[false,['得意先の数量','=C2:C7'],[[120,2000,14,750,1500,40]]]);await shot('chart-titled');
await key('z',4);await still();ok('題と範囲は、取り消し1回',await raw(`[__i.sheet.floats[0].title??null,__i.sheet.floats[0].refs.series[0].values]`),[null,'=D2:D7']);await right();await pick('題と範囲…');await key('Escape');await wait(50);ok('Escでやめる',[await raw(`__i.notice.isOpen`),await raw(`__i.sheet.floats[0].title??null`)],[false,null]);await click(9,0);await still()}
await ev(`(__h.run({name:'insertRows',sheet:__i.sheet.id,at:3,count:1}),__i.refresh(),null)`);await still();ok('行を足すと、棒が1つ増える',(await look()).names,7);await key('z',4);
await ev(`(__i.deleteSheet(),null)`);await landed();await ev(`(__i.addSheet(),null)`);await landed();
await fill([['月','売上','費用'],['1月',120,90],['2月',-40,60],['3月',200,-30]]);await ev(`(__s.select({top:0,left:0,bottom:3,right:2}),__i.refresh(),null)`);await press();await still();ok('系列が2つと、マイナス',await look(),{title:'月ごとの売上と費用',names:3,values:[[120,-40,200],[90,60,-30]],marks:6});await shot('chart-two');
await raw(`(window.__say=[],window.__alert=window.alert,window.alert=t=>__say.push(t),null)`);await press('円グラフ');ok('並びが2つの円は、理由を出して断る',[(await raw(`__say.join()`)).slice(0,20),await raw(`__i.sheet.floats[0].type`)],['円グラフにできるのは、1つの並びだけです','bar']);
await click(1,1);await press('円グラフ');ok('マイナスのある円も断る',[(await raw(`__say[1]`)).startsWith('マイナスの数（2月 -40）'),await raw(`__i.sheet.floats.length`)],[true,1]);await raw(`(window.alert=__alert,null)`);
await ev(`(__i.pick(__i.sheet.floats[0].id),null)`);await press('折れ線グラフ');await still();await shot('chart-lines');await key('z',4);await still();
for(const s of['spring','summer','autumn'])await raw(`(__tool('#tools [data-season=${s}]').click(),null)`),await still(),await shot('chart-'+s);
await ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:Array.from({length:3000},(_,i)=>[i+10,0,makeCellX(i%97)])}),__s.select({top:10,left:0,bottom:3009,right:0}),__i.addChart('bar'),null)`);await still();await shot('chart-many');await ev(`(__i.changeFloat({id:__i.sheet.floats[1].id,type:'line'}),null)`);await still();await shot('chart-many-line');await key('z',4);
await ev(`(__i.addSheet(),null)`);await landed();await fill([['県','人口'],['東京',1400],['神奈川',920],['大阪',880],['愛知',750],['埼玉',730],['千葉',30],['兵庫',22],['福岡',15]]);await click(1,1);await press('円グラフ');await still();ok('7つ以上は、その他にまとめる',await raw(`__i.view.charts.get(__i.sheet.floats[0].id).marks.map(m=>m.tip()).at(-1)`),'その他（3つ）　1.4%');await shot('chart-pie-rest');await ev(`(__i.deleteSheet(),null)`);await landed();
console.log('グラフのある表の描画（ミリ秒、60回の中央値）',await raw(`(()=>{const v=__i.view,t=()=>{const o=[];for(let i=0;i<60;i++){const a=performance.now();v.draw();v.g.getImageData(0,0,1,1);o.push(performance.now()-a)}return o.sort((a,b)=>a-b)[30].toFixed(2)},all=__i.sheet.floats,out={};for(const[k,f]of[['棒が3000本',all.slice(1)],['棒が6本',all.slice(0,1)],['なし',[]]]){__i.sheet.floats=f;out[k]=t()}__i.sheet.floats=all;return JSON.stringify(out)})()`));
await ev(`(__i.deleteSheet(),null)`);await landed()}
}
// 取り消しが上限の100回分に近いと、増えた数を数えられない
await raw(`(__h.undos.splice(0,Math.max(0,__h.undos.length-20)),null)`);
if(!part||part==='2'){
// シートの見出し
const tabs=()=>ev(`Array.from(document.querySelectorAll('#sheets [role=tab]'),t=>(t.getAttribute('aria-selected')==='true'?'*':'')+t.textContent)`);
const at=async i=>JSON.parse(await ev(`JSON.stringify((({left,top,width,height})=>({x:left+width/2,y:top+height/2,w:width}))(document.querySelectorAll('#sheets [role=tab],#sheets>button')[${i}].getBoundingClientRect()))`));
const press=async(i,o)=>{const q=await at(i);await mouse('mousePressed',q.x,q.y,o);await mouse('mouseReleased',q.x,q.y,o)};
const flips=()=>raw(`!document.getElementById('leaf').hidden`);
const here=()=>ev(`JSON.stringify([__i.sheet.name,__s.active.row,__s.active.col])`);
const undosAtTabs=JSON.parse(await st()).n;
await ev(`(()=>{__s.moveTo(200,8);__i.view.reveal(__s.active);__i.refresh()})()`);const farAt=await ev(`__i.view.scroller.scrollTop`);
ok('見出し：1枚',await tabs(),['*シート1']);
await press(1);const flipping=await flips();ok('見出し：足すと、右に入って移る',[await tabs(),await here()],[['シート1','*シート2'],'["シート2",0,0]']);
ok('紙をめくっている',flipping,true); // 0.55秒で終わるので、押してすぐ見る
await type('12');ok('めくっている間も打てて、打つと紙が消える',[await flips(),await ev(`__i.editor.value`)],[false,'12']);await key('Enter');
ok('新しいシートに入る',[await ev(`__b.sheets[1].get(0,0)`),await ev(`document.activeElement.id`)],[12,'editor']);
await press(0);ok('戻ると、選んだ所とスクロールも戻る',[await here(),await ev(`__i.view.scroller.scrollTop`)],['["シート1",200,8]',farAt]);
ok('0.55秒で、めくり終わる',await landed(),true);
await key('ArrowDown',1);ok('Alt+↓ で次のシート',await here(),'["シート2",1,0]');await key('ArrowDown',1);ok('右の端では、そのまま',await here(),'["シート2",1,0]');
await type('=(1');await press(0);ok('読めない式なら、移らずに理由を出す',[await here(),await ev(`document.getElementById('message').hidden`)],['["シート2",1,0]',false]);await key('Escape');
await key('PageUp',1);ok('Alt+PageUp で前のシート',await here(),'["シート1",200,8]');
await key('z',2);ok('取り消すと、変わったシートへ移る',[await here(),await ev(`__b.sheets[1].get(0,0)`)],['["シート2",0,0]',null]);await key('y',2);
{const q=await at(1);await mouse('mousePressed',q.x,q.y);await mouse('mouseReleased',q.x,q.y);await mouse('mousePressed',q.x,q.y,{clickCount:2});await mouse('mouseReleased',q.x,q.y,{clickCount:2})}
ok('ダブルクリックで名前を打てる',await ev(`[document.activeElement.value,document.activeElement.getAttribute('aria-label')]`),['シート2','シートの名前']);
await new Promise(r=>setTimeout(r,60));await type('シート1');await key('Enter');ok('使えない名前は、理由を出して続ける',[await ev(`document.querySelector('#sheets .reason').textContent`),await ev(`document.activeElement.value`)],['「シート1」という名前のシートが、もうあります。','シート1']);
await shot('tab-name');
await ev(`document.activeElement.select()`);await type('4月 売上');await key('Enter');ok('名前を変える',[await tabs(),await ev(`document.activeElement.id`),await ev(`document.querySelector('#sheets .reason').hidden`)],[['シート1','*4月 売上'],'editor',true]);
await press(1,{clickCount:1});await ev(`__i.nameSheet(__i.sheet.id)`);await type('x');await key('Escape');ok('Escなら、元の名前',await tabs(),['シート1','*4月 売上']);
await ev(`__i.nameSheet(__i.sheet.id)`);await type('集計');await click(3,3);ok('ほかを押すと、名前が決まる',[await tabs(),await here()],[['シート1','*集計'],'["集計",3,3]']);await key('z',2);
await press(0);await ev(`(()=>{__s.moveTo(40,5);__i.refresh()})()`);
await type("='4月 売上'!A1*2");await key('Enter');await type('=なし!A1');await key('Enter');await key('ArrowUp');
ok('ほかのシートを読む',[await get(40,5),await ev(`document.getElementById('message').hidden`),(await ev(`document.getElementById('message').textContent`)).includes('「なし」というシートはありません')],[24,false,true]);
await press(1);await click(0,0);await clip('cut');ok('切り取りの破線は、そのシートだけ',[await ev(`(__i.paint(),!!__i.view.copied)`),(await press(0),await ev(`(__i.paint(),!!__i.view.copied)`))],[true,false]);
await ev(`(()=>{__s.moveTo(50,6);__i.refresh()})()`);await clip('paste');
ok('切り取って、別のシートへ動かす',[await get(50,6),await ev(`__b.sheets[1].get(0,0)`),await ev(`__b.sheets[0].getCell(40,5).formula`),await get(40,5)],[12,null,'=シート1!G51*2',24]);
await key('z',2);ok('1回で戻る',[await get(50,6),await ev(`__b.sheets[1].get(0,0)`)],[null,12]);
await press(0);await press(1,{button:'right',buttons:2});ok('右クリックのメニュー',await ev(`[...document.querySelectorAll('#menu div')].map(d=>d.textContent)`),['名前を変える','右に追加','左へ動かす','削除']);
await shot('tab-menu');
await key('ArrowUp');await key('Enter');ok('消すと、隣へ移り、式は #REF! になる',[await tabs(),await ev(`__b.sheets[0].getCell(40,5).formula`)],[['*シート1'],'=#REF!*2']);
await key('z',2);ok('消したのを取り消す',[await tabs(),await ev(`__b.sheets[1].get(0,0)`)],[['シート1','*4月 売上'],12]);
await key('F11',8);ok('Shift+F11 で足す',await tabs(),['シート1','4月 売上','*シート3']);
{const a=await at(2),b=await at(0);await mouse('mousePressed',a.x,a.y);await mouse('mouseMoved',b.x,b.y);await mouse('mouseMoved',b.x-b.w/4,b.y);await shot('tab-drag');ok('入る所の印',await ev(`document.querySelector('[data-drop]')?.textContent`),'シート1');await mouse('mouseReleased',b.x-b.w/4,b.y)}
ok('ドラッグで並べ替える',await tabs(),['*シート3','シート1','4月 売上']);
await landed();
console.log('めくっている間の1コマ（ミリ秒）',await raw(`(async()=>{const mid=a=>a.sort((x,y)=>x-y)[a.length>>1].toFixed(1)+'、最大 '+a.at(-1).toFixed(1),out={};for(const[name,to]of[['進む',1],['戻る',-1]]){await new Promise(r=>setTimeout(r,300));const fs=[];__i.stepSheet(to);let l=await new Promise(requestAnimationFrame);while(!document.getElementById('leaf').hidden){const n=await new Promise(requestAnimationFrame);fs.push(n-l);l=n}out[name]=mid(fs)}return JSON.stringify(out)})()`));
await press(1);await new Promise(r=>setTimeout(r,230));await shot('flip');await landed();
await ev(`(()=>{__tool('[data-tool=motion]').click();__i.stepSheet(1)})()`);ok('演出を切ると、めくらない',await flips(),false);await ev(`__tool('[data-tool=motion]').click()`);
for(let i=0;i<20&&JSON.parse(await st()).n>undosAtTabs;i++)await key('z',2);
ok('シートの操作も全部取り消せる',[await tabs(),await get(40,5)],[['*シート1'],null]);await landed();
// xlsxの箱：XMLの読み取りとZIPの展開は、本物のブラウザのもので試す
const unbox=(bytes)=>ev(`openXlsxX(Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'),c=>c.charCodeAt(0))).then(x=>x.sheets.map(s=>s.name).join('|'),e=>'断る：'+e.message.slice(0,8))`);
const sample=n=>readFileSync(new URL(`../test/files/${n}`,import.meta.url));
ok('xlsxのシートの名前',await unbox(sample('sheets.xlsx')),'4月 売上|集計|A&B<1>|控え');
ok('開けないファイルを断る',[await unbox(sample('locked.xlsx')),await unbox(sample('old.xls')),await unbox(sample('sheets.xlsx').subarray(0,3000))],['断る：パスワードの付い','断る：古い形式（.xl','断る：ファイルが壊れて']);
ok('XMLの壊れたファイルを断る',[await unbox(makeZip({'_rels/.rels':'<Relationships><Relationship'})),await unbox(makeZip({'_rels/.rels':'<a>&nbsp;</a>'}))],['断る：ファイルが壊れて','断る：ファイルが壊れて']);
{const bomb=deflateRawSync(Buffer.alloc(100*1024*1024));ok('ふくらむファイルを断る',await unbox(makeZip({'_rels/.rels':'x'},e=>({...e,packed:bomb,size:1000}))),'断る：ファイルが壊れて')}
// xlsxの値と式。開く前の、いまの表は変わらない
await raw(`window.openAt=async b=>{const o=await readXlsxX(await openXlsxX(Uint8Array.from(atob(b),c=>c.charCodeAt(0))));return{o,at:(s,r,c)=>toTextX(o.book.sheets[s].get(r,c))}}`);
const b64=b=>Buffer.from(b).toString('base64');
for(const n of ['cells.xlsx','mac.xlsx'])ok(`xlsxの値と式（${n}）`,await ev(`openAt('${b64(sample(n))}').then(({o,at})=>[at(0,1,0),at(0,7,3),at(1,0,1),at(1,4,1),at(1,14,0),at(1,15,0),at(1,8,0),o.losses.length,o.cuts])`),['あおば商店','346400','46391','一部だけ太字です','改行\nあり',' 空白 ','692800',8,[{sheet:'いろいろ',rows:3,cols:4}]]);
// 書式は、いまの画面のシートを一時だけ差し替えて、描いて写真に撮る
ok('xlsxの書式と大きさ',await ev(`openAt('${b64(sample('styles.xlsx'))}').then(({o})=>{const s=o.book.sheets[0];window.__styled=s;return[s.styleAt(0,0).fill,s.styleAt(0,0).align,s.textAt(1,1),s.textAt(1,4),s.styleAt(7,50).fill,s.colInfo.sizeOf(0),s.rowInfo.sizeOf(0)]})`),['#4472c4','center','¥480','2027年1月4日','#fce4d6',140,40]);
await ev(`(()=>{const v=__i.view;window.__was=v.sheet;v.scroller.scrollTo(0,0);v.sheet=__styled;v.draw()})()`);await raw(`new Promise(requestAnimationFrame)`);writeFileSync(D+'/xlsx-styles.png',Buffer.from((await send('Page.captureScreenshot')).data,'base64'));await ev(`(()=>{__i.view.sheet=__was;__i.refresh()})()`);
{const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',N='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',P='xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
const xlsx=data=>b64(makeZip({'_rels/.rels':`<Relationships ${P}><Relationship Id="a" Type="${R}/officeDocument" Target="w.xml"/></Relationships>`,'w.xml':`<workbook ${N} xmlns:r="${R}"><sheets><sheet name="a" r:id="s"/></sheets></workbook>`,'_rels/w.xml.rels':`<Relationships ${P}><Relationship Id="s" Type="${R}/worksheet" Target="s.xml"/></Relationships>`,'s.xml':`<worksheet ${N}><sheetData>${data}</sheetData></worksheet>`}));
const five=Array.from({length:5000},(_,r)=>`<row r="${r+1}">${Array.from({length:10},(_,c)=>`<c r="${'ABCDEFGHIJ'[c]}${r+1}">${c===9?`<f>SUM(A${r+1}:I${r+1})</f>`:''}<v>${c}</v></c>`).join('')}</row>`).join('');
const many=Array.from({length:300000},(_,r)=>`<row r="${r+1}">${'ABCDE'.replace(/./g,c=>`<c r="${c}${r+1}"><v>1</v></c>`)}</row>`).join('');
for(const[n,d]of[['5万セル',five],['30万行×5列',many]])console.log(`xlsxを開く時間（${n}、ミリ秒）`,await raw(`(async()=>{const b='${xlsx(d)}',ts=[];let o;for(let i=0;i<3;i++){const t=performance.now();({o}=await openAt(b));ts.push(performance.now()-t|0)}return JSON.stringify([ts,o.cuts,o.book.sheets[0].rows.size])})()`))}
// 端とはみ出し
await key('ArrowDown',4);await key('ArrowRight',4);ok('端へ',JSON.parse(await st()).a,[9999,99]);await shot('corner');
// 遠くへスクロールしても入力欄が見出しに重ならない／フォーカス
await ev(`__i.view.scroller.scrollTo(0,0)`);await type('端');ok('入力で見える所へ戻る',await ev(`__i.view.scroller.scrollTop>200000`),true);await key('Escape');ok('フォーカス',await ev(`document.activeElement.id`),'editor');
// 結合：描画、押す、キー、編集欄、選択枠、列幅
{const M=(name,more)=>ev(`(__h.run({name:'${name}',sheet:__i.sheet.id,...${JSON.stringify(more)}}),__i.refresh(),__i.paint(),null)`),R=(top,left,bottom,right)=>({top,left,bottom,right});
await ev(`(__i.addSheet(),null)`);await landed();await raw(`__i.view.scroller.scrollTo(0,0)`);
const put=async(r,c,t)=>{await click(r,c);await type(t);await key('Enter')},where=()=>ev(`[__s.active.row,__s.active.col,...Object.values(__s.range())]`);
await put(1,1,'結合した見出し');await put(5,1,'9');await put(1,5,'縦');await M('mergeCells',{range:R(1,1,3,3)});await M('mergeCells',{range:R(1,5,60,5)});await M('mergeCells',{range:R(5,1,5,2)});
await M('setStyle',{range:R(1,1,1,1),style:{bold:true,fill:'#fff2cc',align:'center'}});await M('setStyle',{range:R(1,5,1,5),style:{align:'center'}});
await click(3,3);ok('結合のどこを押しても、全体を選ぶ',await where(),[1,1,1,1,3,3]);
const box=()=>ev(`(()=>{const r=__i.editor.getBoundingClientRect(),v=__i.view.rect(1,1);return[r.left-v.x,r.top-v.y,r.width,r.height].map(Math.round)})()`);ok('編集欄は、結合の全体に重なる',await box(),[0,0,311,77]);
const px=(r,c,dx,dy)=>ev(`(()=>{__i.paint();const v=__i.view,{x,y}=v.rect(${r},${c}),s=devicePixelRatio;return[...v.g.getImageData((x+${dx})*s,(y+${dy}-v.top)*s,1,1).data].slice(0,3).join()})()`);
ok('中の線は消え、塗りは全体に付く',[await px(2,1,103,5),await px(3,3,50,3),await px(2,5,50,25)],['255,242,204','255,242,204','255,255,255']);await shot('merged');
await type('直した');await shot('merged-edit');await key('Enter');ok('左上に入る。Enterは結合の下へ',[await ev(`__i.sheet.get(1,1)`),await where()],['直した',[4,1,4,1,4,1]]);
await key('ArrowUp');ok('矢印で入る',await where(),[1,1,1,1,3,3]);await key('Tab');ok('Tabは結合の右へ',await where(),[1,4,1,4,1,4]);
await click(2,0);await key('ArrowRight');await key('ArrowRight');ok('横に通り抜けると、同じ行へ出る',await where(),[2,4,2,4,2,4]);
{const a=JSON.parse(await ev(`JSON.stringify(__i.view.rect(0,0))`)),q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(2,2))`));await mouse('mousePressed',a.x+40,a.y+12);await mouse('mouseMoved',q.x+40,q.y+12);await mouse('mouseReleased',q.x+40,q.y+12)}ok('少しでもかかると、範囲が広がる',await where(),[0,0,0,0,3,3]);await shot('merged-range');
await raw(`__i.view.scroller.scrollTo(0,26*20)`);await raw(`new Promise(r=>setTimeout(r,400))`);
const ink=await ev(`(()=>{__s.moveTo(25,8);__i.refresh();__i.paint();const v=__i.view,s=devicePixelRatio,a=v.area(1,5),d=v.g.getImageData((a.x+10)*s,(a.y+a.h-24-v.top)*s,(a.w-20)*s,20*s).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<120)n++;return n>5})()`);ok('左上が画面の外でも、結合の文字を描く',ink,true);await shot('merged-scrolled');
await raw(`__i.view.scroller.scrollTo(0,0)`);ok('列幅の自動調整は、横の結合を数えない',await ev(`[__i.view.fitWidth(1),__i.view.fitWidth(5)>0]`),[null,true]);
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(0,2))`));await mouse('mousePressed',q.x+50,await ev(`__i.view.top+12`));await mouse('mouseReleased',q.x+50,await ev(`__i.view.top+12`))}ok('列の見出しでは、その列だけ',await where(),[0,2,0,2,9999,2]);
// 結合のボタン。中身が消えるときだけ、先に確かめる
{const press=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=merge]').getBoundingClientRect();return[q.x+10,q.y+10]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await new Promise(r=>setTimeout(r,50))};
const now=()=>raw(`[__tool('[data-tool=merge]').getAttribute('aria-pressed'),__i.sheet.merges.list.size,document.getElementById('notice').open]`),count=async()=>JSON.parse(await st()).n;
const enter=async()=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await new Promise(r=>setTimeout(r,60))};
await click(13,1);await key('ArrowRight',8);const n0=await count();await press();ok('空のセルは、すぐ結合する',[await now(),await count()-n0,await where(),await ev('document.activeElement.id')],[['true',4,false],1,[13,1,13,1,13,2],'editor']);
await press();ok('もう一度押すと、解除する',[await now(),await count()-n0],[['false',3,false],2]);
await put(14,1,'残る');await put(14,2,'消える');await click(14,1);await key('ArrowRight',8);const n1=await count();await press();ok('中身が消えるなら、先に確かめる',[await now(),await raw(`document.getElementById('notice').children[1].textContent`)],[['false',3,true],'結合すると、残るのは左上の B15 だけです。結合したあとでも、取り消せば戻ります。中身が消えるセルC15']);await shot('merge-ask');
await enter();ok('Enterは、やめる',[await now(),await count()-n1],[['false',3,false],0]);
await press();await key('Tab');await enter();ok('「結合」で結合する',[await now(),await ev(`[__i.sheet.get(14,1),__i.sheet.get(14,2)]`),await ev('document.activeElement.id')],[['true',4,false],['残る',null],'editor']);await shot('merge-button');
while(await count()>n0)await key('z',2);ok('全部取り消せる',[await now(),await ev(`__i.sheet.get(14,2)`)],[['false',3,false],null])}
// 結合のコピー、切り取り、行の追加。警告は出さずに、文だけを受け取る
{const merges=()=>ev(`[...__i.sheet.merges.list].map(m=>Object.values(m).join()).sort()`),before=await merges(),undoAll=async()=>{await key('z',2);return JSON.stringify(await merges())===JSON.stringify(before)};
await raw(`(window.__alert=window.alert,window.__said=[],window.alert=t=>__said.push(t),null)`);const said=()=>raw(`__said.splice(0).map(t=>t.slice(0,12))`);
await click(2,2);await clip('copy');await click(10,1);await clip('paste');ok('結合をコピーして貼る',[(await merges()).includes('10,1,12,3'),await ev(`__i.sheet.get(10,1)`),await where()],[true,'直した',[10,1,10,1,12,3]]);await shot('merged-pasted');ok('取り消し1回で戻る',await undoAll(),true);
await click(2,2);await clip('cut');await click(10,1);await clip('paste');ok('結合を切り取って貼る',[(await merges()).includes('10,1,12,3'),(await merges()).includes('1,1,3,3'),await ev(`__i.sheet.get(1,1)`)],[true,false,null]);ok('切り取りも1回で戻る',[await undoAll(),await ev(`__i.sheet.get(1,1)`)],[true,'直した']);
await click(2,2);await clip('copy');await click(4,3);await clip('paste');await click(4,2);await clip('paste');ok('一部だけに重なるなら、断る',[await said(),await merges()],[['結合したセルの一部だけに','結合したセルの一部だけに'],before]);
{const q=JSON.parse(await ev(`JSON.stringify(__i.view.rect(0,2))`));await mouse('mousePressed',q.x+50,await ev(`__i.view.top+12`));await mouse('mouseReleased',q.x+50,await ev(`__i.view.top+12`))}await clip('cut');ok('列の切り取りも、結合が切れるなら断る',await said(),['結合したセルの一部だけを']);
await click(2,2);await clip('paste','1つ');ok('1つの文字は、結合の左上に入る',[await merges(),await ev(`__i.sheet.get(1,1)`)],[before,'1つ']);await undoAll();
await ev(`(__s.selectLines('row',2),__i.splice('row',1),__i.paint(),null)`);ok('途中に行を足すと、結合が広がる',(await merges()).includes('1,1,4,3'),true);await shot('merged-inserted');ok('追加も1回で戻る',await undoAll(),true);
await raw(`(window.alert=window.__alert,null)`)}
console.log('結合が2000個あるときの描画（ミリ秒、200回の中央値）',await ev(`(()=>{for(let i=0;i<2000;i++)__i.sheet.merges.add({top:100+i,left:0,bottom:100+i,right:3});const v=__i.view,o=[];for(let i=0;i<200;i++){v.scroller.scrollTo(0,2600+i*200);const t=performance.now();v.draw();o.push(performance.now()-t)}v.scroller.scrollTo(0,0);return o.sort((a,b)=>a-b)[100].toFixed(2)})()`));
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 文字のはみ出し：文字のある列と、消えた縦の線を、描いた点から調べる
{const M=(name,more)=>ev(`(__h.run({name:'${name}',sheet:__i.sheet.id,...${JSON.stringify(more)}}),__i.refresh(),__i.paint(),null)`),R=(top,left,bottom,right)=>({top,left,bottom,right});
await ev(`(__i.addSheet(),null)`);await landed();await raw(`__i.view.scroller.scrollTo(0,0)`);
const long='とても長い文字なので、隣のセルの上まで続きます',mid='両側へ同じだけはみ出す',cells=list=>ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:${JSON.stringify(list)}.map(([r,c,v])=>[r,c,makeCellX(v)])}),__s.moveTo(14,0),__i.refresh(),__i.paint(),null)`);
// その行で、文字の点がある列。lines は、右の端の線が消えた列
const inked=(r,from=0,to=7)=>ev(`(()=>{__i.paint();const v=__i.view,s=devicePixelRatio,o=[];for(let c=${from};c<=${to};c++){const q=v.rect(${r},c),x=Math.max(q.x+2,48),d=v.g.getImageData(x*s,(q.y+2-v.top)*s,(q.x+q.w-3-x)*s,(q.h-5)*s).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+1]<130)n++;if(n)o.push(c)}return o.join()})()`);
const open=(r,to=6)=>ev(`(()=>{__i.paint();const v=__i.view,s=devicePixelRatio,o=[];for(let c=0;c<=${to};c++){const q=v.rect(${r},c);if([...v.g.getImageData((q.x+q.w-1)*s,(q.y+2-v.top)*s,1,1).data].slice(0,3).join()==='255,255,255')o.push(c)}return o.join()})()`);
await cells([[0,0,long],[1,0,long],[1,2,1],[2,4,long],[3,4,mid],[4,0,long],[5,1,123456789012],[6,0,long],[7,0,long],[8,4,long],[9,4,mid],[9,5,'壁']]);
await M('setStyle',{range:R(2,4,2,4),style:{align:'right'}});await M('setStyle',{range:R(3,4,3,4),style:{align:'center'}});await M('setStyle',{range:R(9,4,9,4),style:{align:'center'}});
await M('setStyle',{range:R(5,1,5,1),style:{format:'#,##0.00'}});await M('mergeCells',{range:R(6,1,7,2)});await M('mergeCells',{range:R(8,4,8,5)});await M('setStyle',{range:R(4,1,4,1),style:{fill:'#fff2cc'}});
ok('左寄せは右へはみ出し、線が消える',[await inked(0),await open(0)],['0,1,2,3','0,1,2']);
ok('中身のある所の手前で止まる',[await inked(1),await open(1)],['0,1,2','0']);
ok('右寄せは左へ、中央は両側へ',[await inked(2),await open(2),await inked(3),await open(3)],['1,2,3,4','1,2,3','3,4,5','3,4']);
ok('片側だけがふさがれた中央',[await inked(9),await open(9)],['3,4,5','3']);
ok('塗った隣の上にも出て、塗りは残る',[await inked(4),await ev(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(4,1);return[...v.g.getImageData((q.x+5)*s,(q.y+1-v.top)*s,1,1).data].slice(0,3).join()})()`)],['0,1,2,3','255,242,204']);
ok('数と、結合と、結合の手前では、はみ出さない',[await inked(5),await inked(6),await inked(7),await inked(8)],['1','0','0','4,5']);await shot('spread');
await ev(`(__s.select({top:0,left:0,bottom:3,right:4}),__i.refresh(),null)`);await shot('spread-selected');
// 編集中は、もとの長い文字を隣に残さない
await click(0,0);await type('短');ok('編集中は、はみ出した文字を描かない',await inked(0,1),'');await shot('spread-editing');await key('Escape');ok('取りやめると、また出る',await inked(0,1),'1,2,3');
await click(0,1);await type('壁');await key('Enter');await raw(`new Promise(r=>setTimeout(r,500))`);ok('隣に打つと、そこで切れる',await inked(0),'0,1');await key('z',4);ok('取り消すと戻る',await inked(0),'0,1,2,3');
// 画面の外から始まる文字。スクロールしない絵と、文字の位置が同じ
await ev(`(__s.moveTo(14,2),__i.refresh(),null)`);
const strip=()=>raw(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(0,2);v.draw();return[...v.g.getImageData(q.x*s,(q.y-v.top)*s,(q.w-1)*s,(q.h-2)*s).data].join()})()`),still=await strip();
await raw(`(()=>{const v=__i.view;v.scroller.scrollTo(v.sheet.colInfo.startOf(2),0);__i.refresh()})()`);ok('左の外から入ってくる文字',[await strip()===still,await inked(0,2,4)],[true,'2,3']);await shot('spread-scrolled');
await raw(`(__i.view.scroller.scrollTo(0,0),null)`);await cells([[10,12,long]]);await M('setStyle',{range:R(10,12,10,12),style:{align:'right'}});
await raw(`(()=>{const v=__i.view;v.scroller.scrollTo(Math.max(0,v.sheet.colInfo.startOf(12)-v.scroller.clientWidth+46),0);__i.refresh()})()`);ok('右の外から入ってくる文字',await ev(`(()=>{__i.paint();const v=__i.view,s=devicePixelRatio,q=v.rect(10,11),d=v.g.getImageData((q.x+2)*s,(q.y+2-v.top)*s,(q.w-6)*s,(q.h-5)*s).data;for(let i=0;i<d.length;i+=4)if(d[i+1]<130)return true;return false})()`),true);
// 見えている行の全部が、はみ出すとき。はみ出しを止めたときと、交互に測る
console.log('文字がはみ出す表の描画（ミリ秒、200回の中央値）',await raw(`(()=>{const cells=[];for(let r=0;r<10000;r++)for(let c=0;c<100;c+=4)cells.push([r,c,makeCellX('${long}'+r)]);__h.run({name:'setCells',sheet:__i.sheet.id,cells});__i.refresh();const v=__i.view,real=v.spread,out={あり:[],なし:[]};for(let i=0;i<400;i++){const on=i%2;v.spread=on?real:()=>null;v.scroller.scrollTo((i>>1)*20,(i>>1)*1200);const t=performance.now();v.draw();out[on?'あり':'なし'].push(performance.now()-t)}v.spread=real;v.scroller.scrollTo(0,0);return JSON.stringify(out,(k,a)=>Array.isArray(a)?a.sort((x,y)=>x-y)[100].toFixed(2):a)})()`));
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 文字の大きさ、斜体、下線：道具とキー、行の高さ、編集欄
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__h.undos.splice(0,50),__i.view.scroller.scrollTo(0,0),null)`);const undos=()=>raw(`__h.undos.length`),press=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=size]').getBoundingClientRect();return[q.left+10,q.top+10]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(l=>l.textContent==='${label}').getBoundingClientRect();return[q.left+10,q.top+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},tall=r=>raw(`__i.sheet.rowInfo.sizeOf(${r})`),style=()=>raw(`(({italic,underline,fontSize})=>[italic,underline,fontSize])(__i.sheet.styleAt(__s.active.row,__s.active.col))`);
// 1行に描いてある、文字の点の高さ
const inkTall=(r,c)=>ev(`(async()=>{for(let i=0;i<300;i++){__i.paint();if(!__i.view.isRippling)break;await new Promise(requestAnimationFrame)}const v=__i.view,s=devicePixelRatio,q=v.rect(${r},${c});v.draw();const d=v.g.getImageData((q.x+4)*s,(q.y+4-v.top)*s,(q.w-8)*s,(q.h-10)*s);let a=1e9,b=-1;for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++)if(d.data[(y*d.width+x)*4]<200){a=Math.min(a,y);b=Math.max(b,y)}return(b-a+1)/s})()`);
await click(1,1);await type('見出し');await key('Enter');await click(1,1);await click(8,8);const small=await inkTall(1,1);await click(1,1);const n=await undos();await press();ok('大きさのメニュー',await raw(`[...document.getElementById('menu').children].filter(l=>l.getAttribute('aria-checked')==='true').map(l=>l.textContent).join()`),'11');await shot('text-menu');await pick('24');
ok('行が高くなる',[await style(),await tall(1),await tall(2),await undos()-n],[[false,false,24],49,26,1]);await click(8,8);const large=await inkTall(1,1);ok('文字が大きく描かれる',large/small>1.8&&large/small<2.6||[small,large],true);
await click(1,1);await key('i',2);await key('u',4);ok('Ctrl+I と Cmd+U',await style(),[true,true,24]);await key('u',2);ok('もう一度で消える',await style(),[true,false,24]);await key('u',2);
await key('F2');ok('編集欄も同じ大きさと書体',await raw(`(()=>{const c=getComputedStyle(__i.editor);return[Math.round(parseFloat(c.fontSize)*10)/10,c.fontStyle,c.textDecorationLine,__i.editor.offsetHeight]})()`),[30.5,'italic','underline',48]);await shot('text-edit');const held=await raw(`(()=>{const e=new KeyboardEvent('keydown',{key:'u',ctrlKey:true,bubbles:true,cancelable:true});__i.editor.dispatchEvent(e);return e.defaultPrevented})()`);ok('打っている間も、ブラウザのCtrl+Uを止める',held,true);await key('Escape');
await ev(`(__i.setSizes('row',[[1,30]]),__i.refresh(),null)`);await press();await pick('36');ok('手で決めた高さは、変えない',await tall(1),30);{const q=await ev(`(()=>{const q=__i.view.rect(2,0);return[20,q.y]})()`);for(const c of[1,2]){await mouse('mousePressed',...q,{clickCount:c});await mouse('mouseReleased',...q,{clickCount:c})}}ok('境目のダブルクリックで、文字に合う',await tall(1),71);
await click(1,1);await type('長い見出しの文字');await key('Enter');await shot('text');for(let i=0;i<9;i++)await key('z',4);ok('取り消すと、高さも戻る',[await tall(1)],[26]);
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 折り返しと上下の寄せ：セルの中の改行、行の高さ、描く場所、編集欄、数式バー
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__h.undos.splice(0,50),__i.view.scroller.scrollTo(0,0),null)`);
const tall=r=>raw(`__i.sheet.rowInfo.sizeOf(${r})`),cell=(r,c)=>raw(`__i.sheet.get(${r},${c})`),both=()=>raw(`[__i.editor.value,__i.bar.value,document.activeElement.id]`),pressBox=async find=>{const q=await ev(`(()=>{const q=(${find}).getBoundingClientRect();return[q.left+10,q.top+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},press=(name='size')=>pressBox(`__tool('[data-tool=${name}]')`),pick=label=>pressBox(`[...document.getElementById('menu').children].find(l=>l.textContent==='${label}')`);
// 文字の点がある、上と下の位置。セルの上から数える
const ink=(r,c)=>ev(`(async()=>{for(let i=0;i<300;i++){__i.paint();if(!__i.view.isRippling)break;await new Promise(requestAnimationFrame)}const v=__i.view,s=devicePixelRatio,q=v.rect(${r},${c});v.draw();const d=v.g.getImageData((q.x+4)*s,(q.y+2-v.top)*s,(q.w-8)*s,(q.h-5)*s);let a=1e9,b=-1;for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++)if(d.data[(y*d.width+x)*4]<200){a=Math.min(a,y);b=Math.max(b,y)}return[a/s+2,b/s+2]})()`);
await click(1,1);await type('一行目');await key('Enter',1);ok('打っている途中のAlt+Enterで改行',[await both(),JSON.parse(await st()).mode,JSON.parse(await st()).a],[['一行目\n','一行目\n','editor'],'type',[1,1]]);await type('二行目');ok('編集欄が、下へ広がる',await raw(`[__i.editor.offsetHeight,__i.editor.scrollTop]`),[45,0]);await shot('wrap-edit');
await key('Enter');ok('確定すると、行が高くなる',[await cell(1,1),await tall(1),await raw(`__i.sheet.styleAt(1,1).wrap`),JSON.parse(await st()).a],['一行目\n二行目',46,true,[2,1]]);
await click(8,8);{const[a,b]=await ink(1,1);ok('2行に描く',b-a>28&&b-a<40||[a,b],true)}
await click(1,1);await key('F2');await key('ArrowUp');ok('編集中の↑は、欄の中を動く',[JSON.parse(await st()).a,await raw(`__i.editor.selectionStart<4`)],[[1,1],true]);await key('Escape');
await pressAt('formula',300);await key('ArrowDown');await key('End');await key('Enter',1);await type('三');ok('数式バーでも改行できる',await both(),['一行目\n二行目\n三','一行目\n二行目\n三','formula']);await shot('wrap-bar');ok('数式バーは、行の途中で止まらない',await raw(`Math.abs(__i.bar.scrollTop-__i.bar.clientHeight*2)<=1`),true);await key('Enter');ok('高さが合う',[await tall(1),await cell(1,1)],[66,'一行目\n二行目\n三']);
await click(3,1);await type('折り返して見せる、少し長い文字です');await key('Enter');await click(3,1);const n=await raw(`__h.undos.length`);await press();ok('大きさのメニューに、縮めて表示がある',await raw(`document.getElementById('menu').lastChild.textContent`),'縮めて表示');await shot('wrap-menu');await key('Escape');await press('wrap');ok('折り返すと、行が高くなる',[await tall(3),await raw(`__h.undos.length`)-n],[66,1]);await shot('wrap');
await key('F2');ok('編集欄も、同じ所で折り返す',await raw(`[__i.editor.scrollHeight<=__i.editor.clientHeight,__i.editor.offsetHeight]`),[true,65]);await key('Escape');
await ev(`(__i.setSizes('col',[[1,300]]),__i.refresh(),null)`);ok('列を広げると、低くなる',await tall(3),26);await key('z',4);ok('取り消すと戻る',await tall(3),66);
// 上下の寄せ
await click(5,1);await type('寄せ');await key('Enter');await ev(`(__i.setSizes('row',[[5,100]]),__i.refresh(),null)`);const seen={};for(const v of['下','上','中']){if(v!=='下'){await click(5,1);await press({上:'top',中:'middle'}[v])}await click(8,8);seen[v]=await ink(5,1);await click(5,1);await key('F2');const at=await raw(`parseFloat(getComputedStyle(__i.editor).paddingTop)`);ok(`編集欄も${v}に寄せる`,at,{上:3,中:40,下:77}[v]);await key('Escape')}
// 縮めて表示：文字も数も中に収まり、隣へはみ出さない。入るものは小さくしない。折り返しとは、どちらか1つ
{const sizes=()=>raw(`(()=>{const v=__i.view,g=v.g,real=g.fillText,out={};g.fillText=function(t,...a){out[t]=[parseFloat(g.font.match(/([\\d.]+)px/)[1]),g.measureText(t).width];return real.call(g,t,...a)};__i.paint();g.fillText=real;return out})()`),room=await raw(`__i.view.rect(7,5).w-12`);
await ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:[[7,5,makeCellX('縮めないと入らない、長い文字です')],[8,5,makeCellX(123456789012345)],[9,5,makeCellX('短い')]]}),__i.refresh(),null)`);const was=await sizes();
for(const r of[7,8,9]){await click(r,5);await press();await pick('縮めて表示')}await click(12,8);const now=await sizes(),word='縮めないと入らない、長い文字です';
ok('縮める前は、もとの大きさ',[was[word][0],was[word][1]>room],[14,true]);ok('縮めて、中に収まる',[now[word][0]<14,now[word][1]<=room,now['短い'][0]],[true,true,14]);ok('数も、#にせずに縮める',Object.keys(now).filter(t=>/^#+$/.test(t)||t==='123456789012345'||/E\+/.test(t)).every(t=>!t.startsWith('#')&&now[t][1]<=room),true);await shot('shrink');
await click(7,5);await press('wrap');ok('折り返すと、縮めない',[await raw(`(s=>[s.wrap,s.shrink])(__i.sheet.styleAt(7,5))`),await tall(7)>26],[[true,false],true]);await key('z',4);ok('取り消すと、縮めるに戻る',await raw(`(s=>[s.wrap,s.shrink])(__i.sheet.styleAt(7,5))`),[false,true])}
// 縦書き：1文字ずつ下へ積み、行が高くなる。「ー」は向きが変わり、改行は左の行へ
{await ev(`(__h.run({name:'setCells',sheet:__i.sheet.id,cells:[[0,6,makeCellX('データ（一）、\\n次の行')],[2,6,makeCellX(1234)]]}),__i.refresh(),null)`);for(const r of[0,2]){await click(r,6);await press('vertical')}await click(4,7);
const marks=await raw(`(()=>{const v=__i.view,g=v.g,real=g.fillText,out=[],q=v.rect(0,6),k=v.canvas.width/v.canvas.clientWidth;g.fillText=function(t,...a){const m=g.getTransform();if(Math.abs(m.b)>.01||/^[デタ次のー]$/.test(t))out.push([t,Math.round(m.e/k-q.x),Math.round(m.f/k-(q.y-v.top)),Math.abs(m.b)>.01]);return real.call(g,t,...a)};__i.paint();g.fillText=real;return out})()`);const of=s=>marks.find(([t])=>t===s);
ok('縦に積む',[of('デ')[1]===of('タ')[1],of('デ')[2]<of('ー')[2]&&of('ー')[2]<of('タ')[2],of('ー')[3],of('デ')[3],of('次')[1]<of('デ')[1],of('次')[2]===of('デ')[2],marks.filter(m=>m[3]).map(m=>m[0]).join('')],[true,true,true,false,true,true,'ー（）']);ok('縦書きで、行が高くなる',[await tall(0),await tall(2)],[16*7+6,16*4+6]);await shot('vertical');for(let k=0;k<3;k++)await key('z',4);ok('取り消すと、もとの高さ',await tall(0),26)}
ok('上、中、下の順に描く',seen.上[1]<30&&seen.中[0]>35&&seen.中[1]<65&&seen.下[0]>70||seen,true);await shot('valign');
// 画面の下の端では、欄の中で送る
await ev(`(()=>{const r=Math.min(__i.view.seen().at(-1).bottom-1,60);__s.moveTo(r,3);__i.view.reveal(__s.active);__i.refresh()})()`);await type('1');for(let i=0;i<12;i++){await key('Enter',1);await type('2')}ok('下の端より下へは、広がらない',await raw(`(()=>{const q=__i.editor.getBoundingClientRect();return[q.bottom<=__i.view.bottom+1,__i.editor.scrollTop>0]})()`),[true,true]);await shot('wrap-bottom');await key('Escape');
await ev(`(__i.deleteSheet(),null)`);await landed()}
// マイナスの赤と▲、会計の形、文字の表示形式
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__h.undos.splice(0,50),__i.view.scroller.scrollTo(0,0),null)`);const pressBox=async find=>{const q=await ev(`(()=>{const q=(${find}).getBoundingClientRect();return[q.left+10,q.top+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)},pick=async label=>{await pressBox(`__tool('[data-tool=format]')`);await pressBox(`[...document.getElementById('menu').children].find(l=>l.textContent==='${label}')`)};
// セルの中の、赤い点の数と、点のある左右の端
const dots=(r,c)=>ev(`(async()=>{for(let i=0;i<300;i++){__i.paint();if(!__i.view.isRippling)break;await new Promise(requestAnimationFrame)}const v=__i.view,s=devicePixelRatio,q=v.rect(${r},${c});v.draw();const d=v.g.getImageData((q.x+3)*s,(q.y+3-v.top)*s,(q.w-6)*s,(q.h-6)*s);let red=0,a=1e9,b=-1;for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++){const i=(y*d.width+x)*4;if(d.data[i]>200&&d.data[i+1]<120)red++;if(d.data[i+1]<150){a=Math.min(a,x);b=Math.max(b,x)}}return[red>5,Math.round(a/s+3),Math.round(b/s+3)]})()`);
await click(1,1);await type('-1234');await key('Enter');await type('1234');await key('Enter');await click(1,1);await key('ArrowDown',8);await pick('赤いマイナス');await click(8,8);ok('マイナスだけが赤い',[(await dots(1,1))[0],(await dots(2,1))[0],await raw(`__i.sheet.textAt(1,1)`)],[true,false,'-1,234']);
await click(1,1);await pick('▲のマイナス');await click(8,8);ok('▲が付き、赤くない',[await raw(`__i.sheet.textAt(1,1)`),(await dots(1,1))[0]],['▲ 1,234',false]);await click(1,1);ok('道具に名前が出る',await raw(`__tool('[data-tool=format]').textContent`),'▲のマイナス');
await click(4,1);await type('-1234');await key('Enter');await ev(`(__s.moveTo(4,1),__i.setStyle({format:'_ "¥"* #,##0_ ;_ "¥"* -#,##0_ ;_ "¥"* "-"_ ;_ @_ '}),__s.moveTo(8,8),__i.refresh(),null)`);{const[,a,b]=await dots(4,1);ok('会計の形は、円の記号が左、数が右',a<16&&b>85||[a,b],true)}
await click(5,1);await pick('文字');await type('001');await key('Enter');ok('文字のセルでは、0が消えない',await raw(`[__i.sheet.get(5,1),__i.sheet.textAt(5,1)]`),['001','001']);await shot('minus');
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 止まっているマウスの下に開いたメニューは、キーで選んだ項目を変えない。動かせば、マウスで選べる
{const q=await ev(`(()=>{__i.openStyleMenu();const q=document.querySelector('#menu').children[4].getBoundingClientRect();__i.menu.close();return[q.left+30,q.top+8]})()`),chosen=()=>raw(`document.querySelector('#menu .chosen')?.textContent??null`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await raw(`(__i.openStyleMenu(),null)`);const first=await chosen();await mouse('mouseMoved',...q,{button:'none',buttons:0});await new Promise(r=>setTimeout(r,200));ok('動いていないマウスでは、選び直さない',[first,await chosen()],['太字','太字']);await mouse('mouseMoved',q[0],q[1]+1,{button:'none',buttons:0});ok('動かすと、マウスの下の項目',await chosen(),'文字の色…');await key('Escape')}
// 条件付き書式：塗りと文字の色が、値を変えるとすぐ変わる。本物の DOMParser でも読める
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__h.undos.splice(0,50),__i.view.scroller.scrollTo(0,0),null)`);const at=(r,c)=>ev(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(${r},${c});__i.paint();return[...v.g.getImageData((q.x+4)*s,(q.y+5-v.top)*s,1,1).data].slice(0,3).join()})()`);
await click(1,1);await type('5');await key('Enter');await type('20');await key('Enter');await raw(`(__h.run({name:'setRules',sheet:__i.sheet.id,rules:[{kind:'cell',op:'>',values:['=10'],ranges:[{top:0,left:1,bottom:9,right:1}],style:{fill:'#ffc7ce',color:'#9c0006',bold:true}}]}),__i.refresh(),null)`);
ok('合うセルだけが塗られる',[await at(1,1),await at(2,1)],['255,255,255','255,199,206']);await click(1,1);await type('30');await key('Enter');await new Promise(r=>setTimeout(r,700));ok('値を変えると、塗りも変わる',await at(1,1),'255,199,206');await shot('conditions');await key('z',4);ok('取り消すと戻る',await at(1,1),'255,255,255');
ok('保存して、本物の DOMParser で開いても同じ',await ev(`(async()=>{const{book,losses}=await readXlsxX(await openXlsxX(writeXlsxX(__i.book).bytes));const r=book.sheets[__i.book.placeOf(__i.sheet.id)].rules;return[r.length,r[0].op,r[0].values[0],r[0].style.fill,r[0].style.bold]})()`),[1,'>','=10','#ffc7ce',true]);
{const t=await raw(`(()=>{const cells=[];for(let r=0;r<10000;r++)for(let c=0;c<5;c++)cells.push([r,c,makeCellX((r*7919+c)%5000)]);__h.run({name:'setCells',sheet:__i.sheet.id,cells});const all=[{top:0,left:0,bottom:9999,right:4}],style={fill:'#fbe8b0'};__h.run({name:'setRules',sheet:__i.sheet.id,rules:[{kind:'repeat',op:'same',ranges:all,style},{kind:'rank',op:'top',count:10,ranges:all,style},{kind:'formula',values:['=$A1>B1'],ranges:all,style}]});__i.view.layout();const time=f=>{const a=performance.now();f();return Math.round((performance.now()-a)*10)/10};const first=time(()=>__i.view.draw());const again=[];for(let i=0;i<60;i++)again.push(time(()=>__i.view.draw()));const edit=[];for(let i=0;i<5;i++){__h.run({name:'setCells',sheet:__i.sheet.id,cells:[[0,0,makeCellX(i)]]});edit.push(time(()=>__i.view.draw()))}return{最初:first,続けて:again.sort((a,b)=>a-b)[30],'1セル変えたあと':edit.sort((a,b)=>a-b)[2]}})()`);console.log('条件付き書式の描画（5万セルに3つ、ミリ秒）',JSON.stringify(t));ok('条件があっても、引っかからない',t.続けて<16&&t['1セル変えたあと']<200||t,true)}
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 罫線：描いた点の色で、線の場所と太さを調べる
{const M=(name,more)=>ev(`(__h.run({name:'${name}',sheet:__i.sheet.id,...${JSON.stringify(more)}}),__i.refresh(),__i.paint(),null)`),R=(top,left,bottom,right)=>({top,left,bottom,right}),line=(range,style)=>M('setStyle',{range,style});
await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__i.view.scroller.scrollTo(0,0),__s.moveTo(20,7),__i.refresh(),null)`);await new Promise(r=>setTimeout(r,400));
// (r,c) の右下の角から dx,dy だけ動いた点が、濃いか（1）薄いか（0）。-1 が、セルの間の線の上
const dark=(r,c,points)=>ev(`(()=>{__i.paint();const v=__i.view,s=devicePixelRatio,q=v.rect(${r+1},${c+1});return ${JSON.stringify(points)}.map(([x,y])=>+(v.g.getImageData((q.x+x)*s,(q.y+y-v.top)*s,1,1).data[1]<130)).join('')})()`);
const down=(from,to)=>Array.from({length:to-from+1},(_,i)=>[-40,from+i]),across=(from,to)=>Array.from({length:to-from+1},(_,i)=>[from+i,-10]);
const grid=(kind)=>({lineTop:kind,lineRight:kind,lineBottom:kind,lineLeft:kind});
await line(R(1,1,1,1),{lineBottom:'thin',lineRight:'medium'});await line(R(1,3,1,3),{lineBottom:'thick',lineRight:'double'});
ok('細い線は1、中くらいは2、太い線は3、二重線は間が空く',[await dark(1,1,down(-4,2)),await dark(1,1,across(-4,2)),await dark(1,3,down(-4,2)),await dark(1,3,across(-4,2))],['0001000','0011000','0011100','0010100']);
await line(R(4,1,6,3),grid('thin'));await line(R(9,1,12,3),grid('medium #c00000'));await line(R(9,1,12,3),{fill:'#fff2cc'});await line(R(10,2,10,2),{lineBottom:'dashed',lineTop:'dotted'});
ok('角がつながる',[await dark(4,1,[[-2,-1],[-1,-1],[0,-1],[-1,-2],[-1,0]]),await dark(12,3,[[-2,-2],[-1,-1],[0,0]])],['11111','110']);
await M('mergeCells',{range:R(4,5,6,6)});await line(R(4,5,6,6),{...grid('thin'),fill:'#e2efda'});ok('結合の中に線は出ない',[await dark(5,5,[[-1,-10],[-40,-1]]),await dark(6,6,[[-1,-10],[-40,-1]]),await dark(4,4,[[-1,-10]]),await dark(3,5,[[-40,-1]])],['00','11','1','1']);
await line(R(0,0,0,0),{lineTop:'thick',lineLeft:'thick'});ok('表の端の線は、見出しに隠れない',await ev(`(()=>{__i.paint();const v=__i.view,s=devicePixelRatio,q=v.rect(0,0);return[[0,10],[2,10],[4,10],[40,0],[40,2],[40,4]].map(([x,y])=>+(v.g.getImageData((q.x+x)*s,(q.y+y-v.top)*s,1,1).data[1]<130)).join('')})()`),'110110');
{let i=0;for(const kind of await ev(`Object.keys(LINE_KINDSX)`))await line(R(14+(i>>2),i%4*2,14+(i>>2),i++%4*2),{lineBottom:kind})}
await shot('borders');await ev(`(__s.select({top:4,left:0,bottom:11,right:3}),__i.refresh(),null)`);await shot('borders-selected');
// スクロールしても、破線の模様は表に付いて動く
const row=()=>raw(`(()=>{const v=__i.view,s=devicePixelRatio,q=v.rect(11,2);v.draw();return[...v.g.getImageData((q.x+3)*s,(q.y-2-v.top)*s,(q.w-9)*s,3*s).data].join()})()`);await line(R(10,2,10,2),{lineBottom:'dashDot'});await ev(`(__s.moveTo(20,7),__i.refresh(),null)`);const still=await row();await raw(`(__i.view.scroller.scrollTo(57,0),__i.refresh(),null)`);ok('破線は、スクロールしても流れない',await row()===still,true);await raw(`(__i.view.scroller.scrollTo(0,0),null)`);
console.log('罫線のある表の描画（ミリ秒、200回の中央値）',await raw(`(()=>{const out={};const time=name=>{const v=__i.view,o=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i*20,i*1200);const t=performance.now();v.draw();o.push(performance.now()-t)}v.scroller.scrollTo(0,0);out[name]=o.sort((a,b)=>a-b)[100].toFixed(2)};const all={top:0,left:0,bottom:9999,right:99},set=style=>__h.run({name:'setStyle',sheet:__i.sheet.id,range:all,style});set({lineTop:null,lineRight:null,lineBottom:null,lineLeft:null});time('線なし');set({lineRight:'thin',lineBottom:'thin'});time('全部に細い線');set({lineRight:'dashed',lineBottom:'dashed'});time('全部に破線');return JSON.stringify(out)})()`));
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 罫線のボタン：メニューで種類と色を選び、続けて引く
{await ev(`(__i.addSheet(),null)`);await landed();await raw(`(__i.view.scroller.scrollTo(0,0),__s.select({top:1,left:1,bottom:3,right:2}),__i.refresh(),null)`);
const press=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=lines]').getBoundingClientRect();return[q.x+10,q.y+10]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[m.getAttribute('aria-label'),m.querySelector('.chosen')?.textContent??null,...[...m.children].slice(-2).map(x=>x.textContent)]})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent===${JSON.stringify(label)}).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const of=(r,c)=>ev(`(({lineTop,lineRight,lineBottom,lineLeft})=>[lineTop,lineRight,lineBottom,lineLeft].join())(__i.sheet.styleAt(${r},${c}))`),undos=()=>ev('__h.undos.length');
const chord=async(k,code,vk,mod)=>{const o={key:k,code,windowsVirtualKeyCode:vk,modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
// 取り消しは100回分までなので、上限に届いていると、増えた数を数えられない。先に古いものを捨てる
await raw(`(__h.undos.splice(0,50),null)`);const before=await undos();await press();ok('罫線のメニュー',await menu(),['罫線','格子','種類：細い線…','色：自動…']);await shot('lines-menu');await press();ok('もう一度押すと閉じる',await menu(),null);
await press();await pick('格子');ok('格子',[await of(1,1),await of(3,2),await of(0,1),await undos()-before,await menu()],['thin,thin,thin,thin','thin,thin,thin,thin',',,,',1,null]);
await press();await pick('種類：細い線…');ok('種類を選ぶ',(await menu()).slice(0,2),['線の種類','細い線']);await shot('lines-kinds');await pick('太い線');ok('選ぶと、罫線のメニューに戻る',await menu(),['罫線','格子','種類：太い線…','色：自動…']);
await pick('色：自動…');await pick('赤');ok('色も選べる',await menu(),['罫線','格子','種類：太い線…','色：赤…']);await pick('外枠');ok('選んだ種類と色で引かれる',[await of(1,1),await of(2,2)],[/#[0-9a-f]{6}/.exec(await of(1,1))?.[0]].flatMap(c=>[`thick ${c},thin,thin,thick ${c}`,`thin,thick ${c},thin,thin`]));
await click(12,5);await shot('lines-drawn');ok('ボタンの下の線は、選んだ色',await ev(`document.querySelector('[data-tool=lines] .swatch').style.background!==''`),true);
await ev(`(__s.select({top:1,left:1,bottom:3,right:2}),__i.refresh(),null)`);await chord('_','Minus',189,2+8);ok('Ctrl+Shift+_ で消える',[await of(1,1),await of(3,2)],[',,,',',,,']);await key('z',4);ok('取り消すと戻る',(await of(2,2)).startsWith('thin,thick'),true);
await click(6,1);await chord('&','Digit7',55,2+8);ok('Ctrl+Shift+& で外枠',(await of(6,1)).split(',').every(l=>l.startsWith('thick #')),true);
await click(8,1);await chord('1','Digit1',49,4);await pick('罫線…');ok('書式のメニューからも開ける',(await menu())?.[0],'罫線');await key('ArrowDown');await key('ArrowDown');await key('ArrowDown');await key('ArrowDown');await key('Enter');ok('キーだけで下の線',(await of(8,1)).split(',').map(l=>l!=='').join(),'false,false,true,false');
await raw(`(__i.pen='thin',null)`);await ev(`(__i.deleteSheet(),null)`);await landed()}
// 並べ替え：ボタン、範囲と見出しの見つけ方、キーだけの操作、取り消し
{await ev(`(__i.addSheet(),null)`);await landed();await click(0,0);
for(const r of[['店','額','倍'],['あ','300','=B2*2'],['い','100','=B3*2'],['う','200','=B4*2'],['計','=SUM(B2:B4)','']]){for(let c=0;c<3;c++){await type(r[c]);await key(c<2?'Tab':'Enter')}}
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent+(x.getAttribute('aria-checked')==='true'?'✓':''))})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent.includes(${JSON.stringify(label)})).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const tool=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=sort]').getBoundingClientRect();return[q.x+8,q.y+8]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const table=()=>ev(`[0,1,2,3,4].map(r=>[0,1,2].map(c=>__i.sheet.textAt(r,c)).join()).join(' ')`),before=await table();
await click(2,1);await tool();ok('並べ替えのメニュー',await menu(),['A2:C4 を、「額」の昇順（小さい順）','A2:C4 を、「額」の降順（大きい順）','1行目は見出し（動かさない）✓','フィルター（見出しの印から絞る）']);await shot('sort-menu');
await pick('昇順');ok('昇順',await table(),'店,額,倍 い,100,200 う,200,400 あ,300,600 計,600,');ok('選んだ所は変わらない',JSON.parse(await st()).a,[2,1]);await shot('sorted');
await key('z',4);ok('取り消し1回で戻る',await table(),before);
await click(2,1);await tool();await pick('見出し');ok('見出しの印を外すと、1行目も入る',(await menu())?.[0],'A1:C4 を、B列の昇順（小さい順）');await key('Escape');
await key('1',4);for(let i=0;i<20&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='並べ替え…';i++)await key('ArrowDown');await key('Enter');await key('ArrowDown');await key('Enter');ok('キーだけで降順',await table(),'店,額,倍 あ,300,600 う,200,400 い,100,200 計,600,');
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 条件付き書式：付ける、直す、強さ、消す、範囲から外す。見本、理由、キーだけの操作
{await ev(`(__i.addSheet(),null)`);await landed();const wait=ms=>new Promise(r=>setTimeout(r,ms));
for(const[r,t]of['額','300','100','200','400'].entries()){await click(r,1);await type(t);await key('Enter')}
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent)})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent.startsWith(${JSON.stringify(label)})).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(50)};
const tool=async()=>{const q=await ev(`(()=>{const q=__tool('[data-tool=fill]').getBoundingClientRect();return[q.x+8,q.y+8]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await pick('条件で色を変える')};
const select=()=>ev(`(__s.select({top:1,left:1,bottom:4,right:1}),__i.refresh(),null)`),undos=()=>raw(`(__h.undos.length>50&&__h.undos.splice(0,40),__h.undos.length)`);
const form=()=>raw(`(()=>{const n=document.getElementById('notice');return[n.open,n.querySelector('h2').textContent,n.querySelector('[role=alert]')?.textContent]})()`);
const set=(name,value)=>raw(`(()=>{const f=document.querySelector('#notice [name=${name}]');f.value=${JSON.stringify(value)};f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
const press=async label=>{await raw(`[...document.querySelectorAll('#notice button')].find(b=>b.textContent==='${label}').click()`);await wait(60)};
const sample=()=>raw(`(()=>{const s=getComputedStyle(document.querySelector('#notice .look'));return[s.backgroundColor,s.color,s.fontWeight]})()`);
// 描かれた塗り。文字のない、左の端の近くを見る。選んだ所には薄い色が重なるので、先に外す
const fills=async()=>{await click(0,0);await raw(`(async()=>{for(let i=0;i<100&&(i<3||__i.ripple);i++)await new Promise(requestAnimationFrame)})()`);return ev(`[1,2,3,4].map(r=>{const v=__i.view,q=v.rect(r,1),k=v.canvas.width/v.canvas.clientWidth;return[...v.g.getImageData((q.x+12)*k,(q.y-v.top+10)*k,1,1).data].slice(0,3).join()})`)};
const plain=await fills();await select();let n=await undos();
await tool();ok('条件のメニュー',await menu(),['より大きい…','より小さい…','2つの値の間…','等しい…','文字を含む…','重なる値…','上位と下位…','式で決める…']);await shot('rules-menu');
await pick('より大きい');ok('欄が出る',[await form(),await raw(`[document.activeElement.name,document.querySelector('#notice [name=ranges]').value,document.querySelector('#notice [name=second]').parentElement.offsetHeight]`)],[[true,'条件：より大きい',''],['first','B2:B5',0]]);
await key('Enter');ok('空なら、閉じずに理由',await form(),[true,'条件：より大きい','値を打ってください。']);
await send('Input.insertText',{text:'１５０'});ok('見本に、見た目が出る',await sample(),['rgb(245, 203, 198)','rgb(181, 42, 31)','400']);await set('bold','on');ok('選ぶと、見本も変わる',(await sample())[2],'700');await shot('rules-form');
await raw(`document.querySelector('#notice [name=first]').focus()`);await key('Enter');await wait(60);const pink='245,203,198',drawn=await fills();ok('条件に合うセルだけ、塗りが変わる',[drawn.map(c=>c===pink),await undos()-n],[[true,false,true,true],1]);await click(0,0);await shot('rules');
await click(1,1);await type('120');await key('Enter');ok('数を変えると、色も変わる',(await fills()).map(c=>c===pink),[false,false,true,true]);await key('z',4);
await select();await tool();ok('付いている条件が、先に並ぶ',(await menu()).slice(0,3),['150 より大きい（B2:B5）…','選んだ範囲から、1個の条件を外す','足す：より大きい…']);await pick('150 より');ok('条件ごとのメニュー',await menu(),['直す…','消す']);
await pick('直す');ok('いまの条件が、欄に入っている',await raw(`[...document.querySelectorAll('#notice :is(input,select)')].map(f=>f.value)`),['150','','>','#f5cbc6','#b52a1f','on','B2:B5']);
await set('op','between');ok('「の間」にすると、欄が増える',await raw(`document.querySelector('#notice [name=second]').parentElement.offsetHeight>0`),true);await shot('rules-between');await set('second','300');await press('決める');ok('直すと、色も変わる',(await fills()).map(c=>c===pink),[true,false,true,false]);
await select();await tool();await pick('足す：重なる値');await set('op','unique');await set('fill','#cfe0ee');await press('決める');ok('新しい条件が、強い',(await fills()).map(c=>c==='207,224,238'),[true,true,true,true]);
await select();await tool();await pick('1つだけの値');ok('2つあれば、強さを変えられる',await menu(),['直す…','消す','1つ弱くする（あとに見る）']);await pick('1つ弱く');ok('強さが入れ替わる',(await fills()).map(c=>c===pink),[true,false,true,false]);
await select();await tool();await pick('1つだけの値');await pick('消す');ok('消すと、下の条件だけになる',[(await fills()).map(c=>c===pink),await raw(`__i.sheet.rules.length`)],[[true,false,true,false],1]);
await click(1,1);await clip('copy');await click(6,1);await clip('paste');await click(6,1);ok('貼ると、条件も付く',await raw(`__i.sheet.rules.map(r=>r.ranges.map(g=>Object.values(g).join()).join(' ')).join('|')`),'1,1,4,1 6,1,6,1');await key('z',4);
await select();await tool();await pick('選んだ範囲から');ok('範囲から外す',[await fills(),await raw(`__i.sheet.rules.length`)],[plain,0]);await key('z',4);ok('取り消しで戻る',await raw(`__i.sheet.rules.length`),1);
// キーだけ
await select();n=await undos();await key('1',4);for(let i=0;i<20&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='条件付き書式…';i++)await key('ArrowDown');await key('Enter');for(let i=0;i<20&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='足す：より小さい…';i++)await key('ArrowDown');await key('Enter');await wait(50);await send('Input.insertText',{text:'=B$3+1'});await key('Enter');await wait(60);
ok('キーだけで付ける',[await raw(`[__i.sheet.rules.length,__i.sheet.rules[0].op,__i.sheet.rules[0].values[0],document.activeElement.id]`),await undos()-n],[[2,'<','=B$3+1','editor'],1]);await select();await tool();await pick('=B$3');await pick('直す');await key('Escape');await wait(50);ok('Escでやめる',[(await form())[0],await undos()-n],[false,1]);
await ev(`(__i.deleteSheet(),null)`);await landed()}
// 見出しの固定：付け方、4つの枠の絵、押す所、送りながらの選択、編集欄、はみ出し、浮かぶもの、取りやめ
{await ev(`(__i.addSheet(),null)`);await landed();const wait=ms=>new Promise(r=>setTimeout(r,ms));
await ev(`(()=>{const c=[];for(let r=0;r<200;r++)for(let k=0;k<30;k++)c.push([r,k,makeCellX(r===0?'列'+k:k===0?'行'+r:r*100+k)]);__h.run({name:'setCells',sheet:__i.sheet.id,cells:c});__h.run({name:'setStyle',sheet:__i.sheet.id,range:{top:0,left:0,bottom:0,right:29},style:{fill:'#fbe8b0'}});__i.refresh()})()`);
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent+(x.getAttribute('aria-checked')==='true'?'✓':''))})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent.startsWith(${JSON.stringify(label)})).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(30)};
const right=async(x,y)=>{await mouse('mousePressed',x,y,{button:'right',buttons:2});await mouse('mouseReleased',x,y,{button:'right'})},scroll=async(x,y)=>{await raw(`__i.view.scroller.scrollTo(${x},${y})`);await wait(400)};
const T=()=>raw(`__i.view.top`),frozen=()=>raw(`[__i.sheet.frozen.rows,__i.sheet.frozen.cols]`),pos=()=>raw(`[__i.view.scroller.scrollLeft,__i.view.scroller.scrollTop]`);
await click(1,1);await right(20,await T()+10);ok('左上の角の右クリックで、固定する所が選べる',await menu(),['1行目とA列を固定','1行目を固定','A列を固定','固定しない✓']);await shot('freeze-menu');
let n=await raw(`__h.undos.length`);await pick('1行目とA列を固定');ok('固定する',[await frozen(),await raw(`__h.undos.length`)-n],[[1,1],1]);
const B=()=>raw(`__i.view.bodyTop`);
// 描かれたものを、固定する前の絵と比べる。角、上、左、送られた所が、それぞれ別に送られているか
// Chromeは、画素を初めて読まれたあとに描き方を切り替え、筆や文字の端の濃さが変わる。一度読んで、描き直してから比べる
const patch=(x,y,w,h)=>raw(`(()=>{const v=__i.view,k=v.canvas.width/v.canvas.clientWidth;__i.paint();v.g.getImageData(0,0,1,1);__i.paint();return[...v.g.getImageData(${x}*k,(${y}-v.top)*k,${w}*k,${h}*k).data].join()})()`);
await ev(`(__s.moveTo(150,20),__i.refresh(),null)`);await scroll(520,2600);const b=await B();ok('送っても、固定した分は残る',[await pos(),await raw(`__i.view.panes().map(p=>Object.values(p.seen).slice(0,2).join())`)],[[520,2600],['0,0','0,6','101,0','101,6']]);await shot('freeze');
const boxes={角:[50,b+3,90,20],上:[155,b+3,380,20],左:[50,b+32,90,300],中:[155,b+32,380,300]},now={};for(const[k,v]of Object.entries(boxes))now[k]=await patch(...v);
await ev(`(()=>{const s=__i.sheet;window.__f=s.frozen;s.frozen={rows:0,cols:0};__i.view.layout()})()`);
// 送るのと描くのを、ひと続きでする。間に風景の高さが変わると、比べる所がずれる
const plain=async(left,top,box)=>{await ev('null');return raw(`(()=>{const v=__i.view,k=v.canvas.width/v.canvas.clientWidth;v.scroller.scrollTo(${left},${top});__i.paint();v.g.getImageData(0,0,1,1);__i.paint();return[...v.g.getImageData(${box[0]}*k,(${box[1]}-${b}+v.bodyTop-v.top)*k,${box[2]}*k,${box[3]}*k).data].join()})()`)};
ok('4つの枠の絵が、固定しないときの同じ所と同じ',[await plain(0,0,boxes.角)===now.角,await plain(520,0,boxes.上)===now.上,await plain(0,2600,boxes.左)===now.左,await plain(520,2600,boxes.中)===now.中],[true,true,true,true]);
await ev(`(__i.sheet.frozen=__f,__i.view.layout(),null)`);await scroll(520,2600);const c=await B();
const at=(x,y)=>raw(`Object.values(__i.view.cellAt(${x},${y}))`);ok('押した所のセル',[await at(60,c+5),await at(160,c+5),await at(60,c+40),await at(160,c+40)],[[0,0],[0,6],[101,0],[101,6]]);
await mouse('mousePressed',160,c+40);await mouse('mouseReleased',160,c+40);ok('押すと、送られた所が選べる',[JSON.parse(await st()).a,await pos()],[[101,6],[520,2600]]);
await key('ArrowUp');ok('上へ動くと、固定した所に隠れずに、送られて見える',[JSON.parse(await st()).a,await raw(`(()=>{const q=__i.view.rect(100,6);return[q.y===__i.view.bodyTop+26,q.x===46+104]})()`)],[[100,6],[true,true]]);
await key('ArrowLeft');ok('左へも同じ',[JSON.parse(await st()).a,await raw(`__i.view.rect(100,5).x`)],[[100,5],150]);
await type('77');await wait(50);const field=()=>raw(`(()=>{const q=__i.editor.getBoundingClientRect(),r=__i.view.rect(__s.active.row,__s.active.col);return[q.x-r.x,q.y-r.y,getComputedStyle(__i.editor).clipPath]})()`);ok('編集欄が、セルに重なる',await field(),[0,0,'inset(0px)']);await raw(`__i.view.scroller.scrollBy(30,10)`);await wait(300);ok('固定した所の下に入った分は、編集欄も切る',await field(),[0,0,'inset(10px 0px 0px 30px)']);await shot('freeze-editor');await key('Escape');
await scroll(520,2600);await mouse('mousePressed',160,await B()+5);await mouse('mouseReleased',160,await B()+5);await type('題');ok('固定した所の編集欄は、切れない',await field(),[0,0,'inset(0px)']);await key('Escape');
// 送られた所から上へ引くと、隠れた行を送りながら選ぶ
{const d=await B();await mouse('mousePressed',160,d+90);await mouse('mouseMoved',160,d+10);for(let i=0;i<100&&(await raw(`__s.head.row`))>92;i++)await wait(20);await mouse('mouseReleased',160,d+10);const r=JSON.parse(await st()).r;ok('固定した所まで引くと、送りながら選ぶ',[r[0]<=92&&r[0]>0,r[2],(await pos())[1]<2600],[true,103,true])}
await scroll(520,2600);{const d=await B();await mouse('mousePressed',60,d+5);await mouse('mouseMoved',300,d+90);await mouse('mouseReleased',300,d+90);ok('固定した所から引くと、またいで選べる',JSON.parse(await st()).r,[0,0,103,7])}await wait(400);await shot('freeze-select');
{const d=await T();await mouse('mouseMoved',149,d+10,{button:'none',buttons:0});ok('固定の線は、送られていてもつかめる',await raw(`JSON.stringify(__i.view.gripAt(149,${d}+10))+JSON.stringify(__i.view.gripAt(152,${d}+10))`),'{"axis":"col","n":0}{"axis":"col","n":0}')}
// はみ出した文字と、結合と、浮かぶものは、枠ごとに切れる
await scroll(0,0);await ev(`(()=>{const id=__i.sheet.id;__h.run({name:'setCells',sheet:id,cells:[[5,0,makeCellX('となりの列まで、長くはみ出している文字')],[5,1,null],[5,2,null],[5,3,null]]});__h.run({name:'setCells',sheet:id,cells:[8,9].flatMap(r=>[0,1,2].map(k=>[r,k,null]))});__h.run({name:'mergeCells',sheet:id,range:{top:8,left:0,bottom:9,right:2}});__h.run({name:'setCells',sheet:id,cells:[[8,0,makeCellX('またぐ結合')]]});__h.run({name:'addFloat',sheet:id,float:{kind:'rect',w:200,h:90,text:'またぐ図形',place:{row:11,col:0,dx:40,dy:0}}});__i.refresh()})()`).catch(e=>console.log('EXC',e.message));
await wait(300);await shot('freeze-across');const e0=await B(),left=[50,e0+130,98,250],whole=await patch(...left);await raw(`__i.view.scroller.scrollTo(60,0)`);await wait(300);await shot('freeze-across-scrolled');ok('横へ送っても、固定した側の絵は変わらない',await patch(...left)===whole,true);
{const q=await raw(`(()=>{const v=__i.view,b=v.floatArea(__i.sheet.floats[0]);return[b.x,b.y,v.bodyTop]})()`);ok('またいだ図形は、どちらの側でも押せる',await raw(`[__i.view.floatAt(${q[0]+20},${q[1]+20})!==null,__i.view.floatAt(${q[0]+130},${q[1]+20})!==null,__i.view.floatAt(${q[0]+160},${q[1]+20})!==null]`),[true,true,false]);
await mouse('mousePressed',q[0]+20,q[1]+20);await mouse('mouseMoved',q[0]+220,q[1]+60);await mouse('mouseMoved',q[0]+260,q[1]+60);await wait(50);ok('枠をまたいで動かしても、マウスに付いてくる',await raw(`(()=>{const b=__i.view.floatArea({...__i.sheet.floats[0],...__i.view.floating});return[b.x-${q[0]},b.y-${q[1]}]})()`),[240,40]);await mouse('mouseReleased',q[0]+260,q[1]+60);await key('z',4)}
// 行の見出しから。固定の中に足すと増える。シートを替えても残る
await scroll(0,0);{const d=await raw(`(()=>{const q=__i.view.rect(2,0);return q.y+10})()`);await right(20,d);await pick('見出しの固定');ok('行の見出しからは、その行まで',await menu(),['1〜3行目を固定','1行目を固定','A列を固定','1行目とA列を固定✓','固定しない']);await pick('1〜3行目');await key('+',2);await wait(50);ok('固定した中に行を足すと、増える',await frozen(),[4,0]);await key('z',2);ok('取り消しで戻る',await frozen(),[3,0])}
await ev(`(__s.moveTo(150,3),__i.refresh(),window.__say=[],window.__alert=window.alert,window.alert=t=>__say.push(t),null)`);await key('1',4);for(let i=0;i<25&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='見出しの固定…';i++)await key('ArrowDown');await key('Enter');await pick('1〜150行目');ok('入りきらない固定は、理由を出して断る',[(await raw(`__say.join()`)).slice(0,18),await frozen()],['1〜150行目とA〜C列を固定すると'.slice(0,18),[3,0]]);await raw(`(window.alert=__alert,null)`);
await scroll(0,0);await right(20,await T()+10);await pick('固定しない');ok('固定をやめる',await frozen(),[0,0]);
console.log('固定したときの描画（ミリ秒、200回の中央値）',await raw(`(()=>{const v=__i.view,o={};for(const[k,f]of[['なし',[0,0]],['1行と1列',[1,1]]]){__i.sheet.frozen={rows:f[0],cols:f[1]};v.layout();const a=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i,i*20);const t=performance.now();v.draw();v.g.getImageData(0,0,1,1);a.push(performance.now()-t)}o[k]=a.sort((x,y)=>x-y)[100].toFixed(2)}__i.sheet.frozen={rows:0,cols:0};v.scroller.scrollTo(0,0);return JSON.stringify(o)})()`));
await wait(300);await ev(`(__i.deleteSheet(),__h.undos.splice(0),null)`);await landed()}
// 行と列を隠す：見出しの右クリック、描かれるもの、矢印、押す所、となりから出す、左上の角、キーだけ
{await ev(`(__i.addSheet(),null)`);await landed();const wait=ms=>new Promise(r=>setTimeout(r,ms));
await ev(`(()=>{const c=[];for(let r=0;r<12;r++)for(let k=0;k<6;k++)c.push([r,k,makeCellX(r*10+k)]);__h.run({name:'setCells',sheet:__i.sheet.id,cells:c});__h.run({name:'setStyle',sheet:__i.sheet.id,range:{top:2,left:0,bottom:3,right:5},style:{fill:'#fbe8b0',lineBottom:'thick'}});__i.refresh()})()`);
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent)})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent.startsWith(${JSON.stringify(label)})).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(30)};
const right=async(x,y)=>{await mouse('mousePressed',x,y,{button:'right',buttons:2});await mouse('mouseReleased',x,y,{button:'right'})};
const row=n=>ev(`(()=>{const q=__i.view.rect(${n},0);return q.y+q.h/2})()`),col=n=>ev(`(()=>{const q=__i.view.rect(0,${n});return q.x+q.w/2})()`),T=()=>ev(`__i.view.top+10`),hidden=()=>raw(`['rowInfo','colInfo'].map(k=>[...__i.sheet[k]].filter(([,i])=>i.hidden).map(([n])=>n).sort((a,b)=>a-b).join())`);
const heads=async(x,t)=>{await mouse('mousePressed',x,await row(t[0]));await mouse('mouseMoved',x,await row(t[1]));await mouse('mouseReleased',x,await row(t[1]))};
const shown=()=>raw(`(()=>{const v=__i.view,g=v.g,real=g.fillText,out=[];g.fillText=(t,...a)=>{out.push(t);real.call(g,t,...a)};__i.paint();g.fillText=real;return out})()`);
await heads(20,[2,3]);await right(20,await row(3));ok('隠す項目',await menu(),['上に2行追加','2行を削除','2行を隠す','見出しの固定…']);await shot('hide-menu');await pick('2行を隠す');
ok('隠した所の次を選ぶ',[await hidden(),JSON.parse(await st()).r],[['2,3',''],[4,0,4,99]]);{const t=await shown(),values=t.slice(0,t.indexOf('A'));ok('隠した行の、値も番号も描かない',[values.includes('21'),values.includes('35'),t.filter(x=>x==='3').length,t.includes('41'),t.filter(x=>x==='5').length],[false,false,1,true,2])}
await click(1,1);await key('ArrowDown');ok('矢印は飛ばす',JSON.parse(await st()).a,[4,1]);await key('ArrowUp');ok('戻るときも',JSON.parse(await st()).a,[1,1]);await key('ArrowDown',8);ok('範囲を広げるときも',JSON.parse(await st()).r,[1,1,4,1]);await click(1,1);await key('Enter');ok('Enterも',JSON.parse(await st()).a,[4,1]);await click(0,0);await shot('hidden');
const y=await ev(`__i.view.rect(4,0).y`);ok('境目のすぐ下を押すと、見えている行',await raw(`__i.view.cellAt(60,${y}).row`),4);ok('境目をつかむと、手前の見えている行',await raw(`__i.view.gripAt(20,${y}).n`),1);
await right(20,await row(4));ok('となりの見出しから、出せる',await menu(),['上に1行追加','1行を削除','1行を隠す','隠れた2行を出す','見出しの固定…']);await pick('隠れた2行');ok('出す',await hidden(),['','']);await key('z',4);ok('取り消しで、また隠れる',await hidden(),['2,3','']);
await right(await col(0),await T());await pick('1列を隠す');ok('左の端の列も隠せる',[await hidden(),JSON.parse(await st()).r],[['2,3','0'],[0,1,9999,1]]);await shot('hidden-both');
await right(20,await T());ok('左上の角から、全部出せる',await menu(),['隠れた2行を出す','隠れた1列を出す','見出しの固定…']);await pick('隠れた1列');ok('列だけ出る',await hidden(),['2,3','']);
await ev(`(__s.select({top:0,left:0,bottom:9999,right:99}),__i.refresh(),window.__say=[],window.__alert=window.alert,window.alert=t=>__say.push(t),null)`);await right(20,await row(5));await pick('9998行を隠す');ok('全部は隠せない',[await hidden(),(await raw(`__say.join()`)).slice(0,9)],[['2,3',''],'全部を隠すことはで']);await raw(`(window.alert=__alert,null)`);
await click(5,2);await key('1',4);for(let i=0;i<25&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='行と列を隠す…';i++)await key('ArrowDown');await key('Enter');ok('キーだけのメニュー',await menu(),['1行を隠す','1列を隠す']);await key('ArrowDown');await key('Enter');ok('キーだけで列を隠す',await hidden(),['2,3','2']);
await ev(`(__i.deleteSheet(),__h.undos.splice(0),null)`);await landed()}
// フィルター：キー、印、値の一覧、探す、条件、書式と削除、消す行、取り消し
{await ev(`(__i.addSheet(),null)`);await landed();const wait=ms=>new Promise(r=>setTimeout(r,ms));
await ev(`(()=>{const c=[['店','品','額'],['あ','りんご',100],['い','みかん',250],['あ','みかん',300],['う',null,1200],['い','りんご',50]].flatMap((l,r)=>l.map((v,k)=>[r,k,v===null?null:makeCellX(v)]));__h.run({name:'setCells',sheet:__i.sheet.id,cells:c});__i.refresh()})()`);
const menu=()=>ev(`(()=>{const m=document.getElementById('menu');return m.hidden?null:[...m.children].map(x=>x.textContent+(x.getAttribute('aria-checked')==='true'?'✓':''))})()`);
const pick=async label=>{const q=await ev(`(()=>{const q=[...document.getElementById('menu').children].find(x=>x.textContent.startsWith(${JSON.stringify(label)})).getBoundingClientRect();return[q.x+20,q.y+8]})()`);await mouse('mouseMoved',...q,{button:'none',buttons:0});await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(30)};
const mark=async c=>{const q=await ev(`(()=>{const m=__i.view.filterMark(${c});return[m.x+m.size/2,m.y+m.size/2]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q)};
const away=()=>raw(`[...__i.sheet.rowInfo.filtered].join()`),isOpen=()=>raw(`document.getElementById('notice').open`),list=()=>raw(`[...document.querySelectorAll('#notice .values label')].map(l=>l.textContent+(l.firstChild.checked?'✓':'')).join()`);
const tick=async n=>{const q=await raw(`(()=>{const q=document.querySelectorAll('#notice .values input')[${n}].getBoundingClientRect();return[q.x+8,q.y+8]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(20)};
const press=async()=>{await raw(`document.querySelector('#notice footer').lastChild.click()`);await wait(30)};
await click(2,0);await key('L',4+8);ok('Cmd+Shift+Lで付く',await raw(`Object.values(__i.sheet.filter.range).join()`),'0,0,5,2');await shot('filter-on');
await mark(0);ok('印を押すと、メニューが出る',[await menu(),JSON.parse(await st()).a,await raw(`__i.drag`)],[['値の一覧から選ぶ…','条件で絞る…','昇順に並べ替える（小さい順）','降順に並べ替える（大きい順）','フィルターをなくす'],[0,0],null]);await shot('filter-menu');
await click(3,0);await mark(0);await pick('値の一覧');ok('値の一覧',[await isOpen(),await list()],[true,'全部✓,あ✓,い✓,う✓']);
await tick(0);ok('全部を外す',await list(),'全部,あ,い,う');await press();ok('1つも選ばなければ、閉じない',[await isOpen(),await raw(`document.querySelector('#notice [role=alert]').textContent`)],[true,'1つは選んでください。']);
await tick(1);await shot('filter-values');await press();ok('絞る',[await isOpen(),await away(),JSON.parse(await st()).a,await ev('document.activeElement.id')],[false,'2,4,5',[0,0],'editor']);await shot('filtered');
{const t=await raw(`(()=>{const v=__i.view,g=v.g,real=g.fillText,out=[];g.fillText=(t,...a)=>{out.push(t);real.call(g,t,...a)};__i.paint();g.fillText=real;return out})()`);ok('隠れた行の、値も番号も描かない',[t.includes('250'),t.includes('3'),t.includes('4'),t.includes('300')],[false,false,true,true])}
await click(1,0);await key('ArrowDown');ok('矢印は、隠れた行を飛ばす',JSON.parse(await st()).a,[3,0]);
await ev(`(__s.select({top:1,left:2,bottom:3,right:2}),__i.refresh(),null)`);await key('Delete');ok('Deleteは、隠れた行を消さない',await raw(`[1,2,3].map(r=>__i.sheet.get(r,2)).join()`),',250,');await key('z',4);
await key('b',4);ok('書式も、見えている行だけ',await raw(`[1,2,3].map(r=>__i.sheet.styleAt(r,2).bold).join()`),'true,false,true');await key('z',4);ok('取り消し1回で戻る',await raw(`[1,2,3].map(r=>__i.sheet.styleAt(r,2).bold).join()`),'false,false,false');
ok('コピーも、見えている行だけ',await clip('copy'),'100\n300');
await click(3,0);await key('d',4);ok('Cmd+Dは、見えているすぐ上から写す',await raw(`__i.sheet.get(3,0)`),'あ');
await mark(2);await pick('条件で絞る');await raw(`(()=>{const f=document.querySelector('#notice input');f.value='200';f.dispatchEvent(new Event('input'))})()`);await shot('filter-test');await press();ok('条件を足す',await away(),'1,2,4,5');
await key('z',4);ok('取り消しで、前の絞り方に戻る',await away(),'2,4,5');
await ev(`(__s.select({top:1,left:0,bottom:3,right:99}),__i.refresh(),null)`);await key('-',4);ok('行の削除は、見えている行だけ',[await raw(`[0,1,2,3].map(r=>__i.sheet.get(r,0)).join()`),await away()],['店,い,う,い','1,2,3']);await key('z',4);ok('取り消し1回で、行もフィルターも戻る',[await raw(`[1,2,3].map(r=>__i.sheet.get(r,0)).join()`),await away()],['あ,い,あ','2,4,5']);
await mark(1);await pick('値の一覧');await raw(`(()=>{const f=document.querySelector('#notice input');f.value='みか';f.dispatchEvent(new Event('input'))})()`);ok('探すと、見つかったものだけ',await list(),'見つかったもの全部✓,みかん✓');await key('Enter');await wait(30);ok('Enterで決める',[await isOpen(),await away()],[false,'1,2,4,5']);
await mark(1);await pick('「品」の');ok('1つの列だけやめる',await away(),'2,4,5');
await click(1,0);await type('う');await key('Enter');ok('値を変えても、すぐには隠れない',await away(),'2,4,5');await mark(0);await pick('いまの値で');ok('もう一度絞る',await away(),'1,2,4,5');
await mark(0);await pick('全部の行');ok('全部を見せる',[await away(),await raw(`__i.sheet.filter!==null`)],['',true]);
await key('1',4);for(let i=0;i<25&&(await ev(`document.querySelector('#menu .chosen')?.textContent`))!=='列の絞り込み…';i++)await key('ArrowDown');await key('Enter');ok('キーだけでも開く',(await menu())?.[0],'値の一覧から選ぶ…');await key('Escape');
await key('L',2+8);ok('もう一度押すと、なくなる',await raw(`__i.sheet.filter`),null);
await ev(`(__i.deleteSheet(),__h.undos.splice(0),null)`);await landed()}
// 検索と置き換え：開く、数、次と前、ほかのシート、1つ、全部、取り消し、よける、閉じる
{await ev(`(__i.addSheet(),null)`);await landed();const wait=ms=>new Promise(r=>setTimeout(r,ms));
await ev(`(()=>{const c=[[0,0,makeCellX('港櫂')],[1,0,makeCellX('山櫂')],[60,8,makeCellX('港の櫂')],[2,0,makeCellX(480)],[2,1,makeCellX(null,'=A3*2')]];__h.run({name:'setCells',sheet:__i.sheet.id,cells:c});__h.run({name:'addSheet',title:'次の表'});__h.run({name:'setCells',sheet:__b.lastId,cells:[[3,3,makeCellX('櫂')]]});__i.refresh()})()`);
const say=()=>raw(`document.querySelector('#find p').textContent`),box=n=>raw(`(()=>{const q=document.querySelector('#find [name=${n}]').getBoundingClientRect();return[q.x+6,q.y+6]})()`),at=()=>raw(`[__i.sheet.name===__b.sheets.at(-1).name,__s.active.row,__s.active.col].join()`),active=()=>raw(`document.activeElement.name||document.activeElement.id`);
const press=async n=>{const q=await raw(`(()=>{const q=document.querySelector('#find [data-find=${n}]').getBoundingClientRect();return[q.x+6,q.y+6]})()`);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(20)},hit=async n=>{const q=await box(n);await mouse('mousePressed',...q);await mouse('mouseReleased',...q);await wait(20)};
await click(5,1);await key('f',4);ok('Cmd+Fで開く',[await active(),await say()],['word','探す文字を打って、Enter を押してください。']);await type('櫂');await wait(60);ok('打つと、数が出る',[await say(),await at(),await active()],['3個あります。','false,5,1','word']);
await key('Enter');await wait(60);ok('次へ。送って見せ、窓に隠れない',[await at(),await say(),await active(),await ev(`(()=>{const q=__i.view.rect(60,8),b=document.getElementById('find').getBoundingClientRect(),v=__i.view;return[q.y>=v.bodyTop&&q.y+q.h<=v.bottom,!(q.x<b.right&&q.x+q.w>b.left&&q.y<b.bottom&&q.y+q.h>b.top)]})()`)],['false,60,8','3個のうち、3個目。','word',[true,true]]);await shot('find');
await key('Enter');ok('終わりから、最初へ戻る',await at(),'false,0,0');await key('Enter',8);ok('Shift+Enterで前へ',await at(),'false,60,8');
await hit('all');ok('印を押しても、打つ欄のまま',[await active(),await say()],['word','4個あります。']);await key('Enter');await landed();ok('ほかのシートへ移る',[await at(),await active()],['true,3,3','word']);await key('Enter');await landed();ok('元のシートへ戻る',await at(),'false,0,0');await shot('find-first');
await hit('to');await type('屋');await key('Enter');await wait(30);ok('1つ置き換えて、次へ',[await raw(`__i.sheet.get(0,0)`),await at(),await active()],['港屋','false,1,0','to']);
let n=await raw(`__h.undos.length`);await press('every');ok('全部を置き換える',[await raw(`[__i.sheet.get(1,0),__i.sheet.get(60,8),__b.sheets.at(-1).get(3,3)].join()`),await say(),await raw(`__h.undos.length`)-n,await active()],['山屋,港の屋,屋','3個のセルを置き換えました。',1,'editor']);await shot('find-replaced');
await key('z',4);await landed();ok('取り消し1回で、全シートが戻る',await raw(`[__b.sheets.at(-2).get(1,0),__b.sheets.at(-2).get(60,8),__b.sheets.at(-1).get(3,3)].join()`),'山櫂,港の櫂,櫂');
await ev(`(__i.openSheet(__b.sheets.at(-2)),null)`);await landed();await key('f',4);await type('960');await key('Enter');await press('one');ok('式の答えは、置き換えずに伝える',[await raw(`__i.sheet.getCell(2,1).formula`),(await say()).startsWith('B3は、式の答えや桁区切りなので')],['=A3*2',true]);
await key('Escape');ok('Escで閉じて、表に戻る',[await raw(`document.getElementById('find').hidden`),await active()],[true,'editor']);
await click(7,1);await type('=1+');await key('f',4);ok('読めない式の途中では、開かない',[await raw(`document.getElementById('find').hidden`),await ev(`__i.mode`)],[true,'edit']);await key('Escape');
await ev(`(__i.openSheet(__b.sheets.at(-1)),__i.deleteSheet(),null)`);await landed();await ev(`(__i.deleteSheet(),__h.undos.splice(0),null)`);await landed()}
// オートフィル：角をつかむ、範囲が見える、4方向、取りやめ、ダブルクリック、Ctrl+D と R
{await ev(`(__i.addSheet(),null)`);await landed();const enter=async(r,c,t)=>{await click(r,c);await type(t);await key('Enter')},texts=(r,c,n,across)=>ev(`Array.from({length:${n}},(_,i)=>__i.sheet.textAt(${r}+${across?0:'i'},${c}+${across?'i':0})).join()`);
const select=(t,l,b,r)=>ev(`(__s.select({top:${t},left:${l},bottom:${b},right:${r}}),__i.refresh(),null)`),corner=()=>ev(`(()=>{const q=__i.view.cornerOf(__s.range());return[q.x,q.y]})()`),mid=(r,c)=>ev(`(()=>{const q=__i.view.rect(${r},${c});return[q.x+q.w/2,q.y+q.h/2]})()`),filling=()=>raw(`__i.view.filling&&Object.values(__i.view.filling).join()`);
const pull=async(r,c,drop=true)=>{const a=await corner(),b=await mid(r,c);await mouse('mousePressed',...a);await mouse('mouseMoved',(a[0]+b[0])/2,(a[1]+b[1])/2);await mouse('mouseMoved',...b);if(drop)await mouse('mouseReleased',...b)};
await enter(3,3,'1');await enter(4,3,'2');await select(3,3,4,3);{const q=await corner();await mouse('mouseMoved',...q,{button:'none',buttons:0});ok('角の上のカーソル',await raw(`__i.view.scroller.style.cursor`),'crosshair')}
const undos=()=>raw(`(__h.undos.length>50&&__h.undos.splice(0,40),__h.undos.length)`);let n=await undos();
await pull(7,3,false);ok('引いている途中は、範囲だけを見せる',[await filling(),await texts(5,3,3)],['3,3,7,3',',,']);await new Promise(r=>setTimeout(r,300));await shot('fill-pull');
await key('Escape');{const b=await mid(7,3);await mouse('mouseReleased',...b)}ok('Escで取りやめ',[await filling(),await texts(5,3,3),await undos()],[null,',,',n]);
await pull(7,3);ok('下へ続く',[await texts(3,3,5),JSON.parse(await st()).r,await undos()-n],['1,2,3,4,5',[3,3,7,3],1]);await shot('filled');
await key('z',4);ok('取り消し1回で戻る',await texts(3,3,5),'1,2,,,');
await select(3,3,4,3);await pull(1,3);ok('上へ続く',await texts(1,3,4),'-1,0,1,2');
await enter(10,3,'3月');await select(10,3,10,3);await pull(10,6);ok('右へ続く',await texts(10,3,4,true),'3月,4月,5月,6月');await select(10,3,10,3);await pull(10,1);ok('左へ続く',await texts(10,1,3,true),'1月,2月,3月');
await select(10,3,10,3);await pull(10,3);ok('元に戻して放せば、変わらない',await texts(9,3,3),',3月,');
// 画面の下の端で止めておくと、送りながら広がる
await select(10,3,10,3);{const a=await corner(),y=await raw(`__i.view.bottom+15`);await mouse('mousePressed',...a);await mouse('mouseMoved',a[0],y);for(let i=0;i<150&&(await raw(`__i.view.filling.bottom`))<45;i++)await new Promise(r=>setTimeout(r,20));await mouse('mouseReleased',a[0],y);ok('端の外では、送りながら広がる',[await ev(`__i.sheet.textAt(40,3)`),await raw(`__i.view.scroller.scrollTop>0`)],['9月',true])}
await key('z',4);await raw(`__i.view.scroller.scrollTo(0,0)`);
// ダブルクリック：左の列の終わりまで
for(const[r,t]of[[12,'10'],[13,'20'],[14,'30']])await enter(r,0,t);await enter(12,1,'=A13*2');await select(12,1,12,1);{const q=await corner();for(const c of[1,2]){await mouse('mousePressed',...q,{clickCount:c});await mouse('mouseReleased',...q,{clickCount:c})}}ok('ダブルクリックで、となりの終わりまで',[await texts(12,1,4),JSON.parse(await st()).mode],['20,40,60,',null]);
await enter(16,0,'7');await enter(16,1,'8');await click(17,0);await key('d',4);ok('Cmd+Dで、上のセルを写す',[await texts(17,0,1),JSON.parse(await st()).r],['7',[17,0,17,0]]);
await select(16,0,18,1);await key('d',2);ok('Ctrl+Dで、1行目を写す',[await texts(18,0,2,true),JSON.parse(await st()).r],['7,8',[16,0,18,1]]);
await click(16,2);await key('r',2);await select(16,2,16,4);await key('r',4);ok('Ctrl+R、Cmd+Rで、左から写す。ページは読み直さない',await texts(16,1,4,true),'8,8,8,8');
await click(8,6);await type('打ち');await key('r',2);ok('打っている途中のCtrl+R',await ev(`[__i.mode,__i.editor.value]`),['type','打ち']);await key('Escape');
await ev(`(__i.deleteSheet(),null)`);await landed()}
}
if(!part||part==='4'){
// ファイルを開く：選ぶ、落とす、Ctrl+O。開いたあとは __b ではなく __i.book を見る
{const path=n=>fileURLToPath(new URL(`../test/files/${n}`,import.meta.url));
const choose=async n=>{await raw(`document.getElementById('picker').value=''`);const{result}=await send('Runtime.evaluate',{expression:`document.getElementById('picker')`});await send('DOM.setFileInputFiles',{files:[n.startsWith('/')?n:path(n)],objectId:result.objectId})};
const notice=()=>raw(`(async()=>{for(let i=0;i<200&&(__i.isReading||!document.getElementById('notice').open);i++)await new Promise(r=>setTimeout(r,10));const n=document.getElementById('notice');return n.open?[n.querySelector('h2').textContent,n.children[1].textContent,[...n.querySelectorAll('button')].map(b=>b.textContent).join()]:null})()`);
const press=async label=>{await raw(`[...document.querySelectorAll('#notice button')].find(b=>b.textContent==='${label}').click()`);await raw(`new Promise(r=>setTimeout(r,60))`)};
const seen=()=>ev(`[document.title,__i.sheet.name,__i.book.sheets.length,__h.undos.length,document.activeElement.id,(__tool('[data-tool=report]').ariaDisabled==='true')]`);
await ev(`__i.view.scroller.scrollTo(0,0)`);await click(1,1);await type('途中');
const before=await ev(`(__h.version,[__i.book.sheets[0].rows.size,document.title])`);
await choose('locked.xlsx');let n=await notice();ok('開けないファイルの理由',[n[0],n[1].slice(0,8),n[2]],['「locked.xlsx」を開けません','パスワードの付い','閉じる']);await shot('open-refused');
await key('Escape');ok('Escで閉じ、いまの表は変わらない',[await raw(`document.getElementById('notice').open`),await ev(`document.activeElement.id`),await ev(`__i.sheet.get(1,1)`)],[false,'editor','途中']);
await choose('cells.xlsx');n=await notice();ok('保存していない変更を確かめる',[n[0],n[2]],['いまの表を閉じて、開きますか','やめる,開く']);await shot('open-ask');
await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await raw(`new Promise(r=>setTimeout(r,60))`);ok('やめると、そのまま',[await raw(`document.getElementById('notice').open`),await ev(`__i.sheet.get(1,1)`),await ev(`document.title`)],[false,'途中',before[1]]);
await choose('cells.xlsx');await notice();await press('開く');n=await notice();ok('開いて、入らなかったものを出す',[n[0],n[1].includes('下の3行'),n[1].includes('まだない関数 NA')],['入らなかったものがあります',true,true]);await shot('open-report');
await press('閉じる');ok('開いたあと',await seen(),['cells.xlsx — ますめ','4月 売上',2,0,'editor',false]);ok('合計',await ev(`__i.sheet.textAt(7,3)`),'346400');await landed();await shot('opened');
await key('z',2);ok('前の表への取り消しはできない',await ev(`__i.sheet.get(1,0)`),'あおば商店');
await raw(`__tool('[data-tool=report]').click()`);ok('知らせを、もう一度見る',(await notice())[0],'入らなかったものがあります');await press('閉じる');
// 変更がなければ、確かめずに開く。落としても開く
const b=await ev(`(()=>{const r=__i.view.scroller.getBoundingClientRect();return[r.left+200,r.top+100]})()`);
const drag=(type,files)=>send('Input.dispatchDragEvent',{type,x:b[0],y:b[1],data:{items:[],files,dragOperationsMask:1}});
await drag('dragEnter',[path('styles.xlsx')]);await drag('dragOver',[path('styles.xlsx')]);ok('落とす所の印',await raw(`document.body.classList.contains('dropping')`),true);await shot('dropping');
await drag('drop',[path('styles.xlsx')]);n=await notice();ok('落として開く',[n[0],await raw(`document.body.classList.contains('dropping')`),await ev(`document.title`)],['入らなかったものがあります',false,'styles.xlsx — ますめ']);await press('閉じる');await landed();await shot('opened-styles');
await drag('dragEnter',[path('styles.xlsx'),path('mac.xlsx')]);await drag('dragOver',[path('styles.xlsx'),path('mac.xlsx')]);await drag('drop',[path('styles.xlsx'),path('mac.xlsx')]);ok('2つ落とすと断る',(await notice())[0],'1つずつ開いてください');await press('閉じる');
await raw(`window.__picked=0;document.getElementById('picker').addEventListener('click',e=>{e.preventDefault();window.__picked++})`);
await key('o',2);await key('o',4);await raw(`__tool('[data-tool=open]').click()`);ok('Ctrl+O、Cmd+O、ボタン',await raw(`window.__picked`),3);
await click(1,1);await type('=1+');await key('o',2);ok('読めない式の途中では、選ぶ画面を出さない',[await raw(`window.__picked`),await ev(`__i.mode`)],[3,'edit']);await key('Escape');
// 保存：ボタン、Ctrl+S、Cmd+S。本当にダウンロードして、開き直す。入らないものは先に知らせる。朱印は、始められたときだけ
{const out=join(D,'saved');mkdirSync(out);await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:out});
const landedFile=async name=>{for(let i=0;i<200&&!existsSync(join(out,name));i++)await new Promise(r=>setTimeout(r,20));return existsSync(join(out,name))};
await raw(`(()=>{window.__stamps=0;const real=__i.stamp.press.bind(__i.stamp);__i.stamp.press=()=>{__stamps++;real()}})()`);
const open=()=>raw(`document.getElementById('notice').open`),state=()=>ev(`[document.title,__stamps,__i.savedVersion===__h.version,document.activeElement.id]`);
await choose('cells.xlsx');n=await notice();if(n[2].includes('開く')){await press('開く');n=await notice()}await press('閉じる');await landed();
await click(1,1);await type('500');await key('s',2);n=await notice();ok('保存の前に、入らないものを知らせる',[n[0],n[1].includes('cells（ますめ）.xlsx'),n[1].includes('下の3行'),n[1].includes('まだない関数'),n[2]],['入らないものがありますが、保存しますか',true,true,false,'やめる,保存']);await shot('save-ask');
await press('やめる');ok('やめると、保存しない',await state(),['cells.xlsx — ますめ',0,false,'editor']);
await raw(`__tool('[data-tool=save]').click()`);await notice();await press('保存');ok('別の名前で保存する',[await landedFile('cells（ますめ）.xlsx'),await state()],[true,['cells（ますめ）.xlsx — ますめ',1,true,'editor']]);await shot('saved');
rmSync(join(out,'cells（ますめ）.xlsx'));await click(1,1);await type('510');await key('Enter');await key('s',4);ok('同じことは、二度聞かない',[await open(),await landedFile('cells（ますめ）.xlsx'),await state()],[false,true,['cells（ますめ）.xlsx — ますめ',2,true,'editor']]);
await choose(join(out,'cells（ますめ）.xlsx'));await notice();await press('閉じる');await landed();ok('保存したものを開く',await ev(`[__i.sheet.get(1,1),__i.sheet.textAt(7,3),__i.sheet.textAt(1,3),__i.book.sheets.length]`),[510,'350000','61200',2]);
await click(1,1);await type('=1+');await key('s',2);ok('読めない式の途中では、保存しない',[await ev(`__i.mode`),await raw(`__stamps`)],['edit',2]);await key('Escape');
await raw(`(()=>{window.__make=URL.createObjectURL;URL.createObjectURL=()=>{throw new Error('わざと')}})()`);await key('s',2);if((await notice())[2].includes('保存'))await press('保存');ok('失敗したら、朱印を押さない',[(await notice())[0],await raw(`__stamps`)],['保存できませんでした',2]);await raw(`URL.createObjectURL=__make`);await press('閉じる')}
// 30日目の場面：日本語、2枚のシート、日付、色、結合の入ったxlsxを開き、行を足し、保存して開き直す
{const out=join(D,'saved'),scene=join(out,'scene.xlsx'),open=async n=>{await choose(n);for(let i=0;i<100&&await raw(`document.title!=='scene.xlsx — ますめ'||__i.isReading`);i++){if(await raw(`document.getElementById('notice').open`))await press('開く');await new Promise(r=>setTimeout(r,20))}await landed()};
const plan=()=>ev(`(()=>{const s=__i.book.sheets[1];return[s.name,s.textAt(2,0),s.textAt(2,2),s.textAt(8,3),[...s.merges.list].length]})()`);
await open('scene.xlsx');ok('場面のxlsxを、知らせなしで開く',[await raw(`document.getElementById('notice').open`),await ev(`__i.sheet.textAt(7,3)`),await plan()],[false,'346,400',['納品','東の組','2027/1/4','346,400',5]]);await shot('scene-sales');
await ev(`(__i.openSheet(__i.book.sheets[1]),null)`);await landed();await shot('scene-plan');await ev(`(__i.openSheet(__i.book.sheets[0]),null)`);await landed();
await click(1,1);await type('500');await key('Enter');ok('単価を変えると、2枚とも変わる',[await ev(`__i.sheet.textAt(7,3)`),(await plan())[3]],['348,800','348,800']);
await key('s',2);for(let i=0;i<200&&!existsSync(scene);i++)await new Promise(r=>setTimeout(r,20));ok('聞かれずに保存する',[existsSync(scene),await raw(`document.getElementById('notice').open`)],[true,false]);
await ev(`(()=>{const b=new __i.book.constructor();__i.showBook(b,'空',b.sheets[0])})()`);await open(scene);ok('保存したものを開いても同じ',[await ev(`__i.sheet.textAt(7,3)`),await plan()],['348,800',['納品','東の組','2027/1/4','348,800',5]])}
// 37日目の場面：xlsxを開いてグラフを作り、単価を変えると棒が動く
{await choose('scene.xlsx');for(let i=0;i<100&&await raw(`document.title!=='scene.xlsx — ますめ'||__i.isReading`);i++){if(await raw(`document.getElementById('notice').open`))await press('開く');await new Promise(r=>setTimeout(r,20))}await landed();
const still=async()=>{for(let i=0;i<200&&await raw(`!!__i.frame||__i.view.isCharting`);i++)await new Promise(r=>setTimeout(r,20))},tall=()=>raw(`(()=>{const v=__i.view,k=devicePixelRatio;v.draw();const q=v.floatArea(__i.sheet.floats[0]);return v.g.getImageData(q.x*k,(q.y-v.top)*k,q.w*k,q.h*k).data.reduce((h,b)=>(h*31+b)|0,7)})()`);
await click(1,3);await ev(`(__i.addChart('bar'),null)`);await still();const before=await tall();await shot('scene37-before');
await click(1,1);await type('900');await key('Enter');const mid=await tall();await still();const after=await tall();ok('場面：単価を変えると、棒が動く',[await ev(`__i.sheet.textAt(7,3)`),before!==after,mid!==after],['396,800',true,true]);await shot('scene37-after');
// 44日目の場面：グラフをなくして元の表に戻し、ますめ語を打って動かす
await ev(`(()=>{while(__h.undo());__i.refresh()})()`);await click(1,1);const tap=async q=>{const[x,y]=await ev(`(()=>{const b=${q}.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})()`);await mouse('mousePressed',x,y);await mouse('mouseReleased',x,y)};
const area=`document.querySelector('#macro textarea')`,swept=async()=>{for(let i=0;i<400&&await raw(`!!__i.sweep`);i++)await new Promise(r=>setTimeout(r,20));return raw(`__i.sweep`)},first44=await ev(`[1,2,3,4,5,6,7].map(r=>__i.sheet.textAt(r,0)+__i.sheet.textAt(r,3)+__i.sheet.styleAt(r,0).fill).join()`);
await tap(`__tool('[data-tool=write]')`);await raw(`(${area}.select(),null)`);await send('Input.insertText',{text:'4行目 を 黄色に する'});await tap(`document.querySelector('#macro [data-macro=run]')`);
ok('場面：4行目を黄色にすると、筆が塗り始める',await raw(`[__i.sweep!==null,__i.sweep.plan.sweeps.map(s=>[s.top,s.left,s.right]),__i.sheet.textAt(3,0)]`),[true,[[3,0,3]],'北山工務店']);await shot('scene44-brush');ok('場面：塗り終わる',[await swept(),await ev(`[0,3,4].map(c=>__i.sheet.styleAt(3,c).fill)`)],[null,['#fbe8b0','#fbe8b0',null]]);await shot('scene44-after');
await ev(`(__h.undo(),__i.refresh(),null)`);await click(1,1);await raw(`(${area}.focus(),${area}.select(),null)`);await send('Input.insertText',{text:'4行目 を 黄色に する\nB2 に 500 を 入れる\n「金額」の列 を 太字に する\n「金額」の列 を 大きい順に 並べる'});await key('Enter',2);
const seen44=await raw(`(async()=>{const seen=[];while(__i.sweep){const q=[...document.querySelectorAll('#macro li')].findIndex(l=>l.classList.contains('moving'))+1;if(q&&seen.at(-1)!==q)seen.push(q);await new Promise(requestAnimationFrame)}return seen})()`);ok('場面：4つの文が、上から順に動く',[seen44,await ev(`[__i.sheet.textAt(1,0),__i.sheet.textAt(5,0),__i.sheet.styleAt(5,0).fill,__i.sheet.styleAt(1,3).bold,__i.sheet.textAt(7,3)]`)],[[1,2,3,4],['ひなた書房','北山工務店','#fbe8b0',true,'348,800']]);await shot('scene44-four');
await ev(`(__h.undo(),__i.refresh(),null)`);ok('場面：1回で戻る',await ev(`[1,2,3,4,5,6,7].map(r=>__i.sheet.textAt(r,0)+__i.sheet.textAt(r,3)+__i.sheet.styleAt(r,0).fill).join()`),first44);await raw(`(${area}.select(),null)`);await send('Input.insertText',{text:' '});await tap(`document.querySelector('#macro [data-macro=close]')`);
await ev(`(()=>{const b=new __i.book.constructor();__i.showBook(b,'空',b.sheets[0])})()`)}
const D5=join(D,'five.xlsx'),R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',N='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',P='xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
writeFileSync(D5,makeZip({'_rels/.rels':`<Relationships ${P}><Relationship Id="a" Type="${R}/officeDocument" Target="w.xml"/></Relationships>`,'w.xml':`<workbook ${N} xmlns:r="${R}"><sheets><sheet name="a" r:id="s"/></sheets></workbook>`,'_rels/w.xml.rels':`<Relationships ${P}><Relationship Id="s" Type="${R}/worksheet" Target="s.xml"/></Relationships>`,'s.xml':`<worksheet ${N}><sheetData>${Array.from({length:5000},(_,r)=>`<row r="${r+1}">${Array.from({length:10},(_,c)=>`<c r="${'ABCDEFGHIJ'[c]}${r+1}">${c===9?`<f>SUM(A${r+1}:I${r+1})</f>`:''}<v>${c}</v></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`}));
await raw(`(()=>{const real=__i.openFile.bind(__i);window.__times=[];__i.openFile=async f=>{const t=performance.now();await real(f);__i.paint();__times.push(performance.now()-t|0)}})()`);
for(let i=1;i<=5;i++){await choose(D5);await raw(`(async()=>{while(__times.length<${i})await new Promise(r=>setTimeout(r,10))})()`)}
ok('5万セルを開く',await ev(`[__i.sheet.get(4999,9),(__tool('[data-tool=report]').ariaDisabled==='true')]`),[36,true]);console.log('5万セルのxlsxを開いて描くまで（ミリ秒、5回）',await raw(`__times.join()`));
console.log('5万セルをxlsxにする（ミリ秒、5回）',await raw(`(()=>{const ts=[];let size;for(let i=0;i<5;i++){const t=performance.now();size=writeXlsxX(__i.book).bytes.length;ts.push(performance.now()-t|0)}return ts.join()+'、'+size+'バイト'})()`))}
// 1万行のうち、少しだけを見せているとき
await ev(`(__i.addSheet(),null)`);await landed();console.log('絞った表（ミリ秒）',await ev(`(()=>{const c=[];for(let r=0;r<10000;r++)for(let k=0;k<10;k++)c.push([r,k,makeCellX(r?(k?r*k:r%500):'列'+k)]);const sheet=__i.sheet.id,v=__i.view,time=f=>{const t=performance.now();f();return(performance.now()-t).toFixed(1)};__h.run({name:'setCells',sheet,cells:c});v.scroller.scrollTo(0,0);const range={top:0,left:0,bottom:9999,right:9},out={};out['1つの列で絞る']=time(()=>__h.run({name:'setFilter',sheet,filter:{range,columns:[{col:0,values:['7']}]}}));out['最初の描画']=time(()=>v.draw());const ds=[];for(let i=0;i<30;i++)ds.push(+time(()=>v.draw()));out['続けての描画']=ds.sort((a,b)=>a-b)[15];__h.run({name:'setFilter',sheet,filter:{range,columns:[{col:0,values:['7','8','200']}]}});out['離れた60行を消す']=time(()=>{__s.select({top:1,left:0,bottom:9999,right:99});__i.splice('row',-1)});__h.undo();__h.run({name:'setFilter',sheet,filter:{range,columns:[{col:0,values:Array.from({length:250},(_,i)=>String(i*2))}]}});out['5000行に書式']=time(()=>{__s.select({top:1,left:0,bottom:9999,right:9});__i.setStyle({bold:true})});__h.run({name:'setStyle',sheet,range,style:{fill:'#fbe8b0'}});__h.run({name:'setLines',sheet,range,lines:{across:'thin',down:'thin',bottom:'thin'}});__h.run({name:'setFilter',sheet,filter:{range,columns:[{col:0,values:['7']}]}});v.draw();out['罫線と塗りのある表の描画']=time(()=>v.draw());return JSON.stringify(out)})()`));await ev(`(__i.deleteSheet(),null)`);await landed();
// 性能：100万セルを入れて、描画とスクロール
console.log(await ev(`(async()=>{const c=[];for(let r=0;r<10000;r++)for(let k=0;k<100;k++)c.push([r,k,makeCellX(r*k)]);let t=performance.now();__h.run({name:'setCells',sheet:1,cells:c});const w=performance.now()-t;const v=__i.view,ds=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i*20,i*1200);t=performance.now();v.draw();ds.push(performance.now()-t)}ds.sort((a,b)=>a-b);__h.run({name:'setColInfo',sheet:1,sizes:Array.from({length:100},(_,i)=>[i,60+i%7*20])});__h.run({name:'setRowInfo',sheet:1,sizes:Array.from({length:10000},(_,i)=>[i,20+i%5*4])});__i.refresh();const es=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i*20,i*1200);t=performance.now();v.draw();es.push(performance.now()-t)}es.sort((a,b)=>a-b);const fs=[];let l=await new Promise(requestAnimationFrame);for(let i=0;i<120;i++){v.scroller.scrollTo(i*10,i*700);const n=await new Promise(requestAnimationFrame);fs.push(n-l);l=n}fs.sort((a,b)=>a-b);return JSON.stringify({write1M_ms:w|0,draw_median:ds[100],draw_max:ds[199],sized_median:es[100],sized_max:es[199],frame_median:fs[60],frame_max:fs[119]})})()`));
console.log('選択枠の時間（ミリ秒、200回の中央値）',await ev(`(async()=>{const v=__i.view,real=v.drawBrushFrame,mid=a=>a.sort((x,y)=>x-y)[a.length>>1].toFixed(2),out={};const time=()=>{const o=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i*20,i*1200);const t=performance.now();v.draw();o.push(performance.now()-t)}return mid(o)};for(const[name,pick]of[['1つ',()=>__s.moveTo(3,3)],['全部',()=>__s.select({top:0,left:0,bottom:9999,right:99})]]){pick();v.draw();v.drawBrushFrame=()=>{};const none=time();v.drawBrushFrame=real;out[name]='枠なし '+none+' → あり '+time()}
const go=()=>__i.editor.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));__s.moveTo(0,0);v.scroller.scrollTo(0,0);__i.refresh();const fs=[];let l=await new Promise(requestAnimationFrame);for(let i=0;i<120;i++){go();const n=await new Promise(requestAnimationFrame);fs.push(n-l);l=n}out['矢印の押し続けの1コマ']=mid(fs)+'、最大 '+Math.max(...fs).toFixed(1);return JSON.stringify(out)})()`));
// 警告を出すと、画面なしのChromeは描画を止める。必ず最後に試す
await key('ArrowRight',4);const u=JSON.parse(await st()).n;await clip('paste','1\t2');ok('はみ出す貼り付けは断る',JSON.parse(await st()).n,u);
await ev(`(()=>{__s.selectLines('row',5);__i.spliceByKey(1)})()`);ok('はみ出す追加は断る',JSON.parse(await st()).n,u);
}
console.log('写真',D);console.log(bad?`NG ${bad}`:'ALL OK');p.kill();process.exit(bad?1:0);
