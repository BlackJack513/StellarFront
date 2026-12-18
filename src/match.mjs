import { initial, step } from '#engine';
import rules from '#rules' with {type:'json'};
import policy from '#policy' with {type:'json'};

// Use the same cumulative penalties for live matches and command-only replays.
export function adjudicate(state,batch,faults) {
  const next=step(state,batch);
  const lost=[];
  for(const side of ['A','B']) {
    const error=batch.errors?.[side];
    if(!error)continue;
    if(batch[side].length || ![...policy.penalties.turnErrors,'memory'].includes(error))
      throw new Error('无效判罚记录');
    next.events.push({type:'invalid',side,reason:error});
    if(error==='memory'||++faults[side]>=policy.penalties.turnErrorsToForfeitPerGame)lost.push(side);
  }
  if(lost.length) next.result={winner:lost.length===2?null:lost[0]==='A'?'B':'A',
    reason:lost.length===2?'doubleForfeit':'forfeit'};
  return next;
}

export function snapshot(state) {
  const {events, ...publicState} = state;
  return structuredClone(publicState);
}

export function simulate(seed, players, names) {
  const states = [initial(seed)];
  const orders = [];
  while (!states.at(-1).result) {
    const current = states.at(-1);
    const batch = {};
    for (const side of ['A','B']) {
      batch[side] = structuredClone(players[side](snapshot(current),side));
      if (!Array.isArray(batch[side])) throw new Error('AI 必须返回指令数组');
    }
    orders.push(batch);
    states.push(step(current,batch));
  }
  const record = {version:rules.version,seed,names,orders,result:states.at(-1).result};
  return {states,record};
}

// Replays contain data only. Never load a policy supplied by a replay.
export function replay(record) {
  const {version,seed,orders,names,result} = record;
  if (version!==rules.version || !Array.isArray(orders) || orders.length>rules.match.turnLimit ||
      ![names?.A,names?.B].every(n=>typeof n==='string' && n.length<=policy.botName.maxLength))
    throw new Error('回放格式或版本不匹配');
  const states = [initial(seed)];
  const faults={A:0,B:0};
  for (const batch of orders) {
    if (!Array.isArray(batch?.A) || !Array.isArray(batch?.B)) throw new Error('指令格式错误');
    states.push(adjudicate(states.at(-1),batch,faults));
  }
  const actual=states.at(-1).result;
  if (!actual || actual.winner!==result?.winner || actual.reason!==result?.reason)
    throw new Error('回放不完整或裁决不一致');
  return {states,record};
}

export function decodeOrders(output) {
  try {
    const rows=JSON.parse(output);
    if(!Array.isArray(rows))throw new Error();
    return {orders:rows.map(row=>{
      const [from,to,ships]=Array.isArray(row)?row.map(n=>Number.isSafeInteger(n)?n:null):[];
      return {from,to,ships};
    })};
  } catch {return {error:'invalidResponse'}}
}

// Browser workers and CLI processes both use the official adjudicator.
export async function playMatch(seed,players,names,{signal,onTurn}={}) {
  try {
    let state=initial(seed);
    const orders=[], faults={A:0,B:0};
    while (!state.result) {
      signal?.throwIfAborted();
      const input=JSON.stringify(snapshot(state));
      const [A,B]=await Promise.all(players.map((player,i)=>player.decide(input,i?'B':'A')));
      const batch={A:A.orders??[],B:B.orders??[]};
      if(A.error||B.error)batch.errors={A:A.error??null,B:B.error??null};
      orders.push(batch);
      state=adjudicate(state,batch,faults);
      onTurn?.(state.turn);
    }
    return {version:rules.version,seed,names,orders,result:state.result};
  } finally {for(const p of players)p.close()}
}
