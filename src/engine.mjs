import rules from '#rules' with { type: 'json' };
import { generate } from '#map';

const { combat, production, travel, match } = rules;
export const sides = Object.freeze(['A', 'B']);
const factions = [...sides, 'N'];
const round = n => Math.round(n * 1e9) / 1e9;
export const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const duration = (p, q) => Math.ceil(distance(p, q) / travel.speed);
export const fighting = p => factions.filter(k => p.forces[k] > 0).length > 1;
export const growth = p => p.baseProduction * production.halfRateGarrison /
  (production.halfRateGarrison + p.forces[p.owner ?? 'N']);

export function remaining(ships, steps) {
  const rate = travel.lossPercentPerTurn / 100;
  if (!rate) return Math.max(0, ships - steps * travel.fixedLossPerTurn);
  const offset = travel.fixedLossPerTurn / rate;
  return Math.max(0, round((ships + offset) * (1-rate) ** steps - offset));
}

export function initial(seed) {
  const planets = generate(seed).map(({ships, ...p}) => ({
    ...p, homeOf: p.owner, forces: { A: 0, B: 0, N: 0, [p.owner ?? 'N']: ships },
    carry: 0, loss: 0
  }));
  return {version:rules.version, seed, turn:0, planets, flights:[], scores:{A:0,B:0},
    nextId:1, result:null, events:[]};
}

export function stats(state, side) {
  let count = 0, capacity = 0, ships = 0, objectives = 0;
  for (const p of state.planets) {
    ships += p.forces[side];
    if (p.owner !== side) continue;
    count++;
    capacity += p.baseProduction;
    if (p.kind === 'objective') objectives++;
  }
  for (const f of state.flights) if (f.side === side) ships += f.ships;
  return {count, capacity, ships:round(ships), objectives, score:state.scores[side]};
}

function decideResult(state) {
  const fallen = state.planets.filter(p => p.homeOf && p.homeOf !== p.owner);
  const [a,b] = sides.map(side => stats(state,side));
  for (const [i,s] of [a,b].entries()) {
    if (s.objectives >= match.objectivesRequired) {
      s.score = state.scores[sides[i]] += match.pointsPerTurn;
    }
  }
  if (fallen.length === 2) return {winner:null, reason:'bothHomes'};
  if (fallen.length) return {winner:fallen[0].homeOf === 'A' ? 'B' : 'A', reason:'home'};
  for (const side of sides) {
    if (state.scores[side] >= match.winningScore) return {winner:side, reason:'score'};
  }
  if (state.turn < match.turnLimit) return null;
  for (const key of ['score','capacity','ships']) {
    if (a[key] !== b[key]) return {winner:a[key] > b[key] ? 'A':'B', reason:'limit-'+key};
  }
  return {winner:null, reason:'draw'};
}

// Validate the entire batch against the previous snapshot before mutating any garrison.
function ordersFor(state, side, orders, events) {
  const groups = new Map();
  if (!Array.isArray(orders)) {
    events.push({type:'invalid',side,reason:'format'});
    return [];
  }
  for (const order of orders) {
    const {from,to,ships} = order ?? {};
    const p = Number.isInteger(from) && state.planets[from];
    let reason;
    if (!p || p.owner !== side) reason = 'origin';
    else if (fighting(p)) reason = 'battle';
    else if (from === to || !Number.isInteger(to) || !state.planets[to]) reason = 'target';
    else if (!Number.isSafeInteger(ships) || ships <= 0) reason = 'amount';
    if (reason) {
      events.push({type:'invalid',side,reason,from:p ? from : null});
      continue;
    }
    if (!groups.has(from)) groups.set(from, []);
    groups.get(from).push({side,from,to,ships});
  }
  const accepted = [];
  for (const [from,list] of groups) {
    const sum = list.reduce((total,c) => total + c.ships,0);
    if (sum > state.planets[from].forces[side] - travel.minGarrison) {
      events.push({type:'invalid',side,from,reason:'reserve'});
    } else {
      for (const c of list) accepted.push(c);
    }
  }
  return accepted.sort((a,b) => a.from-b.from || a.to-b.to || a.ships-b.ships);
}

function resolvePlanet(p, events) {
  const active = factions.filter(side => p.forces[side] > 0);
  const before = p.owner;
  p.loss = 0;
  if (active.length > 1) {
    const min = Math.min(...active.map(k => p.forces[k]));
    p.loss = Math.min(min, combat.baseLoss + Math.ceil(min * combat.lossPercent / 100));
    for (const k of active) p.forces[k] -= p.loss;
    events.push({type:'battle',id:p.id,loss:p.loss,active});
  }
  const survivors = active.filter(k => p.forces[k] > 0);
  if (survivors.length === 1) p.owner = survivors[0] === 'N' ? null : survivors[0];
  else if (!survivors.length && p.loss) p.owner = null;
  // A contested neutral planet stays neutral, even after its own guard dies.
  if (before !== p.owner) {
    p.carry = 0;
    events.push({type:'capture',id:p.id,side:p.owner,before});
  }
  if (p.owner && !p.loss) {
    const total = round(p.carry + growth(p));
    p.forces[p.owner] += Math.floor(total);
    p.carry = round(total - Math.floor(total));
  }
}

export function step(state, orders = {}) {
  if (state.result) throw new Error('比赛已经结束');
  const events = [];
  const launches = sides.flatMap(side => ordersFor(state,side,orders[side] ?? [],events));
  const planets = state.planets.map(p => ({...p,forces:{...p.forces}}));
  const flights = [];
  const next = {...state,turn:state.turn+1,planets,flights,events,scores:{...state.scores}};
  const moving = [...state.flights];
  for (const command of launches) {
    const {side, from, to, ships} = command;
    planets[from].forces[side] -= ships;
    const f = {...command,id:next.nextId++, initial:ships, elapsed:0,
      duration:duration(planets[from],planets[to])};
    moving.push(f);
    events.push({type:'launch', ...f});
  }
  for (const f of moving) {
    const elapsed = f.elapsed + 1;
    const ships = remaining(f.initial,elapsed);
    if (ships <= 0 || (elapsed === f.duration && ships < 1)) {
      events.push({type:'spent',id:f.id,side:f.side,to:f.to});
    } else if (elapsed === f.duration) {
      planets[f.to].forces[f.side] += Math.floor(ships);
      events.push({type:'arrival',id:f.id,side:f.side,to:f.to,ships:Math.floor(ships)});
    } else flights.push({...f,elapsed,ships});
  }
  for (const p of planets) resolvePlanet(p,events);
  next.result = decideResult(next);
  return next;
}
