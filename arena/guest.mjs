// Each guest process receives only its own strategy. The VM has no Node bindings.
import {getQuickJS} from 'quickjs-emscripten';
import policy from '../docs/parameters/competition-v1.json' with {type:'json'};
import {performance} from 'node:perf_hooks';

const qjs=await getQuickJS();
const limits=policy.runtime;
let context, decision, deadline, expired;

function take(result) {
  if (!result.error) return result.value;
  const error=result.error;
  try {
    if (expired) throw new Error('timeout');
    // Keep errors inside the guest. Never transfer its objects, stack or messages.
    const text=context.getString(error);
    if (/out of memory/i.test(text)) throw new Error('memory');
    throw new Error('exception');
  } finally { error.dispose() }
}

function boot({source,api}) {
  context=qjs.newContext();
  const runtime=context.runtime;
  runtime.setMemoryLimit(limits.memoryMB*1024*1024);
  runtime.setMaxStackSize(512*1024);
  runtime.setInterruptHandler(()=>expired ||= performance.now()>=deadline);
  runtime.setModuleLoader(name=>{
    if (name==='#engine') return api;
    if (name==='entry') return source;
    throw new Error('module unavailable');
  });
  const module=take(context.evalCode(`
    import create from 'entry';
    const decide=create();
    if (typeof decide!=='function') throw Error('expected a decision function');
    export default function invoke(input,side) {
      const orders=decide(JSON.parse(input),side);
      if (!Array.isArray(orders)) return '';
      // Only numeric command fields can leave the interpreter.
      return JSON.stringify(orders.map(o=>[o?.from,o?.to,o?.ships].map(
        v=>Number.isSafeInteger(v)?v:null)));
    }
  `,'bridge.mjs',{type:'module'}));
  try {decision=context.getProp(module,'default')} finally {module.dispose()}
}

function invoke({input,side}) {
  const state=context.newString(input),team=context.newString(side);
  try {
    const result=take(context.callFunction(decision,context.undefined,state,team));
    try {return context.getString(result)} finally {result.dispose()}
  } finally {state.dispose();team.dispose()}
}

process.on('message',msg=>{
  expired=false;
  deadline=performance.now()+limits.turnTimeMs;
  try {
    if (!decision) boot(msg);
    const output=invoke(msg);
    if (expired || performance.now()>=deadline) process.send({error:'timeout'});
    else if (!output) process.send({error:'invalidResponse'});
    else process.send({output});
  } catch(e) {
    const error=expired?'timeout':e.message==='memory'?'memory':'exception';
    process.send({error});
  }
});
process.send({ready:true});
