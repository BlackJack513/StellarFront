import {fork} from 'node:child_process';
import {api} from './engine-api.mjs';
import {fileURLToPath} from 'node:url';
import {labels,bot} from '#bots';
import {playMatch,decodeOrders} from '#match';
import policy from '../docs/parameters/competition-v1.json' with {type:'json'};

const path=relative=>fileURLToPath(new URL(relative,import.meta.url));
const options=['--permission','--no-warnings',
  ...['../node_modules','guest.mjs','guest-vm.mjs','../docs/parameters/competition-v1.json','../package.json']
    .map(relative=>'--allow-fs-read='+path(relative))];

function spawnGuest() {
  const child=fork(path('guest.mjs'),[],{
    execArgv:options,env:{},stdio:['ignore','ignore','ignore','ipc'],windowsHide:true
  });
  const ready=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{child.kill();reject(new Error('隔离进程启动超时'))},10000);
    child.once('message',()=>{clearTimeout(timer);resolve()});
    child.once('error',reject);
    child.once('exit',()=>{clearTimeout(timer);reject(new Error('隔离进程启动失败'))});
  });
  return {child,ready};
}

export function sandbox(source) {
  let guest;
  function close() {
    guest?.child.kill();
    guest=undefined;
  }
  async function decide(input,side) {
    const first=!guest;
    if (first) guest=spawnGuest();
    await guest.ready;
    const {child}=guest;
    const message=first?{input,side,api,source}:{input,side};
    const reply=await new Promise(resolve=>{
      // The VM checks a 100 ms deadline. A separate watchdog covers blocking native operations.
      const timer=setTimeout(()=>finish({error:'timeout'}),policy.runtime.turnTimeMs+25);
      const crash=()=>finish({error:'exception'});
      function finish(value) {
        clearTimeout(timer);
        child.off('message',finish);child.off('exit',crash);child.off('error',crash);
        resolve(value);
      }
      child.once('exit',crash);child.once('error',crash);child.once('message',finish);
      child.send(message,err=>{if(err)crash()});
    });
    if (reply.error) {
      if(reply.error!=='invalidResponse') close();
      return reply;
    }
    return decodeOrders(reply.output);
  }
  return {decide,close};
}

function participant(spec) {
  if (!spec.official) return sandbox(spec.source);
  const decide=bot(spec.official);
  return {decide:(input,side)=>({orders:decide(JSON.parse(input),side)}),close(){}};
}

export async function compete(seed,a,b,{signal}={}) {
  const names={A:a.name??labels[a.official],B:b.name??labels[b.official]};
  return playMatch(seed,[participant(a),participant(b)],names,{signal});
}
