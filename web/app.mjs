import rules from '#rules' with {type:'json'};
import {stats, remaining, growth} from '#engine';
import {bot, labels} from '#bots';
import {simulate,replay} from '#match';
import {createView} from '#view';
import {submitted,roster,runCommunity} from '#community';

const $=id=>document.getElementById(id);
const icons={
  share:'M10 14l4-4M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',
  plus:'M12 4v16M4 12h16',close:'M5 5l14 14M19 5L5 19',
  upload:'M4 15v5h16v-5M12 16V3m-6 6 6-6 6 6',
  download:'M4 15v5h16v-5M12 3v13m-6-6 6 6 6-6',
  first:'M5 5v14m13-14L8 12l10 7z',last:'M19 5v14M6 5l10 7-10 7z',
  prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',
  play:'M6 4l13 8L6 20z',pause:'M6 5h4v14H6zM14 5h4v14h-4z',
  chart:'M4 20V10h3v10zM11 20V4h3v16zM18 20V8h3v12z',
  log:'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
  target:'M12 1v5m0 12v5M1 12h5m12 0h5M12 4a8 8 0 1 1 0 16 8 8 0 1 1 0-16M12 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6'
};
function icon(key){
  const fill=['play','pause'].includes(key)?'currentColor':'none';
  return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="'+fill+'"><path d="'+icons[key]+'"/></svg>';
}
for(const el of document.querySelectorAll('i[data-icon]')) el.innerHTML=icon(el.dataset.icon);
const sideName=s=>s==='A'?'蓝方':s==='B'?'红方':'中立';
const tone=s=>s==='A'?'blue':s==='B'?'red':'';
const title=p=>['蓝方母星','红方母星','上战略点','中战略点','下战略点'][p.id]??'星球 #'+p.id;
const reasons={forfeit:'对手判负',doubleForfeit:'双方同时判负',home:'摧毁敌方母星',bothHomes:'双方母星同时陷落',score:'战略积分达标',
  'limit-score':'回合上限 · 积分领先','limit-capacity':'回合上限 · 产能领先',
  'limit-ships':'回合上限 · 兵力领先',draw:'回合上限 · 各项持平'};
const presetSeeds=[71000,60442,28607,26708];
const paint=createView($('field'),selectPlanet);
const goal=rules.match.winningScore;
$('goal').textContent=goal+' 分获胜';
let states,record,matchUrl,pos=0,selection=3,playing=false,fraction=0,lastFrame=0,frame,noticeTimer;
function notify(msg) {
  clearTimeout(noticeTimer);
  $('notice').textContent=msg;$('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,3500);
}
function selectPlanet(i){
  selection=i;$('planet').value=String(i);
  inspect();draw();
}
function inspect(){
  const s=states[pos],p=s.planets[selection];
  const arrived=s.flights.filter(f=>f.to===selection)
    .sort((a,b)=>(a.duration-a.elapsed)-(b.duration-b.elapsed));
  $('owner').className=tone(p.owner);
  $('owner').textContent=sideName(p.owner)+(p.loss?' · 交火':'');
  const incoming=arrived.map(f=>{
    const count=Math.floor(remaining(f.initial,f.duration));
    return '<span class="'+tone(f.side)+'">'+sideName(f.side)+' #'+f.from+' · '+(f.duration-f.elapsed)+' 回合后'+
      (count?'抵达 '+count+' 艘':'耗尽')+'</span>';
  }).join('');
  const defenders=p.forces.A+p.forces.B+p.forces.N;
  const lines=p.loss?'本回合各损失 '+p.loss+' · 蓝 '+p.forces.A+' / 红 '+p.forces.B+' / 中立 '+p.forces.N:
    (arrived.length?'在途舰队 '+arrived.length+' 支':'暂无舰队飞往此处');
  $('details').innerHTML='<div class="numbers"><span>驻军<b>'+defenders+
    '</b></span><span>基础产量<b>'+p.baseProduction+'</b></span><span>当前产量<b>'+
    (!p.owner||p.loss?'0':growth(p).toFixed(1))+'</b></span></div><div class="sub">'+lines+
    '</div><div class="arrivals">'+incoming+'</div>';
}
function eventText(e,planets){
  const target=planets[e.to??e.id];
  switch(e.type) {
    case 'capture':return e.side?'占领'+title(target):title(target)+' 恢复中立';
    case 'battle':return title(target)+' 交火，各损失 '+e.loss;
    case 'launch':return '#'+e.from+' → #'+e.to+' 派遣 '+e.ships+' 艘';
    case 'arrival':return e.ships+' 艘抵达'+title(target);
    case 'spent':return '前往 #'+e.to+' 的舰队耗尽';
    case 'invalid':return '指令无效 · '+({memory:'内存超限',timeout:'超时',invalidResponse:'返回格式',exception:'运行异常',amount:'数量',reserve:'驻军不足',battle:'交战中',origin:'出发点',target:'目标',format:'格式'}[e.reason]);
  }
}
function renderLog(){
  const filter=$('filter').value,log=$('log'),entries=[];
  for(let i=pos;i>=0 && entries.length<50;i--){
    const state=states[i];
    for(const e of [...state.events].reverse()){
      if(filter==='key'?!['capture','invalid'].includes(e.type):filter!=='all'&&e.type!==filter)continue;
      const btn=document.createElement('button');
      btn.innerHTML='<time>'+String(i).padStart(3,'0')+'</time>'+
        (e.side?'<span class="'+tone(e.side)+'">'+sideName(e.side)+'</span>':'')+eventText(e,state.planets);
      btn.onclick=()=>{seek(i);selectPlanet(e.to??e.id??e.from??selection)};
      entries.push(btn);
      if(entries.length>=50)break;
    }
  }
  log.replaceChildren(...entries);
  if(!entries.length)log.textContent=pos?'暂无相关事件':'双方已就位';
}
function draw(){paint(states[pos],states[pos+1],fraction,selection)}
function render(){
  const state=states[pos];
  $('turn').textContent='回合 '+String(pos).padStart(3,'0');
  $('scrub').value=pos;
  $('time').textContent=pos+' / '+(states.length-1);
  $('prev').disabled=$('first').disabled=pos===0;
  $('next').disabled=$('last').disabled=!!state.result;
  const a=stats(state,'A'),b=stats(state,'B');
  for(const side of ['A','B']){
    $('score'+side).textContent=state.scores[side];
    $('bar'+side).value=state.scores[side];
  }
  $('gems').innerHTML=state.planets.filter(p=>p.kind==='objective')
    .map(p=>'<span class="'+tone(p.owner)+'" title="'+title(p)+' · '+sideName(p.owner)+'" style="background:'+(p.owner?'currentColor':'transparent')+'"></span>').join('');
  $('stats').innerHTML=[['count','控制星球'],['ships','总兵力'],['capacity','基础产能']].map(([key,label])=>
    '<div class="statrow"><b class="blue">'+Math.floor(a[key])+'</b><span>'+label+
    '</span><b class="red">'+Math.floor(b[key])+'</b></div><div class="split"><div class="blue" style="flex:'+a[key]+
    '"></div><div class="red" style="flex:'+b[key]+'"></div></div>').join('');
  $('verdict').hidden=!state.result;
  if(state.result){
    const {winner,reason}=state.result;
    $('verdict').className=tone(winner);
    $('verdict').textContent=(winner?sideName(winner)+'胜利':'平局')+' · '+reasons[reason];
  }
  inspect();renderLog();draw();
}
function setPlaying(value){
  cancelAnimationFrame(frame);
  playing=value;
  $('play').innerHTML='<i>'+icon(playing?'pause':'play')+'</i>';
  $('play').setAttribute('aria-label',playing?'暂停':'播放');
  if(playing){
    if(pos===states.length-1){pos=0;fraction=0;render()}
    lastFrame=performance.now();frame=requestAnimationFrame(tick);
  }
}
function tick(now){
  fraction+=Math.min(150,now-lastFrame)*parseFloat($('speed').value)/800;
  lastFrame=now;
  if(fraction>=1){
    pos=Math.min(states.length-1,pos+Math.floor(fraction));fraction%=1;
    if(states[pos].result){fraction=0;setPlaying(false)}
    render();
  }else draw();
  if(playing)frame=requestAnimationFrame(tick);
}
function seek(n){
  setPlaying(false);fraction=0;
  pos=Math.min(states.length-1,Math.max(0,n));render();
}
function install(game,turn=0){
  ({states,record}=game);
  $('share').hidden=true;
  $('seed').textContent='SEED '+record.seed;
  $('seedInput').value=record.seed;
  $('scrub').max=states.length-1;
  selection=3;
  $('planet').replaceChildren(...states[0].planets.map(p=>new Option(title(p),String(p.id))));
  $('planet').value=String(selection);
  for(const side of ['A','B']){
    const el=$('name'+side),name=record.names[side];
    el.textContent=el.title=name;
    const split=name.indexOf('__');
    el.classList.toggle('submitted',split>0);
    if(split>0){
      const model=document.createElement('span');
      model.textContent=name.slice(split);
      el.replaceChildren(name.slice(0,split),model);
    }
    $('bar'+side).max=goal;
  }
  seek(turn);
}
async function start(turn=0){
  const a=$('playerA').value,b=$('playerB').value;
  const seed=Number($('seedInput').value);
  if(Object.hasOwn(labels,a)&&Object.hasOwn(labels,b)){
    install(simulate(seed,{A:bot(a),B:bot(b)},{A:labels[a],B:labels[b]}),turn);
  }else{
    const controller=new AbortController(),dialog=$('computing');
    $('progress').textContent='正在启动投稿 Bot…';
    $('cancel').onclick=()=>controller.abort();
    dialog.oncancel=e=>{e.preventDefault();controller.abort()};
    dialog.showModal();
    try{
      const game=await runCommunity(seed,a,b,{signal:controller.signal,onTurn:n=>{
        if(n===1||n%5===0)$('progress').textContent='已结算 '+n+' 回合';
      }});
      install(game,turn);
    }finally{dialog.close()}
  }
  if(location.protocol==='https:' || location.protocol==='http:'){
    matchUrl=new URL(location.pathname,location.origin);
    matchUrl.search=new URLSearchParams({a,b,seed:record.seed});
    $('share').hidden=false;
  }
}
$('share').onclick=async()=>{
  matchUrl.searchParams.set('turn',pos);
  const url=matchUrl.href;
  try{await navigator.clipboard.writeText(url);notify('已复制当前回合链接')}
  catch{window.prompt('复制当前回合链接',url)}
};
$('first').onclick=()=>seek(0);
$('prev').onclick=()=>seek(pos-1);
$('next').onclick=()=>seek(pos+1);
$('last').onclick=()=>seek(states.length-1);
$('play').onclick=()=>setPlaying(!playing);
$('scrub').oninput=e=>seek(Number(e.target.value));
$('planet').onchange=e=>selectPlanet(Number(e.target.value));
$('filter').onchange=renderLog;
$('new').onclick=()=>{setPlaying(false);$('setup').showModal()};
$('close').onclick=()=>$('setup').close();
$('random').onclick=()=>$('seedInput').value=Math.floor(Math.random()*2**32);
$('form').onsubmit=async e=>{
  e.preventDefault();
  $('setup').close();
  try {await start();setPlaying(true)}
  catch(error){
    if(error.name==='AbortError')$('setup').showModal();
    else notify(error.message);
  }
};
$('save').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}));
  link.download='stellar-front-'+record.seed+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('load').onclick=()=>{setPlaying(false);$('file').click()};
$('file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    install(replay(JSON.parse(await file.text())));
    notify('回放已载入，裁决一致');
  }catch{notify('回放无效，请检查文件、版本或裁决结果')}
  e.target.value='';
};
document.addEventListener('keydown',e=>{
  if($('setup').open || $('computing').open || ['INPUT','SELECT'].includes(e.target.tagName))return;
  if(e.code==='Space'){e.preventDefault();setPlaying(!playing)}
  if(e.key==='ArrowLeft')seek(pos-1);
  if(e.key==='ArrowRight')seek(pos+1);
});
for(const seed of presetSeeds){
  const b=document.createElement('button');b.type='button';b.textContent=seed;
  b.onclick=()=>$('seedInput').value=seed;$('presets').append(b);
}
function picker(side,initial){
  const select=$('player'+side);
  const buttons=[];
  for(const [label,ids] of [['官方陪练',Object.keys(labels)],['用户投稿',submitted]]){
    const group=document.createElement('optgroup');
    group.label=label;
    for(const id of ids)group.append(new Option(roster[id],id));
    select.append(group);
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label+' '+ids.length;
    button.disabled=!ids.length;
    let last=ids[0];
    button.onclick=()=>choose(last);
    $('groups'+side).append(button);
    buttons.push(id=>{
      const active=ids.includes(id);
      button.setAttribute('aria-pressed',String(active));
      if(active)last=id;
    });
  }
  function choose(id){
    select.value=id;
    select.title=roster[id];
    for(const sync of buttons)sync(id);
  }
  select.onchange=()=>choose(select.value);
  choose(initial);
  return choose;
}
const params=new URLSearchParams(location.search);
const validBot=id=>Object.hasOwn(roster,params.get(id));
const chooseA=picker('A','expand'),chooseB=picker('B','score');
$('swap').onclick=()=>{
  const a=$('playerA').value;
  chooseA($('playerB').value);chooseB(a);
};
const seed=params.get('seed'),turn=params.get('turn');
$('seedInput').value=/^\d{1,10}$/.test(seed)&&Number(seed)<=0xffffffff?seed:presetSeeds[0];
const sharedTurn=/^\d{1,4}$/.test(turn)&&Number(turn)<=rules.match.turnLimit;
// Keep a playable board behind the dialog if a shared simulation is cancelled.
const missing=['a','b'].some(id=>params.has(id)&&!validBot(id));
if(missing||['a','b'].some(id=>submitted.includes(params.get(id))))await start();
if(missing)notify('链接中的 Bot 未收录，已载入默认陪练');
else{
  if(validBot('a'))chooseA(params.get('a'));
  if(validBot('b'))chooseB(params.get('b'));
  try{
    await start(sharedTurn?Number(turn):0);
    if(!sharedTurn&&!matchMedia('(prefers-reduced-motion: reduce)').matches)setPlaying(true);
  }catch(error){
    if(error.name==='AbortError')$('setup').showModal();
    else notify(error.message);
  }
}
new ResizeObserver(draw).observe($('field'));
