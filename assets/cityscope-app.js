let CITIES=[];
const CITY_META=[{"name":"广州","n":0},{"name":"北京","n":0},{"name":"天津","n":0},{"name":"南京","n":0},{"name":"上海","n":0},{"name":"杭州","n":0},{"name":"武汉","n":0},{"name":"西安","n":0},{"name":"成都","n":0},{"name":"重庆","n":0}];
/* 道路分档（全项目唯一定义）：渲染（renderCity 内的 osmTier）用
 * 同一份分档表，地图上按档位分档着色。档位：4 高速 motorway、3 国
 * 道干线 trunk、2 城市主干道 primary、1 次干道
 * secondary/tertiary、0 普通街道及其余；无真实字段（rh 缺失/空
 * 值）返回 -1，渲染落入中性桶。 */
function roadTier(hw){
 if(hw==null||hw==='')return -1;
 if(typeof hw==='number')return hw>=0&&hw<=4?hw:-1;
 switch(String(hw)){
  case 'motorway': case 'motorway_link': return 4;
  case 'trunk': case 'trunk_link': return 3;
  case 'primary': case 'primary_link': return 2;
  case 'secondary': case 'secondary_link': case 'tertiary': case 'tertiary_link': return 1;
  default: return 0;}}
const __cache={},__pending={};
let openSeq=0,pendingOpen=-1;
/* 当前打开的城市序号（城市名下拉的当前标记、地标名单的取数口径）：
 * openCity 进入时写入，exitCity 退出时清回 -1。 */
let curCity=-1;
/* 地标显示/隐藏状态（地标模块管理）：被隐藏的地标名集合，只在本页
 * 打开期间保存在内存里。沙盘建模时按它决定地标塔是否可见（已建好
 * 的经 sandLmGroups 注册表即时切换），城市视图生成时在地标成网格
 * 一步按它跳过（见 renderCity 地标循环与 buildSandCity）。数据与
 * 计数一律不动，隐藏只影响立不立模型。 */
const __lmHidden=new Set();
window.__lmHidden=__lmHidden;
const sandLmGroups={};
function lmApplySandVisibility(name){
 const gs=sandLmGroups[name];if(!gs)return;
 const vis=!__lmHidden.has(name);
 for(const g of gs)g.visible=vis;}

// 返回目标：从首页进城返回首页，从沙盘进城返回沙盘。nextReturnTo 由
// 沙盘点击在调用 openCity 之前预先指定（沙盘点开城市时沙盘会先隐藏，
// 不能靠「沙盘是否可见」判断）。
let cityReturnTo='home',nextReturnTo=null;
// 同一脚本同时只加载一份（__shardPending 去重）：首页提前加载
// three.min.js 尚在途时用户就点进城市，进城路径与提前加载共用
// 同一次下载，不重复请求；加载成功后条目保留，后续调用直接
// 返回已完成的 Promise。失败时清除条目，进城重试照常重新加载。
const __shardPending={};
function loadShard(src){
 if(__shardPending[src])return __shardPending[src];
 const p=new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=()=>res();s.onerror=()=>rej(new Error('shard load failed'));document.head.appendChild(s);});
 __shardPending[src]=p;
 p.then(()=>{if(window.cslog)cslog('脚本','加载完成 '+src);},()=>{if(window.cslog)cslog('脚本','加载失败 '+src);});
 p.catch(()=>{if(__shardPending[src]===p)delete __shardPending[src];});
 return p;}
// ---- 分片二进制传输（2026-12-21 加载效能优化）----
// 此前分片是「gzip 字节 → base64 文本 → JS 脚本文件」三层包装：base64
// 使下载量比 gzip 本体多出三分之一，浏览器还要先解析数 MB 的脚本
// 文本、再 atob 还原。现改为直接 fetch 二进制分片文件：城市数据
// assets/city-<i>.bin、基底高程 assets/base-<i>-elev.bin。水体已于
// 2026-12-22 全项目删除：原水面分片 base-<i>-water.bin 与海洋层
// 一并移除，海平面以下与陆地同样按普通地形渲染。
// 各 .bin 内的 gzip 字节与原分片逐字节相同（转换时逐城校验：解压
// 结果与原分片解码结果逐字节一致、建筑计数一致），解码
// 结果与数据精度不变；每城下载量因此统一减少约 25%。
// 原始文件缓存：下载到的分片原始字节（ArrayBuffer）按 URL 存入
// __rawCache，前台加载与后台预下载共用同一份缓存——预下载过的文
// 件，前台加载时直接命中、跳过下载阶段，只做解码与渲染。缓存里
// 只存原始字节、不存解码结果（解码仍在进城时进行）。
const __rawCache={},__rawPending={};
/* ---------- 下载字节落盘（2026-12-25 改：不可变、按版本寻址） ----------
 * 二十个数据文件的请求地址统一带数据版本：原路径 + '?v=' +
 * __DATA_VER（见下方数据版本一节）。同一版本下地址即内容——
 * 地址不变，字节永远不变——落盘因此不再对账：按带版本号的
 * 完整地址查 Cache Storage，命中且字节数与 __dlSizes 的期望
 * 值一致就直接用、不发任何网络请求；未命中才下载，成功后存
 * 入落盘再返回。数据一旦变化必然推版本号，新地址与旧条目天
 * 然隔离，绝不读到旧数据。此前的对账式落盘（同日第 ④ 件：
 * 带 ETag / Last-Modified 向服务器对账、304 用落盘、失败用
 * 落盘兜底，及后来的版本清单快路）整套已删除。本节口径不
 * 变：落盘只存原始字节，解码与计数口径与网络路径完全一致
 * （命中落盘按已完成计入进度）；Cache Storage 不可用（旧环
 * 境、隐私模式、配额不足）时所有落盘读写静默失败、自动退回
 * 纯内存现状，不报错、不阻断下载。本节两函数供统一下载器使
 * 用（__diskGet 查落盘命中、__diskPut 在主线程直连取回后存
 * 盘）；下载 Worker 内另有一份同口径的存盘实现。 */
const __DISK_CACHE_NAME='cityscope-data-v1';
async function __diskGet(url){
 try{
  if(!window.caches)return null;
  const cache=await caches.open(__DISK_CACHE_NAME);
  const resp=await cache.match(url);
  if(!resp)return null;
  const buf=await resp.arrayBuffer();
  if(!buf||!buf.byteLength)return null;
  return {buf:buf};
 }catch(e){return null;}
}
function __diskPut(url,resp){
 try{
  if(!window.caches)return;
  // 地址即内容（带数据版本号）：存入无需任何校验标记。
  const clone=resp.clone();
  caches.open(__DISK_CACHE_NAME).then(c=>c.put(url,clone)).catch(()=>{});
 }catch(e){}
}
/* 旧版本落盘清理（下载启动时顺带做，整个会话只做一次）：落
 * 盘里同一数据文件只留当前版本一份——遍历缓存键，凡文件名
 * 是 city-<i>.bin 或 base-<i>-elev.bin、而地址带的 v 参数不是
 * 当前 __DATA_VER 的（旧版本号、改版前无版本号的旧条目、旧
 * 版本清单残项），一律删掉；其他键一概不碰，缓存名不变。清
 * 理静默进行，失败不影响下载。 */
let __dlCleaned=false;
function __dlCleanOldVers(){
 if(__dlCleaned)return;__dlCleaned=true;
 try{
  if(!window.caches)return;
  caches.open(__DISK_CACHE_NAME).then(async cache=>{
   const keys=await cache.keys();
   for(const req of keys){
    try{
     const u=new URL(req.url);
     const seg=u.pathname.split('/').pop();
     if(!/^city-\d+\.bin$/.test(seg)&&!/^base-\d+-elev\.bin$/.test(seg))continue;
     if(u.searchParams.get('v')===__DATA_VER)continue;
     await cache.delete(req);
    }catch(e){}
   }
  }).catch(()=>{});
 }catch(e){}
}
// ---- 十城总下载进度（首页地图区右下角显示）----
// 口径：分子是二十个文件经本通道真实读到的字节数，分母是二
// 十个文件的真实总字节，不估算、不虚报；二十个文件全部下完
// 才报完成。DOM 每 250ms 最多更新一次，每次只改细线长度
// （transform）与百分比文字，不触发其他布局变化。
// 分母来源（2026-12-23 修复）：分片文件是随构建发布的固定文
// 件，其真实字节数在构建时即已确定（下表与 assets 内的文件逐
// 一对应），故分母开局即按此真实总数初始化；响应带
// Content-Length 时仍逐个对账，不一致时按响应值校正分母。
// 失败口径（2026-12-26 改）：文件在统一下载器里 6 次尝试用
// 尽才算失败（见下方下载器一节），进度停在真实比例不假报；
// 有失败文件时进度条本身给出重试入口（点击重跑未完成文
// 件）；失败文件之后经任一路径下成功，计数照常走完。
const __dlSizes={'assets/city-0.bin':8975228,'assets/base-0-elev.bin':2578407,
 'assets/city-1.bin':7334033,'assets/base-1-elev.bin':2253967,
 'assets/city-2.bin':3481552,'assets/base-2-elev.bin':1683340,
 'assets/city-3.bin':4150298,'assets/base-3-elev.bin':1994837,
 'assets/city-4.bin':6258230,'assets/base-4-elev.bin':1588692,
 'assets/city-5.bin':5684340,'assets/base-5-elev.bin':2436734,
 'assets/city-6.bin':3683964,'assets/base-6-elev.bin':1919885,
 'assets/city-7.bin':7933390,'assets/base-7-elev.bin':2366327,
 'assets/city-8.bin':5168484,'assets/base-8-elev.bin':2099456,
 'assets/city-9.bin':5094039,'assets/base-9-elev.bin':3032525};
// 数据版本（2026-12-25 改：不可变、按版本寻址）：二十个数据
// 文件的请求地址统一带 '?v='+本常数，地址即内容——同一版本
// 下字节永远不变，落盘按带版本号的完整地址命中即用、不发网
// 络请求、不再对账；只有数据真换了才重新下载（新版本新地
// 址），旧版本条目由启动清理删掉（见落盘一节）。纪律：分片
// 字节有任何变化（重新生成数据）时，必须在更新上表
// __dlSizes 的同时把这个版本号往前推一格，两处永远一起改。
// 版本号只在本常数一处定义：带版本地址由主线程统一下载器
// 统一拼出，下载 Worker 只按收到的完整地址取数，不另存一份。
const __DATA_VER='20251227-1';
// 数据来源（2026-12-26 测试版改动：只换数据来源，其余口径不
// 变）：二十个数据文件有三级来源——一级 jsDelivr CDN（仓库
// wenfeng-tech/cityscope 按数据版本打的标记 'v'+__DATA_VER）、
// 二级 GitHub Pages、三级仓库内相对地址；统一下载器每次尝试
// 按级轮换（见 __dlTryUrls），一级成功即止。落盘口径整套保
// 留：键仍是带版本号的平台绝对地址，命中判定、字节数核对、
// 存盘逻辑都不动，任一来源取回的字节都经同一条校验与落盘路
// 径入盘。
const __GH_DATA_REPO='wenfeng-tech/cityscope';
const __CDN_BASE='https://cdn.jsdelivr.net/gh/'+__GH_DATA_REPO+'@v'+__DATA_VER+'/data/';
const __PAGES_BASE='https://wenfeng-tech.github.io/cityscope/data/';
// 按相对路径（如 'assets/city-0.bin'）拼三级地址：文件名取末
// 段，三级即仓库内相对地址。
function __dlTierUrls(url,vurl){
 const fn=url.slice(url.lastIndexOf('/')+1);
 return[__CDN_BASE+fn,__PAGES_BASE+fn,'data/'+fn];}
const __dl={total:0,got:0,done:0,files:20,failed:false,last:0,timer:0};
for(const __dk in __dlSizes)__dl.total+=__dlSizes[__dk];
// 6 次尝试用尽仍失败的数据文件记在这里：进度条据此亮重试入
// 口，重跑成功即删。
const __dlFailedUrls={};
function dlRender(){
 const el=document.getElementById('dlprog');if(!el)return;
 const fill=document.getElementById('dlfill'),txt=document.getElementById('dlpct');
 __dlBindRetry(el);
 if(__dl.done>=__dl.files){
  // 二十个文件全部下完：细线落到满格，百分比数字换成对号，
  // 指示不隐藏、常驻显示（2026-12-25 晚他改定，原为下完隐藏）。
  if(fill)fill.style.transform='scaleX(1)';
  if(txt)txt.textContent='✓';
  el.style.pointerEvents='none';el.style.cursor='';el.title='';
  el.style.display='flex';return;}
 // 显示守门（2026-12-25 定）：预下载启动前一律不显示——
 // 启动前只有前台点城可能经 fetchBuf 记下字节，那时人已离开首
 // 页，进度条更不该在首页上露面；启动后也要等第一批真实字节到
 // 达（got>0）才显示，绝不先摆一个 0% 再慢慢走。预下载随后启
 // 动时，这里按含前台已下字节的真实比例显示，不回退到 0%。
 if(!__pfStarted||__dl.got<=0){el.style.display='none';return;}
 el.style.display='flex';
 const f=__dl.total>0?Math.min(1,__dl.got/__dl.total):0;
 if(fill)fill.style.transform='scaleX('+f+')';
 const failedN=Object.keys(__dlFailedUrls).length;
 if(failedN>0){
  // 有文件 6 次尝试用尽仍失败：百分比停在真实比例，进度条
  // 本身即重试入口（点击重跑未完成文件，见 __dlBindRetry）。
  if(txt)txt.textContent=Math.floor(f*100)+'% 失败·点击重试';
  el.style.pointerEvents='auto';el.style.cursor='pointer';
  el.title='有 '+failedN+' 个文件下载失败，点击重试';
 }else{
  if(txt)txt.textContent=Math.floor(f*100)+'%';
  el.style.pointerEvents='none';el.style.cursor='';el.title='';
 }}
function dlTick(){
 const now=performance.now(),wait=250-(now-__dl.last);
 if(wait<=0){__dl.last=now;dlRender();}
 else if(!__dl.timer){__dl.timer=setTimeout(()=>{__dl.timer=0;__dl.last=performance.now();dlRender();},wait);}}
/* ---------- 统一下载器（2026-12-26 整段重写） ----------
 * 旧下载链整段删除，只剩这一条路径：首页预下载与前台进城加
 * 载都经 fetchBuf 进同一个队列下载器（城市路径原有的失败提
 * 示与重跑保留在上层 openCity，不在本节）。
 * 旧链的病（倒查结论，见 dlfix-work 倒查报告）：整条链没有
 * 一处超时——Worker 内 fetch 裸等、主线程 Promise 只等
 * Worker 回话，请求在通道里不被应答时双双永久挂死；Worker
 * 内写的 3 次重试以 fetch 抛错为推进条件，挂死时停在第一
 * 圈；直连兜底的触发条件（Worker 创建失败 / 运行中报错）与
 * 挂死无关、永不触发；首页 20 个文件一瞬间全并发、失败被静
 * 默吞掉且无人重发。
 * 新下载器的规矩（2026-12-26 定）：
 * - 队列滚动下载：同时最多 8 个文件在途，其余排队，先入先出。
 * - 单次尝试硬超时 5 秒：Worker 内 fetch 带 AbortController
 *   5 秒中断；主线程对每次 Worker 尝试同设 5 秒看门狗，对直
 *   连 fetch 同设 5 秒中断。超时即判该次失败并清掉等待，绝
 *   不无限等。
 * - 每文件最多 6 次尝试：第 1/3/5 次走下载 Worker、第 2/4/6
 *   次走主线程直连，交替换通道；尝试间隔 200 毫秒；每次尝试
 *   的取数地址按三级来源轮换（一级 CDN、二级 Pages、三级仓
 *   库内相对地址，见 __dlTryUrls）。
 * - 取数本体（整包一次取回，2026-12-24 定）：r.arrayBuffer()
 *   整包取回，字节接收与拼装在主线程之外完成，主线程每个文
 *   件只接触一次成品 ArrayBuffer；计数随之按整包计入（口径
 *   见 __dlCountDisk / __dlCountNet）。
 * - 落盘口径不变：数据文件先按带版本号的完整地址查落盘，
 *   命中且字节数与 __dlSizes 期望值一致就直接用、不发网络请
 *   求；网络取回成功后存入落盘再返回（Worker 通道在 Worker
 *   内存盘、直连通道在主线程存盘，键同为带版本号地址）。
 * - 6 次用尽才判失败：记入 __dlFailedUrls，进度条亮重试入
 *   口；点击只重跑未完成文件。
 * 下载 Worker 本体只做单次取数（单 fetch、5 秒中断、成功存
 * 盘回传），重试与换通道全在主线程下载器里——旧链那种「重
 * 试循环被挂死堵死」在结构上不再可能。Worker 创建失败或运
 * 行中报错时，Worker 尝试立即判失败、轮换自动落到直连尝
 * 试，不再有全局直连模式开关。 */
const __DL_CONC=8,__DL_TRIES=6,__DL_TIMEOUT=5000,__DL_GAP=200;
// ---- 队列：同时在途文件数不超过 __DL_CONC ----
const __dlQueue=[];let __dlActive=0;
function __dlPump(){
 while(__dlActive<__DL_CONC&&__dlQueue.length>0){
  const run=__dlQueue.shift();__dlActive++;
  run().then(__dlJobDone,__dlJobDone);
 }}
function __dlJobDone(){__dlActive--;__dlPump();}
function __dlEnqueue(fn){
 return new Promise((resolve,reject)=>{
  __dlQueue.push(()=>fn().then(resolve,reject));
  __dlPump();
 });}
// ---- 下载 Worker（只做单次取数）----
let __dlWorker=null,__dlWorkerDead=false,__dlSeq=0;const __dlPending={};
const __DL_WORKER_SRC=
 'var __DISK_CACHE_NAME="cityscope-data-v1";'
 +'function __diskPut(url,resp){try{if(typeof caches==="undefined")return;var clone=resp.clone();caches.open(__DISK_CACHE_NAME).then(function(c){return c.put(url,clone);}).catch(function(){});}catch(e){}}'
 +'onmessage=function(e){var d=e.data;(async function(){'
 +'var ac=null,timer=null;'
 +'if(typeof AbortController!=="undefined"){ac=new AbortController();timer=setTimeout(function(){try{ac.abort();}catch(e){}},5000);}'
 +'try{'
 +'var r=await fetch(d.url,ac?{signal:ac.signal}:undefined);'
 +'if(!r.ok)throw new Error("shard fetch failed");'
 +'var len=parseInt(r.headers.get("Content-Length")||"0",10)||0;'
 +'if(d.ver&&d.key)__diskPut(d.key,r);'
 +'var buf=await r.arrayBuffer();'
 +'if(timer)clearTimeout(timer);'
 +'postMessage({id:d.id,ok:true,buf:buf,len:len},[buf]);'
 +'}catch(err){if(timer)clearTimeout(timer);postMessage({id:d.id,ok:false,msg:(err&&err.message)||String(err)});}'
 +'})();};';
function ensureDlWorker(){
 if(__dlWorker)return __dlWorker;
 if(__dlWorkerDead||!window.Worker)throw new Error('no worker');
 __dlWorker=new Worker(URL.createObjectURL(new Blob([__DL_WORKER_SRC],{type:'text/javascript'})));
 __dlWorker.onmessage=e=>{const p=__dlPending[e.data.id];if(p){delete __dlPending[e.data.id];p(e.data);}};
 __dlWorker.onerror=()=>{if(window.cslog)cslog('错误','下载 Worker 报错，后续尝试自动走直连通道');__dlWorkerDead=true;__dlWorker=null;for(const k in __dlPending){const p=__dlPending[k];delete __dlPending[k];p(null);}};
 return __dlWorker;}
// Worker 通道单次尝试：发一条消息、等一个回话；5 秒看门狗到
// 点即判失败并清掉待决项（Worker 迟到的回话无人认领、直接丢
// 弃），Worker 内部 fetch 另有 5 秒中断兜底，两边谁先到都收口。
function __dlWorkerTry(url,key,ver){
 return new Promise((resolve,reject)=>{
  let wk;
  try{wk=ensureDlWorker();}
  catch(e){reject(e);return;}
  const id=++__dlSeq;
  const timer=setTimeout(()=>{
   if(__dlPending[id]){delete __dlPending[id];reject(new Error('下载超时'));}
  },__DL_TIMEOUT);
  __dlPending[id]=d=>{
   clearTimeout(timer);
   if(!d){reject(new Error('download worker error'));return;}
   if(d.ok)resolve({buf:d.buf,len:d.len||0});
   else reject(new Error(d.msg||'shard fetch failed'));
  };
  try{wk.postMessage({id:id,url:url,key:key||'',ver:ver?1:0});}
  catch(e){clearTimeout(timer);delete __dlPending[id];reject(e);}
 });}
// 主线程直连单次尝试：fetch 全程挂 5 秒中断（响应体读完才算
// 到手）；是数据文件（key 非空）时先克隆存盘再消费，口径不变。
async function __dlDirectTry(url,key){
 const ac=(typeof AbortController!=='undefined')?new AbortController():null;
 const timer=ac?setTimeout(()=>{try{ac.abort();}catch(e){}},__DL_TIMEOUT):0;
 try{
  const r=await fetch(url,ac?{signal:ac.signal}:undefined);
  if(!r.ok)throw new Error('shard fetch failed');
  const len=parseInt(r.headers.get('Content-Length')||'0',10)||0;
  if(key)__diskPut(key,r);
  const buf=await r.arrayBuffer();
  return {buf:buf,len:len};
 }finally{if(timer)clearTimeout(timer);}
}
// 每次尝试的取数地址（统一拼成绝对地址再交给任一通道）：
// 数据文件按三级来源轮换——第 1 次用一级、第 2 次用二级、
// 第 3 次用三级、第 4 次回一级；表外文件只有一个地址。
function __dlTryUrls(url,vurl){
 if(__dlSizes[url]==null)return [vurl];
 return __dlTierUrls(url,vurl).map(u=>new URL(u,location.href).href);}
// 进度计入（口径与旧链逐字一致）：落盘命中只按字节数计入、
// 不对账分母；网络取回先按 Content-Length 对账分母再计入。
// 二十个文件全部下完是全量解析的启动门槛：每完成一个文件通
// 知一次（__pipeKick），解析流程自己判断是否已满二十个。
function __dlCountDisk(buf){
 __dl.got+=buf.byteLength;__dl.done++;dlTick();
 if(window.__pipeKick)window.__pipeKick();}
function __dlCountNet(url,buf,len){
 if(len>0){const kn=__dlSizes[url];
  if(kn==null){__dlSizes[url]=len;__dl.total+=len;}
  else if(kn!==len){__dl.total+=len-kn;__dlSizes[url]=len;}}
 if(__dlSizes[url]==null){__dlSizes[url]=buf.byteLength;__dl.total+=buf.byteLength;}
 __dl.got+=len>0?len:buf.byteLength;__dl.done++;dlTick();
 if(window.__pipeKick)window.__pipeKick();}
// 单个数据文件的完整作业（在队列里执行）：先按带版本号地址
// 查落盘，命中且字节数合期望就直接用、不发网络请求；未命中
// 才进尝试循环（最多 6 次、通道交替、地址轮换、间隔 200 毫
// 秒），任一次成功即计入进度并返回字节，6 次用尽才抛失败。
async function __dlJob(url){
 const exp=__dlSizes[url];
 const key=new URL(url+'?v='+__DATA_VER,location.href).href;
 __dlCleanOldVers();
 const disk=await __diskGet(key);
 if(disk&&disk.buf.byteLength===exp){
  __dlCountDisk(disk.buf);
  if(window.cslog)cslog('下载','完成 '+url+' '+disk.buf.byteLength+' 字节（落盘缓存命中）');
  return disk.buf;
 }
 const urls=__dlTryUrls(url,key);
 let lastErr=null;
 for(let a=0;a<__DL_TRIES;a++){
  try{
   const res=(a%2===0)?await __dlWorkerTry(urls[a%urls.length],key,1)
    :await __dlDirectTry(urls[a%urls.length],key);
   __dlCountNet(url,res.buf,res.len);
   if(window.cslog)cslog('下载','完成 '+url+' '+res.buf.byteLength+' 字节');
   return res.buf;
  }catch(e){lastErr=e;
   if(a<__DL_TRIES-1)await new Promise(r=>setTimeout(r,__DL_GAP));}
 }
 throw lastErr||new Error('shard fetch failed');
}
// 表外文件的取字节作业（__fetchRaw 用）：与数据文件共用同一
// 队列与同一对通道，同样 5 秒超时、通道交替，最多 4 次尝
// 试；不查落盘、不计入二十个文件的进度口径。
async function __dlRawJob(absUrl){
 const u=new URL(absUrl,location.href).href;
 let lastErr=null;
 for(let a=0;a<4;a++){
  try{
   return (a%2===0)?await __dlWorkerTry(u,null,0):await __dlDirectTry(u,null);
  }catch(e){lastErr=e;
   if(a<3)await new Promise(r=>setTimeout(r,__DL_GAP));}
 }
 throw lastErr||new Error('fetch failed');
}
/* 页面内联脚本的取字节通道（index.html 主页地形高清图用）：
 * 走统一下载器取回字节，只取字节、不经手进度口径。 */
window.__fetchRaw=async function(absUrl){
 const res=await __dlEnqueue(()=>__dlRawJob(absUrl));
 return res.buf;
};
// 唯一取数入口：前台进城加载与后台预下载共用。同一 URL 同时
// 只下一份（__rawPending 去重），已下完的直接命中 __rawCache；
// 取回的只是原始字节，解码与生成不在这里发生。6 次尝试用尽
// 才失败：记日志、把文件记入 __dlFailedUrls（进度条据此亮重
// 试入口）、进度停在真实比例、抛给调用方（前台自有失败提示
// 与重跑，口径不变）。
function fetchBuf(url){
 if(__rawCache[url])return Promise.resolve(__rawCache[url]);
 if(__rawPending[url])return __rawPending[url];
 if(window.cslog)cslog('下载','开始 '+url);
 const p=__dlEnqueue(()=>__dlJob(url))
  .then(buf=>{__rawCache[url]=buf;delete __rawPending[url];
   if(__dlFailedUrls[url]){delete __dlFailedUrls[url];dlRender();}
   return buf;})
  .catch(e=>{delete __rawPending[url];
   if(__dlSizes[url]!=null)__dlFailedUrls[url]=1;
   if(window.cslog)cslog('下载','失败 '+url+' '+((e&&e.message)||e));
   if(!__dl.failed){dlRender();__dl.failed=true;}
   throw e;});
 __rawPending[url]=p;return p;}
// 首页进度条的重试入口（dlRender 在有失败文件时调用绑定）：
// 点击只重跑未完成文件——已在 __rawCache 的跳过，其余经
// fetchBuf 重新入队（新一轮 6 次尝试）。
let __dlRetryBound=false;
function __dlBindRetry(el){
 if(__dlRetryBound)return;__dlRetryBound=true;
 el.addEventListener('click',()=>{
  const list=Object.keys(__dlFailedUrls);
  if(!list.length)return;
  for(const u of list)delete __dlFailedUrls[u];
  __dl.failed=false;
  if(window.cslog)cslog('预下载','点击重试：重跑未完成文件 '+list.length+' 个');
  dlRender();
  for(const u of list){if(!__rawCache[u])fetchBuf(u).catch(()=>{});}
 });}
// ---- 后台预下载（启动时机见下方 schedulePrefetch）----
// 规矩（2026-12-23 定，启动时机 2026-12-25 改为首屏稳住即启）：十座
// 城的分片文件（每城建筑分片 + 基底高程，共 20 个文件）在预
// 下载启动后全部提交给统一下载器排队下载（同时在途最多 8
// 个、滚动推进）；后台只把原始字节取回存入 __rawCache，本
// 步不解码、不生成、不渲染——二十个文件全部到齐后由全量解
// 析流程接手（见 loadCity 后解析一节）。前台点击加载走同一
// 路 fetchBuf：已下完的命中缓存，下到一半的共用同一次下载，
// 前台不经任何闸门、不受后台影响。预下载失败静默（下载器内
// 已自动尝试 6 次），仍失败的文件在进度条上留重试入口，用户
// 点开该城时前台也照常重新下载。
let __pfStarted=false;
function startPrefetch(){
 if(__pfStarted)return;__pfStarted=true;
 dlRender();
 if(window.cslog)cslog('预下载','启动：十城 20 个文件排队下载');
 for(let i=0;i<10;i++){
  fetchBuf('assets/city-'+i+'.bin').catch(()=>{});
  fetchBuf('assets/base-'+i+'-elev.bin').catch(()=>{});
 }
 // three.js 提前加载（2026-12-24）：与十城预下载同一时机（即
 // 下方 schedulePrefetch 决定的同一次启动）并行启
 // 动，加载方式与进城时完全一致（同一个 loadShard 动态脚本
 // 注入，同一文件、同一版本），只是时机提前到首页阶段：脚本
 // 下好并解析后 window.THREE 即就绪，第一次进城时 openCity
 // 的「!window.THREE 才加载」判断直接跳过，不再现等下载。提
 // 前加载不计入右下角二十个文件的进度口径（分母分子均不
 // 变）；失败静默，进城时原路径照常加载（含失败重试）。第
 // 二次起浏览器缓存命中，本就无等待，不受影响。
 if(!window.THREE)loadShard('assets/three.min.js').catch(()=>{});
}
// 启动时机（2026-12-25 加载逻辑重写时定）：不设任何固定等待
// ——以双重 requestAnimationFrame 等首屏第一帧完整画出、页面
// 可交互，调度一进入就立即启动预下载，不等定时、不等空闲回
// 调；启动后二十个文件全部入队、由下载器滚动下载，口径不变
// （见上方规矩），three.js 预载在 startPrefetch 内随同一次启
// 动同步提前。__pfStarted 守门保证只启动一次。右下角进度指示的显示
// 规矩不变：仍由 dlRender 守门，启动后也要等第一批真实字节
// 到达才显示。
// 前台点城不经本调度：openCity/loadCity 直接走 fetchBuf，预
// 下载未启动时照样立即下载，绝不等本调度的启动时间；已
// 由前台下起的文件经 __rawPending/__rawCache 去重，预下载启
// 动时不重复请求。
let __pfScheduled=false;
function schedulePrefetch(){
 if(__pfScheduled||__pfStarted)return;__pfScheduled=true;
 startPrefetch();}
if(window.cslog)cslog('启动','应用脚本加载完成，首屏就绪后启动预下载');
if(window.requestAnimationFrame){
 requestAnimationFrame(()=>{requestAnimationFrame(schedulePrefetch);});
}else{schedulePrefetch();}
function gunzipStream(buf){
 return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')));}
// gzip 二进制 → JSON（城市数据用，解码口径与原
// decodeShard 完全一致：gunzip 后 JSON.parse，内容逐字节相同）。
let __jsonWorker=null,__jsonSeq=0;const __jsonPending={};
/* 解码 Worker（解码与全量解析共用同一个）：源码含两条分支——
 * 解码分支与原有逐字一致；全量解析分支（pre:1，2026-12-25 新
 * 增）在同一次解压解析里先执行地标定位，再把城市数据回传主
 * 线程（见 loadCity 后解析一节）。roadTier /
 * applyLandmarkRecords 等函数以源码原样注入（toString），
 * LANDMARK_SPECS 以 JSON 数据注入。 */
function ensureJsonWorker(){
 if(__jsonWorker)return __jsonWorker;
 if(!window.Worker)throw new Error('no worker');
 let prefix='';
 try{
  prefix='var LANDMARK_SPECS='+JSON.stringify(window.__LMODELS||{})+';'
   +'var roadTier='+roadTier.toString()+';'
   +(window.__applyLandmarkRecords?('var applyLandmarkRecords='+window.__applyLandmarkRecords.toString()+';'):'')
   +'var MODEL_ONLY_SPECS='+JSON.stringify(window.__MODELS||{})+';'
   +(window.__applyModelOnlyRecords?('var applyModelOnlyRecords='+window.__applyModelOnlyRecords.toString()+';'):'');
 }catch(e){prefix='';}
 const src=prefix+'onmessage=function(e){var d=e.data;(async function(){try{var resp=new Response(new Blob([d.buf]).stream().pipeThrough(new DecompressionStream("gzip")));var txt=await resp.text();var city=JSON.parse(txt);if(d.pre){if(city&&city.b){if(typeof applyLandmarkRecords==="function")applyLandmarkRecords(d.ci,city);if(typeof applyModelOnlyRecords==="function")applyModelOnlyRecords(d.ci,city);}postMessage({id:d.id,ok:1,obj:city});}else{postMessage({id:d.id,ok:1,obj:city});}}catch(err){postMessage({id:d.id,ok:0});}})();};';
 __jsonWorker=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
 __jsonWorker.onmessage=e=>{const p=__jsonPending[e.data.id];if(p){delete __jsonPending[e.data.id];p(e.data);}};
 __jsonWorker.onerror=()=>{if(window.cslog)cslog('错误','解码 Worker 报错，待处理任务已回退');for(const k in __jsonPending){const p=__jsonPending[k];delete __jsonPending[k];p(null);}__jsonWorker=null;};
 return __jsonWorker;}
async function decodeJsonBin(buf){
 // 解压 + JSON.parse 移入 Web Worker（2026-12-22 二次修复）：城市分片
 // 解压后是数十 MB 的 JSON 文本，主线程 JSON.parse 是单次不可分片的
 // 长同步任务（数百毫秒起），与高程差分同理移出主线程；解析结果与
 // 主线程同一 JSON.parse 逐值一致。Worker 不可用、出错、超时或回
 // 传失败时，自动回退主线程原路径（下方 catch），结果不变。
 try{
  const wk=ensureJsonWorker();
  const id=++__jsonSeq,send=buf.slice(0);
  const res=await new Promise(r=>{
   let settled=false;
   const finish=v=>{if(!settled){settled=true;r(v);}};
   __jsonPending[id]=finish;
   setTimeout(()=>{if(__jsonPending[id]){delete __jsonPending[id];finish(null);}},30000);
   wk.postMessage({id:id,buf:send},[send]);});
  if(res&&res.ok)return res.obj;
  throw new Error('worker decode failed');
 }catch(e){
  const txt=await gunzipStream(buf).text();
  return JSON.parse(txt);}}
// 高程差分解码（管线 3.0 口径不变）：2048×2048 有符号 16 位整数米、
// 逐行差分 gzip 存储，解码即逐行前缀和，结果与原 Terrarium PNG 解码
// 值逐格一致。此前前缀和在主线程与城市 JSON 解析串行争抢，现移到
// Web Worker 中与 JSON 解码真正并行（结果以可转移 Int16Array 回传，
// 数值与主线程同一算法逐格一致）；Worker 不可用、出错或超时未回
// 时，自动回退主线程同一算法，结果不变、只是少了并行。
function deltaDecodeSync(bytes,n){
 const deltas=new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2);
 const out=new Int16Array(n*n);
 for(let r=0;r<n;r++){let prev=0;const base=r*n;
  for(let x=0;x<n;x++){prev+=deltas[base+x];out[base+x]=prev;}}
 return out;}
let __elevWorker=null,__elevSeq=0;const __elevPending={};
function decodeElevBin(buf,n){
 // 解码全程放后台线程（定稿第 2 条）：gzip 原始字节直接送进
 // Worker，解压与逐行前缀和都在 Worker 里完成，主线程只收回传
 // 的 Int16Array。此前解压在主线程先行、只有前缀和进 Worker，
 // 解压那一段仍占主线程，现一并移出。Worker 不可用、出错、回
 // 传失败或超时时，回退主线程同一路径（gunzipStream 解压 +
 // deltaDecodeSync 前缀和），结果逐格一致、只是少了并行。
 // 返回值改为 {data, max}（2026-12-23）：高程最大值扫描一并在
 // Worker 的前缀和循环里顺带完成（max 字段），主线程不再全
 // 量扫描高程网格；回退主线
 // 程路径时才在主线程补扫一遍，数值与 Worker 口径逐格一致。
 const mainPath=()=>gunzipStream(buf).arrayBuffer()
  .then(ab=>{const data=deltaDecodeSync(new Uint8Array(ab),n);
   let mx=data.length?data[0]:0;
   for(let k=1;k<data.length;k++)if(data[k]>mx)mx=data[k];
   return {data:data,max:mx};});
 try{
  if(!window.Worker)throw new Error('no worker');
  if(!__elevWorker){
   const src='onmessage=function(e){var d=e.data;(async function(){try{var resp=new Response(new Blob([d.buf]).stream().pipeThrough(new DecompressionStream("gzip")));var ab=await resp.arrayBuffer();var deltas=new Int16Array(ab);var n=d.n;var out=new Int16Array(n*n);var mx=-32768;for(var r=0;r<n;r++){var prev=0,base=r*n;for(var x=0;x<n;x++){prev+=deltas[base+x];out[base+x]=prev;if(prev>mx)mx=prev;}}postMessage({id:d.id,buf:out.buffer,max:mx},[out.buffer]);}catch(err){postMessage({id:d.id,buf:null});}})();};';
   __elevWorker=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
   __elevWorker.onmessage=e=>{const p=__elevPending[e.data.id];if(p){delete __elevPending[e.data.id];p(e.data.buf?{data:new Int16Array(e.data.buf),max:e.data.max}:null);}};
   __elevWorker.onerror=()=>{if(window.cslog)cslog('错误','高程 Worker 报错，待处理任务已回退');for(const k in __elevPending){const p=__elevPending[k];delete __elevPending[k];p(null);}__elevWorker=null;};}
  const id=++__elevSeq,send=buf.slice(0);
  return new Promise(res=>{
   let settled=false;
   const finish=v=>{if(settled)return;settled=true;
    if(v)res(v);else mainPath().then(res,()=>res(null));};
   __elevPending[id]=finish;
   setTimeout(()=>{if(__elevPending[id]){delete __elevPending[id];finish(null);}},20000);
   __elevWorker.postMessage({id:id,buf:send,n:n},[send]);});
 }catch(e){return mainPath();}
}
// 基底组装：只下载解码高程一路；解码结果写回 __BASE[i] 缓存为
// {n, data:Int16Array, max}（max 为 Worker 内顺带算出的网格最
// 大值），再次进城直接命中、不再下载
// 解码。基底整体
// 失败时返回 null，渲染层回退平地，不阻塞进城。十城基底网格边长
// 均为 2048（转换时逐城校验）。水体层已于 2026-12-22 删除，基底
// 不再包含任何水面数据。
const BASE_N=2048;
async function ensureBase(i){
 const w=window.__BASE=window.__BASE||{};
 if(w[i]&&w[i].data)return w[i];
 try{
  const res=await fetchBuf('assets/base-'+i+'-elev.bin').then(buf=>decodeElevBin(buf,BASE_N));
  w[i]={n:BASE_N,data:res?res.data:null,max:res&&typeof res.max==='number'?res.max:0};
 }catch(e){return null;}
 return w[i]&&w[i].data?w[i]:null;
}
/* 分层流水线的取数/解码启动（定稿第 1、2、3、5 条）：两路并行
 * 启动后立即返回 Promise，不在此等待——城市数据走 fetchBuf（命
 * 中首页预下载的 __rawCache、或共用在途下载，点进城市时不再等
 * 网络下载）后由 decodeJsonBin 在 Web Worker 里解压解析；基底
 * 高程走 ensureBase（解压与差分解码全程在 Worker 里）。哪路先
 * 解完哪路先被生成阶段取用：renderCity 先取高程构建地形，城市
 * 数据到齐后再生成建筑与道路，不等全部解完才开始。已加载过的
 * 城市命中 __cache / __BASE 缓存，再次进入不重复下载与解码。 */
function startCityLoad(i){
 const baseP=ensureBase(i);
 let cityP;
 if(__cache[i])cityP=Promise.resolve(__cache[i]);
 else if(__pending[i])cityP=__pending[i];
 else{
  cityP=(async()=>{
   const city=await fetchBuf('assets/city-'+i+'.bin').then(buf=>decodeJsonBin(buf));
   // 地标模型定位（assets/landmarks.js）：第一批（上海、广州）与第二
   // 批（北京、天津、南京、杭州、武汉、西安、重庆）地标在此打标/新
   // 建记录，须在下方计数校正之前执行，新建记录计入栋数。
   if(window.__applyLandmarkRecords)window.__applyLandmarkRecords(i,city);
   if(window.__applyModelOnlyRecords)window.__applyModelOnlyRecords(i,city);
   // 加载时不做任何过滤：分片中的全部建筑记录一律照常渲染。200 米
   // 及以上存疑记录已于 2026-12-21 先逐栋核实、核实全部完成后统一删除
   // 不通过的 223 栋，删除直接写在分片里，本函数
   // 不再承担任何筛选职责。
   // 栋数以实际加载到的记录数为准自动校正：
   if(city.b&&CITY_META[i]&&CITY_META[i].n!==city.b.length){CITY_META[i].n=city.b.length;}
   __cache[i]=city;CITIES[i]=city;return city;
  })();
  __pending[i]=cityP;
  const clear=()=>{if(__pending[i]===cityP)delete __pending[i];};
  cityP.then(clear,clear);
 }
 return {cityP:cityP,baseP:baseP};
}
async function loadCity(i){
 const parts=startCityLoad(i);
 const city=await parts.cityP;
 await parts.baseP;
 return city;
}
/* ---------- 下载后全量解析与地形生成（2026-12-25 加载逻辑重写） ----------
 * 规矩（用户定）：加载只走一条直路，不再有空闲排队、前台让行、
 * 几何预生成这些调度。二十个数据文件（十城建筑分片 + 十城基底
 * 高程）全部下载完成后，立刻用现行解码 Worker 一次性把十座城
 * 市的全部数据（建筑、道路、绿地、高程）解析好——解析结果存
 * 入与进城加载同一份缓存（城市数据进 __cache / CITIES、基底高
 * 程进 __BASE）驻留。解析全部完成后，
 * 立刻把十座城市的地形数据（高程纹理字节 + 平均高 camY）逐城
 * 生成好存入 __terrPkgs 驻留，生成口径与 renderCity 进城现算
 * 逐式逐值一致（同一纹理填充）；某城地形生成
 * 完成即点亮首页地图上该城的圈环（__ringSync）。建筑、道路、
 * 绿地、地标、只建模等其余图层不在此列，仍按现行生成代码在
 * 用户点进城市时逐层生成，建成的场景按现行最近 3 座缓存。
 * 用户在解析/地形生成完成前点进某城：startCityLoad 经
 * __pending 共用正在进行的那一次解析（不重复发起），地形包尚
 * 未就绪的城由 renderCity 按现行路径当场生成地形，结果不变。
 * 某城解析失败（Worker 出错或超时）只标记跳过、不重试：该城
 * 点开时走现行前台路径。
 * 个别文件下载失败时 __dl.done 不满二十个，解析不启动；用户
 * 点城经前台 fetchBuf 补下成功后，门槛通知会再次触发本流程。 */
const __pipeState=[0,0,0,0,0,0,0,0,0,0]; // 解析：0 未开始 1 进行中 2 已就绪 3 失败跳过
const __terrState=[0,0,0,0,0,0,0,0,0,0]; // 地形：0 未开始 1 生成中 2 已就绪 3 失败
const __terrPkgs={}; // 逐城地形包 {td:Uint8Array, camY}，生成后驻留
let __pipeStarted=false;
/* 首页圈环点亮同步：该城地形生成完成（__terrState[i]===2）是
 * 唯一的就绪标记。地形包落存的那一刻由 __pipeTerrainCity 置
 * 位并调用本函数，给首页地图上该城的节点加 .ready——圈环闪烁
 * 动画只在 .ready 下运行（样式在 index.html 的 .node.ready
 * .ringO/.ringI 规则里），地形没备好的城市节点没有 .ready、
 * 圈环保持静止。 */
function __ringSync(i){
 try{
  const el=document.querySelector('.node[data-i="'+i+'"]');
  if(el)el.classList.toggle('ready',__terrState[i]===2);
 }catch(e){}
}
/* 解析专用通道：把某城分片原始字节交给解码 Worker，以 pre:1
 * 分支一次完成解压、解析与地标定位，回传 {obj}。Worker 不可
 * 用、出错或超时未回时返回 null，由 __pipeDoParse 回退主线程
 * 原口径解码，结果不变。 */
function preparseInWorker(ci,buf){
 return new Promise(resolve=>{
  let wk;try{wk=ensureJsonWorker();}catch(e){resolve(null);return;}
  const id=++__jsonSeq,send=buf.slice(0);
  let settled=false;
  const finish=v=>{if(!settled){settled=true;resolve(v);}};
  __jsonPending[id]=msg=>finish(msg&&msg.ok&&msg.obj?{obj:msg.obj}:null);
  setTimeout(()=>{if(__jsonPending[id]){delete __jsonPending[id];finish(null);}},60000);
  try{wk.postMessage({id:id,pre:1,ci:ci,buf:send},[send]);}
  catch(e){delete __jsonPending[id];finish(null);}
 });}
/* 解析一座城（永不抛错，失败返回 null）：经 preparseInWorker
 * 解析城市数据；写入缓存的口径与 startCityLoad 的前台路径逐
 * 项一致（地标定位、栋数校正、__cache / CITIES 回填）。Worker
 * 解析无结果时回退现行前台同路解码（decodeJsonBin + 地标定
 * 位），结果不变。 */
async function __pipeDoParse(i){
 const nm=CITY_META[i]?CITY_META[i].name:i;
 // 前台在途解析必须在此同步取（本函数第一个 await 之前）：调
 // 用方 __pipeParseCity 是在本函数返回 Promise 之后，才把本函
 // 数的 Promise 登记进 __pending 的——此刻同步读到的只可能是
 // startCityLoad 更早登记的前台解析；若等到下方 await 之后再
 // 读 __pending，读到的会是自己的登记，await 它等于等自己、
 // 整条流程自锁（上一轮半成品的实际缺陷，接手时查实并在此
 // 修掉）。
 const fgP=__pending[i]||null;
 try{
  if(__cache[i]){
   // 已被前台点城解析：数据直接沿用。
   if(window.cslog)cslog('解析','完成（前台已解析） '+nm);
   return __cache[i];}
  if(fgP){
   // 前台正在解析同一城：共用这一次解析。
   try{const fc=await fgP;
    if(fc&&__cache[i]){
     if(window.cslog)cslog('解析','完成（与前台共用） '+nm);
     return __cache[i];}}catch(e){/* 前台解析失败，落到下方自行解析 */}}
  const buf=__rawCache['assets/city-'+i+'.bin'];
  if(!buf){
   if(window.cslog)cslog('解析','跳过（无原始字节） '+nm);
   return null;}
  const res=await preparseInWorker(i,buf);
  if(!res||!res.obj||!res.obj.b){
   // 回退路径：与前台加载同一解码通道。
   try{
    const city=await decodeJsonBin(buf);
    if(city&&city.b){
     if(window.__applyLandmarkRecords)window.__applyLandmarkRecords(i,city);
     if(window.__applyModelOnlyRecords)window.__applyModelOnlyRecords(i,city);
     if(CITY_META[i]&&CITY_META[i].n!==city.b.length)CITY_META[i].n=city.b.length;
     if(!__cache[i]){__cache[i]=city;CITIES[i]=city;}
     if(window.cslog)cslog('解析','完成（回退主线程解码） '+nm);
     return __cache[i];}
   }catch(e){/* 落到下方失败收尾 */}
   if(window.cslog)cslog('解析','失败（解码无结果） '+nm);
   return null;}
  const city=res.obj;
  if(!__cache[i]){
   // 地标定位已在 Worker 内执行；此处再调一次为幂等空转（函数
   // 内有 __lmDone 守门），只为与前台路径保持同一口径。
   if(window.__applyLandmarkRecords)window.__applyLandmarkRecords(i,city);
   if(window.__applyModelOnlyRecords)window.__applyModelOnlyRecords(i,city);
   if(city.b&&CITY_META[i]&&CITY_META[i].n!==city.b.length)CITY_META[i].n=city.b.length;
   __cache[i]=city;CITIES[i]=city;}
  if(window.cslog)cslog('解析','完成 '+nm);
  return __cache[i];
 }catch(e){
  if(window.cslog)cslog('解析','失败 '+nm);
  return null;}
}
/* 解析一座并登记进度：解析 Promise 同时登记进 __pending 与前
 * 台共用，用户恰好点中这一城时 startCityLoad 直接共用这一次
 * 解析、不重复发起（登记办法与口径同此前台共用规则）。 */
async function __pipeParseCity(i){
 if(__cache[i]){__pipeState[i]=2;return __cache[i];}
 __pipeState[i]=1;
 const p=__pipeDoParse(i);
 if(!__pending[i]&&!__cache[i]){
  const pp=p.then(city=>{if(city)return city;throw new Error('parse failed');});
  pp.catch(()=>{});
  __pending[i]=pp;
  const clear=()=>{if(__pending[i]===pp)delete __pending[i];};
  pp.then(clear,clear);}
 const city=await p;
 __pipeState[i]=city?2:3;
 return city;}
/* 地形生成的时间分片：与进城生成同一办法，每执行约 12 毫秒让
 * 出主线程一次，生成期间首页照常可交互；返回值恒为真（本流程
 * 不中途放弃，tick 约定需要一个布尔回执）。 */
let __pipeSliceT=performance.now();
async function __pipeTick(){
 if(performance.now()-__pipeSliceT>=12){
  await new Promise(r=>setTimeout(r,0));__pipeSliceT=performance.now();}
 return true;}
/* 生成一座城的地形包（永不抛错，失败返回 null）：平均高 camY
 * 与 2048×2048 高程纹理字节的计算与 renderCity 地形段逐式
 * 同序（纹理行序纠正一致），结果与进城现算逐值相同；
 * renderCity 命中地形包时直接用包内字节建纹理、跳过整段现
 * 算。地形只依赖基底高程，与城市数据解析成败无关，每城独立
 * 生成。 */
async function __pipeTerrainCity(i){
 const nm=CITY_META[i]?CITY_META[i].name:i;
 if(__terrPkgs[i]){__terrState[i]=2;__ringSync(i);return __terrPkgs[i];}
 __terrState[i]=1;
 try{
  const base=await ensureBase(i);
  const BD=base?base.data:null,BN=base?base.n:0;
  if(!BD){__terrState[i]=3;
   if(window.cslog)cslog('地形','失败（无高程数据） '+nm);
   return null;}
  const VS=8/35000,CSl=8/3500;
  let s=0;
  for(let k=0;k<BD.length;k++){s+=Math.max(0,BD[k]);
   if((k&524287)===524287)await __pipeTick();}
  const camY=s/BD.length*VS;
  const TD=new Uint8Array(2048*2048*4);
  for(let row=0;row<2048;row++){const rb=row*2048;
   for(let cl=0;cl<2048;cl++){
    const e=BD[(2047-row)*2048+cl],v=Math.max(0,e)+32768,o=(rb+cl)*4;
    TD[o]=v>>8;TD[o+1]=v&255;TD[o+2]=0;}
   if((row&31)===31)await __pipeTick();}
  __terrPkgs[i]={td:TD,camY:camY};
  __terrState[i]=2;__ringSync(i);
  if(window.cslog)cslog('地形','完成 '+nm);
  return __terrPkgs[i];
 }catch(e){__terrState[i]=3;
  if(window.cslog)cslog('地形','失败 '+nm);
  return null;}
}
/* 全流程：解析十城（逐城顺序推进，解压解析在 Worker 内，主线
 * 程只收成品）→ 地形十城（逐城生成、时间分片）。一遍走完，不
 * 排队、不等空闲、不让行；中途用户点城走前台路径，与本流程经
 * 缓存与 __pending 自然汇合，互不重复劳动。 */
async function __pipeRun(){
 if(window.cslog)cslog('解析','十城全量解析启动');
 let okN=0,badN=0;
 for(let i=0;i<10;i++){
  const city=await __pipeParseCity(i);
  if(city)okN++;else badN++;}
 if(window.cslog)cslog('解析','十城解析收尾：成功 '+okN+' 城、失败 '+badN+' 城');
 if(window.cslog)cslog('地形','十城地形生成启动');
 let tOk=0,tBad=0;
 for(let i=0;i<10;i++){
  const pkg=await __pipeTerrainCity(i);
  if(pkg)tOk++;else tBad++;}
 if(window.cslog)cslog('地形','十城地形生成收尾：成功 '+tOk+' 城、失败 '+tBad+' 城');}
/* 启动门槛：二十个文件全部下完才启动（fetchBuf 每完成一个文
 * 件就通知一次，未满时调用无副作用）；只启动一次。 */
function __pipeKick(){
 if(__pipeStarted)return;
 if(__dl.done<__dl.files)return;
 __pipeStarted=true;
 __pipeRun();}
window.__pipeKick=__pipeKick;
// 本段执行时若二十个文件已经下完（时序兜底），立即启动。
__pipeKick();
/* 场景级缓存（定稿第 5 条）：以城市序号缓存已建成的整座场景
 * （scene、camera、拾取目标、平均地形高），再次进入同一座城直
 * 接复用、跳过整套生成；退出城市不销毁。条目记住建成时所用的
 * 城市数据对象：数据缓存（__cache[i]）一旦被替换或失效，条目
 * 随之作废并释放，下次进入重新生成。保留上限：每座城的场景含
 * 一张 2048×2048 高程纹理与全城合并几何，十城场景同时留内存
 * 放不下（手机端尤甚），故最多保留最近进入的 3 座，超出时按最
 * 久未进入的顺序释放最旧一座的几何、材质与地形纹理。 */
const __sceneCache={},__sceneLRU=[];const __SCENE_CACHE_MAX=3;
function __sceneCacheTake(i){
 const e=__sceneCache[i];if(!e)return null;
 if(__cache[i]!==e.data){__sceneCacheDrop(i);return null;}
 const k=__sceneLRU.indexOf(i);if(k>=0)__sceneLRU.splice(k,1);__sceneLRU.push(i);
 return e;}
function __sceneCachePut(i,e){
 __sceneCacheDrop(i);
 __sceneCache[i]=e;__sceneLRU.push(i);
 while(__sceneLRU.length>__SCENE_CACHE_MAX){
  const old=__sceneLRU[0];if(old===i)break;__sceneCacheDrop(old);}}
function __sceneCacheDrop(i){
 const e=__sceneCache[i];if(!e)return;
 delete __sceneCache[i];
 const k=__sceneLRU.indexOf(i);if(k>=0)__sceneLRU.splice(k,1);
 if(e.scene)e.scene.traverse(o=>{
  if(o.geometry)o.geometry.dispose();
  if(o.material){const ms=Array.isArray(o.material)?o.material:[o.material];
   for(const m of ms){
    // 地形着色器的高程纹理是逐城独有的一张 2048×2048 纹理，随
    // 场景一并释放；地标立面纹理走 landmarks.js 的共享缓存
    // （挂在材质 map 上、不在 uniforms 里），与既有 lmDispose
    // 口径一致，不在此释放。
    if(m.uniforms)for(const uk in m.uniforms){const uv=m.uniforms[uk];
     if(uv&&uv.value&&uv.value.isTexture)uv.value.dispose();}
    m.dispose();}}});}
function showCload(txt,retry){
 if(window.cslog)cslog('进城阶段',txt);
 const cl=document.getElementById('cload');if(!cl)return;
 document.getElementById('cloadtxt').textContent=txt;
 document.getElementById('cloadspin').style.display=retry?'none':'block';
 document.getElementById('cloadretry').style.display=retry?'block':'none';
 cl.style.display='flex';
}
function hideCload(){const cl=document.getElementById('cload');if(cl)cl.style.display='none';}
async function openCity(i){
 // 本城若正在全量解析流程中解析，startCityLoad 经 __pending
 // 共用同一次解析、不重复发起；尚未解析到的城走现行前台路
 // 径。地形包已就绪的由 renderCity 直接取用，未就绪的当场生
 // 成（见 renderCity 地形段），均不等全量流程走完。
 const __prevCity=curCity;
 const seq=++openSeq;pendingOpen=i;curCity=i;
 closeCityMenu();closeLmStrip();closeLmAllPanel();
 // 每次进城（含城内切换）图块条与「更多」面板都收起；单条聚
 // 焦名（#lmbar）默认不挂，上一城若有聚焦名字先在这里收掉。
 // 全部登记地标的名称由全显层默认显示（2026-12-26 新建，见
 // buildLmNames），随地标层生成时挂出，不在此处处理。
 hideLmName();
 cityReturnTo=nextReturnTo||'home';nextReturnTo=null;
 document.getElementById('home').style.display='none';
 document.getElementById('view').style.display='block';
 const meta=CITY_META[i];
 document.getElementById('cname').textContent=(meta?meta.name:'');
 if(window.cslog)cslog('进城',(__prevCity>=0&&__prevCity!==i?'切换城市：'+(CITY_META[__prevCity]?CITY_META[__prevCity].name:__prevCity)+' → ':'进入城市：')+(meta?meta.name:''));
 showCload('正在加载数据',false);
 // 取数与解码立即启动（startCityLoad）：两路在后台并行推进——
 // 下载命中首页预下载缓存或共用在途下载、解码在 Web Worker
 // 里进行，都不占主线程。three.js 若未就绪在此并行备齐。
 const parts=startCityLoad(i);
 parts.cityP.catch(()=>{});
 if(!window.THREE){
  try{await loadShard('assets/three.min.js');}
  catch(e){if(window.cslog)cslog('进城','three.js 加载失败：'+((e&&e.message)||e));if(seq===openSeq&&pendingOpen===i)showCload((meta?meta.name:'')+' 数据加载失败，请重试',true);return;}}
 if(seq!==openSeq||pendingOpen!==i)return;
 // 生成阶段是数秒级的重活：浮层必须保持到首帧真正渲染出来之后
 // 再隐藏。此前一进生成就先隐藏浮层，重活期间画面上只剩空白底
 // 色，看上去就是白屏；生成中途抛错也无任何提示。先等两帧让浮
 // 层文字绘制出来，再开始生成。地形在下载后的全量流程里已逐
 // 城生成驻留，renderCity 直接取用地形包（未就绪时当场生成，
 // 不单列阶段）；城市数据解码完成后六层同时生成（并行流水
 // 线，见 renderCity 内生成主序）；浮层文字随真实阶段切换
 // （加载数据→各层生成），全部完成才撤浮层进画面。
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 if(seq!==openSeq||pendingOpen!==i)return;
 try{await renderCity(i,seq,parts);}
 catch(e){if(window.cslog)cslog('进城','生成失败：'+((e&&e.message)||e));if(seq===openSeq&&pendingOpen===i)showCload((meta?meta.name:'')+(e&&e.__loadFail?' 数据加载失败，请重试':' 生成失败，请重试'),true);return;}
 // 进城不挂任何地标名称标签（默认不显示，见上方 hideLmName）。
 if(seq===openSeq&&pendingOpen===i&&window.cslog)cslog('进城','场景就绪：'+(meta?meta.name:''));
 requestAnimationFrame(()=>{if(seq===openSeq&&pendingOpen===i)hideCload();});
}
document.getElementById('cloadretry').addEventListener('click',()=>{if(pendingOpen>=0)openCity(pendingOpen);});
let renderer,scene,camera,theta=0.6,phi=0.95,dist=19,tx=0,tz=0,camY=0,raf=null,is2D=false,camTween=null,orbitOn=false,orbitAfterFocus=false;
// 按需渲染标记（2026-12-22 二次修复）：城市场景是静态场景，此前渲染
// 循环以 RAF 全速逐帧重绘整幅 2048×2048 地形＋全城建筑，静止不动时
// 也持续占满主线程（软件渲染环境下一帧就是一段超长任务，真实手机上
// 也是持续的 GPU/发热压力，与生成长任务叠加会把网页进程压垮）。现
// 改为：相机或图层有变化时才渲染（apply()、热力开关、窗口尺寸变化
// 置位本标记；飞行/环视/惯性进行中每帧都经 apply()，动画帧照旧逐帧
// 渲染），静止时停绘。每一帧的画面内容与此前逐帧重绘逐像素一致，
// 只改渲染节奏。
let renderDirty=true;
const FPSV={};
let cityPickTargets=[];let cityMoTargets=[];let inertiaOn=false,inertiaT=0,inertiaP=0,inertiaTX=0,inertiaTZ=0;const INERTIA_DECAY=0.94;
// 地标建筑名称（2026-12-22 再改版）：城市视图默认不显示任何地标
// 名称。地标楼单独成网格、可点击拾取，点击某栋后名称以浮动标签
// （#lmbar）以实底白显示在该建筑上方——标签锚在建筑顶部，渲染循
// 环逐帧把锚点投影到屏幕坐标写入标签位置，飞行、拖动时始终跟
// 随建筑；点击另一栋标签换到新的一栋，点击空白处、复位视角或
// 退出城市时隐藏。聚焦飞行到位后自动开始顺时针绕楼环视（原约
// 30 秒一圈，2026-12-22 晚间定稿、2026-12-23 一度被摘除后按定
// 稿恢复；2026-12-25 按用户批准放慢为约 60 秒一圈）：拖动、滚
// 轮或点视角按钮停环视，点击空白只隐藏名
// 称、不停环视（见 focusLandmark 与渲染循环）。
// 可拾取对象按规则从分片数据里选——高度标记为「已核实」
// （heightSrc=1）且高度 ≥300 米的建筑，加上 landmarks.js 登记在
// 册的全部地标。最初核定 9 栋：上海中心大厦 632、广州周大福金融
// 中心 530、中信大厦（中国尊）527.7、武汉绿地中心 475.6、陆海国
// 际中心 458.2、紫峰大厦 450、金鹰世界 A 塔 368.1、重庆国金中心
// T1 316.3、南京国际青年文化中心 T1 塔 316；其后地标建模三批经
// assets/landmarks.js 定位打标后按同一规则自动扩充。天津 117 大
// 厦已按新名单撤下已核实标记（在建未交付；高度 596.6 米与楼体
// 保留在数据中，不删、不改占位）；汇金中心已按规则改为占位（去
// 高度），取消已核实标记；成都绿地中心 468 已按名单处理改为占
// 位（去高度），取消已核实标记。名字取自 city.__lm（landmarks.js
// 登记写入的记录序号 → 名称），未登记的显示「已核实高楼 · N 米」。
/* 地标名称不再另设登记表：名称一律取自 landmarks.js 唯一登记在分片
 * 解码后写入的 city.__lm（记录序号 → 建筑名，见下方标注生成处），
 * 以记录序号为唯一标识，同城同高的两栋（如重庆来福士 T3N/T4N，
 * 同为 354.5 米）各有各的名字，不再以高度为键互相覆盖。此前按
 * 「城市＋高度」查名字的 LANDMARK_NAMES 手工副本已删除。 */
/* 地标名称浮动标签（#lmbar）：点击地标聚焦时把名称显示在该建筑上
 * 方，锚点为建筑顶部世界坐标（lmAnchor，由 focusLandmark 经拾取对
 * 象的 top 字段写入，与 buildLandmarkMesh 返回的塔顶同源）；渲染
 * 循环逐帧调用 updateLmLabel 把锚点投影到屏幕、写入标签的
 * left/top，标签经 CSS 的 translate(-50%,-100%-36px) 抬到锚点之
 * 上居中，飞行/环视/拖动期间始终贴着建筑。标签底为完全不透明的
 * 实底白（见 index.html #lmbar）。标签本身可点击，点击与点名单
 * 条目、点建筑本体走同一条聚焦路径（focusLandmark）：当前聚焦对
 * 象记在 lmFocusTarget，点标签即以它再次聚焦。点击空白处、复位
 * 视角或退出城市时隐藏并清锚。 */
let lmAnchor=null,__lmV=null,lmFocusTarget=null,lmFocusName=null;
function showLmName(nm,m){
 const bar=document.getElementById('lmbar');if(!bar)return;
 if(nm&&m){lmAnchor={x:m.x,y:(m.top!=null?m.top:(m.h||0)*(8/35000)),z:m.z};
  lmFocusTarget=m;lmFocusName=nm;
  bar.textContent=nm;bar.classList.add('show');updateLmLabel();}
 else{lmAnchor=null;lmFocusTarget=null;lmFocusName=null;bar.classList.remove('show');}}
function hideLmName(){lmAnchor=null;lmFocusTarget=null;lmFocusName=null;
 const bar=document.getElementById('lmbar');
 if(bar)bar.classList.remove('show');}
{const __bar=document.getElementById('lmbar');
 if(__bar)__bar.addEventListener('click',()=>{if(lmFocusTarget)focusLandmark(lmFocusTarget);});}
function updateLmLabel(){
 const bar=document.getElementById('lmbar');if(!bar||!lmAnchor||!camera||!window.THREE)return;
 if(!__lmV)__lmV=new THREE.Vector3();
 __lmV.set(lmAnchor.x,lmAnchor.y,lmAnchor.z).project(camera);
 if(__lmV.z>1||__lmV.z<-1||Math.abs(__lmV.x)>1.05||Math.abs(__lmV.y)>1.05){
  bar.classList.add('off');return;}
 bar.classList.remove('off');
 let sx=(__lmV.x*0.5+0.5)*innerWidth,sy=(-__lmV.y*0.5+0.5)*innerHeight;
 const hw=bar.offsetWidth/2,hh=bar.offsetHeight;
 sx=Math.max(hw+6,Math.min(innerWidth-hw-6,sx));
 sy=Math.max(hh+16,Math.min(innerHeight-6,sy));
 bar.style.left=sx+'px';bar.style.top=sy+'px';}
/* 地标名称全显层（2026-12-26 按用户口径新建）：进城默认把本城全
 * 部登记地标（city.__lm 在册者；不含只建模条目，也不含未登记的
 * 已核实高楼）的名称全部显示。标签样式与单条浮动标签 #lmbar 完
 * 全一致（楼顶上方 21px、10px、实底白不透明，CSS 见 index.html
 * 的 .lmname），标签可点击，点击以该栋的拾取目标走同一条聚焦路
 * 径（focusLandmark）。不做名称避让重叠（早先已定案不做）。锚
 * 点随地标层生成时与拾取目标一并收集（见 __genLandmarks），场
 * 景缓存复用时按恢复的拾取目标重建（见 renderCity 缓存段）；渲
 * 染循环逐帧由 updateLmNames 按与 #lmbar 相同的可见性口径投影
 * 定位（NDC 超出 ±1.05 或深度越界即隐藏）。与 #lmbar 的互斥：
 * 某栋被聚焦时以 #lmbar 为准，全显层里同一栋（名称与锚点都与
 * lmFocusName/lmAnchor 相同）的标签隐藏，其余照常显示；聚焦取
 * 消（lmAnchor 清空）后自动恢复。开关是右侧按钮栏的「名称」钮
 * （#lmNamesBtn，与热力图开关同栏同式），默认开；关掉只隐藏整
 * 层，不动任何数据。 */
let lmNameTags=[],lmNamesOn=true,__lmNV=null;
function clearLmNames(){lmNameTags=[];
 const box=document.getElementById('lmNames');if(box)box.innerHTML='';}
function buildLmNames(){
 const box=document.getElementById('lmNames');if(!box)return;
 box.innerHTML='';
 for(const t of lmNameTags){
  const el=document.createElement('div');
  el.className='lmname';el.textContent=t.name;
  el.addEventListener('click',()=>{focusLandmark(t.target);});
  box.appendChild(el);t.el=el;}}
function updateLmNames(){
 if(!lmNamesOn||!camera||!window.THREE)return;
 if(!__lmNV)__lmNV=new THREE.Vector3();
 for(const t of lmNameTags){
  const el=t.el;if(!el)continue;
  if(lmAnchor&&t.name===lmFocusName&&t.x===lmAnchor.x&&t.z===lmAnchor.z&&t.y===lmAnchor.y){
   el.style.visibility='hidden';continue;}
  __lmNV.set(t.x,t.y,t.z).project(camera);
  if(__lmNV.z>1||__lmNV.z<-1||Math.abs(__lmNV.x)>1.05||Math.abs(__lmNV.y)>1.05){
   el.style.visibility='hidden';continue;}
  let sx=(__lmNV.x*0.5+0.5)*innerWidth,sy=(-__lmNV.y*0.5+0.5)*innerHeight;
  const hw=el.offsetWidth/2,hh=el.offsetHeight;
  sx=Math.max(hw+6,Math.min(innerWidth-hw-6,sx));
  sy=Math.max(hh+16,Math.min(innerHeight-6,sy));
  el.style.left=sx+'px';el.style.top=sy+'px';el.style.visibility='visible';}}
// 相机飞行（目标点 + 距离 + 俯仰一并平滑过渡），供地标聚焦使用。
// 飞行与环绕的衔接（2026-12-25 改连贯）：不再等飞行彻底结束、停
// 一拍才启动环绕——飞行进入后段（进度过 55%）起，方位角就按环绕
// 速度的方向以平滑爬升的权重先转起来，权重在到位时恰好升满；到
// 位那一帧直接置 orbitOn（渲染循环的环绕时钟在不转时逐帧刷新，
// 首个环绕帧的步长天然只有一帧），随即以满速接着转，中间没有等
// 待状态、没有停顿。环绕速度与渲染循环一
// 致（约 0.1047 弧度/秒，顺时针 60 秒一圈）；用户一拖动、滚轮、
// 捏合或点视角按钮即停（见 bindControls 与各视角按钮对 orbitOn
// 与 orbitAfterFocus 的复位），点击空白只隐藏名称、不停环视。
function focusTween(txT,tzT,toDist,toPhi,dur){
 if(camTween)cancelAnimationFrame(camTween);
 orbitOn=false;
 const fTx=tx,fTz=tz,fD=dist,fP=phi,t0=performance.now();dur=dur||1000;
 let lastT=t0;
 const step=t=>{const rawK=Math.min(1,(t-t0)/dur);let k=1-Math.pow(1-rawK,3);
  tx=fTx+(txT-fTx)*k;tz=fTz+(tzT-fTz)*k;
  dist=fD+(toDist-fD)*k;phi=fP+(toPhi-fP)*k;
  if(orbitAfterFocus&&rawK>0.55){
   const r=(rawK-0.55)/0.45,s=r*r*(3-2*r),dt=Math.min(100,Math.max(0,t-lastT));
   theta-=0.0001047*dt*s;}
  lastT=t;apply();
  if(rawK<1)camTween=requestAnimationFrame(step);
  else{camTween=null;
   if(orbitAfterFocus){orbitAfterFocus=false;orbitOn=true;}}};
 camTween=requestAnimationFrame(step);}
/* 聚焦距离倍数曲线（2026-12-25 按用户批准方案）：倍数随楼高平滑
 * 变化——锚点（楼高米 → 倍数）10→16、50→10、100→7.5、200→6.5、
 * 300→6；300 米及以上恒为 6 倍，10 米及以下恒为 16 倍。锚点之间
 * 用单调三次插值（Fritsch–Carlson 切线修正）衔接：一阶导数连续、
 * 无跳变、不过冲，整条曲线单调递减。 */
const FOCUS_ANCH=[[10,16],[50,10],[100,7.5],[200,6.5],[300,6]];
const FOCUS_TAN=[];
{const __fd=[];
 for(let k=0;k<FOCUS_ANCH.length-1;k++)
  __fd.push((FOCUS_ANCH[k+1][1]-FOCUS_ANCH[k][1])/(FOCUS_ANCH[k+1][0]-FOCUS_ANCH[k][0]));
 FOCUS_TAN.push(__fd[0]);
 for(let k=1;k<FOCUS_ANCH.length-1;k++){
  let __m=(__fd[k-1]+__fd[k])/2;
  if(__fd[k-1]===0||__fd[k]===0)__m=0;
  else{const __a=__m/__fd[k-1],__b=__m/__fd[k],__s=__a*__a+__b*__b;
   if(__s>9)__m*=3/Math.sqrt(__s);}
  FOCUS_TAN.push(__m);}
 FOCUS_TAN.push(__fd[__fd.length-1]);}
function focusMult(hM){
 if(!(hM>10))return 16;
 if(hM>=300)return 6;
 let k=0;while(k<FOCUS_ANCH.length-2&&hM>FOCUS_ANCH[k+1][0])k++;
 const x0=FOCUS_ANCH[k][0],x1=FOCUS_ANCH[k+1][0];
 const y0=FOCUS_ANCH[k][1],y1=FOCUS_ANCH[k+1][1];
 const dx=x1-x0,t=(hM-x0)/dx,t2=t*t,t3=t2*t;
 return (2*t3-3*t2+1)*y0+(t3-2*t2+t)*dx*FOCUS_TAN[k]
  +(-2*t3+3*t2)*y1+(t3-t2)*dx*FOCUS_TAN[k+1];}
/* 聚焦距离（口径见 focusLandmark 内的注释）：距离 = 楼高 ×
 * focusMult(楼高)，再与占地保底（占地最长边 ×1.6）取大，最后钳
 * 制在 [0.1, 6]。地标聚焦与只建模条目的飞近（focusModelOnly）
 * 共用同一条，保证两边远近口径一致。占地最长边优先取目标自带
 * 的 fpLong，缺失时按名字回查登记规格（地标查 __LMODELS、只建
 * 模查 __MODELS）的 fp，再缺失则只走高度曲线。 */
function lmFocusDist(m){
 const hM=Math.max(0,m.h||0);
 let fpM=(m.fpLong>0)?m.fpLong:0;
 if(!fpM&&m.name&&window.__LMODELS){const __sp=window.__LMODELS[m.name];
  if(__sp&&__sp.fp)fpM=Math.max(__sp.fp[0],__sp.fp[1]);}
 if(!fpM&&m.name&&window.__MODELS){const __sp2=window.__MODELS[m.name];
  if(__sp2&&__sp2.fp)fpM=Math.max(__sp2.fp[0],__sp2.fp[1]);}
 const dH=hM*(8/35000)*focusMult(hM);
 const dF=fpM>0?fpM/4375*1.6:0;
 return Math.max(0.1,Math.min(6,Math.max(dH,dF)));}
function focusLandmark(m){
 if(!m||!camera)return;
 if(window.cslog)cslog('地标','聚焦 '+(m.name||''));
 if(is2D){is2D=false;syncModeBtn();}
 // 聚焦距离（2026-12-25 按用户批准方案，取代原统一 6 倍楼高）：
 // 距离 = 楼高 × focusMult(楼高)（曲线倍数，见上），再与占地保底
 // 取大——距离不得小于这栋建筑占地最长边的 1.6 倍，保证故宫
 // （高约 35 米、占地 753×961 米）这类又矮又大的建筑完整入画。
 // 占地最长边（米）由生成时写入 focus 对象的 fpLong（登记规格
 // fp 优先，否则取记录轮廓外接框的最长边）；fpLong 缺失时按名
 // 字回查登记规格 fp，再缺失则只走高度曲线。世界单位换算：楼高
 // 按 VS（8/35000），水平按 1 世界单位 = 4375 米。下限 0.1 与
 // apply() 的全局距离下限一致，上限 6 世界单位不变。
 const toDist=lmFocusDist(m);
 // 聚焦目标由楼身拾取传入（userData.focus，字段为 {x,z,h,name}）；
 // 此前误读 m.pos.x/m.pos.z，m.pos 不存在、点击必然抛错，相机纹
 // 丝不动——已修复。
 // 点击只切换名称标签与聚焦目标，不停旋转：绕这栋楼顺时针自动
 // 环视——飞行后段起方位角先以爬升权重转起来、到位那一帧满速接
 // 上，中间不停顿（orbitAfterFocus 由 focusTween 在飞行后段与收
 // 尾消费，见 focusTween），名称标签锚在楼顶随画面跟随；环视持
 // 续到用户拖动、滚轮或点视角按钮为止，点击空白只隐藏名称、
 // 不停环视。
 showLmName(m.name||null,m);
 orbitAfterFocus=true;
 // 被点中这一栋以单条标签（#lmbar，已由上面的 showLmName 挂
 // 出）为准：全显层里同一栋的标签在聚焦期间隐藏（互斥判定见
 // updateLmNames），其余登记地标的名称照常显示。图块条与「更
 // 多」面板若正开着，把当前项的高亮同步过去（不自动打开任何
 // 面板）。
 syncLmStripCur();
 // 聚焦俯仰（2026-12-22 按用户新参数）：极角 phi 由 1.047 改为
 // 1.222（70 度，自竖直方向量），等价俯视 20 度。全局 phi 钳制
 // 与默认视角 0.95 不动。
 focusTween(m.x,m.z,toDist,1.222,1100);}
/* 地标与普通建筑重叠清理（2026-12-25，全项目统一规则）：地标模型是
 * 后加的，脚下那块地上普通建筑记录里往往还有同一栋楼的另一份轮廓，
 * 两个实体同占一位会互相穿插、闪烁。生成城市时统一处理：每座登记
 * 地标（city.__lm）生成前先定出它的占地矩形——与 buildLandmarkMesh
 * 的模型底板同口径：规格带 fp 时按 fp（米，换算为数据单位 fp/20），
 * 否则按记录轮廓外接框，中心取轮廓质心；普通建筑轮廓与该矩形的相
 * 交面积达到自身占地一半以上者，认定为同一栋楼，本次生成不画、由
 * 地标顶替其位置（本函数返回这些记录的序号集合，buildBatch 据此
 * 跳过）；只沾一点边的邻楼相交面积不足一半，照常生成。外滩建筑群
 * （mode='group'）不绑单栋、维持现状，不进清理；地标模块里被隐藏
 * 的地标不落模型，同样不清理（否则楼下会空一块）。只改生成规则：
 * 数据文件、地标登记表与计数口径一律不动。坐标为分片原始数据单
 * 位（1 单位 = 10 米），面积比与单位无关。 */
function computeLmCullSet(c,lmSet){
 const out=new Set();
 if(!c||!c.__lm||!c.b||!window.__LMODELS)return out;
 const regions=[];
 for(const bi in c.__lm){
  const name=c.__lm[bi],spec=window.__LMODELS[name];
  if(!spec||spec.mode==='group')continue;
  if(__lmHidden.has(name))continue;
  const b=c.b[+bi];if(!b)continue;
  const r=b[0];if(!r||!r.length)continue;
  let n=r.length;
  if(n>=2&&r[0][0]===r[n-1][0]&&r[0][1]===r[n-1][1])n--;
  if(n<3)continue;
  let cx=0,cy=0,mnx=Infinity,mxx=-Infinity,mny=Infinity,mxy=-Infinity;
  for(let k=0;k<n;k++){const x=r[k][0],y=r[k][1];cx+=x;cy+=y;
   if(x<mnx)mnx=x;if(x>mxx)mxx=x;if(y<mny)mny=y;if(y>mxy)mxy=y;}
  cx/=n;cy/=n;
  if(!isFinite(cx)||!isFinite(cy))continue;
  const hw=spec.fp?spec.fp[0]/20:(mxx-mnx)/2;
  const hd=spec.fp?spec.fp[1]/20:(mxy-mny)/2;
  if(!(hw>0)||!(hd>0))continue;
  regions.push([cx-hw,cy-hd,cx+hw,cy+hd]);}
 if(!regions.length)return out;
 // 与 buildBatch 同口径的「本来会画」判据：有高度、轮廓成环、质心
 // 在 35 公里圆盘内（数据单位半径 7.98 世界单位 ÷ CS = 3491.25）。
 const RLIMD=3491.25;
 const clipEdge=(poly,axis,keepLE,val)=>{
  const res=[];
  for(let k=0;k<poly.length;k++){
   const p=poly[k],q=poly[(k+1)%poly.length];
   const pin=keepLE?p[axis]<=val:p[axis]>=val;
   const qin=keepLE?q[axis]<=val:q[axis]>=val;
   if(pin)res.push(p);
   if(pin!==qin){const t=(val-p[axis])/(q[axis]-p[axis]);
    const pt=[0,0];pt[axis]=val;pt[1-axis]=p[1-axis]+(q[1-axis]-p[1-axis])*t;res.push(pt);}}
  return res;};
 const polyArea=poly=>{let a=0;
  for(let k=0;k<poly.length;k++){const p=poly[k],q=poly[(k+1)%poly.length];
   a+=p[0]*q[1]-q[0]*p[1];}
  return Math.abs(a)/2;};
 for(let bj=0;bj<c.b.length;bj++){
  if(lmSet.has(bj))continue;
  const b=c.b[bj];
  if(b[1]==null)continue;
  const r=b[0];if(!r||!r.length)continue;
  let n=r.length;
  if(n>=2&&r[0][0]===r[n-1][0]&&r[0][1]===r[n-1][1])n--;
  if(n<3)continue;
  let cx=0,cy=0,mnx=Infinity,mxx=-Infinity,mny=Infinity,mxy=-Infinity;
  const poly=[];
  for(let k=0;k<n;k++){const x=r[k][0],y=r[k][1];cx+=x;cy+=y;poly.push([x,y]);
   if(x<mnx)mnx=x;if(x>mxx)mxx=x;if(y<mny)mny=y;if(y>mxy)mxy=y;}
  cx/=n;cy/=n;
  if(!isFinite(cx)||!isFinite(cy))continue;
  if(cx*cx+cy*cy>RLIMD*RLIMD)continue;
  let hit=false;
  for(const rg of regions){
   if(mxx<rg[0]||mnx>rg[2]||mxy<rg[1]||mny>rg[3])continue;
   let cp=poly;
   cp=clipEdge(cp,0,false,rg[0]);if(!cp.length)continue;
   cp=clipEdge(cp,0,true,rg[2]);if(!cp.length)continue;
   cp=clipEdge(cp,1,false,rg[1]);if(!cp.length)continue;
   cp=clipEdge(cp,1,true,rg[3]);if(!cp.length)continue;
   const area=polyArea(poly);
   if(area>0&&polyArea(cp)>=area*0.5){hit=true;break;}}
  if(hit)out.add(bj);}
 return out;}
const CS=8/3500;
let __terrGeo=null;
function terrainGridGeometry(){
 if(__terrGeo)return __terrGeo;
 const GN=2048,pos=new Float32Array((GN+1)*(GN+1)*3),idx=new Uint32Array(GN*GN*6);
 let p=0;
 for(let gz=0;gz<=GN;gz++)for(let gx=0;gx<=GN;gx++){pos[p++]=-8+gx/GN*16;pos[p++]=0;pos[p++]=-8+gz/GN*16;}
 let q=0;
 for(let gz=0;gz<GN;gz++)for(let gx=0;gx<GN;gx++){
  const a=gz*(GN+1)+gx,b=a+1,c2=a+GN+1,d=c2+1;
  idx[q++]=a;idx[q++]=c2;idx[q++]=b;idx[q++]=b;idx[q++]=c2;idx[q++]=d;}
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(pos,3));
 g.setIndex(new THREE.BufferAttribute(idx,1));
 __terrGeo=g;return g;}
// 地形网格几何的时间分片版：顶点与索引的计算式、写入顺序与同步版
// terrainGridGeometry 逐值一致，只在逐行填充时按 tick 让行——同步版
// 一次要写 2049² 个顶点与 2048²×6 个索引（约 2,900 万次写），是首次
// 进城时最长的一段连续同步占用。结果仍缓存进同一 __terrGeo，后续
// 进城直接命中、不再重建。tick 返回 false 时返回 null。
async function terrainGridGeometryAsync(tick){
 if(__terrGeo)return __terrGeo;
 const GN=2048,pos=new Float32Array((GN+1)*(GN+1)*3),idx=new Uint32Array(GN*GN*6);
 let p=0;
 for(let gz=0;gz<=GN;gz++){for(let gx=0;gx<=GN;gx++){pos[p++]=-8+gx/GN*16;pos[p++]=0;pos[p++]=-8+gz/GN*16;}
  if((gz&63)===63&&tick&&!await tick())return null;}
 let q=0;
 for(let gz=0;gz<GN;gz++){for(let gx=0;gx<GN;gx++){
   const a=gz*(GN+1)+gx,b=a+1,c2=a+GN+1,d=c2+1;
   idx[q++]=a;idx[q++]=c2;idx[q++]=b;idx[q++]=b;idx[q++]=c2;idx[q++]=d;}
  if((gz&63)===63&&tick&&!await tick())return null;}
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(pos,3));
 g.setIndex(new THREE.BufferAttribute(idx,1));
 __terrGeo=g;return g;}
async function renderCity(i,seq,parts){
 // 分层流水线（定稿第 3 条）：城市数据（parts.cityP）与基底高程
 // （parts.baseP）各自由 Worker 解码、先到先用——本函数先取高
 // 程构建地形，地形建完、进入建筑排序之前再 await 城市数据并
 // 赋给 c（见建筑一节前的接通点），数据到齐才进建筑段；引用 c
 // 的闭包（各 deferred 图层、buildLandmarkMesh）都在那之后才
 // 定义或执行。parts 缺省时退回已缓存的城市对象（原口径）。
 let c=null;
 if(!parts||!parts.cityP)c=CITIES[i];
 // 地形包取用（见下载后全量解析与地形生成一节）：该城地形已
 // 在下载完成后的全量流程里生成驻留时，地形纹理字节与平均
 // 高直接取用、跳过地形现算；取不到（全量流程尚未生成到该
 // 城、或生成失败）时 __terrPkg 为 null，地形走下方现行生成
 // 路径当场算，结果逐值一致。建筑、道路等其余图层一律在本
 // 函数内按现行代码生成，不取任何预生成结果。
 const __terrPkg=__terrPkgs[i]||null;
 // 生成分片让行（2026-12-22 手机进城退回主页修复）：生成全程拆成
 // 若干段、段间 await 一帧（见下方各 __breathe 调用），主线程不再
 // 被一整段数秒到数十秒的同步长任务连续占满——手机网页进程在长
 // 任务里内存与占用双高，会被系统杀掉重载、落回主页（桌面内存宽
 // 裕不触发，检查环境的渲染进程同样在进城生成中被压死）。让行只
 // 改执行节奏，不改任何数据、精度与成图结果；seq 校验保证生成期
 // 间若已退出或改开别城，旧生成在下一个让行点自行中止。
 let __sliceT=performance.now();
 const __breathe=async()=>{await new Promise(r=>requestAnimationFrame(r));__sliceT=performance.now();return seq==null||seq===openSeq;};
 // 时间分片（2026-12-22 二次修复）：上一批只在几个大段之间让出一帧，
 // 每段内部（建筑批次 9000 栋、地形网格 2048² 建格、道路/绿地/洞口/
 // 热力的整层循环、地标逐栋重建）仍是数百毫秒到数秒的连续同步长任
 // 务，手机网页进程仍会被系统杀掉重载、落回主页。本批把所有进城长
 // 循环统一接到 __tick：每执行约 12 毫秒就让出主线程一次，任何一段
 // 连续占用都不超过约 50 毫秒；让出走 setTimeout(0) 而非 request-
 // AnimationFrame——RAF 在页面被节流/无帧泵送的环境里可能长时间不
 // 触发，分片会推进不动；定时器让出不受帧节流影响，浏览器在任务间
 // 照常绘制加载浮层，真实设备上同样保持主线程响应。分片只改执行
 // 节奏，循环体、数据、精度、顺序与成图结果逐值不变；seq 校验保持，
 // 被 supersede 时在下一个分片点返回 false、由调用方中止生成。
 const __tick=async()=>{if(performance.now()-__sliceT>=12){await new Promise(r=>setTimeout(r,0));__sliceT=performance.now();}return seq==null||seq===openSeq;};
 // 渲染循环启动（全量生成与场景缓存复用共用同一入口）：循环体
 // 与此前逐字一致（地标环视、触摸惯性、按需渲染、地标名称标签
 // 跟随、帧率统计），只是由原地自启动改为可从两处调用——生成
 // 主序末尾照常启动；命中场景缓存时跳过整套生成、恢复场景后
 // 同样由此启动循环并飞入（见下方场景缓存复用段）。
 let fpsN=0,fpsT=performance.now(),orbT=performance.now();
 function startCityLoop(){
  (function loop(){raf=requestAnimationFrame(loop);
   // 地标环视（2026-12-22 晚间定稿，2026-12-23 按定稿恢复）：聚
   // 焦到位后 orbitOn 为真，方位角按约 0.1047 弧度/秒缓慢减小
   // （绕一圈约 60 秒，2026-12-25 由约 30 秒一圈放慢至 60 秒）：
   // 相机位置由 (sinθ, cosθ) 给出，θ 减小时从正
   // 上方看相机绕楼顺时针移动，视角中心始终锁在那栋楼上；用户
   // 拖动/滚轮/点视角按钮时 orbitOn 已被各处复位，环视立即停
   // 止，点击空白只隐藏名称、不停环视。
   if(orbitOn){const nw=performance.now();theta-=(nw-orbT)*0.0001047;orbT=nw;apply();}
   else orbT=performance.now();
   // 拖动惯性（旋转与平移共用一条通道）：速度每帧乘 INERTIA_DECAY
   // 衰减，低于阈值自动停；惯性期间用户再按下、拖动、滚轮或聚焦
   // 都会取消（见 bindControls）。平移分量的停阈值按当前距离折算，
   // 与 bindControls 的起阈值同口径（距离 ×0.00004）。
   if(inertiaOn){theta+=inertiaT;phi+=inertiaP;tx+=inertiaTX;tz+=inertiaTZ;
    inertiaT*=INERTIA_DECAY;inertiaP*=INERTIA_DECAY;inertiaTX*=INERTIA_DECAY;inertiaTZ*=INERTIA_DECAY;
    if(Math.abs(inertiaT)<0.00004&&Math.abs(inertiaP)<0.00004&&Math.abs(inertiaTX)<dist*0.00004&&Math.abs(inertiaTZ)<dist*0.00004)inertiaOn=false;
    apply();}
   if(renderDirty||camTween||orbitOn||inertiaOn){renderer.render(scene,camera);renderDirty=false;fpsN++;}
   // 地标名称浮动标签逐帧跟随：锚点（楼顶）投影位置每帧重算，飞行、
   // 环视、拖动、惯性期间标签始终贴在建筑上方；无锚时函数直接返回。
   updateLmLabel();updateLmNames();
   const now=performance.now();
   if(now-fpsT>=1500){FPSV[i]=Math.round(fpsN*1000/(now-fpsT));fpsN=0;fpsT=now;const fc=document.getElementById('fpsCell'+i);if(fc)fc.textContent=FPSV[i]+' fps';}})();}
 // 光影配色（2026-12-21 按用户指定方案十城统一）：地面统一近
 // 纯白 #FAFBFC，普通建筑墙面与屋顶统一米白基色
 // #F3EDE0（不再分色），逐栋亮度 ±4% / 色相 ±3° 抖动同时作用于
 // 墙与顶；固定日光方位 210°、高度角 60°
 // （方向光 #FFF4E0 2.5 + 半球光天 #BDD7F2 / 地 #E8E2D6 1.1，方向
 // 与补光约六比四），明暗按面分档（屋顶 1.00 / 向光墙 0.84 / 侧墙
 // 0.70 / 背光墙 0.58）连同墙面竖向渐变（底部 0.86）与楼脚 3 米接
 // 触压暗（×0.80）预先烘焙进顶点色（MeshBasicMaterial，不开实时
 // 阴影贴图、不用 Standard 材质）；地面影为轮廓偏移假投影（东北
 // 向、长 0.58×楼高、不透明度 0.22）加楼脚 3 米接触暗影（0.30 指
 // 数衰减）；雾色与地面色一致。地形配色：整盘统一近纯白地面
 // 色，不按地形另行上色。十城共用同一分支；沙盘
 // 与首页在另外的渲染路径上，不受影响。
 // 日光方向（指向太阳）：方位 210°、高度角 60° → 世界向量（x 东、
 // y 上、z 南）= (sin210°·cos60°, sin60°, -cos210°·cos60°)
 // = (-0.25, 0.866, 0.433)；其水平投影单位向量（指向太阳）为
 // (-0.5, 0.866)（x 东、z 南），影子朝其反向东北。
 const SH_SUN3=new THREE.Vector3(-0.25,0.8660254,0.4330127);
 const SH_SUNH={x:-0.5,z:0.8660254};
 document.getElementById('home').style.display='none';
 document.getElementById('view').style.display='block';
 document.getElementById('cname').textContent=(CITY_META[i]?CITY_META[i].name:'');
 if(raf)cancelAnimationFrame(raf);
 if(camTween){cancelAnimationFrame(camTween);camTween=null;}
 orbitOn=false;orbitAfterFocus=false;
 // 场景级缓存复用（定稿第 5 条）：该城场景已建成、且其数据缓存
 // 未失效时，整座场景直接复用，跳过地形、建筑、道路全部生成；
 // 拾取目标、平均地形高与热力开关状态随缓存条目一并恢复，视角
 // 按进城飞入口径复位（高位拉远 → 收拢到默认视角），与首次生
 // 成完成后的进入方式一致。数据缓存已失效时 __sceneCacheTake
 // 已把旧条目释放，此处取不到条目、照常走下方全量生成。
 const __scHit=__sceneCacheTake(i);
 if(__scHit){
  scene=__scHit.scene;camera=__scHit.camera;camY=__scHit.camY;
  pickMeshes=__scHit.pickMeshes;cityPickTargets=__scHit.cityPickTargets;cityMoTargets=__scHit.moTargets||[];
  hideLmName();
  /* 全显名称层随场景缓存一并重建：登记地标名取自缓存数据本身
   * 的 city.__lm，按名从恢复的拾取目标里挑出对应锚点。 */
  clearLmNames();
  {const __reg=new Set(Object.values((__scHit.data&&__scHit.data.__lm)||{}));
   for(const t of cityPickTargets)
    if(__reg.has(t.name))lmNameTags.push({name:t.name,x:t.x,y:t.top,z:t.z,target:t});
   buildLmNames();}
  const __hm=scene.getObjectByName('heatmap');
  const __hb=document.getElementById('heatBtn');
  if(__hb){const __hon=!!(__hm&&__hm.visible);
   __hb.classList.toggle('on',__hon);__hb.setAttribute('aria-pressed',__hon?'true':'false');}
  if(renderer)renderer.setSize(innerWidth,innerHeight);
  theta=0.6;phi=0.5;dist=62;tx=0;tz=0;is2D=false;syncModeBtn();apply();
  startCityLoop();
  tweenView(19,0.95,null,1150);
  return;}
 // 地面配色（2026-12-21 按用户要求统一为苹果地图原生观感）：陆地浅
 // 米白，整体浅、干净、柔和；地面色在下方地形着色器里。建筑颜色不动。
 scene=new THREE.Scene();
 scene.background=new THREE.Color(0xFAFBFC);scene.fog=new THREE.Fog(0xFAFBFC,60,160);
 camera=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,0.01,500);
 if(!renderer){renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  document.getElementById('app').appendChild(renderer.domElement);bindControls();}
 if(window.CSLOG)CSLOG.watchCanvas(renderer.domElement,'城市视图');
 renderer.setSize(innerWidth,innerHeight);
  // 统一光源（方案参数）：半球光天 #BDD7F2 / 地 #E8E2D6、强度
  // 1.1；方向光微暖 #FFF4E0、强度 2.5，位置按方位 210° / 高度角
  // 60° 换算。建筑本身不用这组实时光（明暗已烘进顶点色），这组光
  // 只作用于仍走 Lambert 的盘边侧壁与底面；道路与绿地改走
  // Basic 材质保持原色（见下文各处），不被强光冲白。
  scene.add(new THREE.HemisphereLight(0xBDD7F2,0xE8E2D6,1.1));
  const sunSH=new THREE.DirectionalLight(0xFFF4E0,2.5);
  sunSH.position.copy(SH_SUN3).multiplyScalar(44);scene.add(sunSH);
 // 阳光方位/仰角与原 (20,32,12) 基本一致。建筑阴影不用实时阴影图：
 // 70km 圆盘摊到一张阴影图上每纹素约 40 米、单栋影子根本分不出来，
 // 还要多付一遍全场渲染；改为在 buildBatch 里按同一阳光方位给每栋楼
 // 贴一片偏移的足迹影（见建筑一节），零额外渲染遍数，效果是参照图
 // 那种柔和的贴地阴影。
 // ---- 基底（assets/base-<i>.js，管线 3.0 于 2026-12-21 整套重建）----
 // 高程网格为 SRTM 2048×2048（AWS Terrarium z13 瓦片重新抓取，格距
 // 约 34.2 米，贴着源数据约 30 米的真实分辨率）。水体已于
 // 2026-12-22 全项目删除，基底只剩地形：海平面以下按普通地形渲染。
 // 画面地形网格与数据同为 2048×2048（显卡高程贴图成形、全精度
 // 渲染）。坐标基准统一 WGS84（换算式见各分片文件头）。
 /* 垂直标尺 2026-12-22 纠正：旧值 0.0005 相当于 1 世界单位=2000 米，
  * 而水平标尺 CS 为 1 单位=4375 米，垂直被拉高 2.19 倍，越高的楼越
  * 像细针（武汉绿地中心等实测宽高比为真实值的 2.19 倍）。现 VS 取
  * 与水平完全一致的 CS/10（8/35000），地形、普通建筑、地标同标尺、
  * 宽高比与真实建筑一致。 */
 const VS=8/35000;
 // 非核心图层（热力面、绿地、道路、隧道洞口）的构建函数先登记进
 // deferred，由生成主序与建筑、地标、只建模同时启动、并行执行
 // （见建筑一节后的生成主序），每层内部按 __tick 时间分片。各图层的数
 // 据、画法、材质与此前逐项一致，最终画面不变（上海试点的分档配
 // 色与 Basic 材质原样保留在各构建内）。
 const deferred=[];
 // 35 公里圆盘裁剪（2026-12-21）：地形圆盘半径 R=7.98 世界单位（=35km）。
 // 绿地/道路的原始数据有不少顶点落在圆盘之外，此前不加裁剪直接
 // 成面，就会溢出圆盘、飘在背景上。现统一
 // 把圆盘外顶点沿径向拉回 RLIM（略小于 R，留出侧壁宽度），多边形形状
 // 在盘内不变、到盘边为止；数据本身不动，只改运行时成面。
 const RLIM=7.95;
 function clampDisc(x,z){const r2=x*x+z*z;if(r2<=RLIM*RLIM)return[x,z];const s=RLIM/Math.sqrt(r2);return[x*s,z*s];}
 // 地形先行（定稿第 3 条）：只等地形要用的高程一路——它在
 // Worker 里解码、通常先于城市 JSON 到齐——到齐即构建地形，
 // 不等城市数据。地形包已就绪时下方整段现算跳过；未就绪时
 // 在此当场算（浮层不单列「构建地形」阶段，仍停留在上一阶段
 // 文字，直到生成段切到各层阶段文字）。
 const base=parts?await parts.baseP:(window.__BASE||{})[i];
 if(seq!=null&&seq!==openSeq)return;
 const BN=base?base.n:0,BD=base?base.data:null;
 function terrH(sx,sz){if(!BD)return 0;
  let fx=(sx/7.98*0.5+0.5)*BN-0.5,fz=(sz/7.98*0.5+0.5)*BN-0.5;
  fx=Math.max(0,Math.min(BN-1.001,fx));fz=Math.max(0,Math.min(BN-1.001,fz));
  const x0=Math.floor(fx),z0=Math.floor(fz),ux=fx-x0,uz=fz-z0;
  const a=BD[z0*BN+x0],b=BD[z0*BN+x0+1],c2=BD[(z0+1)*BN+x0],d=BD[(z0+1)*BN+x0+1];
  // 负高程钳制到 0：低于 0 米的采样统一落在 0m，陆地保持原值。
  return Math.max(0,a+(b-a)*ux+(c2-a)*uz+(a-b-c2+d)*ux*uz);}
 const elevY=(sx,sz)=>terrH(sx,sz)*VS;
 // 可见地形面高度：地形已改为 GPU 高程贴图成形（2048×2048 网格顶点与
 // 数据格点一一对应、面内线性插值），其表面就是对 2048 数据本身的双
 // 线性插值，与 terrH 逐点一致。道路/绿地/建筑底高一律贴这个面取高，
 // 不再经过任何粗网格中转。
 function surfY(sx,sz){return terrH(sx,sz)*VS;}
 camY=0;if(BD&&__terrPkg&&__terrPkg.td){camY=__terrPkg.camY;}
 else if(BD){let s=0;for(let k=0;k<BD.length;k++){s+=Math.max(0,BD[k]);if((k&524287)===524287&&!await __tick())return;}camY=s/BD.length*VS;}
 if(!await __breathe())return;
 // 地面渲染（2026-12-21 改）：地形不再用 CPU 拼几何体，改走显卡高程
 // 贴图成形——2048×2048 高程逐格点写进一张纹理（R/G 两通道存 16 位整
 // 数米高程），顶点着色器里解码出高度与法线。
 // 显示网格与数据网格同为 2048×2048，全精度、不采样降级；圆盘外的格
 // 点在着色器里沿径向收回盘缘，盘边是正圆。配色统一为近纯白地面
 // 色，整体浅、净、柔和。光照与场
 // 景一致（半球光 + 太阳直射），雾用场景雾参数（60/160）在着色器里
 // 手动混合——此前圆盘边缘那圈径向渐隐雾带已按要求整体撤除，不再有
 // 任何糊边处理，盘边就是盘边。
 {let htex;
  if(BD){
   // 地形包已备好时直接用其纹理字节，下方采样参数预计算与逐格
   // 填充整段跳过（包内字节与填充结果逐值一致）。
   const TD=(__terrPkg&&__terrPkg.td)?__terrPkg.td:new Uint8Array(2048*2048*4);
   if(!(__terrPkg&&__terrPkg.td)){
   // 行序纠正（2026-12-22）：纹理第 0 行由圆盘南缘的顶点采样
   // （着色器 uv.y=0.5-pos.z/16，南缘 pos.z=+8 对应 uv.y=0），而
   // 高程网格 BD 第 0 行是北缘（terrH、建筑底高、道路贴地都按此
   // 口径）。此前逐行直抄，等于把可见地形面整体南北镜像：山跑到
   // 对侧、河道被山截断，按 terrH 贴地的道路/建筑与可见地面错位
   // 悬空或入地。现按 (2047-row) 写入，南北与全项目口径一致。
   for(let row=0;row<2048;row++){const rb=row*2048;
    for(let cl=0;cl<2048;cl++){
    const e=BD[(2047-row)*2048+cl],v=Math.max(0,e)+32768,o=(rb+cl)*4;
    TD[o]=v>>8;TD[o+1]=v&255;TD[o+2]=0;}
    // 按 __tick 时间分片（每 32 行检查一次、约 12 毫秒让出一帧）：
    // 这段 2048×2048 逐格写纹理是生成里最重的一
    // 处同步循环，整段连排会把主线程占满数秒到数十秒，分片后逐格
    // 结果逐值不变（同一循环、同一写入顺序，只在行间停一帧）。
    if((row&31)===31&&!await __tick())return;}}
   htex=new THREE.DataTexture(TD,2048,2048,THREE.RGBAFormat);
  }else{
   const TD=new Uint8Array([128,0,0,0,128,0,0,0,128,0,0,0,128,0,0,0]);
   htex=new THREE.DataTexture(TD,2,2,THREE.RGBAFormat);}
  htex.minFilter=THREE.NearestFilter;htex.magFilter=THREE.NearestFilter;
  htex.generateMipmaps=false;htex.needsUpdate=true;
  const tmat=new THREE.ShaderMaterial({
   uniforms:{hmap:{value:htex},
    // 统一口径：地形着色器光源同步换成方案日光（方位 210° / 高度角
    // 60°、微暖 #FFF4E0、天 #BDD7F2 / 地 #E8E2D6）；强度按「平地总
    // 乘子 ≈1」归一（半球 0.44 + 方向光有效 0.65×cos30°≈0.56，约六
    // 比四），保证平原面显色就是地面色 #FAFBFC 本身、不冲白；雾色
    // 用同一色的线性值，与场景雾一致。
    sunDir:{value:SH_SUN3.clone()},
    sunCol:{value:new THREE.Color(0xFFF4E0).multiplyScalar(0.65)},
    hemiSky:{value:new THREE.Color(0xBDD7F2).multiplyScalar(0.44)},
    hemiGnd:{value:new THREE.Color(0xE8E2D6).multiplyScalar(0.44)},
    fogColor:{value:new THREE.Vector3(0.955,0.964,0.973)},
    fogNear:{value:60},fogFar:{value:160}},
   vertexShader:[
    'uniform sampler2D hmap;',
    'varying vec3 vNorm;varying vec3 vCol;varying float vFogDepth;',
    'float elevAt(vec2 uv){vec4 t=texture2D(hmap,uv);return t.r*65280.0+t.g*255.0-32768.0;}',
    'void main(){',
    ' vec3 pos=position;',
    ' float rr=length(pos.xz);',
    ' if(rr>7.98)pos.xz*=7.98/rr;',
    ' vec2 uv=vec2(pos.x/16.0+0.5,0.5-pos.z/16.0);',
    ' float e=elevAt(uv);',
    // 法线差分跨度（2026-12-22）：由相邻 1 格（跨 2 格）放宽为相邻
    // 2 格（跨 4 格），压低 SRTM 网格噪声在坡面上造成的碎阴影与
    // 黑斑；高度本身仍逐格全精度，只有法线估计做这一步平滑。
    ' float ts=2.0/2048.0,cell=16.0/2048.0;',
    ' float eX=elevAt(uv+vec2(ts,0.0))-elevAt(uv-vec2(ts,0.0));',
    ' float eZ=elevAt(uv+vec2(0.0,ts))-elevAt(uv-vec2(0.0,ts));',
    ' vNorm=normalize(vec3(-(eX/(4.0*cell))*8.0/35000.0,1.0,(eZ/(4.0*cell))*8.0/35000.0));',
    ' vCol=vec3(0.955,0.964,0.973);',
    ' vec4 mv=modelViewMatrix*vec4(pos.x,max(e,0.0)*8.0/35000.0,pos.z,1.0);',
    ' vFogDepth=-mv.z;',
    ' gl_Position=projectionMatrix*mv;}'].join('\n'),
   fragmentShader:[
    'uniform vec3 sunDir;uniform vec3 sunCol;uniform vec3 hemiSky;uniform vec3 hemiGnd;',
    'uniform vec3 fogColor;uniform float fogNear;uniform float fogFar;',
    'varying vec3 vNorm;varying vec3 vCol;varying float vFogDepth;',
    'void main(){',
    ' vec3 n=normalize(vNorm);',
    ' if(!gl_FrontFacing)n=-n;',
    ' float ndl=max(dot(n,sunDir),0.0);',
    ' vec3 hemi=mix(hemiGnd,hemiSky,n.y*0.5+0.5);',
    // 亮度下限（2026-12-22）：背光陡坡此前只有半球光的地面项托底，
    // 乘子可低到约 0.35，远山与尖峰阴面压成近黑（北京远山、上海
    // 尖峰群即此症）。总光照逐通道设 0.52 下限：平地光照约 0.9、
    // 不受影响，任何坡面不再出现死黑。
    ' vec3 lit=hemi+sunCol*ndl;',
    ' lit=max(lit,vec3(0.52,0.54,0.55));',
    ' gl_FragColor=vec4(vCol*lit,1.0);',
    ' #include <tonemapping_fragment>',
    ' #include <colorspace_fragment>',
    ' float f=smoothstep(fogNear,fogFar,vFogDepth);',
    ' gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,f);}'].join('\n'),
   // 地形恒不透明：透明度在片元里固定为 1，材质显式关闭透明混合、
   // 保持深度写入——陆地与山体在任何角度都不可看穿。水体删除后
   // 场景内已没有任何透明裁切的水面层。
   transparent:false,depthWrite:true,
   side:THREE.DoubleSide});
  const __tg=await terrainGridGeometryAsync(__tick);if(!__tg)return;
  const tm=new THREE.Mesh(__tg,tmat);
  tm.frustumCulled=false;scene.add(tm);
  // 侧壁：从圆盘边缘的地形高度垂直落到海平面 y=0，底面即海平面。
  const SEG=720,sp=[],sidx=[];
  for(let si=0;si<SEG;si++){const an=si/SEG*Math.PI*2,x=7.98*Math.cos(an),z=7.98*Math.sin(an);
   sp.push(x,surfY(x,z),z,x,0,z);}
  for(let si=0;si<SEG;si++){const a=si*2,b=((si+1)%SEG)*2;sidx.push(a,b,a+1,b,b+1,a+1);}
  const sg=new THREE.BufferGeometry();
  sg.setAttribute('position',new THREE.Float32BufferAttribute(sp,3));sg.setIndex(sidx);sg.computeVertexNormals();
  scene.add(new THREE.Mesh(sg,new THREE.MeshLambertMaterial({color:0xEFF2F3,side:THREE.DoubleSide})));
  const bot=new THREE.Mesh(new THREE.CircleGeometry(7.98,256),new THREE.MeshLambertMaterial({color:0xEFF2F3}));
  bot.rotation.x=Math.PI/2;bot.position.y=-0.0015;scene.add(bot);}
 // 水体已于 2026-12-22 全项目删除：原海洋层（高程洪泛成面）与内陆
 // 水面层（OSM 矢量多边形）均已移除，海平面以下区域由地形本身按
 // 普通地面渲染（高度钳制为 0、地面配色），不再有任何水面图层。
 const heatBtnEl=document.getElementById('heatBtn');if(heatBtnEl){heatBtnEl.classList.remove('on');heatBtnEl.setAttribute('aria-pressed','false');}
 deferred.push(async()=>{const N=128,cv=document.createElement('canvas');cv.width=cv.height=N;
  const ctx=cv.getContext('2d'),grid=new Float32Array(N*N);
  // 密度 × 高度加权（本版加大高度权重）：调整前每栋贡献 = 高度 h（线性，
  // 指数 1.0）；调整后每栋贡献 = 2 + 0.05 × h^1.6——高度项改为 1.6 次幂，
  // 100m 与 10m 建筑的单栋贡献比由原来约 10:1 拉大到约 20:1，高层建筑群
  // 与低层密集区的热度差异更明显；常数项 2 保留纯密度贡献，低层密集区
  // 仍能靠栋数形成热度，密度不失效。之后仍沿用原来的平滑与归一化。
  let __hn=0;
  for(const b of c.b){if((++__hn&1023)===0&&!await __tick())return false;const r=b[0][0];if(!r)continue;
   const gx=Math.floor((r[0]*CS/16+0.5)*N),gy=Math.floor((-r[1]*CS/16+0.5)*N);
   if(gx>=0&&gx<N&&gy>=0&&gy<N){const hh=Math.max(0,b[1]||0);grid[gy*N+gx]+=2+0.05*Math.pow(hh,1.6);}}
  const mx=Math.max(...grid);
  for(let y=0;y<N;y++){if((y&15)===15&&!await __tick())return false;for(let x=0;x<N;x++){let s=0;
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
    const xx=x+dx,yy=y+dy;if(xx>=0&&xx<N&&yy>=0&&yy<N)s+=grid[yy*N+xx]/(1+dx*dx+dy*dy);}
   const v=Math.min(1,s/(mx*1.6));if(v<0.04)continue;
   const hue=220-v*220;ctx.fillStyle=`hsla(${hue},90%,55%,${0.15+v*0.55})`;
   ctx.fillRect(x,y,1,1);}}
  const tex=new THREE.CanvasTexture(cv);
  // 热力面贴合地形起伏（逐顶点取地形高度 +0.045），避免与地形穿插
  const HR=7.98,HRINGS=36,HSEG=96,hp=[],huv=[],hidx=[];
  for(let ri=0;ri<=HRINGS;ri++){const rad=HR*ri/HRINGS;
   for(let si=0;si<HSEG;si++){const an=si/HSEG*Math.PI*2,x=rad*Math.cos(an),z=rad*Math.sin(an);
    hp.push(x,elevY(x,z)+0.045,z);huv.push(x/(2*HR)+0.5,0.5-z/(2*HR));}}
  for(let ri=0;ri<HRINGS;ri++)for(let si=0;si<HSEG;si++){
   const a=ri*HSEG+si,b=ri*HSEG+(si+1)%HSEG,c2=(ri+1)*HSEG+si,d=(ri+1)*HSEG+(si+1)%HSEG;
   hidx.push(a,b,c2,b,d,c2);}
  const hg=new THREE.BufferGeometry();
  hg.setAttribute('position',new THREE.Float32BufferAttribute(hp,3));
  hg.setAttribute('uv',new THREE.Float32BufferAttribute(huv,2));
  hg.setIndex(hidx);
  const hm=new THREE.Mesh(hg,new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
  hm.name='heatmap';hm.visible=false;scene.add(hm);return true;});
 // ---- 绿地：贴地浅绿斑块（2026-12-21 按参照图重做）----
 // 此前绿地按基底网格高程 elevY 逐顶点成面、整体抬高 0.012（约 24 米），
 // 轮廓点稀疏（中位边长约 70 米）时 earcut 会在凹口和坡地上拉出又长又
 // 薄的三角片：广州一城就有约 1,500 个这类尖片（最长边动辄数百米、最
 // 长达 4 公里，面积却只有上千平方米量级），加上高度采样与可见地形面
 // 不一致，近景看就是一片片深绿尖片浮在楼群里穿来穿去。现改为：
 // 1) 轮廓边按约 120 米一段加密（地形格距约 233 米，加密后每段至多跨
 //    一个地形格），顶点高度一律取可见地形面 surfY（与道路贴地同一
 //    口径），只抬高 0.0002286（约 1 米；2026-12-26 按真实标尺重定——
 //    原 0.0028 是垂直标尺纠正前定的，在现行标尺下实为 12.25 米）防闪
 //    烁，绿地平贴地面、不悬空；
 // 2) 三角化后剔除两类坏三角：细长尖片（最长边 >约 220 米且高/长比
 //    <1.2%）与跨沟桥接面（三角面在质心处的高度与地形面相差 >15 米，
 //    说明它横跨了沟谷或凹口、悬在空中或埋进坡里），剔除后露出地形色；
 // 3) 圆盘外顶点径向拉回盘内，不外溢。颜色统一浅绿（参照图公园绿）。
 deferred.push(async()=>{if(c&&Array.isArray(c.c)&&c.c.length)return true;
  const pos=[],idx=[];let vb=0;let __gn=0;
  for(const r0 of c.g){if((++__gn&63)===0&&!await __tick())return false;
   if(!r0||r0.length<3)continue;
   let pts=r0.map(p=>[p[0]*CS,-p[1]*CS]);
   if(pts.length>=2&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1])pts.pop();
   if(pts.length<3)continue;
   const dense=[];
   for(let k=0;k<pts.length;k++){
    const a=pts[k],b=pts[(k+1)%pts.length];dense.push(a);
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const sub=Math.min(24,Math.floor(len/0.027));
    for(let s=1;s<=sub;s++){const t=s/(sub+1);dense.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
   const cl=dense.map(p=>clampDisc(p[0],p[1]));
   const fl2=[];for(const p of cl)fl2.push(p[0],p[1]);
   const tris=earcut(fl2);if(!tris.length)continue;
   const ys=cl.map(p=>surfY(p[0],p[1])+0.0002286);
   for(let k=0;k<cl.length;k++)pos.push(cl[k][0],ys[k],cl[k][1]);
   for(let t=0;t<tris.length;t+=3){
    const i2=tris[t],j2=tris[t+1],k3=tris[t+2];
    const ax=cl[i2][0],az=cl[i2][1],bx=cl[j2][0],bz=cl[j2][1],cx2=cl[k3][0],cz2=cl[k3][1];
    const mx=Math.max(Math.hypot(bx-ax,bz-az),Math.hypot(cx2-bx,cz2-bz),Math.hypot(ax-cx2,az-cz2));
    const area=Math.abs((bx-ax)*(cz2-az)-(cx2-ax)*(bz-az))/2;
    if(mx>0.05&&2*area/mx<mx*0.012)continue;
    const gx=(ax+bx+cx2)/3,gz=(az+bz+cz2)/3;
    if(Math.abs((ys[i2]+ys[j2]+ys[k3])/3-(surfY(gx,gz)+0.0002286))>0.0075)continue;
    idx.push(vb+i2,vb+j2,vb+k3);}
   vb+=cl.length;}
  if(idx.length){const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
   // 本层材质为 MeshBasicMaterial、不使用法线，原 computeVertexNormals
   // 的结果不参与成图，现省去这段整层同步计算（成图逐值不变）。
   g.setIndex(idx);
   scene.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:0xc8e6b0,side:THREE.DoubleSide})));}return true;});
 // ---- 水体：贴地平蓝水面（2026-12-25 新增；服帖细分同日晚改）----
 // 做法与上方绿地一字同构：数据是 OSM 水面轮廓（natural=water、
 // water=* 的面要素与成面的 waterway），提取、裁盘、量化与绿地走
 // 同一条管线；水环现与道路、绿地同存于城市分片，作顶层 w 段
 // （环格式与绿地同款），随分片经同一解码口径解析后挂在城市
 // 数据 c.w 上、与 c.g 同级，进城时直接读用，不再单独取数。
 // 生成照抄绿地：轮廓边按约 120 米一段加密，顶点高度取可见地形
 // 面 surfY，圆盘外顶点径向拉回盘内。只换两处数值：颜色是平湖
 // 蓝 0xa3d2f2（无渐变、无反射、无动画），抬高 0.0003657（约
 // 1.6 米；2026-12-26 按真实标尺重定，原 0.0031 实为 13.56 米）
 // ——比绿地 0.0002286 略高、比道路 0.0005029 略低（跨水道路照
 // 常压在水面之上）。该城无水段（c.w
 // 缺失）时不生成本层，不影响其余图层。
 // 服帖口径（2026-12-25 晚改）：三角化后不再剔除任何三角面。
 // 原做法有两处剔除——细长尖片判定，以及质心高差判定（三顶点
 // 平均高与质心处地形高之差超过 0.0075、约 15 米就整块丢弃），
 // 后者使河流穿山、湖边陡地的水面缺块。现两处剔除一并取消，改
 // 为自适应细分：沿用原质心高差标准 0.0075 作触发线，一片三角
 // 超线就以其质心为新顶点（高度取该点 surfY＋抬高）剖成三片、
 // 逐片递归复查，直到每片落在线内；最大递归深度 5，到顶仍超线
 // 的片照样保留、绝不丢弃。平坦水面（湖面内部）偏差天然小、不
 // 触发细分，保持原粗分与原成图不变；细分只发生在轮廓边缘与
 // 地形起伏处，代价是这些地带的三角量按细分层数局部倍增。
 // 水让绿地（2026-12-25 晚改）：分片 w 段已在数据侧做过 w−g 差
 // 集（水面轮廓减掉绿地轮廓），水与绿地在数据上不再重叠；差集
 // 在水面内部挖出的绿地成为洞。因此条目有两种形态：无洞的仍是
 // 旧式单环点列，带洞的写作 [外环,洞环…]。下方生成段逐环照旧
 // 处理后，把洞环的起始顶点下标交给 earcut 的洞参数（index 里
 // 打包的 earcut 本体原生支持），洞边顶点同样逐点取 surfY，自
 // 适应细分对洞边自动成立。本段其余部分与改前逐字不变。
 deferred.push(async()=>{if(c&&Array.isArray(c.c)&&c.c.length)return true;
  const wr=(c&&Array.isArray(c.w))?c.w:null;
  if(!wr||!wr.length)return true;
  const pos=[],idx=[];let vb=0;let __wn=0;
  for(const r0 of wr){if((++__wn&63)===0&&!await __tick())return false;
   if(!r0||r0.length<3)continue;
   // 条目两种形态：旧式单环（点列），或带洞的面 [外环,洞环…]。
   // 逐环照旧变换、加密、拉回盘内，再拼成一份顶点表；洞环的起
   // 始顶点下标收进 holeIdx，作为 earcut 的第二参数传入。
   const rings=(Array.isArray(r0[0])&&Array.isArray(r0[0][0]))?r0:[r0];
   const cl=[],holeIdx=[];let badRing=false;
   for(let ri=0;ri<rings.length;ri++){
    let pts=rings[ri].map(p=>[p[0]*CS,-p[1]*CS]);
    if(pts.length>=2&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1])pts.pop();
    if(pts.length<3){badRing=true;break;}
    const dense=[];
    for(let k=0;k<pts.length;k++){
     const a=pts[k],b=pts[(k+1)%pts.length];dense.push(a);
     const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
     const sub=Math.min(24,Math.floor(len/0.027));
     for(let s=1;s<=sub;s++){const t=s/(sub+1);dense.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
    if(ri>0)holeIdx.push(cl.length);
    for(const p of dense)cl.push(clampDisc(p[0],p[1]));}
   if(badRing)continue;
   const fl2=[];for(const p of cl)fl2.push(p[0],p[1]);
   const tris=earcut(fl2,holeIdx.length?holeIdx:null);if(!tris.length)continue;
   const WLIFT=0.0003657,WDEV=0.0075,WMAXD=5;
   const lv=cl.map(p=>[p[0],p[1],surfY(p[0],p[1])+WLIFT]);
   for(const v of lv)pos.push(v[0],v[2],v[1]);
   const emit=(ia,ib,ic,d)=>{
    const va=lv[ia],vq=lv[ib],vc=lv[ic];
    const gx=(va[0]+vq[0]+vc[0])/3,gz=(va[1]+vq[1]+vc[1])/3;
    const gy=surfY(gx,gz)+WLIFT;
    if(d<WMAXD&&Math.abs((va[2]+vq[2]+vc[2])/3-gy)>WDEV){
     lv.push([gx,gz,gy]);pos.push(gx,gy,gz);
     const im=lv.length-1;
     emit(ia,ib,im,d+1);emit(ib,ic,im,d+1);emit(ic,ia,im,d+1);
    }else idx.push(vb+ia,vb+ib,vb+ic);};
   for(let t=0;t<tris.length;t+=3)emit(tris[t],tris[t+1],tris[t+2],0);
   vb+=lv.length;}
  if(idx.length){const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
   g.setIndex(idx);
   const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:0xa3d2f2,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}));
   m.name='water';scene.add(m);}return true;});
 // ---- 配色层（2026-12-27 试点：分片带 c 的城市走本层，取代绿地＋水体）----
 // 数据 c 为 [类别代码, 几何] 条目，已按外环面积降序存好；逐类别
 // 成网、照 cmeta 色板上色。包含关系靠两点呈现：条目按面积降序
 // 的存储顺序（大块先出、类别按首次出现排序）＋逐类别微抬（先出
 // 现的类别抬得最低，后出现类别逐级高约 7 厘米），同层重叠不闪
 // 烁。陆地条目几何是平环，做法同绿地（加密、surfY 贴地、剔坏三
 // 角）；水体条目几何与分片 w 原格式一致（平环或 [外环,洞环…]），
 // 做法同水体（洞、服帖细分、水体抬高与 -4 深度偏移、颜色取色
 // 板里的湖蓝）。分片没有 c 时本层不生成，绿地与水体照旧（上方
 // 两段已按同一条件跳过带 c 的城），新旧路径按城互斥、不重画。
 deferred.push(async()=>{const carr=(c&&Array.isArray(c.c))?c.c:null;
  if(!carr||!carr.length)return true;
  const cnames=(c.cmeta&&c.cmeta.names)||[],ccols=(c.cmeta&&c.cmeta.colors)||[];
  let wcode=-1;for(let i=0;i<cnames.length;i++)if(cnames[i]==='水体'){wcode=i;break;}
  if(wcode<0)for(let i=0;i<ccols.length;i++)if(String(ccols[i]).toLowerCase()==='#a3d2f2'){wcode=i;break;}
  const byCode=new Map();
  for(const e of carr){if(!e||e.length<2||!e[1])continue;
   if(!byCode.has(e[0]))byCode.set(e[0],[]);byCode.get(e[0]).push(e[1]);}
  let __cn=0,oi=0;
  for(const [code,geoms] of byCode){oi++;
   const isWater=(code===wcode);
   const lift=isWater?0.0003657:(0.0002286+(oi-1)*0.0000152);
   const pos=[],idx=[];let vb=0;
   for(const geom of geoms){if((++__cn&63)===0&&!await __tick())return false;
    if(!geom||geom.length<3)continue;
    const isRings=Array.isArray(geom[0])&&Array.isArray(geom[0][0]);
    if(!isRings){
     let pts=geom.map(p=>[p[0]*CS,-p[1]*CS]);
     if(pts.length>=2&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1])pts.pop();
     if(pts.length<3)continue;
     const dense=[];
     for(let k=0;k<pts.length;k++){
      const a=pts[k],b=pts[(k+1)%pts.length];dense.push(a);
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const sub=Math.min(24,Math.floor(len/0.027));
      for(let s=1;s<=sub;s++){const t=s/(sub+1);dense.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
     const cl=dense.map(p=>clampDisc(p[0],p[1]));
     const fl2=[];for(const p of cl)fl2.push(p[0],p[1]);
     const tris=earcut(fl2);if(!tris.length)continue;
     const ys=cl.map(p=>surfY(p[0],p[1])+lift);
     for(let k=0;k<cl.length;k++)pos.push(cl[k][0],ys[k],cl[k][1]);
     for(let t=0;t<tris.length;t+=3){
      const i2=tris[t],j2=tris[t+1],k3=tris[t+2];
      const ax=cl[i2][0],az=cl[i2][1],bx=cl[j2][0],bz=cl[j2][1],cx2=cl[k3][0],cz2=cl[k3][1];
      const mx=Math.max(Math.hypot(bx-ax,bz-az),Math.hypot(cx2-bx,cz2-bz),Math.hypot(ax-cx2,az-cz2));
      const area=Math.abs((bx-ax)*(cz2-az)-(cx2-ax)*(bz-az))/2;
      if(mx>0.05&&2*area/mx<mx*0.012)continue;
      const gx=(ax+bx+cx2)/3,gz=(az+bz+cz2)/3;
      if(Math.abs((ys[i2]+ys[j2]+ys[k3])/3-(surfY(gx,gz)+lift))>0.0075)continue;
      idx.push(vb+i2,vb+j2,vb+k3);}
     vb+=cl.length;
    }else{
     const cl=[],holeIdx=[];let badRing=false;
     for(let ri=0;ri<geom.length;ri++){
      let pts=geom[ri].map(p=>[p[0]*CS,-p[1]*CS]);
      if(pts.length>=2&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1])pts.pop();
      if(pts.length<3){badRing=true;break;}
      const dense=[];
      for(let k=0;k<pts.length;k++){
       const a=pts[k],b=pts[(k+1)%pts.length];dense.push(a);
       const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
       const sub=Math.min(24,Math.floor(len/0.027));
       for(let s=1;s<=sub;s++){const t=s/(sub+1);dense.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}
      if(ri>0)holeIdx.push(cl.length);
      for(const p of dense)cl.push(clampDisc(p[0],p[1]));}
     if(badRing)continue;
     const fl2=[];for(const p of cl)fl2.push(p[0],p[1]);
     const tris=earcut(fl2,holeIdx.length?holeIdx:null);if(!tris.length)continue;
     const WDEV=0.0075,WMAXD=5;
     const lv=cl.map(p=>[p[0],p[1],surfY(p[0],p[1])+lift]);
     for(const v of lv)pos.push(v[0],v[2],v[1]);
     const emit=(ia,ib,ic,d)=>{
      const va=lv[ia],vq=lv[ib],vc=lv[ic];
      const gx=(va[0]+vq[0]+vc[0])/3,gz=(va[1]+vq[1]+vc[1])/3;
      const gy=surfY(gx,gz)+lift;
      if(d<WMAXD&&Math.abs((va[2]+vq[2]+vc[2])/3-gy)>WDEV){
       lv.push([gx,gz,gy]);pos.push(gx,gy,gz);
       const im=lv.length-1;
       emit(ia,ib,im,d+1);emit(ib,ic,im,d+1);emit(ic,ia,im,d+1);
      }else idx.push(vb+ia,vb+ib,vb+ic);};
     for(let t=0;t<tris.length;t+=3)emit(tris[t],tris[t+1],tris[t+2],0);
     vb+=lv.length;
    }}
   if(idx.length){const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setIndex(idx);
    const mat=isWater?new THREE.MeshBasicMaterial({color:ccols[code]||'#A3D2F2',side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4})
     :new THREE.MeshBasicMaterial({color:ccols[code]||'#E8E8E8',side:THREE.DoubleSide});
    const m=new THREE.Mesh(g,mat);m.name='colour-'+(cnames[code]||code);scene.add(m);}}
  return true;});
 // ---- 道路：贴地路面带，只认真实等级与隧道字段（2026-12-21 按批准方案重做）----
 // 路面带的基本做法沿用此前版本：沿中心线向两侧展开，带的两侧顶点逐
 // 点取可见地形面 surfY 并只抬高约 2.2 米（0.0005029；2026-12-26
 // 按真实标尺重定，原 0.0034 在现行标尺下实为 14.88 米），路面就是地面
 // 的一部分；带不写深度（depthWrite=false）并提高渲染顺序，路口重
 // 叠处同色覆盖不闪烁，沿途建筑靠深度测试自然挡住路面，不再切楼；
 // 圆盘外节点径向拉回盘内，路面不到盘外。
 // 本版把上一版「按长度推定档位」的假分级整个撤掉，画法只认分片里
 // 的真实字段，分片道路自本版起约定两个新字段（与 c.r 逐条平行）：
 //   c.rh：每条道路的 OSM highway 原值（如 'motorway'、'primary'、
 //         'residential'），或已按下方对照表换算好的档位数字 0～4；
 //   c.rt：带隧道标记道路的逐点掩码对象 {道路序号: '010…'}，掩码与
 //         该条道路的节点逐点对应，'1' 表示该点在隧道内（源自 OSM
 //         tunnel=yes 的路段），其余点为 '0'；没有隧道的道路不出现
 //         在 c.rt 里。
 // 五档对照（档位越高路面越宽、颜色越深，整体仍是浅色路面）：
 //   4 高速：motorway、motorway_link
 //   3 国道干线：trunk、trunk_link
 //   2 城市主干道：primary、primary_link
 //   1 次干道：secondary、secondary_link、tertiary、tertiary_link
 //   0 普通街道：residential、unclassified、living_street、service、
 //        pedestrian、road 及其余 highway 取值
 // 隧道画法：掩码里相邻两点同为 '1' 的那一段不生成路面（藏进地形
 // 里不显示）；一端在地面、一端在隧道的衔接段照常生成，路面由此在
 // 洞口处收住、与地面上的路接上；没有隧道标记的道路整条贴地照旧。
 // 没有真实字段的道路（rh 缺失或该条无值）统一落进中性桶，按普通
 // 街道的细浅样式画，不猜档位、不冒充任何等级。十城分片已于
 // 2026-12-21 按 OSM 快照 2026-12-20 重新提取并写入 rh/rt，
 // 本节画法直接按真实
 // 等级分档、按真实标记藏隧道段。
 deferred.push(async()=>{const RHW=[0.00105,0.00145,0.00185,0.00225,0.00265];
  const RCOL=[0xe4e9ee,0xdae0e6,0xcfd7de,0xc3ccd5,0xb6c1cc];
  const osmTier=roadTier;
  const tiers=[];for(let t=0;t<6;t++)tiers.push({pos:[],idx:[],vb:0});
  const RH=Array.isArray(c.rh)?c.rh:null;
  const RT=(c.rt&&typeof c.rt==='object')?c.rt:null;
  for(let li=0;li<c.r.length;li++){
   if(li>0&&(li&127)===0&&!await __tick())return false;
   const ln=c.r[li];
   if(!ln||ln.length<2)continue;
   const tier=RH?osmTier(RH[li]):-1;
   const bucket=tier>=0?tier:5;
   const T=tiers[bucket],HW=tier>=0?RHW[tier]:RHW[0],pos=T.pos,idx=T.idx;let vb=T.vb;
   const mask=RT?(RT[li]!=null?RT[li]:(RT[String(li)]!=null?RT[String(li)]:null)):null;
   const P=[],PM=[];
   for(let pi=0;pi<ln.length;pi++){const p=ln[pi];const cp=clampDisc(p[0]*CS,-p[1]*CS);
    const q=P[P.length-1];
    if(q&&Math.abs(q[0]-cp[0])<1e-4&&Math.abs(q[1]-cp[1])<1e-4)continue;
    P.push(cp);PM.push(mask?(String(mask).charAt(pi)==='1'?1:0):0);}
   if(P.length<2)continue;
   // 节点间加密（2026-12-26）：原先带面只在道路节点处取高，长段在节
   // 点间走直线弦，山地实测下沉/上浮可达上百米。现按绿地同一路子把
   // 每段按约 34 米（0.0078）一段细分、逐点取 surfY；插入点的隧道掩
   // 码随该段首点——衔接段照旧生成、两端同在隧道内的段照旧不生成。
   const PD=[P[0]],PMD=[PM[0]];
   for(let k=1;k<P.length;k++){
    const a=P[k-1],b=P[k],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const sub=Math.floor(len/0.0078);
    for(let s=1;s<=sub;s++){const t=s/(sub+1);PD.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);PMD.push(PM[k-1]);}
    PD.push(b);PMD.push(PM[k]);}
   const lift=0.0005029+(tier>0?tier*0.00005:0);
   for(let k=0;k<PD.length;k++){
    const a=PD[Math.max(0,k-1)],b=PD[k],d=PD[Math.min(PD.length-1,k+1)];
    let dx=d[0]-a[0],dz=d[1]-a[1];const dl=Math.hypot(dx,dz)||1;dx/=dl;dz/=dl;
    const nx=-dz*HW,nz=dx*HW;
    const lx=b[0]+nx,lz=b[1]+nz,rx=b[0]-nx,rz=b[1]-nz;
    pos.push(lx,surfY(lx,lz)+lift,lz,rx,surfY(rx,rz)+lift,rz);
    // 隧道段（相邻两点同在隧道内）不生成路面：这一段藏进地形里；
    // 衔接段（一端地面、一端隧道）照常生成，路面在洞口处与地面接上。
    if(k>0&&!(PMD[k-1]===1&&PMD[k]===1)){const p0=vb+(k-1)*2,p1=p0+1,c0=vb+k*2,c1=c0+1;idx.push(p0,c0,p1,p1,c0,c1);}}
   T.vb=vb+PD.length*2;}
  for(let t=0;t<6;t++){const T=tiers[t];if(!T.idx.length)continue;
   const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(T.pos,3));
   // 本层材质为 MeshBasicMaterial、不使用法线，原 computeVertexNormals
   // 的结果不参与成图，现省去这段整层同步计算（成图逐值不变）。
   g.setIndex(T.idx);
   const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:t<5?RCOL[t]:RCOL[0],side:THREE.DoubleSide,depthWrite:false}));
   m.name=t<5?'road'+t:'roadNeutral';m.renderOrder=3+t*0.1;scene.add(m);}return true;});
 // ---- 隧道洞口（2026-12-22 新增独立图层，只在城市视图生成）----
 // 此前隧道段只是不生成路面，道路在掩码边界处直接收住、没有洞口。
 // 本层给每段隧道与地表道路相接的两端各补一个洞口结构，位置全部
 // 由现行道路数据的隧道掩码（c.rt）边界逐点求出，不估算、不另设：
 // 1) 掩码在同一条道路内由 '0' 变 '1' 或反向的衔接处，洞口取隧道
 //    一侧的边界点，朝向取该点道路方向（与路面带同式的前后点差
 //    分），向内为进入隧道的方向；
 // 2) 整条道路都在隧道内时（现行十城分片即此形态：带 rt 的道路
 //    逐点全为 '1'），掩码边界落在道路两端：端点的原始整数坐标与
 //    某条地表道路（无 rt 的道路）的任一节点精确重合（即 OSM 共用
 //    节点）才算与地表道路相接、在该端生成洞口，朝向取该端沿本
 //    道路指向隧道内的方向；端点只与其它隧道道路相接的，是隧道
 //    在数据内延续、没有地表衔接，不生成；端点不与任何道路相接
 //    的同样不生成。两类未生成端点不拿近似匹配凑数，个数随交付
 //    说明报告。
 // 同一节点有多条隧道道路接入时按向内方向聚类（夹角 ≤25° 为同
 // 一洞口，双洞并行接入同一地表节点即此形态），合并为一个洞口：
 // 方向取各单位方向之和、宽度取其中最高等级，避免同点多块门面
 // 重叠闪烁；方向不同的各自成洞口。
 // 造型：一块贴合坡面的门洞面片（外框与门洞之间的环形框面，含
 // 门框边）＋洞口内壁短筒段（顶壁、两侧壁与深处封盖）。面片底边
 // 落在该点路面高（surfY＋该档道路同式抬高量），并向下埋入约
 // 12 米保证贴地；面片竖轴按地形坡面倾斜：坡度由 surfY 在该点沿
 // 向内方向前后各一个采样距（取路宽与约 17.5 米之大者）差分求
 // 得、钳制在 0～1.2，面片上沿顺坡向山体内倾。尺寸只认道路等级
 // 的现行路宽口径：开口宽 = 该档路面全宽 2×RHW（中性桶同道路落
 // RHW[0]），开口高按宽的一半取、钳制在约 5～10 米，框边宽为开
 // 口宽的 0.14 倍且不小于约 1.3 米，筒段长为开口宽的 0.8 倍且不
 // 小于约 9.6 米。颜色与项目浅色系协调：门面浅灰混凝土
 // （#D8DDE3，Lambert 受光，与盘边侧壁同一路径），内壁与封盖深
 // 灰（#23282E，Basic 恒暗，呈洞内阴影）。城市视图没有道路图层
 // 开关，本层常显、不加界面元素；沙盘不走 renderCity，不生成。
 deferred.push(async()=>{
  const RHW=[0.00105,0.00145,0.00185,0.00225,0.00265];
  const RT=(c.rt&&typeof c.rt==='object')?c.rt:null;
  if(!RT)return true;
  const RH=Array.isArray(c.rh)?c.rh:null;
  const KEY=(x,y)=>(x+8192)*16384+(y+8192);
  const surf=new Set();
  for(let li=0;li<c.r.length;li++){
   if(li>0&&(li&127)===0&&!await __tick())return false;
   if(RT[li]!=null||RT[String(li)]!=null)continue;
   const ln=c.r[li];if(!ln)continue;
   for(let pi=0;pi<ln.length;pi++)surf.add(KEY(ln[pi][0],ln[pi][1]));}
  const cand=[];
  const pushCand=(key,x,z,dx,dz,tier)=>{
   const dl=Math.hypot(dx,dz);
   if(!(dl>1e-9))return;
   cand.push({key,x,z,ix:dx/dl,iz:dz/dl,te:tier>=0?tier:0});};
  let __pn=0;
  for(const rk in RT){
   if((++__pn&63)===0&&!await __tick())return false;
   const li=+rk,ln=c.r[li];
   if(!ln||ln.length<2)continue;
   const mask=RT[rk],tier=RH?roadTier(RH[li]):-1;
   const P=[],PM=[],PK=[];
   for(let pi=0;pi<ln.length;pi++){const p=ln[pi];const cp=clampDisc(p[0]*CS,-p[1]*CS);
    const q=P[P.length-1];
    if(q&&Math.abs(q[0]-cp[0])<1e-4&&Math.abs(q[1]-cp[1])<1e-4)continue;
    P.push(cp);PM.push(String(mask).charAt(pi)==='1'?1:0);PK.push(KEY(p[0],p[1]));}
   if(P.length<2)continue;
   const n=P.length;
   const dirAt=j=>{const a=P[Math.max(0,j-1)],d=P[Math.min(n-1,j+1)];return[d[0]-a[0],d[1]-a[1]];};
   for(let k=1;k<n;k++){
    if(PM[k-1]===PM[k])continue;
    if(PM[k]===1){const v=dirAt(k);pushCand(PK[k],P[k][0],P[k][1],v[0],v[1],tier);}
    else{const v=dirAt(k-1);pushCand(PK[k-1],P[k-1][0],P[k-1][1],-v[0],-v[1],tier);}}
   if(PM[0]===1&&surf.has(PK[0]))
    pushCand(PK[0],P[0][0],P[0][1],P[1][0]-P[0][0],P[1][1]-P[0][1],tier);
   if(PM[n-1]===1&&surf.has(PK[n-1]))
    pushCand(PK[n-1],P[n-1][0],P[n-1][1],P[n-2][0]-P[n-1][0],P[n-2][1]-P[n-1][1],tier);}
  if(!cand.length)return true;
  const byKey=new Map();
  for(const cd of cand){const g=byKey.get(cd.key);if(g)g.push(cd);else byKey.set(cd.key,[cd]);}
  const portals=[];
  for(const g of byKey.values()){
   const clusters=[];
   for(const cd of g){
    let hit=null;
    for(const cl of clusters){const sl=Math.hypot(cl.sx,cl.sz);
     if(sl>1e-9&&(cl.sx/sl)*cd.ix+(cl.sz/sl)*cd.iz>=0.9063){hit=cl;break;}}
    if(hit){hit.sx+=cd.ix;hit.sz+=cd.iz;if(cd.te>hit.te)hit.te=cd.te;}
    else clusters.push({x:cd.x,z:cd.z,sx:cd.ix,sz:cd.iz,te:cd.te});}
   for(const cl of clusters){const sl=Math.hypot(cl.sx,cl.sz);
    if(sl>1e-9)portals.push({x:cl.x,z:cl.z,ix:cl.sx/sl,iz:cl.sz/sl,te:cl.te});}}
  if(!portals.length)return true;
  const fPos=[],fIdx=[],iPos=[],iIdx=[];let fvb=0,ivb=0;
  const quad=(arr,idx,vb,p1,p2,p3,p4)=>{
   arr.push(p1[0],p1[1],p1[2],p2[0],p2[1],p2[2],p3[0],p3[1],p3[2],p4[0],p4[1],p4[2]);
   idx.push(vb,vb+1,vb+2,vb,vb+2,vb+3);return vb+4;};
  let __ptn=0;
  for(const pt of portals){
   if((++__ptn&127)===0&&!await __tick())return false;
   const Wo=2*RHW[pt.te];
   const lift=0.0005029+(pt.te>0?pt.te*0.00005:0);
   const Ho=Math.min(Math.max(Wo*0.5,0.00115),0.0023);
   const fm=Math.max(0.0003,Wo*0.14);
   const Wf=Wo+2*fm,Ht=Ho+fm,Bb=-(lift+0.0028);
   const y0=surfY(pt.x,pt.z)+lift;
   const hs=Math.max(Wo,0.004);
   const pa=clampDisc(pt.x+pt.ix*hs,pt.z+pt.iz*hs),pb=clampDisc(pt.x-pt.ix*hs,pt.z-pt.iz*hs);
   let sIn=(surfY(pa[0],pa[1])-surfY(pb[0],pb[1]))/(2*hs);
   if(!isFinite(sIn))continue;
   sIn=Math.max(0,Math.min(1.2,sIn));
   const vl=Math.sqrt(1+sIn*sIn),vx=pt.ix*sIn/vl,vy=1/vl,vz=pt.iz*sIn/vl;
   const ux=-pt.iz,uz=pt.ix;
   const at=(a,b)=>[pt.x+ux*a+vx*b,y0+vy*b,pt.z+uz*a+vz*b];
   fvb=quad(fPos,fIdx,fvb,at(-Wf/2,Bb),at(-Wo/2,Bb),at(-Wo/2,Ht),at(-Wf/2,Ht));
   fvb=quad(fPos,fIdx,fvb,at(Wo/2,Bb),at(Wf/2,Bb),at(Wf/2,Ht),at(Wo/2,Ht));
   fvb=quad(fPos,fIdx,fvb,at(-Wo/2,Ho),at(Wo/2,Ho),at(Wo/2,Ht),at(-Wo/2,Ht));
   fvb=quad(fPos,fIdx,fvb,at(-Wo/2,Bb),at(Wo/2,Bb),at(Wo/2,0),at(-Wo/2,0));
   const TL=Math.max(0.0022,Wo*0.8);
   const atT=(a,b,t)=>{const p0=at(a,b);return[p0[0]+pt.ix*t,p0[1],p0[2]+pt.iz*t];};
   ivb=quad(iPos,iIdx,ivb,atT(-Wo/2,Ho,0),atT(Wo/2,Ho,0),atT(Wo/2,Ho,TL),atT(-Wo/2,Ho,TL));
   ivb=quad(iPos,iIdx,ivb,atT(-Wo/2,0,0),atT(-Wo/2,Ho,0),atT(-Wo/2,Ho,TL),atT(-Wo/2,0,TL));
   ivb=quad(iPos,iIdx,ivb,atT(Wo/2,Ho,0),atT(Wo/2,0,0),atT(Wo/2,0,TL),atT(Wo/2,Ho,TL));
   ivb=quad(iPos,iIdx,ivb,atT(-Wo/2,0,TL),atT(Wo/2,0,TL),atT(Wo/2,Ho,TL),atT(-Wo/2,Ho,TL));}
  if(fIdx.length){const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(fPos,3));
   g.setIndex(fIdx);g.computeVertexNormals();
   const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:0xd8dde3,side:THREE.DoubleSide}));
   m.name='tunnelPortals';scene.add(m);}
  if(iIdx.length){const g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.Float32BufferAttribute(iPos,3));
   g.setIndex(iIdx);
   const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:0x23282e,side:THREE.DoubleSide}));
   m.name='tunnelPortalIn';scene.add(m);}return true;});
 // 流水线接通点（地形建完、建筑排序之前）：城市数据到此才 await
 // 并赋给 c——地形先行不等它，建筑段（下方排序、批次、地标与各
 // deferred 图层）一律在数据到齐之后才执行。等待期间若已被
 // supersede 则静默中止（现行 seq 校验）；下载或解码失败按加
 // 载失败口径上抛，由 openCity 显示「数据加载失败，请重试」。
 if(parts&&parts.cityP){
  let __cerr=null;
  try{c=await parts.cityP;}catch(e){__cerr=e;}
  if(seq!=null&&seq!==openSeq)return;
  if(__cerr||!c){const er=(__cerr instanceof Error)?__cerr:new Error('city data load failed');
   er.__loadFail=true;throw er;}}
 // 阶段文字（生成段）：六层并行生成期间，浮层沿用按层显示的
 // 阶段文字口径——仍在生成中的层名并列显示（正在生成建筑、道
 // 路……），哪一层先完成就从文字里去掉哪一层；下载阶段的
 // 「正在加载数据」在 openCity 里，与此处无关、照旧。
 const __stageSet=new Set();
 const __stageUpd=()=>{if(__stageSet.size)showCload('正在生成'+[...__stageSet].join('、'),false);};
 const __withStage=async(__label,__fn)=>{__stageSet.add(__label);__stageUpd();
  try{return await __fn();}finally{__stageSet.delete(__label);__stageUpd();}};
 // 建筑体块（2026-12-21 按 Apple Maps 参照重做）：此前屋顶与墙面共用
 // 同一圈顶点，computeVertexNormals 把顶面法线和墙面法线在棱线上平均
 // 掉，再叠上全城一色的浅灰，楼就没有了棱角和朝向明暗，看着像纸片。
 // 现改为三圈顶点：底圈、墙顶圈、屋顶圈各一份，屋顶法线纯朝上、墙面
 // 法线纯水平，定向光按朝向自然分出向阳/背阴面；墙面自上而下由 0.90
 // 压到 0.80 倍做接地渐变。配色按用户给的参照改为逐栋轻微差别：由栋
 // 序号与质心算出的固定杂凑在白、浅灰（偏冷）、浅米（偏暖）三档之间
 // 取一档再加 ±2.5% 抖动，同栋每次打开颜色一致、相邻楼能分出彼此，
 // 整体仍是浅色白模。阴影用足迹偏移影：每栋楼的足迹按阳光方位反向
 // 偏移（影长 = 楼高 × (2000/4375) × (27.8/38) ≈ 0.334×楼高，方向
 // -(24,14)/27.8）贴到地面上，半透明深灰、不写深度、渲染顺序在道路
 // 之后，楼底像有影子垫着；被楼体本身挡住的部分由深度测试自然裁掉，
 // 只露出顺光一侧的那片影子。
 // 地面影：假投影为东北向（日光方位 210° 的反向 30°）、长度
 // cot(60°)≈0.58×楼高 → 偏移系数 (0.58·sin30°, -0.58·cos30°) =
 // (0.289, -0.500)（x 东、z 南，东北即 x 正 z 负）；不透明度 0.22。
 const BSHADOWMAT=new THREE.MeshBasicMaterial({color:0x232b33,transparent:true,opacity:0.22,depthWrite:false});
 const SOXK=0.2887,SOZK=-0.5;
 // 影长上限（2026-12-26）：偏移原按 0.577×楼高无限增长，354 米楼的
 // 影子能甩出约 204 米压到邻近街区。现偏移按 50 米楼高封顶（SHCAP
 // =50 米的世界单位），最大偏移 0.577×50≈28.9 米；影子面抬升同日由
 // 0.0042（实 18.38 米）压到 0.0007（约 3.06 米、高出路面约 0.9 米），
 // 楼脚 AO 由 0.0040（实 17.50 米）压到 0.00065（约 2.84 米）。
 const SHCAP=50*8/35000;
 // 渐进加载顺序（2026-12-21）：建筑按质心离盘心的距离由近及远排序，
 // 进城时先中心、后边缘地分批建起（border 是排好序的记录下标）。
 // 地标楼（已核实且 ≥300 米，lmSet）在合并批次里跳过，改由
 // buildLandmarkMesh 单独成网格，挂进 pickMeshes 供点击拾取聚焦。
 let border,lmSet,lmCullSet,moSet=new Set();
 const __borderRaw=[];
 let __genSkipped=0;
 for(let bi=0;bi<c.b.length;bi++){const b=c.b[bi];
  if(bi>0&&(bi&4095)===0&&!await __tick())return;
  const r=b[0];
  /* 异常数据防护：轮廓为空或质心算不出有限值的记录明确跳过并
   * 计数，不进入排序（不产生 NaN 排序键）、不参与后续生成，
   * 无效值不向下游传播。正常记录的计算与入序与改前逐字相同。 */
  if(!r||!r.length){__genSkipped++;continue;}
  let mx=0,my=0;
  for(const p of r){mx+=p[0];my+=p[1];}
  mx/=r.length;my/=r.length;
  const __sk=mx*mx+my*my;
  if(!isFinite(mx)||!isFinite(my)||!isFinite(__sk)){__genSkipped++;continue;}
  __borderRaw.push([__sk,bi]);}
 c.__genSkipped=__genSkipped;
 window.__genSkipped=__genSkipped;
 if(__genSkipped>0)console.warn('[CityScope] 生成跳过无有效轮廓/质心的记录 '+__genSkipped+' 条');
 border=__borderRaw.sort((a,b2)=>a[0]-b2[0]).map(e=>e[1]);
 lmSet=new Set();
 c.b.forEach((b,bi)=>{if(b[3]===1&&(b[1]||0)>=300)lmSet.add(bi);});
 /* 只建模记录不进地标集：已核实 ≥300 米规则会把只建模落位标过
  * 已核实的高层记录也收进来，必须按 __mo 逐条剔除，否则它们会
  * 被送进 buildLandmarkMesh 的拾取/聚焦路径。 */
 if(c.__mo)for(const bi in c.__mo)lmSet.delete(+bi);
 /* 登记在册的地标（__lm）一律用模型并标注：前两批均为 ≥300 米、
  * 与上一行口径重合；第三批含 300 米以下古迹与群组，按登记标注。 */
 if(c.__lm)for(const bi in c.__lm)lmSet.add(+bi);
 /* 地标占地清理（2026-12-25）：与地标同位的普通建筑记录本次生成
  * 不画（规则见 computeLmCullSet），少画条数记在 c.__lmCulled 并打
  * 到控制台，供逐城核对。 */
 lmCullSet=computeLmCullSet(c,lmSet);
 c.__lmCulled=lmCullSet.size;
 if(lmCullSet.size)console.info('[CityScope] 地标占地清理：'+(CITY_META[i]?CITY_META[i].name:'')+' 本次生成少画普通建筑 '+lmCullSet.size+' 条');
 // 只建模条目（landmarks.js 的 MODEL_ONLY_SPECS，不进地标注册
 // 表）：本体记录与占地清理并入清理集，合并批次不画其普通方
 // 盒，改由下方 buildModelOnlyMesh 逐条单独成网格；不进
 // lmSet、不进拾取与标注。c.__lmCulled 已在上面按地标口径记
 // 完，本段新增的清理另记 c.__moCulled。
 if(c.__mo)for(const bi in c.__mo)moSet.add(+bi);
 if(moSet.size){const __moBefore=lmCullSet.size;
  moSet.forEach(x=>lmCullSet.add(x));
  if(window.__computeMoCullSet)window.__computeMoCullSet(c,moSet).forEach(x=>lmCullSet.add(x));
  c.__moCulled=lmCullSet.size-__moBefore;
  if(c.__moCulled)console.info('[CityScope] 只建模占地清理：'+(CITY_META[i]?CITY_META[i].name:'')+' 本次生成少画普通建筑 '+c.__moCulled+' 条');}
 // 地标几何改为非索引逐面顶点（平面着色、棱角分明），逐面法线随
 // 顶点一并写入新几何。顶点色一律保留 landmarks.js 的原始输出
 // （资料色＋玻璃分隔/反光烘焙），明暗完全交给 Phong 材质按法线
 // 受光计算，与沙盘同一口径。
 // 发黑纠正（2026-12-22）：此前重建几何时只写了 position 与 color、
 // 没有写法线，Phong 材质取不到有效法线、漫反射近乎为零，42 栋地
 // 标在城市视图里整栋压成深灰黑（沙盘不走本函数、法线完好，故沙
 // 盘不受影响）；同时顶点色还预先乘过一遍分档系数（0.58–1.0）与
 // 竖向渐变/楼脚 AO，再被 Phong 受光乘第二遍，双重压暗。现补齐
 // 逐面法线、顶点色不再预乘任何压暗系数，玻璃色调与反光恢复为
 // 资料颜色在日光下的呈现。
 // 材质与沙盘统一为同一条路径（2026-12-21 一致性统一）：塔身保留
 // landmarks.js 生成的带高光玻璃材质（MeshPhongMaterial，顶点色分隔
 // 与反光烘焙不变），不再换成无高光的 Basic 材质；塔冠等纯色构件
 // 同样保留沙盘同款的 Lambert 材质、只按向光墙档 0.84 压色。此前
 // 城市视图在此把材质换成 Basic、沙盘保留 Phong，同一栋楼两处质
 // 感不一致，即为此处统一掉的差异。
 function shAdjustLandmark(grp,hWorld,hM){
  grp.traverse(o=>{
   if(!o.isMesh)return;
   const g0=o.geometry;
   if(g0&&g0.getAttribute('color')){
    const p0=g0.getAttribute('position'),c0=g0.getAttribute('color'),idx0=g0.getIndex();
    const np=[],nc=[],nn=[],triCount=idx0?idx0.count/3:p0.count/3;
    // 贴图地标（第一批 4 栋）的 uv 随重建一并带过，否则立面纹理丢失
    const uv0=g0.getAttribute('uv'),nuv=uv0?[]:null;
    for(let t=0;t<triCount;t++){
     const ia=idx0?idx0.getX(t*3):t*3,ib=idx0?idx0.getX(t*3+1):t*3+1,ic=idx0?idx0.getX(t*3+2):t*3+2;
     const ax=p0.getX(ia),ay=p0.getY(ia),az=p0.getZ(ia);
     const ux=p0.getX(ib)-ax,uy=p0.getY(ib)-ay,uz=p0.getZ(ib)-az;
     const vx=p0.getX(ic)-ax,vy=p0.getY(ic)-ay,vz=p0.getZ(ic)-az;
     let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
     const nl=Math.hypot(nx,ny,nz)||1;nx/=nl;ny/=nl;nz/=nl;
     for(const vi of [ia,ib,ic]){
      const y=p0.getY(vi);
      np.push(p0.getX(vi),y,p0.getZ(vi));
      nn.push(nx,ny,nz);
      nc.push(c0.getX(vi),c0.getY(vi),c0.getZ(vi));
      if(nuv)nuv.push(uv0.getX(vi),uv0.getY(vi));}}
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(np,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(nn,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(nc,3));
    if(nuv)g.setAttribute('uv',new THREE.Float32BufferAttribute(nuv,2));
    o.geometry=g;
    // 材质统一（与沙盘同一条路径）：原材质已是 landmarks.js 生成的
    // 带高光玻璃 Phong 材质时原样克隆保留（高光参数与沙盘逐字相同）；
    // 兜底才新建同参数的 Phong。顶点色（分隔与反光烘焙）保持不变。
    // 双面口径（2026-12-23）：重建/克隆后一律保持双面，克隆虽会带过
    // 原材质的 side，仍显式落一遍，兜底新材质同样带双面。
    const om=o.material;
    o.material=(om&&om.isMeshPhongMaterial)?om.clone()
     :new THREE.MeshPhongMaterial({vertexColors:true,shininess:52,specular:new THREE.Color(0x000000),side:THREE.DoubleSide});
    o.material.side=THREE.DoubleSide;
   }else if(o.material&&o.material.color){
    o.material=new THREE.MeshLambertMaterial({color:o.material.color.clone().multiplyScalar(0.84),side:THREE.DoubleSide});}});
 }
 function buildLandmarkMesh(b,bi){
  const r=b[0];if(!r||!r.length)return;
  const h=Math.max(0,b[1]||0)*VS,pts=[];
  for(const p of r)pts.push(p[0]*CS,-p[1]*CS);
  let n=pts.length/2;
  if(n>=2&&pts[0]===pts[(n-1)*2]&&pts[1]===pts[(n-1)*2+1]){pts.length-=2;n--;}
  if(n<3)return;
  let ccx=0,ccz=0;for(let k=0;k<n;k++){ccx+=pts[k*2];ccz+=pts[k*2+1];}ccx/=n;ccz/=n;
  if(!isFinite(ccx)||!isFinite(ccz))return;
  if(ccx*ccx+ccz*ccz>7.98*7.98)return;
  const tris=earcut(pts);if(!tris.length)return;
  let baseY=(b[2]!=null?b[2]*VS:Infinity),minC=Infinity;
  for(let k=0;k<n;k++){const ey=elevY(pts[k*2],pts[k*2+1]);if(ey<minC)minC=ey;if(ey<baseY)baseY=ey;}
  // 底座下限（2026-12-26）：b[2] 低于足迹最低角时按最低角起，不再整
  // 栋多沉；b[2] 不低于最低角时与改前逐值一致，坡侧埋入保留。
  if(isFinite(minC)&&baseY<minC)baseY=minC;
  if(!isFinite(baseY))baseY=0;
  // 地标模型资产（assets/landmarks.js）：登记在册的地标不用方盒，改
  // 按资料规格生成贴合实物轮廓的模型（底板半宽/半深取记录轮廓外接
  // 框，高度按资料表名单高度），点击聚焦与足迹影沿用同一套数据。
  const lmSpec=(c.__lm&&window.__LMODELS)?window.__LMODELS[c.__lm[bi]]:null;
  if(lmSpec&&window.__buildLandmarkModel){
   let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
   for(let k=0;k<n;k++){mnx=Math.min(mnx,pts[k*2]);mxx=Math.max(mxx,pts[k*2]);
    mnz=Math.min(mnz,pts[k*2+1]);mxz=Math.max(mxz,pts[k*2+1]);}
   /* 规格带 fp（米）时底板按 fp 定尺寸：用于绑定记录轮廓不可信的
    * 个别栋（紫峰大厦，见 landmarks.js 内注）；其余栋仍取记录轮廓。 */
   const fpW=lmSpec.fp?lmSpec.fp[0]/2/4375:Math.max(0.004,(mxx-mnx)/2);
   const fpD=lmSpec.fp?lmSpec.fp[1]/2/4375:Math.max(0.004,(mxz-mnz)/2);
   /* 占地最长边（米）：规格 fp 优先，否则记录轮廓外接框最长边
    * （世界单位 ×4375）。供 focusLandmark 的聚焦距离保底用。 */
   const fpLongM=lmSpec.fp?Math.max(lmSpec.fp[0],lmSpec.fp[1])
    :Math.max(mxx-mnx,mxz-mnz)*4375;
   const grp=window.__buildLandmarkModel(lmSpec,fpW,fpD,h);
   shAdjustLandmark(grp,h,b[1]||0);
   grp.position.set(ccx,baseY,ccz);
   grp.traverse(o=>{o.userData.focus={x:ccx,z:ccz,h:b[1],top:baseY+h,fpLong:fpLongM,name:(c.__lm&&c.__lm[bi])||('已核实高楼 · '+b[1]+' 米')};});
   scene.add(grp);
   grp.traverse(o=>{if(o.isMesh)pickMeshes.push(o);});
   if(h>0.0018){const shH=Math.min(h,SHCAP),sox=SOXK*shH,soz=SOZK*shH,spos=[],sidx=[];
    for(let k=0;k<n;k++){const cp=clampDisc(pts[k*2]+sox,pts[k*2+1]+soz);
     spos.push(cp[0],surfY(cp[0],cp[1])+0.0007,cp[1]);}
    for(const t of tris)sidx.push(t);
    const sg=new THREE.BufferGeometry();
    sg.setAttribute('position',new THREE.Float32BufferAttribute(spos,3));sg.setIndex(sidx);
    const sm=new THREE.Mesh(sg,BSHADOWMAT);sm.renderOrder=4;scene.add(sm);}
   // 返回模型实际落点与塔顶高（世界单位），供标注锚点同源取用。
   return {x:ccx,z:ccz,top:baseY+h,fpLong:fpLongM};}
  const h1=Math.abs(Math.sin(bi*127.1+ccx*311.7+ccz*74.7)*43758.5453)%1;
  const h2=Math.abs(Math.sin(bi*269.5+ccz*183.3+ccx*47.9)*28001.8384)%1;
  const pos=[],col=[],idx=[];
  for(let k=0;k<n;k++)pos.push(pts[k*2],baseY,pts[k*2+1]);
  for(let k=0;k<n;k++)pos.push(pts[k*2],baseY+h,pts[k*2+1]);
  for(let k=0;k<n;k++)pos.push(pts[k*2],baseY+h,pts[k*2+1]);
  // 回退地标（无登记规格时）：墙/顶同一米白基色 + 同套系数（此路
  // 径顶点按圈共享，墙面取侧墙档 0.70 代表逐面分档，底部再乘渐变
  // 0.86 与 AO 0.80）；上海五栋地标均有登记规格，实际走上方模型
  // 路径，此处仅作口径一致的兜底。
  const wc=new THREE.Color(0xF3EDE0),rc=new THREE.Color(0xF3EDE0);
  wc.offsetHSL((h1-0.5)*0.016667,0,(h2-0.5)*0.08);rc.offsetHSL((h1-0.5)*0.016667,0,(h2-0.5)*0.08);
  for(let k=0;k<n;k++)col.push(wc.r*0.4816,wc.g*0.4816,wc.b*0.4816);
  for(let k=0;k<n;k++)col.push(wc.r*0.70,wc.g*0.70,wc.b*0.70);
  for(let k=0;k<n;k++)col.push(rc.r,rc.g,rc.b);
  // 屋顶绕向同普通建筑：earcut 三角形法线朝下，逐只翻转朝上封顶。
  for(let ti=0;ti+2<tris.length;ti+=3)idx.push(2*n+tris[ti],2*n+tris[ti+2],2*n+tris[ti+1]);
  for(let k=0;k<n;k++){const a=k,b2=(k+1)%n,c2=n+k,d2=n+(k+1)%n;idx.push(a,c2,b2,b2,c2,d2);}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  g.setIndex(idx);g.computeVertexNormals();
  /* 占地最长边（米）：记录轮廓外接框最长边（世界单位 ×4375），
   * 供 focusLandmark 的聚焦距离保底用。 */
  let fmnx=1e9,fmxx=-1e9,fmnz=1e9,fmxz=-1e9;
  for(let k=0;k<n;k++){fmnx=Math.min(fmnx,pts[k*2]);fmxx=Math.max(fmxx,pts[k*2]);
   fmnz=Math.min(fmnz,pts[k*2+1]);fmxz=Math.max(fmxz,pts[k*2+1]);}
  const fpLongM=Math.max(fmxx-fmnx,fmxz-fmnz)*4375;
  const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
  m.userData.focus={x:ccx,z:ccz,h:b[1],top:baseY+h,fpLong:fpLongM,name:(c.__lm&&c.__lm[bi])||('已核实高楼 · '+b[1]+' 米')};
  scene.add(m);pickMeshes.push(m);
  if(h>0.0018){const shH=Math.min(h,SHCAP),sox=SOXK*shH,soz=SOZK*shH,spos=[],sidx=[];
   for(let k=0;k<n;k++){const cp=clampDisc(pts[k*2]+sox,pts[k*2+1]+soz);
    spos.push(cp[0],surfY(cp[0],cp[1])+0.0007,cp[1]);}
   for(const t of tris)sidx.push(t);
   const sg=new THREE.BufferGeometry();
   sg.setAttribute('position',new THREE.Float32BufferAttribute(spos,3));sg.setIndex(sidx);
   const sm=new THREE.Mesh(sg,BSHADOWMAT);sm.renderOrder=4;scene.add(sm);}
  return {x:ccx,z:ccz,top:baseY+h,fpLong:fpLongM};}
 /* 只建模条目单独成网格（landmarks.js 的 MODEL_ONLY_SPECS，
  * 不进地标注册表）：与 buildLandmarkMesh 的模型路径同口径
  * ——底板按规格 fp（无 fp 时取记录轮廓外接框）、材质走
  * shAdjustLandmark 统一路径、足迹影同规则——区别只有三处：
  * 规格取 __MODELS / city.__mo、生成器为 __buildModelOnlyModel
  * 并传入绑定记录的实测轮廓（米，相对质心 [东, 北]，供轮廓型
  * 生成器挤出本体）、不挂 userData.focus、不进 pickMeshes
  * （不可点击、无标签）。 */
 function buildModelOnlyMesh(b,bi){
  const r=b[0];if(!r||!r.length)return;
  const h=Math.max(0,b[1]||0)*VS,pts=[];
  for(const p of r)pts.push(p[0]*CS,-p[1]*CS);
  let n=pts.length/2;
  if(n>=2&&pts[0]===pts[(n-1)*2]&&pts[1]===pts[(n-1)*2+1]){pts.length-=2;n--;}
  if(n<3)return;
  let ccx=0,ccz=0;for(let k=0;k<n;k++){ccx+=pts[k*2];ccz+=pts[k*2+1];}ccx/=n;ccz/=n;
  if(!isFinite(ccx)||!isFinite(ccz))return;
  if(ccx*ccx+ccz*ccz>7.98*7.98)return;
  const tris=earcut(pts);if(!tris.length)return;
  let baseY=(b[2]!=null?b[2]*VS:Infinity),minC=Infinity;
  for(let k=0;k<n;k++){const ey=elevY(pts[k*2],pts[k*2+1]);if(ey<minC)minC=ey;if(ey<baseY)baseY=ey;}
  // 底座下限（2026-12-26）：b[2] 低于足迹最低角时按最低角起，不再整
  // 栋多沉；b[2] 不低于最低角时与改前逐值一致，坡侧埋入保留。
  if(isFinite(minC)&&baseY<minC)baseY=minC;
  if(!isFinite(baseY))baseY=0;
  const moSpec=(c.__mo&&window.__MODELS)?window.__MODELS[c.__mo[bi]]:null;
  if(!moSpec||!window.__buildModelOnlyModel)return;
  let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
  for(let k=0;k<n;k++){mnx=Math.min(mnx,pts[k*2]);mxx=Math.max(mxx,pts[k*2]);
   mnz=Math.min(mnz,pts[k*2+1]);mxz=Math.max(mxz,pts[k*2+1]);}
  const fpW=moSpec.fp?moSpec.fp[0]/2/4375:Math.max(0.004,(mxx-mnx)/2);
  const fpD=moSpec.fp?moSpec.fp[1]/2/4375:Math.max(0.004,(mxz-mnz)/2);
  let dcx=0,dcy=0;for(const p of r){dcx+=p[0];dcy+=p[1];}dcx/=r.length;dcy/=r.length;
  const ring=[];for(const p of r)ring.push([(p[0]-dcx)*10,(p[1]-dcy)*10]);
  const grp=window.__buildModelOnlyModel(moSpec,fpW,fpD,h,ring);
  if(!grp)return;
  shAdjustLandmark(grp,h,b[1]||0);
  grp.position.set(ccx,baseY,ccz);
  scene.add(grp);
  if(h>0.0018){const shH=Math.min(h,SHCAP),sox=SOXK*shH,soz=SOZK*shH,spos=[],sidx=[];
   for(let k=0;k<n;k++){const cp=clampDisc(pts[k*2]+sox,pts[k*2+1]+soz);
    spos.push(cp[0],surfY(cp[0],cp[1])+0.0007,cp[1]);}
   for(const t of tris)sidx.push(t);
   const sg=new THREE.BufferGeometry();
   sg.setAttribute('position',new THREE.Float32BufferAttribute(spos,3));sg.setIndex(sidx);
   const sm=new THREE.Mesh(sg,BSHADOWMAT);sm.renderOrder=4;scene.add(sm);}}
 const buildBatch=async(from,to)=>{const pos=[],col=[],idx=[];let base=0;
  const spos=[],sidx=[];let sbase=0;
  const aopos=[],aocol=[],aoidx=[];let aobase=0;
  const __list=border.slice(from,to);
  for(let __bi=0;__bi<__list.length;__bi++){const bi=__list[__bi];const b=c.b[bi];
   if(__bi>0&&(__bi&127)===0&&!await __tick())return false;
   if(lmSet.has(bi)||lmCullSet.has(bi))continue;
   if(b[1]==null)continue; // 无高度的占位（原高度 ≥200 米）：只记位置、不立楼；原高度 <200 米的占位保留原高度、照常立楼
   // 北京原 6 栋 633 米记录已于 2026-12-21 核实为假（北京建成最高为
   // 中国尊 528 米）、并在核实全部完成后从分片中删除，此处不再需要
   // 任何按高度跳过绘制的临时处理。
   const r=b[0];if(!r||!r.length)continue;
   const h=Math.max(0,b[1]||0)*VS,pts=[];
   for(const p of r)pts.push(p[0]*CS,-p[1]*CS);
   // 轮廓按闭合环处理：去掉首尾重复点后按环回绕连接侧面。原存为
   // 开环的 108,970 条轮廓已于 2026-12-21 在分片中逐条补上首点闭合
   // （见各分片文件头），此处的回绕同时作兜底；不同顶点少于 3 个
   // 的零面积线段记录无法构成体块，只跳过体块本身，记录保留在
   // 数据中，数量见主页数据核查报告。
   let n=pts.length/2;
   if(n>=2&&pts[0]===pts[(n-1)*2]&&pts[1]===pts[(n-1)*2+1]){pts.length-=2;n--;}
   if(n<3)continue;
   // 质心已在 35km 圆盘之外的建筑只跳过体块（广州仅个位数栋压在盘
   // 缘外），记录保留在数据中、计数不变。
   let ccx=0,ccz=0;for(let k=0;k<n;k++){ccx+=pts[k*2];ccz+=pts[k*2+1];}ccx/=n;ccz/=n;
   if(!isFinite(ccx)||!isFinite(ccz))continue;
   if(ccx*ccx+ccz*ccz>7.98*7.98)continue;
   const tris=earcut(pts);if(!tris.length)continue;
   // 建筑底高取数据自带的基底高程（生成阶段按基底采样写入，见分片
   // 文件头 R4）与轮廓各顶点处基底网格高程的较低者，但不低于足迹最
   // 低角（2026-12-26 加下限，见下方 baseY 处注）：b[2] 采样口径与运
   // 行时采样不完全同源、约半数 b[2] 锚定栋被其多沉 0.9～3.2 米，下
   // 限后这类栋按足迹最低角起；坡地建筑每个角仍着地、不悬空，坡上
   // 侧略嵌入地面，是 LOD1 体块贴合地形的通行处理。
   let baseY=(b[2]!=null?b[2]*VS:Infinity),minC=Infinity;
   for(let k=0;k<n;k++){const ey=elevY(pts[k*2],pts[k*2+1]);if(ey<minC)minC=ey;if(ey<baseY)baseY=ey;}
   // 底座下限（2026-12-26）：b[2] 低于足迹最低角时按最低角起，不再
   // 整栋多沉；b[2] 不低于最低角时与改前逐值一致，坡侧埋入保留。
   if(isFinite(minC)&&baseY<minC)baseY=minC;
   if(!isFinite(baseY))baseY=0;
   // 足迹偏移影（约 8 米以上的楼才投得出可见的影子）：足迹顶点沿影子
   // 方向偏移后逐点贴可见地形面，三角划分与屋顶共用同一份 earcut 结果。
   if(h>0.0018){const shH=Math.min(h,SHCAP),sox=SOXK*shH,soz=SOZK*shH;
    for(let k=0;k<n;k++){const cp=clampDisc(pts[k*2]+sox,pts[k*2+1]+soz);
     spos.push(cp[0],surfY(cp[0],cp[1])+0.0007,cp[1]);}
    for(const t of tris)sidx.push(sbase+t);sbase+=n;}
    // 普通建筑：墙面与屋顶统一为同一个米白基色 #F3EDE0（屋顶不再
    // 用更深的独立色），逐栋同种子哈希抖动（色相 ±3°、亮度 ±4%）
    // 同时作用于墙与顶、两者基色始终一致；每条边独立顶点按
    // 外法线与日光水平向点积分档（向光 0.84 / 侧墙 0.70 / 背光
    // 0.58），屋顶 1.00；墙面按高度环（0 / 3 米 / 楼顶）乘竖向渐变
    // （底部 0.86）与楼脚 3 米 AO（底部再 ×0.80）；顶点不跨面共享，
    // 平面着色、棱角分明。颜色全部烘焙，材质在批次末尾换 Basic。
    const hM=Math.max(0,b[1]||0);
    const hh1=Math.abs(Math.sin(bi*127.1+ccx*311.7+ccz*74.7)*43758.5453)%1;
    const hh2=Math.abs(Math.sin(bi*269.5+ccz*183.3+ccx*47.9)*28001.8384)%1;
    const wc=new THREE.Color(0xF3EDE0),rc=new THREE.Color(0xF3EDE0);
    wc.offsetHSL((hh1-0.5)*0.016667,0,(hh2-0.5)*0.08);
    rc.offsetHSL((hh1-0.5)*0.016667,0,(hh2-0.5)*0.08);
    const rings=[0];if(hM>3)rings.push(3*VS);if(h>0)rings.push(h);
    const R=rings.length;
    const fAt=(yw)=>{const yM=yw/VS;
     const gg=hM>0?0.86+0.14*Math.min(1,yM/hM):1;
     const aa=yM<3?0.80+0.20*(yM/3):1;return gg*aa;};
    for(let k=0;k<n;k++){
     const k2=(k+1)%n;
     const ax=pts[k*2],az=pts[k*2+1],bx=pts[k2*2],bz=pts[k2*2+1];
     let nx=(bz-az),nz=-(bx-ax);
     if(nx*((ax+bx)/2-ccx)+nz*((az+bz)/2-ccz)<0){nx=-nx;nz=-nz;}
     const nl=Math.hypot(nx,nz)||1;nx/=nl;nz/=nl;
     const dd=nx*SH_SUNH.x+nz*SH_SUNH.z;
     const tier=dd>=0.5?0.84:(dd<=-0.5?0.58:0.70);
     const vb=base+k*R*2;
     for(let ri=0;ri<R;ri++){
      const f=tier*fAt(rings[ri]);
      pos.push(ax,baseY+rings[ri],az,bx,baseY+rings[ri],bz);
      col.push(wc.r*f,wc.g*f,wc.b*f,wc.r*f,wc.g*f,wc.b*f);
      if(ri>0){const p0=vb+(ri-1)*2,p1=p0+1,c0=vb+ri*2,c1=c0+1;
       idx.push(p0,c0,p1,p1,c0,c1);}}}
    const roofBase=base+n*R*2;
    for(let k=0;k<n;k++){pos.push(pts[k*2],baseY+h,pts[k*2+1]);col.push(rc.r,rc.g,rc.b);}
    // 屋顶绕向修复（2026-12-22）：earcut 在 (x, z=-lat) 平面输出的
    // 三角形换到三维后法线朝下（天津实测 71,426/71,469 栋全部朝
    // 下），单面材质从上方看屋顶是背面被剔除、只剩空心墙壳。此处
    // 每只三角形交换后两点、绕向翻为朝上，屋顶才真正封顶；足迹影
    // 仍用原 tris，不受影响。
    for(let ti=0;ti+2<tris.length;ti+=3)idx.push(roofBase+tris[ti],roofBase+tris[ti+2],roofBase+tris[ti+1]);
    base=roofBase+n;
    // 楼脚接触暗影：足迹沿各顶点外角平分线外扩 0 / 1.5 / 3 米三环，
    // alpha 自 0.30 按 exp(-3d/3) 指数衰减（0.30 / 0.067 / 0.015），
    // 由顶点 alpha 承载，与假投影同色。
    const aod=[0,1.5/437.5,3/437.5],aoa=[0.30,0.067,0.015],mits=[];
    const en=(x1,z1,x2,z2)=>{let ex2=(z2-z1),ez2=-(x2-x1);
     if(ex2*((x1+x2)/2-ccx)+ez2*((z1+z2)/2-ccz)<0){ex2=-ex2;ez2=-ez2;}
     const l=Math.hypot(ex2,ez2)||1;return [ex2/l,ez2/l];};
    for(let k=0;k<n;k++){
     const kp=(k-1+n)%n,k2=(k+1)%n;
     const n1=en(pts[kp*2],pts[kp*2+1],pts[k*2],pts[k*2+1]);
     const n2=en(pts[k*2],pts[k*2+1],pts[k2*2],pts[k2*2+1]);
     let mx=n1[0]+n2[0],mz=n1[1]+n2[1];const ml=Math.hypot(mx,mz);
     if(ml<1e-6){mx=n2[0];mz=n2[1];}else{mx/=ml;mz/=ml;}
     mits.push([mx,mz,Math.max(0.4,mx*n2[0]+mz*n2[1])]);}
    for(let ri=0;ri<3;ri++)for(let k=0;k<n;k++){
     const mt=mits[k];
     let ox=mt[0]*aod[ri]/mt[2],oz=mt[1]*aod[ri]/mt[2];
     const ol=Math.hypot(ox,oz),maxo=aod[ri]*2.5;
     if(ol>maxo&&ol>0){ox*=maxo/ol;oz*=maxo/ol;}
     const cp=clampDisc(pts[k*2]+ox,pts[k*2+1]+oz);
     aopos.push(cp[0],surfY(cp[0],cp[1])+0.00065,cp[1]);
     aocol.push(0.0168,0.0242,0.0331,aoa[ri]);}
    for(let ri=0;ri<2;ri++)for(let k=0;k<n;k++){const k2=(k+1)%n;
     const a=aobase+ri*n+k,b2=aobase+ri*n+k2,c2=aobase+(ri+1)*n+k,d2=aobase+(ri+1)*n+k2;
     aoidx.push(a,c2,b2,b2,c2,d2);}
    aobase+=3*n;
   }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();
  // 统一口径：明暗已全部烘进顶点色，建筑材质用 Basic（零实时光照
  // 计算，保住现有性能）。材质双面：源轮廓环绕向不统一（天津约
  // 三成环的墙面绕向朝内），单面时这类墙从外侧被剔除、屋顶翻正
  // 后仍会透空；双面保证墙体与屋顶在任何绕向下都封严，颜色不变。
  scene.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide})));
  if(aoidx.length){const ag=new THREE.BufferGeometry();
   ag.setAttribute('position',new THREE.Float32BufferAttribute(aopos,3));
   ag.setAttribute('color',new THREE.Float32BufferAttribute(aocol,4));
   ag.setIndex(aoidx);
   const am=new THREE.Mesh(ag,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
   am.renderOrder=4;scene.add(am);}
  if(sidx.length){const sg=new THREE.BufferGeometry();
   sg.setAttribute('position',new THREE.Float32BufferAttribute(spos,3));sg.setIndex(sidx);
   const sm=new THREE.Mesh(sg,BSHADOWMAT);sm.renderOrder=4;scene.add(sm);}return true;};
 // 生成主序（2026-12-25 六层并行改版）：建筑、地标、只建模与
 // deferred 各层（热力面、绿地、水体、道路、隧道洞口）同时启动、
 // 并行推进，全部完成才算进城完成、才飞入（见下方飞入动画）。
 // 并行成立的前提是层间无数据依赖（2026-12-25 逐层核对结论）：
 // 每一层只读城市数据本身（c.b / c.g / c.w / c.r / c.rh / c.rt）
 // 与地形采样（surfY / elevY），没有任何一层读
 // 另一层生成出来的网格或结果；各层往 scene 里加各自的网格、
 // 互不相交。普通建筑对地标与只建模记录的跳过走 lmSet /
 // lmCullSet / moSet，这三个集合已在上方准备段按地标数据本身
 // 算完（地标占地清理读的是地标规格数据，不是地标层的生成结
 // 果），不构成层间依赖。各层内部仍按 __tick 时间分片（建筑每
 // 批 2000 栋、批内每 128 栋让行），并行只是让各层的分片在主
 // 线程上交错推进，循环体、数据、精度与成图逐值不变。任一层
 // 在分片点发现已被 supersede 即返回 false，Promise.all 等各
 // 层都收束后统一中止整个生成（return），不给新场景添东西。
 const __genBuildings=async()=>{const total=border.length;let done=0;
 while(done<total){
  const nxt=Math.min(total,done+2000);
  if(!await buildBatch(done,nxt))return false;
  done=nxt;}
 return true;};
 // 地标楼逐栋单独成网格供点击拾取：对象集为已核实（记录第 4 个
 // 元素 =1）且高度 ≥300 米的记录，加上 landmarks.js 登记在册的全
 // 部地标（lmSet）。名称做浮动标签：点击楼身聚焦后以实底白显示在
 // 该建筑上方、随建筑位置跟随（见 focusLandmark 与 #lmbar）。拾取目标另存
 // 一份，供触摸点选时放宽热区做屏幕近邻命中（见 bindControls）。
 // 逐栋之间同样按 __tick 让行：单栋模型重建（__buildLandmarkModel +
 // shAdjustLandmark 的逐面重建）不再整段连排。
 pickMeshes=[];cityPickTargets=[];cityMoTargets=[];hideLmName();clearLmNames();
 const __genLandmarks=async()=>{
 for(const bi of lmSet){const b=c.b[bi];
  /* 地标模块里被隐藏的登记地标在城市视图里同样不出现：不成网格、
   * 不进拾取目标。记录本身与计数不动，重新打开开关后下次进城恢复。 */
  const __lmn=(c.__lm&&c.__lm[bi])||null;
  if(__lmn&&__lmHidden.has(__lmn))continue;
  const foc=buildLandmarkMesh(b,bi);
  const r=b[0];
  /* 异常防护：无轮廓/无有效质心的地标记录不进拾取目标，避免
   * NaN 坐标传播；正常记录的回退坐标计算与改前相同。 */
  if(!foc&&(!r||!r.length))continue;
  let mx=0,mz=0;
  if(r&&r.length){for(const p of r){mx+=p[0];mz+=p[1];}
   mx=mx/r.length*CS;mz=-mz/r.length*CS;}
  if(!foc&&(!isFinite(mx)||!isFinite(mz)))continue;
  /* 占地最长边（米）：优先取 buildLandmarkMesh 返回的 fpLong
   * （规格 fp 或轮廓外接框）；模型未生成时按原始记录轮廓外接框
   * 折算（数据单位 1 = 10 米）。供聚焦距离保底用。 */
  let fpT=(foc&&foc.fpLong>0)?foc.fpLong:0;
  if(!fpT&&r&&r.length){let ax=1e18,bx=-1e18,ay=1e18,by=-1e18;
   for(const p of r){if(p[0]<ax)ax=p[0];if(p[0]>bx)bx=p[0];
    if(p[1]<ay)ay=p[1];if(p[1]>by)by=p[1];}
   fpT=Math.max(bx-ax,by-ay)*10;}
  const __pt={x:foc?foc.x:mx,z:foc?foc.z:mz,h:b[1],
   top:foc?foc.top:(b[1]||0)*VS,fpLong:fpT,
   name:(c.__lm&&c.__lm[bi])||('已核实高楼 · '+b[1]+' 米')};
  cityPickTargets.push(__pt);
  /* 全显名称层只收登记地标（__lmn 非空者；未登记的已核实高楼与
   * 只建模条目都不收）：锚点与拾取目标同源（x/z 与楼顶 top），
   * 标签点击直接以该目标走 focusLandmark。 */
  if(__lmn)lmNameTags.push({name:__lmn,x:__pt.x,y:__pt.top,z:__pt.z,target:__pt});
  if(!await __tick())return false;}
 buildLmNames();
 return true;};
 /* 只建模条目逐条单独成网格：不挂聚焦、不进拾取目标、不生成
  * 标签（与地标循环的区别仅在此，几何与阴影口径相同）。 */
 const __genModelOnly=async()=>{
 for(const bi of moSet){const b=c.b[bi];
  buildModelOnlyMesh(b,bi);
  /* 「更多」面板点击飞近用：把这条只建模的落位目标另存一份
   * （名称、质心、高度、占地最长边），口径与上方地标拾取目标
   * 的回退计算一致（质心取记录轮廓均值、占地取规格 fp 或轮廓
   * 外接框）。未落位（无轮廓/质心无效）的条目不存，面板里点了
   * 不动作。 */
  const __mon=(c.__mo&&c.__mo[bi])||null;
  const __r=b[0];
  if(__mon&&__r&&__r.length){
   let __mx=0,__mz=0;
   for(const __p of __r){__mx+=__p[0];__mz+=__p[1];}
   __mx=__mx/__r.length*CS;__mz=-__mz/__r.length*CS;
   if(isFinite(__mx)&&isFinite(__mz)){
    const __sp=(window.__MODELS&&window.__MODELS[__mon])||null;
    let __fpT=(__sp&&__sp.fp)?Math.max(__sp.fp[0],__sp.fp[1]):0;
    if(!__fpT){let __ax=1e18,__bx=-1e18,__ay=1e18,__by=-1e18;
     for(const __p of __r){if(__p[0]<__ax)__ax=__p[0];if(__p[0]>__bx)__bx=__p[0];
      if(__p[1]<__ay)__ay=__p[1];if(__p[1]>__by)__by=__p[1];}
     __fpT=Math.max(__bx-__ax,__by-__ay)*10;}
    cityMoTargets.push({name:__mon,x:__mx,z:__mz,h:b[1]||0,fpLong:__fpT});}}
  if(!await __tick())return false;}
 return true;};
 // 六层与 deferred 各层在此同时启动、并行推进：Promise.all 等
 // 全部收束，任一层返回 false（生成期间已被 supersede）即中止
 // 整个生成；全部完成才往下走场景缓存与飞入。
 const __deferredLabels=['热力面','绿地','水体','道路','隧道洞口'];
 const __genAll=await Promise.all([__withStage('建筑',__genBuildings),__withStage('地标',__genLandmarks),__withStage('建模',__genModelOnly),...deferred.map((__fn,__di)=>__withStage(__deferredLabels[__di]||'图层',__fn))]);
 if(__genAll.some(__r=>__r===false))return;
 if(window.cslog)cslog('进城','地标放置完成：'+lmSet.size+' 栋');
 if(!await __breathe())return;
 // 场景建成：整座场景进场景级缓存（定稿第 5 条），下次进入同
 // 一座城直接复用、跳过整套生成；条目绑定本次所用的城市数据
 // 对象，数据缓存失效时条目随之作废（见 __sceneCacheTake）。
 __sceneCachePut(i,{scene:scene,camera:camera,camY:camY,pickMeshes:pickMeshes,cityPickTargets:cityPickTargets,moTargets:cityMoTargets,data:c});
 // 进城飞入动画：全部生成完成后才从拉远的高位（dist 62、phi 0.5）
 // 平滑收拢到默认视角（dist 19、phi 0.95），与退出时的拉远动画正
 // 好对应，一进一出都是一段连续飞行，不直接跳切；生成期间画面由
 // openCity 的加载浮层（「正在加载数据」）覆盖，不黑屏不白屏。
 theta=0.6;phi=0.5;dist=62;tx=0;tz=0;is2D=false;syncModeBtn();apply();
 tweenView(19,0.95,null,1150);
 startCityLoop();
}
function apply(){if(!camera)return;renderDirty=true;phi=Math.max(0.12,Math.min(1.45,phi));dist=Math.max(0.1,Math.min(90,dist));
 camera.position.set(tx+dist*Math.sin(phi)*Math.sin(theta),camY+dist*Math.cos(phi),tz+dist*Math.sin(phi)*Math.cos(theta));
 camera.lookAt(tx,camY,tz);
 const cs=document.getElementById('compassSvg');if(cs)cs.style.transform='rotate('+(theta*180/Math.PI)+'deg)';}
// 以指定屏幕点为中心缩放：把该点在 y=camY 水平面上的世界坐标 P 求出，
// 缩放后按 T' = P + (T-P)·(新距/旧距) 平移视角中心，使 P 的屏幕投影不变。
function zoomAt(cx,cy,f){
 if(!camera)return;
 const nd=Math.max(0.1,Math.min(90,dist*f));if(nd===dist)return;
 const v=new THREE.Vector3((cx/innerWidth)*2-1,-(cy/innerHeight)*2+1,0.5).unproject(camera);
 const d=v.sub(camera.position).normalize();
 if(Math.abs(d.y)<1e-4){dist=nd;apply();return;}
 const t=(camY-camera.position.y)/d.y;
 if(!(t>0)){dist=nd;apply();return;}
 const px=camera.position.x+d.x*t,pz=camera.position.z+d.z*t,k=nd/dist;
 tx=px+(tx-px)*k;tz=pz+(tz-pz)*k;dist=nd;apply();}
function bindControls(){
 const el=renderer.domElement;el.style.touchAction='none';
 /* 手势（2026-12-25 操作改版，鼠标与触摸统一走 Pointer Events）：
  * 标准映射（取代 2026-12-22 的自研映射）——左键拖动＝平移（抓着
  * 地面走），右键拖动＝调视角（朝向＋俯仰），滚轮＝缩放，双击左
  * 键＝放大一档，双击左键按住拖＝调视角（右键的替代操作）；
  * 触摸：单指拖动＝平移、双指捏合＝缩放、双指拖动＝调视角。
  * 2D 俯视模式旋转锁定（modeBtn 的既有口径），一切拖动仍是平移。
  * - 点选与拖动分界 TAP_PX = 8px（沿用旧值）：按下后位移不超过
  *   8px 时不算拖动，松手才按点选处理；位移超过 8px 才进入拖动，
  *   进入瞬间取消正在进行的飞行并停止自动环绕；点击地标飞行聚
  *   焦、到位后自动开始顺时针环绕（见 focusLandmark）。点选命
  *   中：先射线拾取地标楼；触摸点选另加 HOT_PX = 30px 的屏幕近
  *   邻命中（沿用旧规）。点空白处只隐藏名称标签。点选只认左键
  *   与触摸（旧版右键轻点也会触发点选，新版右键专司调视角，轻
  *   点右键不再点选）。
  * - 平移公式沿用旧平移分支（tx/tz 按 dx·dist·0.0012 扣减，世界
  *   轴向）；调视角沿用旧旋转系数（theta/phi 各 0.005 rad/px）；
  *   俯仰范围由 apply() 钳制（phi 0.12–1.45），镜头钻不到地面
  *   下、翻不过头顶，朝向不设限（任意圈数）。
  * - 惯性沿用旧估计法（逐次位移 0.65/0.35 平滑、松手距末次移动
  *   80ms 内有效、限幅、渲染循环里每帧乘 INERTIA_DECAY = 0.94
  *   衰减）：旧版只有触摸旋转带惯性，新映射下平移成为主拖动，
  *   平移带同套惯性（限幅按距离折算 0.06·dist/帧、起阈值
  *   0.0004·dist），鼠标与触摸都带（用户口径：桌面端拖完可有轻
  *   微惯性）；旋转惯性保留旧条件（非鼠标的旋转拖动，限幅
  *   0.06 rad/帧）——新映射下触摸旋转走双指、不经单指通道，实际
  *   只剩触控笔笔尖按钮旋转等少数情形，属保留旧行为。
  * - 双击判定：左键点选松手时记时刻与位置（lastTap）；DBL_MS =
  *   350ms 内、DBL_PX = 24px 内第二次左键按下即置 drag.dbl 待
  *   定——第二次按下后拖过 8px 按调视角处理（不触发双击缩放，
  *   与右键拖动完全一致）；第二次按下后不拖、直接松手按双击放
  *   大一档处理（见 zoomStepIn：距离 ×0.6、300ms 平滑飞近、锚
  *   点取光标处地面点）。第一次点选照常生效：双击落在地标上会
  *   先聚焦（飞行开始），随后拖动调视角会在越过 8px 时取消飞
  *   行、双击放大会在起步时取消飞行——不先取消的话两段动画会
  *   抢 camTween。触摸不设双击判定（用户口径只提左键）。
  * - 双指：捏合缩放复用 zoomAt 的锚点算法（锚点取两指中心、落
  *   在视角中心水平面上，与旧版一致）；两指整体拖动按中心位移
  *   调视角（横向改朝向、纵向改俯仰，系数同右键拖动）——旧版中
  *   心位移是平移，新版按用户口径改为调视角；捏合时中心基本不
  *   动，不会误带旋转。1↔2 指切换时以当前指位重新起算状态，
  *   不跳变；双指手势全程不触发点选。旧的 touchmove 捏合处理
  *   早已删除（与 Pointer Events 叠加会双重缩放），画布
  *   touch-action:none。画布 contextmenu 已屏蔽，右键拖动不弹
  *   浏览器菜单。触控板双指上下滑在浏览器里就是 wheel 事件，
  *   与滚轮共用同一条 zoomAt 路径（缩放中心＝光标处，沿用旧行
  *   为），不另设处理。 */
 const TAP_PX=8,HOT_PX=30,DBL_MS=350,DBL_PX=24;
 const ptrs=new Map();
 let drag=null,pinch=null,tapOK=false,lastTap=null;
 function stopMotion(){if(camTween){cancelAnimationFrame(camTween);camTween=null;}
  orbitOn=false;orbitAfterFocus=false;inertiaOn=false;}
 function pickAt(cx,cy,isTouch){
  if(!camera||!pickMeshes.length)return false;
  const rc=new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((cx/innerWidth)*2-1,-(cy/innerHeight)*2+1),camera);
  const hit=rc.intersectObjects(pickMeshes,false)[0];
  if(hit&&hit.object.userData.focus){focusLandmark(hit.object.userData.focus);return true;}
  if(isTouch&&cityPickTargets.length){
   let best=null,bd=HOT_PX;
   for(const t of cityPickTargets){
    const v=new THREE.Vector3(t.x,camY+(t.h||0)*(8/35000)*0.5,t.z).project(camera);
    if(v.z>1||v.z<-1)continue;
    const d=Math.hypot((v.x*0.5+0.5)*innerWidth-cx,(-v.y*0.5+0.5)*innerHeight-cy);
    if(d<bd){bd=d;best=t;}}
   if(best){focusLandmark(best);return true;}}
  return false;}
 /* 双击放大一档：以光标处在 y=camY 水平面上的地面点为锚，距离
  * 在 300ms 内平滑收到 0.6 倍，锚点地面点保持不动（与 zoomAt 的
  * 锚点算法同源，只是把瞬时跳变换成补间）；光标射线与水平面无
  * 交点时退化为只改距离。占用 camTween 槽位，与飞行/环绕互斥
  * （stopMotion 先收尾）。档位幅度 0.6 为本次自定，见执行报告。 */
 function zoomStepIn(cx,cy){
  if(!camera)return;
  stopMotion();
  const d0=dist,d1=Math.max(0.1,Math.min(90,dist*0.6));
  if(d1===d0)return;
  const v=new THREE.Vector3((cx/innerWidth)*2-1,-(cy/innerHeight)*2+1,0.5).unproject(camera);
  const dir=v.sub(camera.position).normalize();
  let px=null,pz=null;
  if(Math.abs(dir.y)>1e-4){const t=(camY-camera.position.y)/dir.y;
   if(t>0){px=camera.position.x+dir.x*t;pz=camera.position.z+dir.z*t;}}
  const tx0=tx,tz0=tz,t0=performance.now(),dur=300;
  const step=t=>{const k0=Math.min(1,(t-t0)/dur),k=1-Math.pow(1-k0,3);
   dist=d0+(d1-d0)*k;
   if(px!==null){const r=dist/d0;tx=px+(tx0-px)*r;tz=pz+(tz0-pz)*r;}
   apply();
   if(k0<1)camTween=requestAnimationFrame(step);else camTween=null;};
  camTween=requestAnimationFrame(step);}
 el.addEventListener('pointerdown',e=>{
  try{el.setPointerCapture(e.pointerId);}catch(err){}
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,type:e.pointerType});
  inertiaOn=false;
  if(ptrs.size===2){
   const p=[...ptrs.values()];
   pinch={d:Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),mx:(p[0].x+p[1].x)/2,my:(p[0].y+p[1].y)/2};
   drag=null;tapOK=false;stopMotion();
  }else if(ptrs.size===1){
   let mode='pan';
   if(!is2D&&(e.button===2||(e.button===0&&e.shiftKey)))mode='rot';
   let dbl=false;
   if(e.pointerType==='mouse'&&e.button===0&&lastTap&&
    performance.now()-lastTap.t<=DBL_MS&&
    Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<=DBL_PX)dbl=true;
   drag={x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,b:e.button,mode:mode,dbl:dbl,
    type:e.pointerType,moved:false,vT:0,vP:0,vX:0,vZ:0,lastT:performance.now()};
   tapOK=true;
  }else tapOK=false;});
 el.addEventListener('pointermove',e=>{
  const rec=ptrs.get(e.pointerId);if(!rec)return;
  rec.x=e.clientX;rec.y=e.clientY;
  if(pinch&&ptrs.size>=2){
   const p=[...ptrs.values()];
   const d=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),mx=(p[0].x+p[1].x)/2,my=(p[0].y+p[1].y)/2;
   if(is2D){tx-=(mx-pinch.mx)*dist*0.0012;tz-=(my-pinch.my)*dist*0.0012;apply();}
   else{theta-=(mx-pinch.mx)*0.005;phi-=(my-pinch.my)*0.005;apply();}
   if(pinch.d>0&&d>0&&d!==pinch.d)zoomAt(mx,my,pinch.d/d);
   pinch={d:d,mx:mx,my:my};return;}
  if(!drag)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
  if(!drag.moved){
   if(Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)<=TAP_PX)return;
   drag.moved=true;tapOK=false;stopMotion();}
  if(drag.mode==='rot'||drag.dbl){
   theta-=dx*0.005;phi-=dy*0.005;
   drag.vT=drag.vT*0.65+(-dx*0.005)*0.35;drag.vP=drag.vP*0.65+(-dy*0.005)*0.35;}
  else{
   const pdx=-dx*dist*0.0012,pdz=-dy*dist*0.0012;tx+=pdx;tz+=pdz;
   drag.vX=drag.vX*0.65+pdx*0.35;drag.vZ=drag.vZ*0.65+pdz*0.35;}
  drag.lastT=performance.now();apply();});
 function endPointer(e,cancelled){
  const wasDrag=drag;
  ptrs.delete(e.pointerId);
  if(pinch){
   if(ptrs.size===2){const p=[...ptrs.values()];
    pinch={d:Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),mx:(p[0].x+p[1].x)/2,my:(p[0].y+p[1].y)/2};}
   else if(ptrs.size<2){pinch=null;
    if(ptrs.size===1){const p=[...ptrs.values()][0];
     drag={x:p.x,y:p.y,sx:p.x,sy:p.y,b:0,mode:'pan',dbl:false,type:p.type,moved:true,vT:0,vP:0,vX:0,vZ:0,lastT:performance.now()};
     tapOK=false;}}
   return;}
  if(ptrs.size>0)return;
  drag=null;
  if(cancelled){tapOK=false;return;}
  if(wasDrag&&!wasDrag.moved&&tapOK){
   if(wasDrag.dbl){lastTap=null;zoomStepIn(e.clientX,e.clientY);return;}
   if(wasDrag.type==='mouse'&&wasDrag.b===0)
    lastTap={t:performance.now(),x:e.clientX,y:e.clientY};
   if(wasDrag.b===0||wasDrag.type!=='mouse'){
    if(!pickAt(e.clientX,e.clientY,wasDrag.type==='touch'))hideLmName();}
   return;}
  if(wasDrag&&wasDrag.moved&&performance.now()-wasDrag.lastT<80){
   if(wasDrag.mode==='rot'||wasDrag.dbl){
    if(wasDrag.type!=='mouse'&&(Math.abs(wasDrag.vT)>0.0004||Math.abs(wasDrag.vP)>0.0004)){
     inertiaT=Math.max(-0.06,Math.min(0.06,wasDrag.vT));
     inertiaP=Math.max(-0.06,Math.min(0.06,wasDrag.vP));
     inertiaTX=0;inertiaTZ=0;inertiaOn=true;}
   }else if(Math.abs(wasDrag.vX)>dist*0.0004||Math.abs(wasDrag.vZ)>dist*0.0004){
    const cap=dist*0.06;
    inertiaTX=Math.max(-cap,Math.min(cap,wasDrag.vX));
    inertiaTZ=Math.max(-cap,Math.min(cap,wasDrag.vZ));
    inertiaT=0;inertiaP=0;inertiaOn=true;}}}
 el.addEventListener('pointerup',e=>endPointer(e,false));
 el.addEventListener('pointercancel',e=>endPointer(e,true));
 el.addEventListener('contextmenu',e=>e.preventDefault());
 el.addEventListener('dblclick',e=>e.preventDefault());
 el.addEventListener('wheel',e=>{e.preventDefault();inertiaOn=false;orbitOn=false;orbitAfterFocus=false;zoomAt(e.clientX,e.clientY,e.deltaY>0?1.12:0.89);},{passive:false});
}
// 退出城市（统一返回动画）：先把相机拉远、抬平（dist 收到 86、phi 到
// 0.32，约 750 毫秒），拉远到位后才切回目标页（首页或沙盘），与进城
// 的飞入动画对应，不再直接跳切。动画期间渲染循环照常跑，名称标签隐藏。
let exiting=false;
function exitCity(){
 if(exiting)return;exiting=true;
 openSeq++;pendingOpen=-1;curCity=-1;hideCload();
 closeCityMenu();closeLmStrip();closeLmAllPanel();
 orbitOn=false;orbitAfterFocus=false;
 if(camTween){cancelAnimationFrame(camTween);camTween=null;}
 hideLmName();inertiaOn=false;
 const dest=cityReturnTo;
 if(window.cslog)cslog('导航','退出城市，返回'+(dest==='sand'?'城市模型':'主页'));
 const fD=dist,fP=phi,t0=performance.now(),dur=750;
 const step=t=>{let k=Math.min(1,(t-t0)/dur);k=1-Math.pow(1-k,3);
  dist=fD+(86-fD)*k;phi=fP+(0.32-fP)*k;apply();
  if(k<1){requestAnimationFrame(step);return;}
  if(raf)cancelAnimationFrame(raf);
  document.getElementById('view').style.display='none';
  exiting=false;
  if(dest==='sand'&&typeof showSand==='function'){showSand(false);
   // 切回沙盘后视角复位到默认：不保留进城前在沙盘上拖动/缩放过的位置。
   if(typeof resetSandView==='function')resetSandView();
   return;}
  // 回到主页：主页右侧地图的视角重置为默认视角（底图恰好铺满），不
  // 保留此前在主页地图上平移/缩放过的状态。display 清空内联值恢复
  // 样式表 flex 布局；复位在主页恢复显示之后调用，并于下一帧再调用
  // 一次，压过迟到的动画/定时器。
  const homeEl=document.getElementById('home');
  homeEl.style.display='';homeEl.style.opacity='';homeEl.style.transition='';
  if(window.__resetHomeMap)window.__resetHomeMap();
  requestAnimationFrame(()=>{if(window.__resetHomeMap)window.__resetHomeMap();});};
 requestAnimationFrame(step);}
document.getElementById('back').onclick=exitCity;
document.getElementById('zin').onclick=()=>{dist*=0.75;apply();};
document.getElementById('zout').onclick=()=>{dist*=1.35;apply();};
function nearestNorth(){return Math.round(theta/(Math.PI*2))*Math.PI*2;}
// 视角飞行（距离+俯仰+可选方位）：进城飞入与退出拉远共用，缓动与
// tweenCam 同为 easeOutCubic，首尾速度都平滑。
function tweenView(toDist,toPhi,toTheta,dur){
 if(camTween)cancelAnimationFrame(camTween);
 orbitOn=false;orbitAfterFocus=false;
 const fD=dist,fP=phi,fT=theta,t0=performance.now();dur=dur||800;
 const step=t=>{let k=Math.min(1,(t-t0)/dur);k=1-Math.pow(1-k,3);
  dist=fD+(toDist-fD)*k;phi=fP+(toPhi-fP)*k;
  if(toTheta!=null)theta=fT+(toTheta-fT)*k;apply();
  if(k<1)camTween=requestAnimationFrame(step);else camTween=null;};
 camTween=requestAnimationFrame(step);}
function tweenCam(toTheta,toPhi,dur){
 if(camTween)cancelAnimationFrame(camTween);
 orbitOn=false;orbitAfterFocus=false;
 const fT=theta,fP=phi,t0=performance.now();dur=dur||550;
 const stepT=t=>{let k=Math.min(1,(t-t0)/dur);k=1-Math.pow(1-k,3);
  theta=fT+(toTheta-fT)*k;phi=fP+(toPhi-fP)*k;apply();
  if(k<1)camTween=requestAnimationFrame(stepT);else camTween=null;};
 camTween=requestAnimationFrame(stepT);}
function syncModeBtn(){const mb=document.getElementById('modeBtn');if(!mb)return;
 mb.textContent=is2D?'2D':'3D';mb.classList.toggle('on',is2D);
 mb.setAttribute('aria-pressed',is2D?'true':'false');
 mb.title=is2D?'当前为 2D 俯视（旋转已锁定，拖动平移），点击切换到 3D':'当前为 3D，点击切换到 2D 俯视';}
// 默认视角：距离 19、默认方位（theta=0.6）与俯仰（phi=0.95）、视角中心
// 回到原点、3D 模式。复位按钮与「返回退出时重置」共用此函数，行为一致。
function resetView(){if(camTween){cancelAnimationFrame(camTween);camTween=null;}orbitOn=false;orbitAfterFocus=false;inertiaOn=false;hideLmName();is2D=false;syncModeBtn();theta=0.6;phi=0.95;dist=19;tx=0;tz=0;apply();}
document.getElementById('rst').onclick=resetView;
document.getElementById('northBtn').onclick=()=>{tweenCam(nearestNorth(),phi);};
document.getElementById('modeBtn').onclick=()=>{
 if(!is2D){is2D=true;syncModeBtn();tweenCam(nearestNorth(),0.12,650);}
 else{is2D=false;syncModeBtn();tweenCam(theta,0.95,650);}};
document.getElementById('heatBtn').onclick=(e)=>{if(!scene)return;
 const hm=scene.getObjectByName('heatmap');if(!hm)return;
 hm.visible=!hm.visible;renderDirty=true;e.currentTarget.classList.toggle('on',hm.visible);
 e.currentTarget.setAttribute('aria-pressed',hm.visible?'true':'false');};
document.getElementById('lmNamesBtn').onclick=(e)=>{
 lmNamesOn=!lmNamesOn;
 e.currentTarget.classList.toggle('on',lmNamesOn);
 e.currentTarget.setAttribute('aria-pressed',lmNamesOn?'true':'false');
 const box=document.getElementById('lmNames');if(box)box.style.display=lmNamesOn?'':'none';};

/* ---------- 城市名下拉切换 + 地标图块条/「更多」面板（2026-12-25） ----------
 * 左上角是分段组合控件（甲案）：返回段与城市名段合成一条圆角长
 * 条（白色实底、柔和阴影），左段蓝色返回箭头、右段城市名，中间
 * 一条细分隔线，整体宽度按内容自适应（不再用固定宽）；高
 * 52px、城市名字号 18px、字距 0.15em 不变，名段右侧带下拉箭
 * 头。点城市名展开十城名单（名单宽度与组合控件总宽对齐；顺序
 * 同首页：北京、天津、南京、上海、杭州、广州、武汉、重庆、成
 * 都、西安），当前城市带勾标记；点任意一座直接切换，走与从首
 * 页进城完全相同的加载过程与阶段文字（openCity 本体——注意不
 * 用 window.openCity，那是首页脚本包过一层主页地图飞行的版
 * 本；城内切换用 openCityDirect 原本体，返回目标保持不变）。
 * 返回段点击返回，功能与之前一致。
 * 地标入口改为左下角图块条（2026-12-25 仿谷歌地图左下角改
 * 版，取代原左侧地标名单面板与左上角名称开关按钮，两者已整体
 * 删除）：左下角一个入口按钮，点一下沿底部横向展开图块条——
 * 前段是可横向滚动的地标图块（一次露出 8 个，滚动可达本城全
 * 部登记地标），右端固定一个「更多」图块；再点入口按钮收起。
 * 点地标图块与点建筑本体、点「更多」面板里的地标条目走同一个
 * focusLandmark（高度曲线距离＋占地保底、俯角 20°、顺时针自
 * 动环绕）。点「更多」从左侧展开面板，按类型分组列出本城全部
 * 建模建筑（地标＋只建模）：地标条目点击聚焦，只建模条目点击
 * 只飞近、不显示名称也不环绕（见 focusModelOnly）。地标名称
 * 默认不显示：进城不挂任何标签，只有被点中的那一栋才以单条
 * 标签（#lmbar）显示名字，环绕期间也只有它一个名字（原全显
 * 标签层与名称开关已随本次改版删除）。
 * （同日晚间三合一改版：入口按钮、图块条与「更多」面板合并
 * 为一张左下角卡片 #lmDock——底行依次是「地标」开关段、图块
 * 条、「更多」段，图块改成名字+高度两行、点中底色变蓝；面板
 * 改为从卡片上沿向上长出，宽 300px、最高约 55vh、内部滚动，
 * 不再从左边缘滑入、不再有任何一行被图块条压住。本节的开关、
 * 构建与高亮同步接线全部不变，只是换了容器和样式，见
 * index.html 中 #lmDock 一段的样式与说明。） */
const CITY_MENU_ORDER=[1,2,3,4,5,0,6,9,8,7];
function buildCityMenu(){
 const m=document.getElementById('cityMenu');if(!m||m.children.length)return;
 for(const ci of CITY_MENU_ORDER){
  const b=document.createElement('button');b.type='button';b.className='cityItem';b.dataset.ci=ci;
  const s=document.createElement('span');s.textContent=CITY_META[ci].name;b.appendChild(s);
  const tick=document.createElement('span');tick.className='cityTick';tick.textContent='✓';b.appendChild(tick);
  b.addEventListener('click',()=>{
   closeCityMenu();
   if(ci===curCity)return;
   nextReturnTo=cityReturnTo;openCityDirect(ci);});
  m.appendChild(b);}}
function refreshCityMenu(){
 const m=document.getElementById('cityMenu');if(!m)return;
 for(const b of m.children)b.classList.toggle('cur',+b.dataset.ci===curCity);}
function closeCityMenu(){
 const m=document.getElementById('cityMenu');if(m)m.classList.remove('open');
 const h=document.getElementById('cname');if(h)h.setAttribute('aria-expanded','false');}
function toggleCityMenu(){
 const m=document.getElementById('cityMenu');if(!m)return;
 buildCityMenu();refreshCityMenu();
 const open=m.classList.toggle('open');
 const h=document.getElementById('cname');if(h)h.setAttribute('aria-expanded',open?'true':'false');}
document.getElementById('cname').addEventListener('click',toggleCityMenu);
document.getElementById('cname').addEventListener('keydown',e=>{
 if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleCityMenu();}
 else if(e.key==='Escape')closeCityMenu();});
document.addEventListener('pointerdown',e=>{
 const hud=document.getElementById('hud');
 if(hud&&!hud.contains(e.target))closeCityMenu();});
/* 当前城市的登记地报名单（登记表插入顺序，与地标模块同源）： */
function lmNamesForCity(ci){
 const out=[];if(!window.__LMODELS)return out;
 for(const n in window.__LMODELS){const s=window.__LMODELS[n];
  if(s.city===ci&&s.mode!=='asset'&&s.mode!=='paused')out.push(n);}
 return out;}
let lmStripOpen=false,lmAllOpen=false;
/* ==== 类型映射（脚本生成，勿手改）====
 * 来源：~/workspace/cityscope-landmarks/定稿清单-核查版.xlsx 的「类型」列，
 * 由 citystrip-work/gen_lm_types.py 生成；共 395 条。清单里查不到的名称
 * 在「更多」面板里归入「其他」组。LM_TYPE_ORDER 为分组显示顺序
 * （按条目数从多到少，「其他」恒排最后）。 */
const LM_TYPE_MAP={"故宫":"历史建筑／遗址","国家体育场":"体育场馆","人民大会堂":"政务礼堂","国家大剧院":"剧院／艺术中心","国家博物馆":"博物馆／展馆","天安门广场":"城市广场","颐和园":"历史建筑／遗址","天坛祈年殿":"历史建筑／遗址","中信大厦":"超高层／塔楼","中央广播电视塔":"广播电视塔","中国国际贸易中心":"超高层／塔楼","奥林匹克塔":"观光塔","中央电视台总部大楼":"超高层／塔楼","工人体育场":"体育场馆","北京SKP":"商业综合体","中国国家图书馆":"图书馆","水立方":"体育场馆","圆明园遗址公园":"历史建筑／遗址","雍和宫":"历史建筑／遗址","北海白塔":"古塔","前门大街·大栅栏":"历史建筑／遗址","三里屯太古里":"商业综合体","国家速滑馆":"体育场馆","北京首都国际机场":"机场","国家体育馆":"体育场馆","国家会议中心":"会展中心","北京南站":"铁路车站","丰台站":"铁路车站","首都博物馆":"博物馆／展馆","北京财富金融中心":"超高层／塔楼","北京绿地中心":"超高层／塔楼","三星中国总部大厦":"超高层／塔楼","北京银泰中心":"商业综合体","北京电视中心":"超高层／塔楼","正大中心双塔":"超高层／塔楼","泰康总部大厦":"超高层／塔楼","京广中心":"超高层／塔楼","丽泽SOHO":"超高层／塔楼","望京SOHO":"超高层／塔楼","北京饭店":"酒店","建国饭店":"酒店","西单大悦城":"商业综合体","朝阳大悦城":"商业综合体","王府中環":"商业综合体","北京展览馆":"博物馆／展馆","北京西站":"铁路车站","北京北站":"铁路车站","钟鼓楼":"历史建筑／遗址","北京站":"铁路车站","北京朝阳站":"铁路车站","上海中心大厦":"超高层／塔楼","东方明珠":"广播电视塔","外滩建筑群":"历史建筑群","豫园":"历史建筑／遗址","上海博物馆":"博物馆／展馆","上海迪士尼度假区":"主题乐园","武康大楼":"历史建筑／遗址","和平饭店":"酒店","上海环球金融中心":"超高层／塔楼","金茂大厦":"超高层／塔楼","中华艺术宫":"剧院／艺术中心","八万人体育场":"体育场馆","上海大剧院":"剧院／艺术中心","上海科技馆":"博物馆／展馆","南京路步行街":"公园／景区／街区","上海新天地":"街区","静安寺":"历史建筑／遗址","外白渡桥":"桥梁","国际饭店":"酒店","上海音乐厅":"剧院／艺术中心","徐家汇天主堂":"商业综合体","上海恒隆广场":"商业综合体","上海国金中心":"商业综合体","徐家汇中心":"商业综合体","国家会展中心（上海）":"会展中心","上海虹桥站":"铁路车站","上海世茂国际广场":"商业综合体","白玉兰广场":"商业综合体","张江科学之门双塔":"超高层／塔楼","世博会博物馆":"博物馆／展馆","虹桥机场":"机场","星扬西岸中心":"超高层／塔楼","明天广场":"商业综合体","前滩中心":"超高层／塔楼","上海K11":"商业综合体","会德丰国际广场":"商业综合体","北外滩来福士双塔":"超高层／塔楼","静安嘉里中心":"超高层／塔楼","上海银行大厦":"超高层／塔楼","龙之梦城市生活中心（龙之梦购物公园）":"酒店","新世界丽笙大酒店":"酒店","港汇恒隆广场":"商业综合体","iapm环贸广场":"商业综合体","兴业太古汇":"商业综合体","前滩太古里":"商业综合体","上海环球港":"商业综合体","上海展览中心":"会展中心","上海迪士尼度假区":"主题乐园","上海世博展览馆":"博物馆／展馆","上海站":"铁路车站","上海南站":"铁路车站","广州塔":"观光塔","陈家祠":"历史建筑／遗址","黄埔军校旧址纪念馆":"博物馆／展馆","沙面建筑群":"历史建筑群","广州周大福金融中心":"超高层／塔楼","广州国际金融中心":"超高层／塔楼","中信广场":"商业综合体","广州太古汇":"商业综合体","白天鹅宾馆":"酒店","花园酒店":"酒店","广州大剧院":"剧院／艺术中心","广东省博物馆":"博物馆／展馆","中山纪念堂":"历史建筑／遗址","天河体育中心":"体育场馆","镇海楼":"历史建筑／遗址","白云山":"公园／景区／街区","正佳广场":"商业综合体","天环广场":"商业综合体","五羊石像":"城市雕塑","北京路步行街":"公园／景区／街区","广州图书馆":"图书馆","广交会展馆":"会展中心","南越王博物院":"博物馆／展馆","海心沙":"城市广场","圣心大教堂":"历史建筑／遗址","花城广场":"城市广场","上下九骑楼街":"历史建筑／遗址","广州天河城":"商业综合体","广晟国际大厦":"超高层／塔楼","广州南站":"铁路车站","广州汇金中心":"商业综合体","君超中心":"超高层／塔楼","广州国际文化中心":"超高层／塔楼","环球都会广场":"商业综合体","保利发展广场":"商业综合体","珠江城大厦":"超高层／塔楼","越秀金融大厦":"超高层／塔楼","广发证券总部大厦":"超高层／塔楼","利通广场":"商业综合体","白云国际机场":"机场","广州火车站":"铁路车站","富力盈凯广场":"商业综合体","粤海金融中心":"超高层／塔楼","高德置地冬广场":"商业综合体","天汇广场":"商业综合体","中华国际中心":"超高层／塔楼","正佳环市中心":"超高层／塔楼","广州银行大厦":"超高层／塔楼","广东电信广场":"商业综合体","维多利广场":"商业综合体","广东国际大厦":"超高层／塔楼","万菱汇":"商业综合体","广州白云站":"铁路车站","猎德大桥":"桥梁","广州融创茂":"商业综合体","洪崖洞":"街区","解放碑":"纪念碑","长江索道":"索道","磁器口古镇":"公园／景区／街区","重庆人民大礼堂":"历史建筑／遗址","陆海国际中心":"超高层／塔楼","重庆来福士":"超高层／塔楼","重庆环球金融中心":"超高层／塔楼","重庆国金中心":"超高层／塔楼","中国三峡博物馆":"博物馆／展馆","白公馆":"历史建筑／遗址","湖广会馆":"公园／景区／街区","重庆大剧院":"剧院／艺术中心","重庆北城天街":"商业综合体","国际商业金融中心":"超高层／塔楼","观音桥大融城":"商业综合体","江北机场":"机场","天和国际中心":"超高层／塔楼","英利国际金融中心":"超高层／塔楼","联合国际大厦":"超高层／塔楼","重庆海航保利国际中心":"超高层／塔楼","重庆世界贸易中心":"超高层／塔楼","东方国际广场":"商业综合体","浪高会展国际广场":"商住办公综合体","重庆企业天地":"超高层／塔楼","光大控股朝天门中心":"超高层／塔楼","新华国际大厦":"超高层／塔楼","纽约·纽约大厦":"超高层／塔楼","重庆喜来登双塔":"超高层／塔楼","重庆万象城":"商业综合体","重庆奥体中心":"体育场馆","重庆国际博览中心":"会展中心","重庆龙兴足球场":"体育场馆","重庆北站":"铁路车站","重庆西站":"铁路车站","重庆东站":"铁路车站","重庆融创茂":"商业综合体","中山陵":"历史建筑／遗址","夫子庙—秦淮风光带":"街区","总统府":"历史建筑／遗址","南京博物院":"博物馆／展馆","紫峰大厦":"超高层／塔楼","德基广场":"商业综合体","南京长江大桥":"桥梁","玄武湖":"公园／景区／街区","中华门":"历史建筑／遗址","鸡鸣寺":"历史建筑／遗址","紫金山天文台":"公园／景区／街区","六朝博物馆":"博物馆／展馆","金陵饭店":"酒店","南京金融城":"超高层／塔楼","金鹰世界":"超高层／塔楼","德基世贸中心":"超高层／塔楼","南京广播电视塔":"广播电视塔","南京国际青年文化中心":"超高层／塔楼","南京保利大剧院":"剧院／艺术中心","南京南站":"铁路车站","南京禄口国际机场":"机场","南京国金中心":"超高层／塔楼","华新城":"超高层／塔楼","新世纪广场":"商业综合体","新百中心":"超高层／塔楼","金鹰国际商城":"商业综合体","江苏广电中心":"超高层／塔楼","南京奥体中心":"体育场馆","南京国金中心ifc商场":"商业综合体","南京万象天地":"商业综合体","南京国际博览中心":"会展中心","南京国际展览中心":"会展中心","南京站":"铁路车站","西湖":"公园／景区／街区","灵隐寺":"历史建筑／遗址","雷峰塔":"古塔","良渚古城遗址公园":"历史建筑／遗址","杭州奥体中心":"体育场馆","杭州国际博览中心":"会展中心","拱宸桥":"桥梁","中国京杭大运河博物馆":"博物馆／展馆","西湖文化广场":"商业综合体","西溪国家湿地公园":"历史建筑／遗址","六和塔":"古塔","清河坊历史街区":"公园／景区／街区","钱塘江大桥":"桥梁","杭州世纪中心":"超高层／塔楼","杭州大剧院":"剧院／艺术中心","杭州东站":"铁路车站","杭州萧山国际机场凯悦酒店":"酒店","黄龙体育中心":"体育场馆","杭州萧山国际机场":"机场","城北万象城":"商业综合体","望朝中心":"超高层／塔楼","奥克斯中心":"超高层／塔楼","博地中心":"超高层／塔楼","世茂智慧之门双塔":"超高层／塔楼","浙江财富金融中心":"超高层／塔楼","杭州电信大厦":"超高层／塔楼","开元名都大酒店":"酒店","迪凯金座":"超高层／塔楼","湖滨银泰in77":"商业综合体","杭州万象城":"商业综合体","杭州来福士":"商业综合体","杭州嘉里中心":"商业综合体","西湖国宾馆":"酒店","杭州香格里拉饭店":"酒店","杭州西子湖四季酒店":"酒店","杭州国际会议中心":"会展中心","杭州西站":"铁路车站","黄鹤楼":"历史建筑／遗址","湖北省博物馆":"博物馆／展馆","武汉长江大桥":"桥梁","东湖":"公园／景区／街区","武汉绿地中心":"超高层／塔楼","武汉中心大厦":"超高层／塔楼","江汉关大楼":"历史建筑／遗址","辛亥革命武昌起义纪念馆":"博物馆／展馆","武商MALL":"商业综合体","楚河汉街":"公园／景区／街区","江汉路步行街":"公园／景区／街区","晴川阁":"历史建筑／遗址","归元寺":"历史建筑／遗址","武汉企业天地":"超高层／塔楼","武汉站":"铁路车站","武汉天河机场":"机场","武汉恒隆广场":"商业综合体","民生银行大厦":"超高层／塔楼","武汉长江航运中心":"超高层／塔楼","武汉越秀财富中心":"超高层／塔楼","武汉体育中心":"体育场馆","天悦外滩金融中心":"超高层／塔楼","武汉世界贸易大厦":"超高层／塔楼","武汉新世界国贸大厦":"超高层／塔楼","武汉保利广场":"商业综合体","武汉万象城":"商业综合体","武汉K11购物艺术中心":"购物中心","武汉国际博览中心":"会展中心","武汉国际会展中心":"会展中心","武昌站":"铁路车站","武汉汉口站":"铁路车站","武侯祠":"历史建筑／遗址","杜甫草堂":"历史建筑／遗址","大熊猫繁育研究基地":"公园／景区／街区","宽窄巷子":"街区","锦里":"街区","成都远洋太古里":"商业综合体","天府熊猫塔":"观光塔","四川博物院":"博物馆／展馆","成都SKP":"商业综合体","春熙路步行街":"公园／景区／街区","天府广场":"城市广场","新世纪环球中心":"商业综合体","成都博物馆":"博物馆／展馆","金沙遗址博物馆":"博物馆／展馆","成都国际金融中心双塔":"古塔","成都万象城":"商业综合体","双流机场":"机场","成都东站":"铁路车站","凤凰山体育中心":"体育场馆","东安湖体育场":"体育场馆","天投国际商务中心":"超高层／塔楼","蔚蓝卡地亚中心":"超高层／塔楼","沙湾全球中心双塔":"超高层／塔楼","环球时代中心":"超高层／塔楼","西部国际金融中心":"超高层／塔楼","天府国际金融中心双塔":"超高层／塔楼","成都银泰中心":"商业综合体","中交国际中心":"超高层／塔楼","蓝润置地广场":"商业综合体","四川航空广场":"商业综合体","成都来福士":"商业综合体","成都站":"铁路车站","天府站":"铁路车站","成都西博城":"会展中心","成都国际商贸城":"商业综合体","成都世纪城新国际会展中心":"会展中心","五大道":"街区","天津古文化街":"公园／景区／街区","天津广播电视塔":"广播电视塔","津湾广场":"商业综合体","天津站":"铁路车站","水滴体育场":"体育场馆","瓷房子":"历史建筑／遗址","意式风情区":"公园／景区／街区","天津博物馆":"博物馆／展馆","西开教堂":"历史建筑／遗址","解放桥":"桥梁","利顺德大饭店":"酒店","天津劝业场":"商业综合体","天津现代城":"超高层／塔楼","天津环球金融中心":"超高层／塔楼","平安泰达国际金融中心":"超高层／塔楼","天津大剧院":"剧院／艺术中心","渤海银行总部大楼":"超高层／塔楼","金融街和平中心":"超高层／塔楼","君临天下大厦":"超高层／塔楼","天津信达广场":"商业综合体","天津恒隆广场":"商业综合体","天津大悦城":"商业综合体","天津天河城":"商业综合体","天津南站":"铁路车站","国家会展中心（天津）":"会展中心","天津西站":"铁路车站","天津机场":"机场","光合谷旅游度假区":"景区／度假","SM天津滨海城市广场":"商业综合体","兵马俑·秦始皇陵":"历史建筑／遗址","西安城墙":"历史建筑／遗址","钟楼":"历史建筑／遗址","大雁塔":"古塔","大唐不夜城":"街区","陕西历史博物馆":"博物馆／展馆","国瑞西安金融中心":"超高层／塔楼","汉长安城未央宫遗址":"历史建筑／遗址","西安奥林匹克体育中心":"体育场馆","西安SKP":"商业综合体","大唐芙蓉园":"历史建筑／遗址","小雁塔":"古塔","鼓楼":"历史建筑／遗址","碑林博物馆":"博物馆／展馆","西安博物院":"博物馆／展馆","永兴坊":"街区","大明宫丹凤门":"历史建筑／遗址","陕西大剧院":"剧院／艺术中心","西安赛格国际购物中心":"商业综合体","西安北站":"铁路车站","西安国际足球中心体育场":"体育场馆","西安绿地中心双塔":"超高层／塔楼","西安广播电视塔":"广播电视塔","中铁西安中心":"超高层／塔楼","陕西信息大厦":"超高层／塔楼","西安迈科中心":"超高层／塔楼","陕西永利国际金融中心":"超高层／塔楼","永威时代中心":"超高层／塔楼","西安大悦城":"商业综合体","西安万象城":"商业综合体","西安国际会议中心":"会展中心","西安国际会展中心展厅":"会展中心","西安站":"铁路车站","西安东站":"铁路车站","西安机场":"机场"};
const LM_TYPE_ORDER=["超高层／塔楼","商业综合体","历史建筑／遗址","铁路车站","博物馆／展馆","体育场馆","会展中心","公园／景区／街区","酒店","剧院／艺术中心","机场","街区","桥梁","古塔","广播电视塔","城市广场","观光塔","图书馆","历史建筑群","主题乐园","政务礼堂","城市雕塑","纪念碑","索道","商住办公综合体","购物中心","景区／度假"];
/* 当前城市只建模条目的名称（登记表 __MODELS 按城市过滤，口径
 * 与 lmNamesForCity 对齐：asset/paused 不算）。 */
function moNamesForCity(ci){
 const out=[];if(!window.__MODELS)return out;
 for(const n in window.__MODELS){const s=window.__MODELS[n];
  if(s.city===ci&&s.mode!=='asset'&&s.mode!=='paused')out.push(n);}
 return out;}
/* 图块条/面板里点地标：按名字回查拾取目标（与点建筑本体同一份
 * cityPickTargets）；在地标模块里被隐藏、未落位的地标没有拾取
 * 目标，点了不动作（与原名单口径一致）。 */
function lmPickByName(nm){
 return cityPickTargets.find(t=>t.name===nm)||null;}
function buildLmStrip(){
 const box=document.getElementById('lmTiles');if(!box)return;
 box.innerHTML='';box.scrollLeft=0;
 const names=lmNamesForCity(curCity);
 if(!names.length){
  const d=document.createElement('div');d.className='lmTileEmpty';d.textContent='暂无地标';box.appendChild(d);return;}
 for(const nm of names){
  const b=document.createElement('button');b.type='button';b.className='lmTile';b.dataset.name=nm;
  if(nm===lmFocusName)b.classList.add('cur');
  const sp=document.createElement('span');sp.className='lmTileName';sp.textContent=nm;b.appendChild(sp);
  const spec=window.__LMODELS&&window.__LMODELS[nm];
  if(spec&&spec.h){const sh=document.createElement('span');sh.className='lmTileH';
   sh.textContent=(Math.round(spec.h*10)/10)+' 米';b.appendChild(sh);}
  b.addEventListener('click',()=>{const t=lmPickByName(nm);if(t)focusLandmark(t);});
  box.appendChild(b);}}
function setLmStrip(open){
 lmStripOpen=!!open;
 const p=document.getElementById('lmStrip');
 if(p)p.classList.toggle('open',lmStripOpen);
 const btn=document.getElementById('lmStripBtn');
 if(btn){btn.classList.toggle('on',lmStripOpen);
  btn.setAttribute('aria-pressed',lmStripOpen?'true':'false');}
 if(lmStripOpen)buildLmStrip();
 if(window.cslog)cslog('地标图块条',(lmStripOpen?'展开':'收起')+'：'+(curCity>=0&&CITY_META[curCity]?CITY_META[curCity].name:''));}
function closeLmStrip(){if(lmStripOpen)setLmStrip(false);}
/* 聚焦变化时把图块条与「更多」面板里的当前项高亮同步过去。 */
function syncLmStripCur(){
 for(const b of document.querySelectorAll('#lmTiles .lmTile'))
  b.classList.toggle('cur',b.dataset.name===lmFocusName);
 for(const b of document.querySelectorAll('#lmAllBody .lmAllItem'))
  b.classList.toggle('cur',b.dataset.name===lmFocusName);}
/* 只建模条目的飞近（2026-12-25 改版定的口径）：与地标聚焦共用
 * 同一条距离曲线（lmFocusDist），但只建模没有名称标签、也不进
 * 环绕——飞到跟前就停住，用户自行拖动查看（二选一取「不进环
 * 绕」）。飞行前先收掉可能正显示着的地标单条名字，保证画面上
 * 不出现任何名称。 */
function focusModelOnly(m){
 if(!m||!camera)return;
 if(window.cslog)cslog('只建模','飞近 '+(m.name||''));
 hideLmName();
 if(is2D){is2D=false;syncModeBtn();}
 orbitAfterFocus=false;
 focusTween(m.x,m.z,lmFocusDist(m),1.222,1100);}
/* 「更多」面板：当前城市全部建模建筑（地标＋只建模，同名以地
 * 标为准去重）按类型分组。类型取自定稿清单的类型列（上方脚本
 * 生成的 LM_TYPE_MAP），清单里查不到的名称归入「其他」组、恒
 * 排最后；组顺序按 LM_TYPE_ORDER（清单内条目数从多到少）。 */
function lmTypeOf(nm){return LM_TYPE_MAP[nm]||'其他';}
function buildLmAllPanel(){
 const p=document.getElementById('lmAllBody');if(!p)return;
 p.innerHTML='';p.scrollTop=0;
 const __ht=document.getElementById('lmAllTitle');
 if(__ht)__ht.textContent=(CITY_META[curCity]?CITY_META[curCity].name:'')+' 全部建模建筑';
 const entries=[],seen=new Set();
 for(const nm of lmNamesForCity(curCity)){entries.push({name:nm,kind:'lm'});seen.add(nm);}
 for(const nm of moNamesForCity(curCity)){
  if(seen.has(nm))continue;entries.push({name:nm,kind:'mo'});seen.add(nm);}
 const __hc=document.getElementById('lmAllCount');
 if(__hc)__hc.textContent='共 '+entries.length+' 条';
 if(!entries.length){
  const d=document.createElement('div');d.className='lmAllEmpty';d.textContent='暂无建模建筑';p.appendChild(d);return;}
 const groups=new Map();
 for(const e of entries){const t=lmTypeOf(e.name);
  if(!groups.has(t))groups.set(t,[]);
  groups.get(t).push(e);}
 const order=LM_TYPE_ORDER.filter(t=>groups.has(t));
 for(const t of groups.keys())
  if(t!=='其他'&&!order.includes(t))order.push(t);
 if(groups.has('其他'))order.push('其他');
 for(const t of order){
  const h=document.createElement('div');h.className='lmAllGroup';
  h.textContent=t+' · '+groups.get(t).length;p.appendChild(h);
  for(const e of groups.get(t)){
   const b=document.createElement('button');b.type='button';b.className='lmAllItem';b.dataset.name=e.name;
   if(e.name===lmFocusName)b.classList.add('cur');
   const s1=document.createElement('span');s1.className='lmAllItemName';s1.textContent=e.name;b.appendChild(s1);
   const spec=(e.kind==='lm'?window.__LMODELS:window.__MODELS)[e.name];
   if(spec&&spec.h){const s2=document.createElement('span');s2.className='lmAllItemH';
    s2.textContent=(Math.round(spec.h*10)/10)+' 米';b.appendChild(s2);}
   b.addEventListener('click',()=>{
    if(e.kind==='lm'){const t2=lmPickByName(e.name);if(t2)focusLandmark(t2);}
    else{const t2=cityMoTargets.find(x=>x.name===e.name);if(t2)focusModelOnly(t2);}});
   p.appendChild(b);}}}
/* 面板位置校准：三合一卡片改版后，面板锚在左下角卡片
 * （#lmDock）的上沿、向上长出，位置完全由 CSS 决定（bottom
 * 贴合卡片上沿、max-height 约 55vh），不再需要旧版按左上角分
 * 段条下沿校准 top 的做法。本函数保留供 setLmAllPanel 与
 * resize 监听调用，只负责清掉可能残留的内联 top，避免旧定位
 * 干扰新布局。 */
function alignLmAllPanel(){
 const p=document.getElementById('lmAllPanel');
 if(p)p.style.top='';}
function setLmAllPanel(open){
 lmAllOpen=!!open;
 const p=document.getElementById('lmAllPanel');
 if(p)p.classList.toggle('open',lmAllOpen);
 if(lmAllOpen){alignLmAllPanel();buildLmAllPanel();}
 if(window.cslog)cslog('建模建筑面板',(lmAllOpen?'打开':'关闭')+'：'+(curCity>=0&&CITY_META[curCity]?CITY_META[curCity].name:''));}
function closeLmAllPanel(){if(lmAllOpen)setLmAllPanel(false);}
{const __sb=document.getElementById('lmStripBtn');
 if(__sb)__sb.onclick=()=>setLmStrip(!lmStripOpen);}
{const __mt=document.getElementById('lmMoreTile');
 if(__mt)__mt.onclick=()=>setLmAllPanel(!lmAllOpen);}
{const __ac=document.getElementById('lmAllClose');
 if(__ac)__ac.onclick=()=>setLmAllPanel(false);}
addEventListener('resize',()=>{if(lmAllOpen)alignLmAllPanel();});
addEventListener('resize',()=>{if(camera){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderDirty=true;}});

/* ---------- 城市沙盘（顶栏「城市模型」） ---------- */
// 无台板沙盘：一整片淡绿色地面铺满画面（无台面、无边框、无台板厚
// 度），十座城市按紧凑排布立在地面上（大致方位保留，不再按严格经
// 纬度投影），每座城是一个浅蓝白的微缩模型，立在蓝色圆盘底盘上；
// 已核实地标（名单与 landmarks.js 唯一登记一致）按各自真实经纬度在所
// 属城市微缩模型内立成明显更高的小楼模型，颜色与普通微缩建筑一致、
// 不发光、无光晕；地标不挂名字标签，沙盘上只显示城市名标签（完全不透明，
// 水平对准城市中心、悬浮于城市上方）。
// 微缩模型只用构建时生成的轻量静态数据 assets/sand-mini.js（自真实分
// 片抽样：49×49 地形网格 + 分层抽样建筑），打开沙盘不加载任何城市分
// 片；点哪座城才经 openCity 加载那一座的数据并进入它的三维视图（加
// 载与飞入沿用城市视图现行流程），没点过的城市始终不加载。沙盘场景只
// 建一次：从城市返回沙盘时立即呈现，不重建、不重新加载任何东西。
// openCityDirect 是本文件原始的 openCity 引用（主页地图脚本会给
// window.openCity 包一层飞行动画，沙盘进入城市不走那一层）。
const openCityDirect=openCity;
let sandRenderer=null,sandScene=null,sandCamera=null,sandRaf=null;
let sandOpen=false,sandIsland=null,sandRing2=null;
const sandCityGroups=[]; // 十座微缩城市分组（buildSandCity 逐城登记，供总览成图取用）
let sTheta=0,sPhi=0.92,sDist=285,sTx=0,sTz=0,sTween=null;
let sandMarks=[],sandHits=[];
const SAND_LL=[[113.259097,23.131928],[116.390560,39.915830],[117.199183,39.13261],[118.792220,32.045280],[121.469029,31.232431],[120.205622,30.248266],[114.29694,30.54694],[108.942377,34.261015],[104.06329,30.659791],[106.550166,29.564406]];
const SAND_R=1.12,SAND_W=0.00032,SAND_H=0.00084;
/* 地面尺寸（世界单位）：一整片淡绿色地面 5000 × 5000 铺满画面，
 * 无台面、无边框、无台板厚度，远处经雾色渐隐与背景衔接。 */
const SAND_GROUND=5000;
/* 紧凑排布（2026-12-25 按批准方案）：不再按严格经纬度投影摆位，
 * 十座城相互贴近排成一团，只保留大致方位关系——北京、天津在北，
 * 上海、杭州在东，广州在南，成都、重庆在西，西安在西北，武汉、
 * 南京居中偏东。圆盘半径随微缩模型放大 3 倍后为 (1.12+0.06)×9.75
 * ≈ 11.51；下表任意两城中心距最小 34（天津—南京），圆盘间隙
 * ≥ 10.9，其余任意两城间隙更大，十城两两不重叠。坐标为 [x, z]，
 * x 向东为正、z 向南为正（北为负）。城市名标签、点击热区、地标
 * 小塔都经 sandPos 取位，自动跟随同一位置。序号与 SAND_LL 一致：
 * 0 广州、1 北京、2 天津、3 南京、4 上海、5 杭州、6 武汉、7 西安、
 * 8 成都、9 重庆。 */
const SAND_POS=[
 [12,56],   /* 广州：南 */
 [18,-52],  /* 北京：北 */
 [52,-42],  /* 天津：北、北京东南 */
 [52,-8],   /* 南京：居中偏东 */
 [86,2],    /* 上海：东 */
 [62,28],   /* 杭州：东、上海西南 */
 [8,2],     /* 武汉：居中 */
 [-52,-28], /* 西安：西北 */
 [-84,4],   /* 成都：西 */
 [-50,22]]; /* 重庆：西、成都东南 */
function sandPos(i){return SAND_POS[i];}
/* 已核实地标（沙盘用）：运行时从 landmarks.js 的唯一登记
 * （window.__LMODELS，即 LANDMARK_SPECS）派生，不再保留手工副本。
 * 每条为 [名称, 规格高度（米）, 规格经度, 规格纬度]，按城市序号分
 * 组；mode='asset' 的栋不进沙盘，与登记口径一致（原唯一一例天津
 * 周大福金融中心已于 2026-12-22 盘外清理时删除规格，现无 asset
 * 栋）；成都暂无已核实地标。 */
const SAND_LANDMARKS={};
if(window.__LMODELS){for(const __nm in window.__LMODELS){const __sp=window.__LMODELS[__nm];
 if(__sp.mode==='asset')continue;
 (SAND_LANDMARKS[__sp.city]=SAND_LANDMARKS[__sp.city]||[]).push([__nm,__sp.h,__sp.lon,__sp.lat]);}}
function sandApply(){if(!sandCamera)return;
 sPhi=Math.max(0.15,Math.min(1.42,sPhi));sDist=Math.max(50,Math.min(1300,sDist));
 sandCamera.position.set(sTx+sDist*Math.sin(sPhi)*Math.sin(sTheta),sDist*Math.cos(sPhi),sTz+sDist*Math.sin(sPhi)*Math.cos(sTheta));
 sandCamera.lookAt(sTx,0,sTz);
 for(const m of sandMarks){
  const v=new THREE.Vector3(m.pos.x,m.pos.y,m.pos.z).project(sandCamera);
  if(v.z>1||v.z<-1){m.el.style.display='none';continue;}
  m.el.style.display='block';
  m.el.style.left=((v.x*0.5+0.5)*innerWidth)+'px';
  m.el.style.top=((-v.y*0.5+0.5)*innerHeight)+'px';}}
function sandLoop(){
 sandApply();sandRenderer.render(sandScene,sandCamera);
 sandRaf=requestAnimationFrame(sandLoop);}
function sandB64(s){const bin=atob(s),u=new Uint8Array(bin.length);
 for(let k=0;k<bin.length;k++)u[k]=bin.charCodeAt(k);return u;}
function sandBeamTexture(){
 const cv=document.createElement('canvas');cv.width=4;cv.height=128;
 const g=cv.getContext('2d');
 const gr=g.createLinearGradient(0,0,0,128);
 gr.addColorStop(0,'rgba(140,225,255,0)');
 gr.addColorStop(0.75,'rgba(140,225,255,0.35)');
 gr.addColorStop(1,'rgba(180,240,255,0.6)');
 g.fillStyle=gr;g.fillRect(0,0,4,128);
 return new THREE.CanvasTexture(cv);}
/* 地面：一整片淡绿色地面铺满画面，无台面、无边框、无台板厚度，
 * 像一片视觉友好、轻快的真实地面。地面顶面位于 y=0，城市圆盘直
 * 接落在地面上；远处地面经雾色渐隐，不出现地面边缘。 */
function buildSandIsland(){
 const grp=new THREE.Group();
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(SAND_GROUND,SAND_GROUND),
  new THREE.MeshStandardMaterial({color:0xd3e9bd,roughness:0.95,metalness:0}));
 ground.rotation.x=-Math.PI/2;ground.position.y=0;grp.add(ground);
 return grp;}
function buildSandCity(i,beamTex){
 const mini=(window.__SANDMINI||[])[i];if(!mini||!sandScene)return;
 const grp=new THREE.Group();const pp=sandPos(i);grp.position.set(pp[0],0.06,pp[1]);
 grp.scale.set(9.75,5.625,9.75); // 圆盘与微缩模型整体放大 3 倍（原 3.25/1.875），圆盘半径约 11.51，微缩地形、建筑、地标小楼等比跟随
 // 城市底盘（蓝色圆盘基座，像沙盘上单独摆放的城市模型底座）：地形盘、
 // 建筑与地标的基底同为 0.09，落在圆盘顶面上
 const skirt=new THREE.Mesh(new THREE.CylinderGeometry(SAND_R+0.06,SAND_R+0.06,0.09,40),
  new THREE.MeshStandardMaterial({color:0x2f7fe0,roughness:0.45,metalness:0.25,emissive:0x0b63ff,emissiveIntensity:0.35}));
 skirt.position.y=0.045;grp.add(skirt);
 // 微缩地形盘：49×49 采样网格，顶点色按高程走浅蓝白色阶；原水面
 // 格（采样值 0）已随水体删除改为按 0 米陆地着色，不再画水面
 const GT=49,GN2=GT-1,terr=sandB64(mini.t),emax=mini.e||1;
 const pos=[],col=[],idx=[],vid=new Map();
 function tv(gx,gz){const key=gx*GT+gz;let id=vid.get(key);
  if(id===undefined){id=pos.length/3;vid.set(key,id);
   const q=terr[gz*GT+gx];
   const e=q===0?0:Math.pow((q-1)/254,2)*emax;
   const lx=-3500+gx/GN2*7000,ly=3500-gz/GN2*7000;
   pos.push(lx*SAND_W,0.09+Math.max(0,e)*SAND_H,-ly*SAND_W);
   {const t=Math.min(1,e/Math.max(300,emax*0.75));
    col.push(0.93-(0.93-0.52)*t,0.97-(0.97-0.74)*t,1.0-(1.0-0.96)*t);}}
  return id;}
 for(let gz=0;gz<GN2;gz++)for(let gx=0;gx<GN2;gx++){
  const cxm=-3500+(gx+0.5)/GN2*7000,cym=3500-(gz+0.5)/GN2*7000;
  if(cxm*cxm+cym*cym>3500*3500)continue;
  const a=tv(gx,gz),b=tv(gx+1,gz),c2=tv(gx,gz+1),d=tv(gx+1,gz+1);
  idx.push(a,c2,b,b,c2,d);}
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
 g.setIndex(idx);g.computeVertexNormals();
 grp.add(new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide,emissive:0xeaf4ff,emissiveIntensity:0.35})));
 // 微缩建筑：构建时抽样好的体块（位置/高度/尺寸各 1 字节），实例化渲染
 const bb=sandB64(mini.b),nb=bb.length/4;
 const geo=new THREE.BoxGeometry(1,1,1);geo.translate(0,0.5,0);
 const inst=new THREE.InstancedMesh(geo,new THREE.MeshLambertMaterial({color:0xd6e9fc,emissive:0xa9cdf7,emissiveIntensity:0.45}),Math.max(1,nb));
 const M=new THREE.Matrix4(),Q=new THREE.Quaternion(),S=new THREE.Vector3(),P=new THREE.Vector3();
 for(let k=0;k<nb;k++){
  const ax=(bb[k*4]/255-0.5)*7000,ay=(bb[k*4+1]/255-0.5)*7000;
  const h=Math.pow(bb[k*4+2]/255,2)*650;
  const sz=Math.max(bb[k*4+3]/8*SAND_W,0.016);
  P.set(ax*SAND_W,0.09,-ay*SAND_W);S.set(sz,Math.max(h*SAND_H,0.012),sz);
  M.compose(P,Q,S);inst.setMatrixAt(k,M);}
 inst.instanceMatrix.needsUpdate=true;
 grp.add(inst);
 // 已核实地标小楼：按真实经纬度落在城市微缩模型内，高度按真实高度
 // 放大标定（明显高于周边微缩建筑），颜色与普通微缩建筑一致，不发
 // 光、无光晕。地标只立模型，不挂名字标签。
 const lms=SAND_LANDMARKS[i]||[];
 if(lms.length){
  const towerMat=new THREE.MeshLambertMaterial({color:0xe8f0f8});
  const cll=SAND_LL[i],cosLat=Math.cos(cll[1]*Math.PI/180);
  for(const lm of lms){
   const lx=(lm[2]-cll[0])*111320*cosLat*0.000032;
   const lz=-(lm[3]-cll[1])*110600*0.000032;
   const th=0.55+lm[1]*0.0011;
   const tg=new THREE.Group();tg.position.set(lx,0.09,lz);
   // 地标模型资产（assets/landmarks.js）：登记在册的地标在沙盘上用
   // 与城市视图同一套规格生成的微缩模型；未登记的沿用原圆柱塔。
   const lmSpec=(window.__LMODELS||{})[lm[0]];
   if(lmSpec&&window.__buildLandmarkModel){
    tg.add(window.__buildLandmarkModel(lmSpec,0.052,0.052,th));
   }else{
    const tower=new THREE.Mesh(new THREE.CylinderGeometry(0.034,0.06,th,10),towerMat);
    tower.position.y=th/2;tg.add(tower);
    const spire=new THREE.Mesh(new THREE.ConeGeometry(0.03,0.17,10),towerMat);
    spire.position.y=th+0.085;tg.add(spire);}
   /* 地标模块显示/隐藏：按名注册本塔分组，开关切换时即时显隐；
    * 建模时若已在隐藏集合里则直接不可见。 */
   tg.userData.lmName=lm[0];
   (sandLmGroups[lm[0]]=sandLmGroups[lm[0]]||[]).push(tg);
   if(__lmHidden.has(lm[0]))tg.visible=false;
   grp.add(tg);}}
 sandIsland.add(grp);sandCityGroups[i]=grp;}
function initSand(){
 sandScene=new THREE.Scene();
 sandScene.fog=new THREE.Fog(0xdceccb,700,3200);
 sandCamera=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,0.1,6000);
 sandRenderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
 if(window.CSLOG)CSLOG.watchCanvas(sandRenderer.domElement,'城市模型');
 sandRenderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
 sandRenderer.setSize(innerWidth,innerHeight);
 sandRenderer.setClearColor(0x000000,0);
 document.getElementById('sandapp').appendChild(sandRenderer.domElement);
 sandScene.add(new THREE.HemisphereLight(0xffffff,0xcfe2f5,1.05));
 const sun=new THREE.DirectionalLight(0xffffff,1.0);sun.position.set(70,110,45);sandScene.add(sun);
 const fill=new THREE.DirectionalLight(0x9cc8ff,0.35);fill.position.set(-80,30,-60);sandScene.add(fill);
 sandIsland=buildSandIsland();sandScene.add(sandIsland);
 const beamTex=sandBeamTexture();
 for(let i=0;i<10;i++)buildSandCity(i,beamTex);
 const box=document.getElementById('sandlabels');box.innerHTML='';sandMarks=[];sandHits=[];
 for(let i=0;i<10;i++){const pp=sandPos(i);
  const hit=new THREE.Mesh(new THREE.CylinderGeometry(12.5,12.5,17,20),
   new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}));
  hit.position.set(pp[0],7.5,pp[1]);hit.userData.city=i;sandIsland.add(hit);sandHits.push(hit);
  const el=document.createElement('div');el.className='smark';
  el.innerHTML=CITY_META[i].name;
  el.addEventListener('click',()=>openCityFromSand(i));
  box.appendChild(el);
  sandMarks.push({el:el,pos:new THREE.Vector3(pp[0],15,pp[1])});}
 bindSandControls();}
function bindSandControls(){
 const el=sandRenderer.domElement;el.style.touchAction='none';
 let drag=null,pinch=0,downAt=0,downX=0,downY=0;
 el.addEventListener('pointerdown',e=>{if(sTween){cancelAnimationFrame(sTween);sTween=null;}
  drag={x:e.clientX,y:e.clientY};downAt=performance.now();downX=e.clientX;downY=e.clientY;
  try{el.setPointerCapture(e.pointerId);}catch(err){}});
 el.addEventListener('pointermove',e=>{if(!drag)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
  sTheta-=dx*0.005;sPhi-=dy*0.005;sandApply();});
 el.addEventListener('pointerup',e=>{drag=null;
  if(performance.now()-downAt<400&&Math.hypot(e.clientX-downX,e.clientY-downY)<6)pickSandCity(e.clientX,e.clientY);});
 el.addEventListener('wheel',e=>{e.preventDefault();sDist*=e.deltaY>0?1.13:0.88;sandApply();},{passive:false});
 el.addEventListener('touchmove',e=>{if(e.touches.length===2){
  const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
  if(pinch)sDist*=pinch/d;pinch=d;sandApply();}},{passive:true});
 el.addEventListener('touchend',()=>pinch=0);}
function pickSandCity(cx,cy){
 if(!sandRenderer||!sandCamera)return;
 const rc=new THREE.Raycaster();
 rc.setFromCamera(new THREE.Vector2((cx/innerWidth)*2-1,-(cy/innerHeight)*2+1),sandCamera);
 const hits=rc.intersectObjects(sandHits,false);
 if(hits.length)openCityFromSand(hits[0].object.userData.city);}
function openCityFromSand(i){
 nextReturnTo='sand';
 hideSandView();
 openCityDirect(i);}
function sandFitDist(){const a=innerWidth/Math.max(1,innerHeight);
 return a>=1?285:Math.round(Math.min(1050,285+(1-a)*700));}
/* 沙盘视角复位：回到打开沙盘时的默认视角——默认距离（sandFitDist，
 * 与飞入动画落点一致）、默认俯仰 0.92、方位 0、目标原点。从城市三维
 * 视图退出切回沙盘时调用，进城前被拖动/缩放过的视角不保留。 */
function resetSandView(){
 if(sTween){cancelAnimationFrame(sTween);sTween=null;}
 sTheta=0;sPhi=0.92;sDist=sandFitDist();sTx=0;sTz=0;
 sandApply();}
/* ---------- 城市模型页 · 城市总览（2026-12-25 改版） ----------
 * 原全屏三维沙盘改为效果图式的总览版式：十座城市的卡片网格 +
 * 选中城市详情面板。卡片上的微缩模型图是预先借
 * 项目自己的沙盘微缩模型（sand-mini 十城，含地标模型）离线渲
 * 好的固定图片（assets/citycard-<城市索引>.png），成图口径与
 * 此前打开本页时现渲的那段完全一致（同一取景、灯光、浅蓝底，
 * 蓝色圆盘底盘照旧），只是改成离线出图存成文件；打开本页直接
 * 贴图，不再渲染任何三维场景，本页只是普通 DOM 页面。地标显
 * 示/隐藏集合（__lmHidden）变化不再影响卡片图。
 * 卡片与详情数据一律取地标登记（__LMODELS），不写死任何
 * 数字。 */
let ovSel=-1;
function ovLmList(i){
 const reg=window.__LMODELS||{},out=[];
 for(const nm in reg){const sp=reg[nm];
  if(sp.city===i&&sp.mode!=='asset')out.push({name:nm,h:sp.h});}
 out.sort((a,b)=>b.h-a.h);return out;}
const ovCardEls=[];
function ovRenderCards(){
 const grid=document.getElementById('ovGrid');if(!grid)return;
 if(!ovCardEls.length){
  for(let i=0;i<10;i++){
   const card=document.createElement('div');card.className='ovCard';
   card.setAttribute('role','button');card.setAttribute('tabindex','0');
   const img=document.createElement('img');img.alt=CITY_META[i].name+' 微缩模型';img.decoding='async';
   img.src='assets/citycard-'+i+'.png';
   const body=document.createElement('div');body.className='ovCardBody';
   const nm=document.createElement('div');nm.className='ovName';nm.textContent=CITY_META[i].name;
   const rows=document.createElement('div');rows.className='ovRows';
   body.appendChild(nm);body.appendChild(rows);
   card.appendChild(img);card.appendChild(body);
   card.addEventListener('click',()=>ovSelect(i));
   card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();ovSelect(i);}});
   grid.appendChild(card);
   ovCardEls.push({root:card,img:img,rows:rows});}}
 for(let i=0;i<10;i++){
  const ce=ovCardEls[i];if(!ce)continue;
  ce.root.classList.toggle('sel',ovSel===i);
  ce.rows.innerHTML=
   '<div class="ovRow"><span>地标数量</span><b>'+ovLmList(i).length+' 处</b></div>';}}
function ovRenderDetail(){
 const p=document.getElementById('ovDetail');if(!p)return;
 if(ovSel<0){p.classList.remove('open');return;}
 const i=ovSel;p.classList.add('open');
 document.getElementById('ovDName').textContent=CITY_META[i].name;
 document.getElementById('ovDStats').innerHTML=
  '<div class="ovDStat"><span>地标数量</span><b>'+ovLmList(i).length+' 处</b></div>';
 const lms=ovLmList(i);
 document.getElementById('ovDLmCount').textContent='共 '+lms.length+' 处';
 const list=document.getElementById('ovDLmList');list.innerHTML='';
 if(!lms.length){const d=document.createElement('div');d.className='ovDLmEmpty';
  d.textContent='暂无已登记地标';list.appendChild(d);}
 for(const lm of lms){
  const row=document.createElement('button');row.type='button';row.className='ovDLmRow';
  row.title='单独查看 '+lm.name;
  const n=document.createElement('span');n.className='ovDLmName';n.textContent=lm.name;
  const h=document.createElement('span');h.className='ovDLmH';
  h.textContent=(Math.round(lm.h*10)/10)+' 米';
  row.appendChild(n);row.appendChild(h);
  row.addEventListener('click',()=>ovOpenLm(lm.name));
  list.appendChild(row);}}
async function ovOpenLm(name){
 if(window.__lmOpen)await window.__lmOpen();
 if(window.__lmOpenSingle)window.__lmOpenSingle(name);}
function ovSelect(i){
 ovSel=(ovSel===i)?-1:i;
 ovRenderCards();ovRenderDetail();}
function ovRefresh(){ovRenderCards();if(ovSel>=0)ovRenderDetail();}
async function showSand(flyIn){
 const sd=document.getElementById('sand');if(!sd)return;
 document.getElementById('home').style.display='none';
 sd.style.display='block';sandOpen=true;
 if(window.cslog)cslog('沙盘','打开城市模型');
 if(!window.THREE){try{await loadShard('assets/three.min.js');}catch(e){}}
 if(!window.__SANDMINI){try{await loadShard('assets/sand-mini.js');}catch(e){}}
 ovRefresh();}
function hideSandView(){
 if(window.cslog)cslog('沙盘','关闭城市模型');
 const sd=document.getElementById('sand');if(sd)sd.style.display='none';
 sandOpen=false;
 if(sandRaf){cancelAnimationFrame(sandRaf);sandRaf=null;}
 if(sTween){cancelAnimationFrame(sTween);sTween=null;}}
// 总览返回首页：直接切换（原沙盘进出场的视角动画随三维场景一并退役）。
function exitSand(){
 if(!sandOpen)return;
 if(window.cslog)cslog('导航','从城市模型返回主页');
 hideSandView();
 const homeEl=document.getElementById('home');
 homeEl.style.display='';homeEl.style.opacity='';homeEl.style.transition='';
 if(window.__resetHomeMap)window.__resetHomeMap();
 requestAnimationFrame(()=>{if(window.__resetHomeMap)window.__resetHomeMap();});}
document.getElementById('ovDEnter').addEventListener('click',()=>{if(ovSel>=0)openCityFromSand(ovSel);});
document.getElementById('ovDClose').addEventListener('click',()=>{ovSel=-1;ovRenderCards();ovRenderDetail();});
document.getElementById('sandBtn').addEventListener('click',()=>showSand(true));
document.getElementById('sandback').addEventListener('click',exitSand);
addEventListener('resize',()=>{if(sandOpen&&sandRenderer){sandRenderer.setSize(innerWidth,innerHeight);
 sandCamera.aspect=innerWidth/innerHeight;sandCamera.updateProjectionMatrix();sandApply();}});

/* ---------- 地标模块（城市模型页 · 沙盘） ----------
 * 入口在沙盘左上角 HUD 的「地标」按钮。模块只管地标本身：不按城
 * 市分组、不跳进城市。名单一律在打开时从 landmarks.js 的唯一登
 * 记表（window.__LMODELS）实时读取，模块内不另存名单副本；每条
 * 显示名称、所在城市与高度。整体查看 = 全部地标的集合网格，每
 * 栋的小模型由项目同一套生成器（window.__buildLandmarkModel）现
 * 渲染成缩略图；点任意一栋进单独视图，用同一生成器大图渲染、
 * 可拖动旋转，旁边列名称/城市/高度/经纬度。每条带显示/隐藏开
 * 关：隐藏状态记在 __lmHidden（内存，本页打开期间生效），沙盘经
 * sandLmGroups 即时显隐，城市视图在下次生成时按同一集合跳过
 * （见文件前部 __lmHidden 定义与 renderCity 地标循环）。 */
(function(){
 const panel=document.getElementById('lmPanel'),backdrop=document.getElementById('lmBackdrop');
 const gridWrap=document.getElementById('lmGridWrap'),gridEl=document.getElementById('lmGrid');
 const singleEl=document.getElementById('lmSingle'),stageEl=document.getElementById('lmStage');
 const headGrid=document.getElementById('lmHeadGrid'),headSingle=document.getElementById('lmHeadSingle');
 const countEl=document.getElementById('lmCount');
 if(!panel||!gridEl)return;
 let lmItems=[],lmCards={},lmBuilt=false,lmCurrent=null;
 function lmList(){
  const reg=window.__LMODELS||{};
  return Object.keys(reg).map(nm=>{const sp=reg[nm];
   return {name:nm,sp:sp,city:(CITY_META[sp.city]?CITY_META[sp.city].name:''),
    h:sp.h,lon:sp.lon,lat:sp.lat};});}
 function fmtH(h){return (Math.round(h*10)/10)+' 米';}
 function fmtLL(v){return (v==null?'—':(+v).toFixed(6));}
 /* ---- 显示/隐藏 ---- */
 function lmSyncCount(){
  const total=lmItems.length,shown=total-__lmHidden.size;
  countEl.textContent='共 '+total+' 栋 · 显示 '+shown+' 栋';}
 function lmSyncCard(name){
  const it=lmItems.find(x=>x.name===name);if(!it)return;
  const card=lmCards[name];if(!card)return;
  const vis=!__lmHidden.has(name);
  card.root.classList.toggle('is-hidden',!vis);
  card.sw.setAttribute('aria-checked',vis?'true':'false');
  card.state.textContent=vis?'显示中':'已隐藏';
  if(lmCurrent===name){
   const sw=document.getElementById('lmDSwitch'),st=document.getElementById('lmDState');
   if(sw)sw.setAttribute('aria-checked',vis?'true':'false');
   if(st)st.textContent=vis?'显示中':'已隐藏';}}
 function lmSetVisible(name,vis){
  if(vis)__lmHidden.delete(name);else __lmHidden.add(name);
  lmApplySandVisibility(name);
  lmSyncCard(name);lmSyncCount();}
 /* ---- 模型构建与取景（整体缩略图与单独视图共用） ---- */
 function lmBuild(sp){
  const fp=sp.fp||[55,55];
  return window.__buildLandmarkModel(sp,fp[0]/2,fp[1]/2,sp.h);}
 function lmGroundDisc(grp,sp){
  const box=new THREE.Box3().setFromObject(grp);
  const sx=Math.max(1,box.max.x-box.min.x),sz=Math.max(1,box.max.z-box.min.z);
  const disc=new THREE.Mesh(new THREE.CircleGeometry(0.5,48),
   new THREE.MeshBasicMaterial({color:0xD9E8F6}));
  disc.rotation.x=-Math.PI/2;
  disc.scale.set(sx*1.18,sz*1.18,1);
  disc.position.set((box.min.x+box.max.x)/2,Math.min(0,box.min.y)-Math.max(0.4,sp.h*0.004),(box.min.z+box.max.z)/2);
  return disc;}
 function lmLights(scene){
  scene.add(new THREE.HemisphereLight(0xffffff,0xcfe2f5,1.05));
  const sun=new THREE.DirectionalLight(0xffffff,1.0);sun.position.set(70,110,45);scene.add(sun);
  const fill=new THREE.DirectionalLight(0x9cc8ff,0.35);fill.position.set(-80,30,-60);scene.add(fill);}
 function lmFit(camera,grp,dir){
  const box=new THREE.Box3().setFromObject(grp);
  const sph=box.getBoundingSphere(new THREE.Sphere());
  const vfov=camera.fov*Math.PI/180;
  const hfov=2*Math.atan(Math.tan(vfov/2)*camera.aspect);
  const dist=sph.radius/Math.sin(Math.min(vfov,hfov)/2)*1.04;
  const d=dir.clone().normalize();
  camera.position.copy(sph.center).addScaledVector(d,dist);
  camera.near=Math.max(0.1,dist/100);camera.far=dist*10;
  camera.updateProjectionMatrix();
  camera.lookAt(sph.center);
  return {center:sph.center.clone(),dist:dist};}
 function lmDispose(obj){
  obj.traverse(o=>{
   if(o.geometry)o.geometry.dispose();
   if(o.material){const ms=Array.isArray(o.material)?o.material:[o.material];
    /* 立面纹理是 landmarks.js 的共享缓存（LM_TEXCACHE），不释放贴图本身 */
    for(const m of ms)m.dispose();}});}
 /* ---- 整体视图缩略图：共用一个离屏渲染器逐栋出图 ---- */
 let lmThumbRenderer=null;
 function lmSnapshot(sp){
  if(!lmThumbRenderer){
   lmThumbRenderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
   lmThumbRenderer.setPixelRatio(1);
   lmThumbRenderer.setSize(264,192);
   lmThumbRenderer.setClearColor(0xeaf2fb,1);}
  if(window.CSLOG)CSLOG.watchCanvas(lmThumbRenderer.domElement,'地标缩略图');
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0xeaf2fb);
  lmLights(scene);
  const grp=lmBuild(sp);
  scene.add(grp);scene.add(lmGroundDisc(grp,sp));
  const cam=new THREE.PerspectiveCamera(38,264/192,0.1,100000);
  lmFit(cam,grp,new THREE.Vector3(0.78,0.42,1));
  lmThumbRenderer.render(scene,cam);
  const url=lmThumbRenderer.domElement.toDataURL('image/png');
  lmDispose(grp);
  return url;}
 const lmThumbCache={};
 async function lmRenderThumbs(){
  if(window.cslog)cslog('地标模块','缩略图渲染开始（'+lmItems.length+' 栋）');
  for(let k=0;k<lmItems.length;k++){
   const it=lmItems[k],card=lmCards[it.name];
   if(card&&!card.img.src){
    try{
     if(!lmThumbCache[it.name])lmThumbCache[it.name]=lmSnapshot(it.sp);
     card.img.src=lmThumbCache[it.name];
    }catch(e){card.tip.textContent='模型生成失败';}
   }
   if((k&2)===2)await new Promise(r=>setTimeout(r,0));}}
 /* ---- 整体视图卡片 ---- */
 function lmBuildGrid(){
  lmItems=lmList();
  gridEl.innerHTML='';lmCards={};
  for(const it of lmItems){
   const card=document.createElement('div');card.className='lmCard';
   const thumb=document.createElement('button');thumb.type='button';thumb.className='lmThumb';
   thumb.title='单独查看 '+it.name;thumb.setAttribute('aria-label','单独查看 '+it.name);
   const img=document.createElement('img');img.alt=it.name+' 模型';img.decoding='async';
   const tip=document.createElement('span');tip.className='lmThumbTip';tip.textContent='点击单独查看';
   thumb.appendChild(img);thumb.appendChild(tip);
   thumb.addEventListener('click',()=>lmOpenSingle(it.name));
   const body=document.createElement('div');body.className='lmCardBody';
   const nm=document.createElement('button');nm.type='button';nm.className='lmName';nm.textContent=it.name;
   nm.addEventListener('click',()=>lmOpenSingle(it.name));
   const meta=document.createElement('div');meta.className='lmMeta';
   meta.textContent=it.city+' · '+fmtH(it.h);
   const foot=document.createElement('div');foot.className='lmCardFoot';
   const state=document.createElement('span');state.className='lmStateTxt';
   const sw=document.createElement('button');sw.type='button';sw.className='lmSwitch';
   sw.setAttribute('role','switch');sw.setAttribute('aria-label','显示或隐藏 '+it.name);
   sw.addEventListener('click',()=>lmSetVisible(it.name,__lmHidden.has(it.name)));
   foot.appendChild(state);foot.appendChild(sw);
   body.appendChild(nm);body.appendChild(meta);body.appendChild(foot);
   card.appendChild(thumb);card.appendChild(body);
   gridEl.appendChild(card);
   lmCards[it.name]={root:card,img:img,tip:tip,sw:sw,state:state};}
  for(const it of lmItems)lmSyncCard(it.name);
  lmSyncCount();lmBuilt=true;}
 /* ---- 单独视图：独立渲染器，拖动旋转、滚轮缩放 ---- */
 let lmRenderer=null,lmScene=null,lmCamera=null,lmRaf=null,lmModel=null;
 let lmTheta=0.7,lmPhi=1.05,lmDist=100,lmCenter=null;
 function lmStageSize(){
  const w=Math.max(50,stageEl.clientWidth),h=Math.max(50,stageEl.clientHeight);
  return [w,h];}
 function lmApplyCam(){
  if(!lmCamera||!lmCenter)return;
  lmPhi=Math.max(0.15,Math.min(1.45,lmPhi));
  lmCamera.position.set(
   lmCenter.x+lmDist*Math.sin(lmPhi)*Math.sin(lmTheta),
   lmCenter.y+lmDist*Math.cos(lmPhi),
   lmCenter.z+lmDist*Math.sin(lmPhi)*Math.cos(lmTheta));
  lmCamera.lookAt(lmCenter);}
 function lmLoop(){
  lmRaf=requestAnimationFrame(lmLoop);
  lmApplyCam();
  if(lmRenderer&&lmScene&&lmCamera)lmRenderer.render(lmScene,lmCamera);}
 function lmStopLoop(){if(lmRaf){cancelAnimationFrame(lmRaf);lmRaf=null;}}
 function lmClearModel(){
  if(lmScene&&lmModel){lmScene.remove(lmModel);lmDispose(lmModel);lmModel=null;}}
 function lmBindStage(){
  const el=lmRenderer.domElement;el.style.touchAction='none';
  let drag=null,pinch=0;
  el.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};
   try{el.setPointerCapture(e.pointerId);}catch(err){}});
  el.addEventListener('pointermove',e=>{if(!drag)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
   lmTheta-=dx*0.006;lmPhi-=dy*0.006;lmApplyCam();});
  el.addEventListener('pointerup',()=>{drag=null;});
  el.addEventListener('pointercancel',()=>{drag=null;});
  el.addEventListener('wheel',e=>{e.preventDefault();
   lmDist=Math.max(2,Math.min(20000,lmDist*(e.deltaY>0?1.13:0.88)));lmApplyCam();},{passive:false});
  el.addEventListener('touchmove',e=>{if(e.touches.length===2){
   const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
   if(pinch)lmDist=Math.max(2,Math.min(20000,lmDist*pinch/d));pinch=d;lmApplyCam();}},{passive:true});
  el.addEventListener('touchend',()=>{pinch=0;});}
 function lmOpenSingle(name){
  const it=lmItems.find(x=>x.name===name);if(!it)return;
  if(window.cslog)cslog('地标','打开单独视图：'+name);
  lmCurrent=name;
  gridWrap.style.display='none';headGrid.style.display='none';
  singleEl.classList.add('open');headSingle.style.display='flex';
  document.getElementById('lmSingleTitle').textContent=it.name;
  document.getElementById('lmDName').textContent=it.name;
  document.getElementById('lmDCity').textContent=it.city;
  document.getElementById('lmDH').textContent=fmtH(it.h);
  document.getElementById('lmDLon').textContent=fmtLL(it.lon);
  document.getElementById('lmDLat').textContent=fmtLL(it.lat);
  lmSyncCard(name);
  if(!window.THREE||!window.__buildLandmarkModel)return;
  if(!lmRenderer){
   lmRenderer=new THREE.WebGLRenderer({antialias:true});
   lmRenderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
   lmRenderer.setClearColor(0xeaf2fb,1);
   stageEl.insertBefore(lmRenderer.domElement,stageEl.firstChild);
   if(window.CSLOG)CSLOG.watchCanvas(lmRenderer.domElement,'地标单独视图');
   lmBindStage();}
  lmScene=new THREE.Scene();
  lmScene.background=new THREE.Color(0xeaf2fb);
  lmLights(lmScene);
  lmClearModel();
  lmModel=lmBuild(it.sp);
  lmScene.add(lmModel);lmScene.add(lmGroundDisc(lmModel,it.sp));
  const sz=lmStageSize();
  lmRenderer.setSize(sz[0],sz[1]);
  lmCamera=new THREE.PerspectiveCamera(42,sz[0]/sz[1],0.1,100000);
  const fit=lmFit(lmCamera,lmModel,new THREE.Vector3(0.78,0.42,1));
  lmCenter=fit.center;lmDist=fit.dist;lmTheta=0.7;lmPhi=1.05;
  lmApplyCam();
  lmStopLoop();lmLoop();}
 function lmBackToGrid(){
  lmStopLoop();lmClearModel();lmScene=null;lmCurrent=null;
  singleEl.classList.remove('open');headSingle.style.display='none';
  gridWrap.style.display='';headGrid.style.display='flex';}
 /* ---- 打开/关闭 ---- */
 async function lmOpen(){
  if(window.cslog)cslog('地标模块','打开地标集合');
  if(!window.THREE){try{await loadShard('assets/three.min.js');}catch(e){}}
  panel.classList.add('open');backdrop.classList.add('open');
  lmBackToGrid();
  lmBuildGrid();
  lmRenderThumbs();}
 function lmClose(){
  if(window.cslog)cslog('地标模块','关闭地标集合');
  lmStopLoop();lmClearModel();lmScene=null;lmCurrent=null;
  panel.classList.remove('open');backdrop.classList.remove('open');}
 const openBtn=document.getElementById('lmModBtn');
 if(openBtn)openBtn.addEventListener('click',lmOpen);
 const c1=document.getElementById('lmClose');if(c1)c1.addEventListener('click',lmClose);
 const c2=document.getElementById('lmClose2');if(c2)c2.addEventListener('click',lmClose);
 if(backdrop)backdrop.addEventListener('click',lmClose);
 const bk=document.getElementById('lmBackGrid');if(bk)bk.addEventListener('click',lmBackToGrid);
 const sa=document.getElementById('lmShowAll');
 if(sa)sa.addEventListener('click',()=>{__lmHidden.clear();
  for(const it of lmItems){lmApplySandVisibility(it.name);lmSyncCard(it.name);}lmSyncCount();});
 const ha=document.getElementById('lmHideAll');
 if(ha)ha.addEventListener('click',()=>{for(const it of lmItems)__lmHidden.add(it.name);
  for(const it of lmItems){lmApplySandVisibility(it.name);lmSyncCard(it.name);}lmSyncCount();});
 const dsw=document.getElementById('lmDSwitch');
 if(dsw)dsw.addEventListener('click',()=>{if(lmCurrent)lmSetVisible(lmCurrent,__lmHidden.has(lmCurrent));});
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&panel.classList.contains('open')){
   if(lmCurrent)lmBackToGrid();else lmClose();}});
 addEventListener('resize',()=>{
  if(!lmRenderer||!lmCurrent)return;
  const sz=lmStageSize();lmRenderer.setSize(sz[0],sz[1]);
  if(lmCamera){lmCamera.aspect=sz[0]/sz[1];lmCamera.updateProjectionMatrix();}});
 window.__lmOpen=lmOpen;
 window.__lmOpenSingle=lmOpenSingle;
})();


/* ---------- 首页左栏：单列城市行 + 整城微缩固定图（2026-12-25 再改版） ----------
 * 左栏十座城市单列（一行一座、共十行），每行右侧放一张该城的整
 * 城微缩模型固定图（assets/citymini-<城市索引>.png）：图片离线由
 * 沙盘微缩模型逐城渲好（与城市总览成图同一口径），去掉蓝色圆盘
 * 底、透明底，运行时不再现渲——早先「每行 5 张地标小图叠卡＋后
 * 台逐张现渲」的整套逻辑（top5 取图、等待就绪轮询、逐张渲染队
 * 列、点图聚焦衔接）已随本次改版删除，沙盘地标模块为左栏开的
 * window.__lmThumbURL 出口一并撤除。图片绝对定位、尺寸先占位
 * 定死（样式见 index.html 的 .citymini），加载前后行高与位置分
 * 毫不动。点行（含点图，事件冒泡到行按钮）一律走卡片原有的
 * window.openCity 进城。 */
(function(){
 const list=document.getElementById('clist');if(!list)return;
 const rows=Array.prototype.slice.call(list.querySelectorAll('.crow'));
 if(!rows.length)return;
 rows.forEach(row=>{
  const ci=+row.dataset.i;
  const img=document.createElement('img');
  img.className='citymini';
  img.src='assets/citymini-'+ci+'.png';
  img.alt=(CITY_META[ci]?CITY_META[ci].name:'')+' 微缩模型';
  img.title=img.alt;img.decoding='async';
  row.appendChild(img);});
})();
