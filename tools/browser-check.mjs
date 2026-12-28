import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../build.mjs';

// 本物のChromeを画面なしで動かし、キー操作と描画を確かめる（開発専用。完成品には入らない）
// 使い方：node tools/browser-check.mjs　Chromeの場所が違うときは CHROME=/path/to/chrome を付ける
// 本物のクリップボードには書かない。日本語変換は模擬なので、最後は人が確かめる
const D=mkdtempSync(join(tmpdir(),'masume-'));
const hook='new Input($(';
const page=build();
if(!page.includes(hook))throw new Error('main.js の形が変わりました');
writeFileSync(D+'/probe.html',page.replace(hook,'window.__b=book;window.__h=bookHistory;window.__s=selection;window.makeCellX=makeCell;window.__i=new Input($('));
const p=spawn(process.env.CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-pipe','--no-first-run','--user-data-dir='+mkdtempSync(D+'/prof-'),'--window-size=1000,640','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
setTimeout(()=>{console.log('TIMEOUT');p.kill();process.exit(1)},40000);
let id=0,buf='',sid;const wait=new Map();
p.stdio[4].on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\0'))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);if(m.method==='Runtime.exceptionThrown')console.log('EXC',JSON.stringify(m.params.exceptionDetails).slice(0,400));if(m.method==='Page.javascriptDialogOpening'){console.log('DIALOG',m.params.message);send('Page.handleJavaScriptDialog',{accept:true})}const w=wait.get(m.id);if(w){wait.delete(m.id);m.error?w[1](new Error(JSON.stringify(m.error))):w[0](m.result)}}});
const send=(method,params={})=>new Promise((a,b)=>{wait.set(++id,[a,b]);p.stdio[3].write(JSON.stringify({id,method,params,...(sid?{sessionId:sid}:{})})+'\0')});
const {targetInfos}=await send('Target.getTargets');const t=targetInfos.find(x=>x.type==='page');
sid=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true})).sessionId;
await send('Page.enable');await send('Runtime.enable');
await send('Page.navigate',{url:'file://'+D+'/probe.html'});await new Promise(r=>setTimeout(r,800));
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value};
const VK={Enter:13,Tab:9,Escape:27,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,F2:113,Delete:46,z:90,c:67,x:88,y:89};
const key=async(k,mod=0,commands)=>{const o={key:k,code:k,windowsVirtualKeyCode:VK[k],modifiers:mod};await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...o,...(commands?{commands}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',...o})};
const type=async s=>{for(const ch of s)await send('Input.dispatchKeyEvent',{type:'keyDown',text:ch,key:ch})};
const mouse=(type,x,y,o={})=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,...o});
const st=()=>ev(`JSON.stringify({a:[__s.active.row,__s.active.col],r:Object.values(__s.range()),n:__h.undos.length,mode:__i.mode})`);
const get=(r,c)=>ev(`__b.sheets[0].get(${r},${c})`);
const shot=async n=>{await new Promise(r=>setTimeout(r,150));writeFileSync(`${D}/${n}.png`,Buffer.from((await send('Page.captureScreenshot')).data,'base64'))};
let bad=0;const ok=(n,g,w)=>{const s=JSON.stringify(g)===JSON.stringify(w);if(!s)bad++;console.log(s?'ok ':'NG ',n,s?'':JSON.stringify(g)+' want '+JSON.stringify(w))};
const rows=[['顧客','単価','数量'],['あおば商店','480','120'],['港デザイン','35','2000'],['北山工務店','2200','14'],['ひなた書房','160','750'],['川辺印刷','28','1500'],['みどり園芸','650','40']];
for(const r of rows){for(let c=0;c<3;c++){await type(r[c]);await key(c<2?'Tab':'Enter')}}
ok('表の打ち込み',[await get(6,0),await get(6,2),JSON.parse(await st()).a],['みどり園芸',40,[7,0]]);
await shot('table');
await key('ArrowUp',4);ok('Cmd+↑',JSON.parse(await st()).a,[6,0]);
await key('ArrowUp',4+8);ok('Cmd+Shift+↑',JSON.parse(await st()).r,[0,0,6,0]);
await mouse('mousePressed',100,40);await mouse('mouseMoved',300,120);await mouse('mouseReleased',300,120);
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
// 端とはみ出し
await key('ArrowDown',4);await key('ArrowRight',4);ok('端へ',JSON.parse(await st()).a,[9999,99]);await shot('corner');
// 遠くへスクロールしても入力欄が見出しに重ならない／フォーカス
await ev(`__i.view.scroller.scrollTo(0,0)`);await type('端');ok('入力で見える所へ戻る',await ev(`__i.view.scroller.scrollTop>200000`),true);await key('Escape');ok('フォーカス',await ev(`document.activeElement.id`),'editor');
// 性能：100万セルを入れて、描画とスクロール
console.log(await ev(`(async()=>{const c=[];for(let r=0;r<10000;r++)for(let k=0;k<100;k++)c.push([r,k,makeCellX(r*k)]);let t=performance.now();__h.run({name:'setCells',sheet:1,cells:c});const w=performance.now()-t;const v=__i.view,ds=[];for(let i=0;i<200;i++){v.scroller.scrollTo(i*20,i*1200);t=performance.now();v.draw();ds.push(performance.now()-t)}ds.sort((a,b)=>a-b);const fs=[];let l=await new Promise(requestAnimationFrame);for(let i=0;i<120;i++){v.scroller.scrollTo(i*10,i*700);const n=await new Promise(requestAnimationFrame);fs.push(n-l);l=n}fs.sort((a,b)=>a-b);return JSON.stringify({write1M_ms:w|0,draw_median:ds[100],draw_max:ds[199],frame_median:fs[60],frame_max:fs[119]})})()`));
// 警告を出すと、画面なしのChromeは描画を止める。必ず最後に試す
await key('ArrowRight',4);const u=JSON.parse(await st()).n;await clip('paste','1\t2');ok('はみ出す貼り付けは断る',JSON.parse(await st()).n,u);
console.log('写真',D);console.log(bad?`NG ${bad}`:'ALL OK');p.kill();process.exit(bad?1:0);
