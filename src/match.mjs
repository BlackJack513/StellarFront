import { initial, step } from '#engine';
import rules from '#rules' with {type:'json'};

export function snapshot(state) {
  const {events, nextId, ...publicState} = state;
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
      ![names?.A,names?.B].every(n=>typeof n==='string' && n.length<=40))
    throw new Error('回放格式或版本不匹配');
  const states = [initial(seed)];
  for (const batch of orders) {
    if (!Array.isArray(batch?.A) || !Array.isArray(batch?.B)) throw new Error('指令格式错误');
    states.push(step(states.at(-1),batch));
  }
  const actual=states.at(-1).result;
  if (!actual || actual.winner!==result?.winner || actual.reason!==result?.reason)
    throw new Error('回放不完整或裁决不一致');
  return {states,record};
}
