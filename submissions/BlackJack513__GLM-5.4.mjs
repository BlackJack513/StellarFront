// Stellar Front 参赛作品：BlackJack513__GLM-5.4
// 思路：按可见在途舰队精确计算威胁并优先防守；用"到达兵力"而非出发兵力核算成本；
// 余兵以驻留为主、成批前送，避免小舰队逐跳折损；战略星球产能仅 1，是零成本的前线集结点；
// 扩张、夺点、进攻按 (所需兵力 + 2×航时) / 价值 统一排序。
import { duration, remaining, fighting } from '#engine';

const RATE = 0.02;           // travel.lossPercentPerTurn / 100
const OFF = 100;             // travel.fixedLossPerTurn / RATE
const INF = 1e9;
const BATCH = 40;            // 前送的最小批量
const HOP = 60;              // 中继一跳的最小批量

// 使 floor(remaining(n, turns)) >= need 的最小出发兵力
function cost(need, turns) {
  if (need < 1) need = 1;
  let n = Math.max(1, Math.ceil((need + OFF) / Math.pow(1 - RATE, turns) - OFF));
  while (Math.floor(remaining(n, turns)) < need) n++;
  return n;
}

const parkCap = p => p.homeOf ? 25 : p.kind === 'objective' ? INF
  : p.baseProduction >= 8 ? 30 : 40;
const defCap = p => (p.homeOf || p.kind === 'objective') ? INF
  : p.baseProduction >= 8 ? 120 : p.baseProduction >= 5 ? 70 : 40;

function decide(state, side, D) {
  const enemy = side === 'A' ? 'B' : 'A';
  const P = state.planets, n = P.length;
  const home = P.find(p => p.homeOf === side);
  const objectives = P.filter(p => p.kind === 'objective');
  const inE = new Float64Array(n), inO = new Float64Array(n);
  for (const f of state.flights) {
    const a = Math.floor(remaining(f.initial, f.duration));
    if (f.side === side) inO[f.to] += a; else inE[f.to] += a;
  }
  const orders = [], avail = new Float64Array(n);
  const send = (from, to, ships) => {
    ships = Math.min(Math.floor(ships), Math.floor(avail[from]));
    if (ships < 1) return 0;
    const a = Math.floor(remaining(ships, D[from][to]));
    if (a < 1) return 0;
    orders.push({ from, to, ships });
    avail[from] -= ships;
    inO[to] += a;
    return a;
  };

  // 1. 防守评估：每颗己方星球的可见净威胁与可调兵力
  const mine = [], held = [], requests = [];
  let homeKeep = 20;
  for (const q of P) {
    if (q.owner === enemy && D[q.id][home.id] <= 4) {
      homeKeep += Math.floor(remaining(q.forces[enemy], D[q.id][home.id])) * 0.3;
    }
  }
  for (const p of P) {
    if (p.owner !== side) continue;
    mine.push(p);
    if (p.kind === 'objective') held.push(p);
    const g = p.forces[side], engaged = p.forces[enemy];
    const keep = p.homeOf ? homeKeep : p.kind === 'objective' ? 20 : 1;
    const margin = p.homeOf ? 12 : p.kind === 'objective' ? 10 : 4;
    const threat = engaged + inE[p.id];
    const need = threat > 0 ? threat + margin - g - inO[p.id] : 0;
    const cap = defCap(p), doomed = need > cap;
    if (need > 0 && !doomed) {
      requests.push({ t: p, need, prio: p.homeOf ? 0 : p.kind === 'objective' ? 1 : p.baseProduction >= 8 ? 2 : 3 });
    }
    if (fighting(p)) continue;
    if (doomed) avail[p.id] = Math.max(0, g - 1);          // 守不住：撤离
    else avail[p.id] = Math.max(0, g - keep - Math.max(0, need));
  }

  requests.sort((a, b) => a.prio - b.prio || a.need - b.need);
  for (const r of requests) {
    const t = r.t;
    const srcs = mine.filter(q => q.id !== t.id && avail[q.id] >= 1)
      .sort((a, b) => D[a.id][t.id] - D[b.id][t.id]);
    for (const q of srcs) {
      const d = D[q.id][t.id], have = Math.floor(remaining(avail[q.id], d));
      if (have < 1 || have < avail[q.id] * 0.3) continue;      // 折损过高的增援不出动
      r.need -= send(q.id, t.id, have >= r.need ? cost(r.need, d) : avail[q.id]);
      if (r.need <= 0) break;
    }
  }

  // 2. 扩张、夺点与进攻：统一排序；来源按航时编组，合力足够才出手
  const tasks = [];
  const growth = q => q.baseProduction / (1 + q.forces[q.owner] / 100);
  const escore = state.scores[enemy] || 0;
  const nearest = t => mine.reduce((m, q) => Math.min(m, D[q.id][t.id]), INF);
  for (const q of P) {
    const d0 = nearest(q);
    if (q.owner === null) {
      const need = q.forces.N + q.forces[enemy] + inE[q.id] - q.forces[side] - inO[q.id] + 3;
      if (need < 1) continue;
      const value = q.kind === 'objective'
        ? (state.turn < 24 ? 3 : 9) + (held.length < 2 && state.turn >= 24 ? 5 : 0) + escore / 8
        : q.baseProduction * 1.5;
      tasks.push({ t: q, need, pr: (cost(need, d0) + 2 * d0) / value, limit: 0, tol: 1 });
    } else if (q.owner === enemy) {
      const isHome = q.homeOf === enemy, isObj = q.kind === 'objective';
      let need = q.forces[enemy] + inE[q.id] - q.forces[side] - inO[q.id] + 10 + growth(q) * d0;
      const value = isHome ? 100
        : isObj ? (held.length < 2 ? 12 : 4) + escore / 5 : q.baseProduction + 3;
      if (isHome) need *= 1.3;
      if (!isHome && !isObj && need > 110) continue;        // 远程强攻不划算
      tasks.push({ t: q, need, pr: (cost(need, d0) + 2 * d0) / value, limit: 1, tol: 0 });
    }
  }
  tasks.sort((a, b) => a.pr - b.pr);
  for (const k of tasks) {
    const t = k.t, cands = [];
    for (const q of mine) {
      if (q.id === t.id) continue;
      let l = avail[q.id];
      if (k.limit === 1) l -= q.kind === 'objective' || q.homeOf ? 35 : 5;   // 进攻不抽空前线
      if (l < 1) continue;
      const d = D[q.id][t.id], a = Math.floor(remaining(l, d));
      if (a >= 1 && a >= l * 0.5) cands.push({ q, l, a, d });   // 只接受到达率过半的来源
    }
    cands.sort((x, y) => y.a - x.a);
    const byD = cands.slice().sort((x, y) => x.d - y.d);
    let start = 0;
    while (start < byD.length) {
      let sum = 0, end = start, d0 = byD[start].d;
      while (end < byD.length && byD[end].d <= d0 + k.tol) sum += byD[end++].a;
      if (sum >= k.need) {
        const group = byD.slice(start, end).sort((x, y) => y.a - x.a);
        start = end;
        let left = k.need;
        for (const c of group) {
          if (left <= 0) break;
          left -= send(c.q.id, t.id, c.a >= left ? cost(left, c.d) : c.l);
        }
        break;
      }
      start = end;
    }
  }

  // 3. 余兵前送：超过驻留上限的部分成批送往最近的己方战略星球；否则就地驻留
  for (const p of mine) {
    const batch = avail[p.id] - Math.min(avail[p.id], parkCap(p));
    if (batch < BATCH) continue;
    let dest = null;
    for (const o of held) {
      if (D[p.id][o.id] <= 10 && (!dest || D[p.id][o.id] < D[p.id][dest.id])) dest = o;
    }
    if (!dest) {
      // 没有可直达的战略星球：向最接近战略点的己方星球中继一跳
      const front = objectives.reduce((b, o) => !b || D[home.id][o.id] < D[home.id][b.id] ? o : b, null);
      const dp = D[p.id][front.id];
      for (const q of mine) {
        const d = D[p.id][q.id];
        if (q.id === p.id || d > 3 || D[q.id][front.id] >= dp || parkCap(q) === INF) continue;
        if (!dest || D[q.id][front.id] < D[dest.id][front.id]) dest = q;
      }
      if (dest && batch < HOP) continue;
    }
    if (dest) send(p.id, dest.id, batch);
  }
  return orders;
}

export default function create() {
  let cache = null;
  return (state, side) => {
    try {
      const P = state.planets;
      if (!cache || cache.seed !== state.seed || cache.n !== P.length) {
        cache = { seed: state.seed, n: P.length, D: P.map(p => P.map(q => duration(p, q))) };
      }
      return decide(state, side, cache.D);
    } catch (error) {
      return [];
    }
  };
}
