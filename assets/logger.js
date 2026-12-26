/* CityScope 全项目运行日志模块（2026-12-25 改版：无界面，后台自动记录）
 *
 * 本模块没有任何可见界面：不在页面上放按钮、面板或提示。脚本在
 * landmarks.js 与 cityscope-app.js 之前加载（见 index.html），加载
 * 即开新会话，此后全程在后台自动记录：应用在各关键函数出入口与事
 * 件点调用全局函数 cslog(环节, 内容) 逐条写入；全局错误
 * （window.onerror、unhandledrejection、资源加载失败）由本模块自
 * 行捕获，WebGL 上下文事件由应用在渲染器创建处调用
 * CSLOG.watchCanvas 挂接。
 *
 * 同步落盘：每条日志在 cslog() 内立即同步写入 localStorage（键
 * cityscope.log.v1）——localStorage.setItem 本身同步阻塞，写完才
 * 继续执行，关键阶段与普通条目走同一条路径，不攒内存、不延迟批
 * 写。页面崩溃或被系统杀掉、来不及写结束标记时，最后一步的记录
 * 也已经在盘上。
 *
 * 心跳：每约 5 秒同步写一条「心跳」存活标记，带当前所在页面（主
 * 页/城市模型/城市视图·城市名/数据看板）、前台后台状态和最近一
 * 条业务事件。崩溃后看日志尾巴，最后一条心跳即崩溃前 5 秒内的
 * 状态，能卡住崩溃发生的时刻和当时在做什么；心跳之间的错误条
 * 目即崩溃原因的主要线索。
 *
 * 崩溃自动导出：正常离开（pagehide / beforeunload）写入「会话正
 * 常结束」标记。下次启动若发现上一会话没有该标记，即判定异常
 * 结束：立刻把上一会话保留的最后约 200 条组装成文件自动下载
 * （文件名带崩掉会话的编号和日期），不需要用户点任何东西；若
 * 浏览器拦截无手势的自动下载（Safari 等），改挂到用户进页面后
 * 的第一次点击/触摸/按键上触发，务必让文件落下来。导出只是复
 * 制一份到文件，崩掉会话的数据仍原样留在本地存储里，不因导出
 * 而清掉。
 *
 * 容量：序列化后约 2MB 上限，超限时按「上一会话先收尾到 200 条、
 * 正常结束的上一会话可整段丢弃、当前会话从头部削减」的顺序自动
 * 覆盖最旧内容，当前会话的「会话开始」一行永不削。
 *
 * 本模块自身全程 try/catch、静默失败：日志出任何问题都绝不影响
 * 主功能。记录点只在阶段与动作级事件上，不进逐帧路径。
 */
(function(){
'use strict';
var KEY='cityscope.log.v1';
var CAP_BYTES=2000000;   /* 存储上限约 2MB（按 UTF-8 字节估算） */
var PREV_KEEP=200;       /* 异常结束的上一会话保留的尾部条数 */
var sid='S'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
var store=null;          /* {cur:{id,start,ended,abnormal,lines[]}, prev:{...}|null} */
var dead=false;          /* 存储彻底不可用后停写，避免反复抛错拖累主功能 */
var ended=false;
var lastEvent='';        /* 最近一条业务事件（心跳引用；心跳自身不算） */

function pad(n,l){n=String(n);while(n.length<(l||2))n='0'+n;return n;}
function stamp(){
 var d=new Date();
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+
  pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds())+'.'+pad(d.getMilliseconds(),3);}
function byteLen(s){ /* UTF-8 字节数估算（代理对按 6 计，偏保守） */
 var n=0;for(var i=0;i<s.length;i++){var c=s.charCodeAt(i);n+=c<128?1:(c<2048?2:3);}return n;}
function fmtLine(tag,msg){return '['+stamp()+'] ['+sid+'] ['+tag+'] '+msg;}

function save(){
 if(dead||!store)return;
 try{
  var s=JSON.stringify(store),guard=0;
  while(byteLen(s)>CAP_BYTES&&guard++<10){
   if(store.prev&&store.prev.lines.length>PREV_KEEP){store.prev.lines=store.prev.lines.slice(-PREV_KEEP);}
   else if(store.prev&&!store.prev.abnormal){store.prev=null;}
   else if(store.prev&&store.prev.lines.length>40){store.prev.lines=store.prev.lines.slice(-40);}
   else if(store.cur&&store.cur.lines.length>60){store.cur.lines.splice(1,Math.ceil(store.cur.lines.length/4));}
   else break;
   s=JSON.stringify(store);}
  localStorage.setItem(KEY,s);
 }catch(e){
  /* 配额或隐私模式等：再以最小存量重试一次，仍失败则停写 */
  try{
   store.prev=null;
   if(store.cur&&store.cur.lines.length>200)store.cur.lines=store.cur.lines.slice(-200);
   localStorage.setItem(KEY,JSON.stringify(store));
  }catch(e2){dead=true;}
 }
}

/* 每条日志都在这里同步落盘：push 后立刻 save()，setItem 同步阻塞、
 * 写完才返回，关键阶段事件与普通条目没有区别对待，页面在任何一
 * 步被掐掉，那一步都已经记在盘上。 */
function log(tag,msg){
 try{
  if(!store||!store.cur)return;
  var m=String(msg==null?'':msg);
  store.cur.lines.push(fmtLine(tag,m));
  if(tag!=='心跳')lastEvent='['+tag+'] '+m;
  save();
 }catch(e){/* 日志静默失败，绝不影响主功能 */}
}
window.cslog=log;

/* ---------- 会话开场：接管上一会话 ---------- */
try{
 var old=null;
 try{var raw=localStorage.getItem(KEY);if(raw)old=JSON.parse(raw);}catch(e1){old=null;}
 store={cur:null,prev:null};
 if(old&&old.cur&&old.cur.lines){
  var p=old.cur;
  if(!p.ended){ /* 没有正常结束标记 = 异常结束：只保留最后约 200 条 */
   p.abnormal=true;
   if(p.lines.length>PREV_KEEP)p.lines=p.lines.slice(-PREV_KEEP);}
  store.prev=p;}
 store.cur={id:sid,start:Date.now(),ended:false,abnormal:false,lines:[]};
 log('会话','会话开始 会话编号='+sid+
  ' 视口='+window.innerWidth+'x'+window.innerHeight+
  ' 屏幕='+(window.screen?window.screen.width+'x'+window.screen.height:'-')+
  ' UA='+((window.navigator&&navigator.userAgent)||''));
 if(store.prev&&store.prev.abnormal){
  log('会话','上一会话异常结束：会话 '+store.prev.id+' 未写入正常结束标记，'+
   '其最后 '+store.prev.lines.length+' 条日志已保留，将在本次启动自动导出为文件');}
 save();
}catch(e){/* 存储不可用时 store 保持空，log() 自动无操作 */}

/* ---------- 崩溃自动导出 ----------
 * 上一会话异常结束时，把它保留的日志组装成文件自动下载，不需
 * 要用户点任何东西。文件名带崩掉会话的编号与日期。浏览器若拦
 * 截无手势的程序化下载（Safari 对此较严），改挂到用户进页面后
 * 的第一次点击/触摸/按键上触发。导出只读不删：崩掉会话的数据
 * 继续留在本地存储里。 */
function downloadFile(name,text){
 var blob=new Blob([text],{type:'text/plain;charset=utf-8'});
 var a=document.createElement('a');
 a.href=URL.createObjectURL(blob);
 a.download=name;
 (document.body||document.documentElement).appendChild(a);
 a.click();
 setTimeout(function(){try{URL.revokeObjectURL(a.href);a.remove();}catch(_){}} ,800);}
function autoExportCrash(){
 try{
  var p=store&&store.prev;
  if(!p||!p.abnormal)return;
  var d=new Date(p.start||Date.now());
  var name='cityscope-crash-'+p.id+'-'+
   d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'.log';
  var text='===== CityScope 崩溃日志（自动导出） =====\n'+
   '崩溃会话：'+p.id+'\n'+
   '导出时间：'+stamp()+'（由会话 '+sid+' 在启动时自动导出）\n'+
   '说明：该会话未写入正常结束标记（页面崩溃或被系统终止），'+
   '以下为本地保留的最后 '+p.lines.length+' 条记录。末尾的心跳是崩溃前'+
   '最后一次存活标记，崩溃发生的时刻和当时在做什么看最后几条；'+
   '错误条目是崩溃原因的主要线索。\n\n'+p.lines.join('\n');
  var fired=false;
  function fireNow(){
   if(fired)return;fired=true;
   try{
    downloadFile(name,text);
    log('会话','上一会话崩溃日志已自动导出为文件 '+name+'（会话 '+p.id+'，'+p.lines.length+' 条）');
   }catch(e){armGesture();}}
  function armGesture(){
   if(fired)return;
   var h=function(){
    if(fired)return;fired=true;
    window.removeEventListener('pointerdown',h,true);
    window.removeEventListener('touchstart',h,true);
    window.removeEventListener('keydown',h,true);
    try{
     downloadFile(name,text);
     log('会话','上一会话崩溃日志已在首次操作时自动导出为文件 '+name+'（会话 '+p.id+'，'+p.lines.length+' 条）');
    }catch(_){}};
   window.addEventListener('pointerdown',h,true);
   window.addEventListener('touchstart',h,true);
   window.addEventListener('keydown',h,true);}
  var ua=(window.navigator&&navigator.userAgent)||'';
  var isSafari=/safari/i.test(ua)&&!/chrome|chromium|crios|fxios|android/i.test(ua);
  if(isSafari){armGesture();return;}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fireNow);
  else fireNow();
 }catch(e){}}
autoExportCrash();

/* ---------- 心跳 ----------
 * 每约 5 秒同步写一条存活标记：当前页面从 DOM 显示状态推断（看
 * 板/城市模型/城市视图哪一层在显示），并带上城市名、前台后台和
 * 最近一条业务事件。崩溃后日志尾巴停在最后一条心跳上，距崩溃
 * 不超过约 5 秒。 */
function curPage(){
 try{
  var bp=document.getElementById('boardPage');
  if(bp&&bp.style.display==='block')return '数据看板';
  var sd=document.getElementById('sand');
  if(sd&&sd.style.display==='block')return '城市模型';
  var vw=document.getElementById('view');
  if(vw&&vw.style.display==='block'){
   var cn=document.getElementById('cname');
   return '城市视图'+(cn&&cn.textContent?'·'+cn.textContent:'');}
 }catch(e){}
 return '主页';}
try{
 setInterval(function(){
  try{
   if(dead||!store||!store.cur)return;
   log('心跳','存活 页面='+curPage()+
    ' 状态='+(document.hidden?'后台':'前台')+
    ' 最近事件='+(lastEvent||'（暂无）'));
  }catch(e){}
 },5000);
}catch(e){}

/* ---------- 正常结束标记 ---------- */
function markEnd(){
 try{
  if(ended||!store||!store.cur)return;
  ended=true;store.cur.ended=true;
  store.cur.lines.push(fmtLine('会话','会话正常结束'));
  save();
 }catch(e){}}
try{
 window.addEventListener('pagehide',markEnd);
 window.addEventListener('beforeunload',markEnd);
 window.addEventListener('pageshow',function(e){
  try{ /* 从往返缓存恢复不算结束：撤标记并记一行，会话继续 */
   if(e&&e.persisted&&ended&&store&&store.cur){
    ended=false;store.cur.ended=false;
    log('会话','页面从往返缓存恢复，会话继续');}
  }catch(_){}});
}catch(e){}

/* ---------- 全局错误捕获 ---------- */
try{
 window.addEventListener('error',function(e){
  try{
   var t=e&&e.target;
   if(t&&t!==window&&(t.tagName==='SCRIPT'||t.tagName==='IMG'||t.tagName==='LINK')){
    log('资源错误',(t.tagName||'')+' 加载失败 '+(t.src||t.href||''));return;}
   var m=(e&&e.message)||'未知错误';
   var f=(e&&e.filename)||'';
   log('错误',m+(f?' @ '+f+':'+((e&&e.lineno)||''):''));
  }catch(_){}},true);
 window.addEventListener('unhandledrejection',function(e){
  try{
   var r=e&&e.reason;
   log('错误','未处理的 Promise 拒绝：'+((r&&(r.message||r.stack))||r||'未知'));
  }catch(_){}});
}catch(e){}

/* ---------- WebGL 上下文监视（应用在渲染器创建处调用） ---------- */
function watchCanvas(cv,name){
 try{
  if(!cv||cv.__cslogWatched)return;
  cv.__cslogWatched=1;
  log('WebGL','上下文已创建（'+name+'）');
  cv.addEventListener('webglcontextlost',function(){log('WebGL','上下文丢失（'+name+'）');},false);
  cv.addEventListener('webglcontextrestored',function(){log('WebGL','上下文已恢复（'+name+'）');},false);
 }catch(e){}}

window.CSLOG={log:log,watchCanvas:watchCanvas,sid:function(){return sid;}};
})();
