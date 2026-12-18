import {bot,labels} from '#bots';
import {decodeOrders,playMatch,replay} from '#match';
import policy from '#policy' with {type:'json'};

const {sources,worker,api}=JSON.parse(document.getElementById('community').textContent);
export const submitted=Object.keys(sources);
export const roster={...labels,...Object.fromEntries(submitted.map(name=>[name,name]))};

function participant(id,signal){
  if(Object.hasOwn(labels,id)){
    const decide=bot(id);
    return {decide:(input,side)=>({orders:decide(JSON.parse(input),side)}),close(){}};
  }
  if(!Object.hasOwn(sources,id))throw new Error('找不到投稿 Bot');
  let guest,url,cancelPending;
  function close(){
    cancelPending?.();
    guest?.terminate();
    guest=undefined;
    if(url)URL.revokeObjectURL(url);
    url=undefined;
  }
  function receive(starting){
    return new Promise((resolve,reject)=>{
      const abort=()=>finish(null,signal.reason);
      cancelPending=()=>finish(null,new Error('推演已终止'));
      const timeout=starting?10000:policy.runtime.turnTimeMs+250;
      const timer=setTimeout(()=>finish({error:'timeout'}),timeout);
      function finish(value,error){
        cancelPending=undefined;
        clearTimeout(timer);
        signal.removeEventListener('abort',abort);
        guest.onmessage=guest.onerror=null;
        if(error)reject(error);
        else if(starting&&!value.ready)reject(new Error('无法启动投稿运行环境，请使用新版浏览器重试'));
        else resolve(value);
      }
      signal.addEventListener('abort',abort,{once:true});
      guest.onmessage=e=>finish(e.data);
      guest.onerror=()=>finish({error:'exception'});
    });
  }
  async function decide(input,side){
    const first=!guest;
    if(first){
      url=URL.createObjectURL(new Blob([worker],{type:'text/javascript'}));
      guest=new Worker(url);
      await receive(true);
    }
    guest.postMessage(first?{input,side,source:sources[id],api}:{input,side});
    const reply=await receive(false);
    if(!reply.error)return decodeOrders(reply.output);
    if(reply.error!=='invalidResponse')close();
    return reply;
  }
  return {decide,close};
}

export async function runCommunity(seed,a,b,options){
  const players=[a,b].map(id=>participant(id,options.signal));
  const names={A:roster[a],B:roster[b]};
  return replay(await playMatch(seed,players,names,options));
}
