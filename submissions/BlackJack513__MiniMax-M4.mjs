// Stellar Front 参赛算法 · BlackJack513__MiniMax-M4
// 主线：经济优先扩张 → 控住 2 颗战略点累计 100 分。
// 只使用 JavaScript 标准库与官方 #engine 接口。
import { duration, remaining, fighting } from '#engine';

const TUNE = {
  projTurns: 18,
  horizon: 110,
  prodEff: 0.8,
  minRatio: 1.2,
  objValue: 900,
  objMature: 9,
  objMatureMin: 0.2,
  raidBonus: 1.0,
  homeGuard: 8,
  homeGuardReach: 0.45,
  objGuard: 20,
  guardRich: 6,
  guardMid: 4,
  guardLight: 2,
  fortifyBase: 36,
  pushMin: 999,          // 余兵前压阈值。实测该机制绕过价值评估、把兵力送去送死，故设大值关闭
  killHome: 4000,
  growthMargin: 1.0,
  minSend: 12,           // 低于此数的派遣不划算（航损吃掉大半）
  comboPenalty: 1.2,
  comboSpan: 99,         // 多源合算时允许的航程差
};

export default function create() {
  const memory = { turns: 0, dist: null, distBudget: 0 };
  return function decide(state, side) {
    try {
      return plan(state, side, memory, TUNE);
    } catch {
      return [];
    }
  };
}

const arrive = (ships, turns) => Math.floor(remaining(ships, turns));

// 至少派出多少艘，才能让抵达兵力 >= need。
// 航损公式 remaining(n,T) = (n+100)·0.98^T − 100 有闭式解，直接反解再微调，
// 避免二分搜索在 QuickJS 里反复调用 remaining。
function launchCost(need, turns) {
  if (need <= 0) return 0;
  const decay = 0.98 ** turns;
  let n = Math.ceil((need + 100) / decay - 100 - 1e-9);
  if (n < 1) n = 1;
  while (n > 1 && arrive(n - 1, turns) >= need) n--;
  while (arrive(n, turns) < need) n++;
  return n;
}

// 不追加新指令时，一颗星球未来 K 回合的归属与兵力。与裁判同构。
function project(p, arrivals, K) {
  const f = { A: p.forces.A, B: p.forces.B, N: p.forces.N };
  let owner = p.owner;
  let carry = p.carry || 0;
  const buckets = new Map();
  for (const a of arrivals) {
    let list = buckets.get(a.eta);
    if (!list) buckets.set(a.eta, list = []);
    list.push(a);
  }
  const origin = p.owner;
  let lostAt = 0;
  for (let t = 1; t <= K; t++) {
    const list = buckets.get(t);
    if (list) for (const a of list) f[a.side] += a.ships;
    const active = [];
    if (f.A > 0) active.push('A');
    if (f.B > 0) active.push('B');
    if (f.N > 0) active.push('N');
    let loss = 0;
    if (active.length > 1) {
      let S = Infinity;
      for (const k of active) if (f[k] < S) S = f[k];
      loss = Math.min(S, 10 + Math.ceil(S * 0.3));
      for (const k of active) f[k] -= loss;
    }
    const survivors = active.filter(k => f[k] > 0);
    const before = owner;
    if (survivors.length === 1) owner = survivors[0] === 'N' ? null : survivors[0];
    else if (!survivors.length && loss) owner = null;
    if (before !== owner) carry = 0;
    if (owner && !loss) {
      const total = carry + p.baseProduction * 100 / (100 + f[owner]);
      const whole = Math.floor(total);
      f[owner] += whole;
      carry = total - whole;
    }
    if (origin && owner !== origin && !lostAt) lostAt = t;
  }
  return { owner, forces: f, lostAt };
}

function plan(state, side, memory, K) {
  const foe = side === 'A' ? 'B' : 'A';
  const planets = state.planets;
  const n = planets.length;
  const turn = state.turn + 1;
  memory.turns = turn;

  // 开局快速通道：第 1 回合只有母星、局面简单，而 QuickJS 的模块编译与
  // 进程冷启动都计入这一回合的 100 ms 预算。直接挑最划算的近邻中立星，
  // 跳过完整推演，确保首回合不会超时（超时累计 3 次即判负）。
  if (turn === 1) return opening(planets, side, foe, K);

  // 航程矩阵：地图在一局内固定，按需惰性构建。
  // 首回合要同时承担 QuickJS 模块编译与进程冷启动开销，因此前几回合
  // 不做预热，只计算实际用到的条目，避免首回合超出 100 ms 预算。
  if (!memory.dist || memory.dist.length !== n * n) {
    memory.dist = new Array(n * n).fill(-1);
    memory.distBudget = 0;
  }
  const dist = memory.dist;
  const T2 = (a, b) => {
    const key = a * n + b;
    let v = dist[key];
    if (v < 0) { v = dist[key] = duration(planets[a], planets[b]); }
    return v;
  };
  // 第 6 回合起分批预热，把矩阵构建摊到多回合
  if (turn >= 6 && memory.distBudget < n * n) {
    const limit = Math.min(n * n, memory.distBudget + 300);
    for (let k = memory.distBudget; k < limit; k++) {
      if (dist[k] < 0) dist[k] = duration(planets[(k / n) | 0], planets[k % n]);
    }
    memory.distBudget = limit;
  }

  const inbound = new Array(n);
  for (let i = 0; i < n; i++) inbound[i] = { me: 0, foe: 0, foeEta: 99, list: [] };
  for (const f of state.flights) {
    const ships = arrive(f.initial, f.duration);
    if (ships <= 0) continue;
    const eta = f.duration - f.elapsed;
    const rec = inbound[f.to];
    if (f.side === side) rec.me += ships;
    else { rec.foe += ships; if (eta < rec.foeEta) rec.foeEta = eta; }
    rec.list.push({ eta, side: f.side, ships });
  }

  const proj = new Array(n);
  // 首回合无在途舰队，长窗口推演没有信息增量；用短窗口为冷启动留出余量
  const projTurns = turn <= 2 ? 6 : K.projTurns;
  for (let i = 0; i < n; i++) proj[i] = project(planets[i], inbound[i].list, projTurns);

  const mine = [], theirs = [], objectives = [];
  let myObjectives = 0, foeObjectives = 0;
  for (const p of planets) {
    if (p.kind === 'objective') {
      objectives.push(p);
      if (p.owner === side) myObjectives++;
      else if (p.owner === foe) foeObjectives++;
    }
    if (p.owner === side) mine.push(p);
    else if (p.owner === foe) theirs.push(p);
  }
  const myScore = state.scores[side], foeScore = state.scores[foe];
  const urgency = Math.min(2, Math.max(0, (foeScore - myScore) / 60) + (foeObjectives >= 2 ? 0.8 : 0));
  const maturity = Math.min(1, Math.max(K.objMatureMin, (mine.length - 3) / (K.objMature - 3)));
  const horizon = Math.max(20, Math.min(K.horizon, 1000 - turn));
  const prodValue = (p) => p.baseProduction * horizon * K.prodEff;
  const home = planets.find(p => p.homeOf === side);

  // 兵源
  const avail = new Array(n).fill(0);
  const sources = [];
  let pool = 0;
  for (const p of mine) {
    if (fighting(p)) continue;
    const force = p.forces[side];
    if (force < 2) continue;
    const guard = guardFor(p, side, foe, theirs, inbound[p.id], K, T2);
    const free = force - Math.max(1, guard);
    if (free < 1) continue;
    avail[p.id] = free;
    sources.push(p);
    pool += free;
  }
  let budget = pool;

  // 任务
  const jobs = [];
  for (const p of planets) {
    const pr = proj[p.id];
    if (p.owner === side) {
      if (!pr.lostAt) continue;
      const deficit = pr.forces[foe] + pr.forces.N + 1 - pr.forces[side];
      if (deficit <= 0) continue;
      const value = p.homeOf === side ? 100000
        : p.kind === 'objective' ? K.objValue * 4 * (1 + urgency)
        : prodValue(p) * 1.5;
      jobs.push({ to: p.id, need: deficit + 3, value, urgent: true, grows: 0 });
      continue;
    }
    const need = pr.forces[foe] + pr.forces.N + 1 - pr.forces[side];
    if (need <= 0) continue;
    let value;
    if (p.homeOf === foe) value = K.killHome;
    else if (p.kind === 'objective') value = myObjectives < 2 ? K.objValue * maturity * (1 + urgency) : K.objValue * 0.2;
    else if (p.owner === null) value = prodValue(p);
    else value = prodValue(p) * K.raidBonus;
    jobs.push({ to: p.id, need, value, urgent: false, grows: p.owner === foe ? p.baseProduction * K.growthMargin : 0 });
  }

  for (const p of objectives) {
    if (p.owner !== side) continue;
    const threat = threatTo(p, foe, theirs, T2);
    const want = Math.max(K.fortifyBase, Math.ceil(threat * 1.3));
    const have = p.forces[side] + inbound[p.id].me;
    if (have < want) jobs.push({ to: p.id, need: want - have, value: K.objValue * 1.5 * (1 + urgency) * maturity, urgent: false, grows: 0 });
  }

  // 评分：成本按"从最近兵源单独完成"估算
  const orders = [];
  for (const job of jobs) {
    let best = 99;
    for (const s of sources) {
      if (avail[s.id] < 1) continue;
      const T = T2(s.id, job.to);
      if (T < best) best = T;
    }
    if (best >= 99) { job.skip = true; continue; }
    job.T = best;
    job.effNeed = job.need + Math.ceil(job.grows * best);
    job.cost = launchCost(job.effNeed, best);
    job.ratio = job.value / Math.max(1, job.cost);
  }
  jobs.sort((a, b) => b.ratio - a.ratio);

  // 分配：优先单兵源集中投送（航损与兵力成正比，分散投送会成倍放大损耗）；
  // 单源不足时才多源合算，并按实际总派出量核算是否值得。
  for (const job of jobs) {
    if (job.skip) continue;
    if (!job.urgent && job.ratio < K.minRatio) continue;
    if (!job.urgent && job.cost > budget) continue;

    const ranked = [];
    for (const s of sources) {
      if (avail[s.id] < 1) continue;
      ranked.push({ s, T: T2(s.id, job.to) });
    }
    ranked.sort((a, b) => a.T - b.T);

    // 1) 找能单独完成任务的兵源：选"送达需求所需派出量"最少的
    let solo = null;
    for (const { s, T } of ranked) {
      const send = launchCost(job.effNeed, T);
      if (send <= avail[s.id]) {
        if (!solo || send < solo.send) solo = { s, T, send };
      }
    }
    if (solo) {
      orders.push({ from: solo.s.id, to: job.to, ships: solo.send });
      avail[solo.s.id] -= solo.send;
      if (!job.urgent) budget -= solo.send;
      continue;
    }

    // 2) 单源不足：合算。只用航程相近的兵源（远距离兵源航损成倍放大），
    //    并核算合计派出量是否值得。
    const near = ranked.filter(r => r.T <= ranked[0].T + K.comboSpan);
    let deliverable = 0;
    for (const { s, T } of near) deliverable += arrive(avail[s.id], T);
    if (deliverable < job.effNeed) continue;

    let need = job.effNeed;
    let spentHere = 0;
    for (const { s, T } of near) {
      if (need <= 0) break;
      const free = avail[s.id];
      const maxDeliver = arrive(free, T);
      if (maxDeliver < 1) continue;
      let send;
      if (maxDeliver <= need) {
        send = free;
        need -= maxDeliver;
      } else {
        send = Math.min(free, launchCost(need, T));
        need -= arrive(send, T);
      }
      if (send < K.minSend) continue; // 零碎派遣航损不划算
      if (send < 1) continue;
      orders.push({ from: s.id, to: job.to, ships: send });
      avail[s.id] = Math.max(0, free - send);
      spentHere += send;
    }
    // 合算的实际成本远高于估算时放弃（避免为低价值目标付出高航损）
    if (!job.urgent) {
      if (spentHere > job.cost * K.comboPenalty) {
        for (const o of orders.slice().reverse()) {
          if (o.to === job.to) {
            orders.splice(orders.indexOf(o), 1);
            avail[o.from] += o.ships;
          }
        }
        continue;
      }
      budget -= spentHere;
    }
  }

  // 余兵调度：优先加强战略点，其次把富余兵力前压到靠近战略点的前沿星球。
  // 驻军会压低产量（产量 = 基础 ÷ (1 + 驻军/100)），把兵力堆在后方是净损失。
  const staging = pickStaging(objectives, sources, avail, K.pushMin, T2);
  for (const s of sources) {
    const free = avail[s.id];
    if (free < K.pushMin) continue;
    // 已控战略点中兵力最薄的一颗
    let target = null;
    if (myObjectives >= 1) {
      target = objectives.filter(o => o.owner === side)
        .sort((a, b) => a.forces[side] - b.forces[side])[0];
      if (target && target.id === s.id) target = null;
    }
    // 没有已控战略点时，前压到最靠近战略点的前沿星球
    if (!target && staging && staging.id !== s.id) target = staging;
    if (!target) continue;
    if (arrive(free, T2(s.id, target.id)) < 6) continue;
    if (orders.some(o => o.from === s.id && o.to === target.id)) continue;
    orders.push({ from: s.id, to: target.id, ships: free });
    avail[s.id] = 0;
  }

  // 合法化
  const merged = new Map();
  for (const o of orders) {
    if (!Number.isSafeInteger(o.ships) || o.ships < 1) continue;
    const key = o.from * 1000 + o.to;
    const hit = merged.get(key);
    if (hit) hit.ships += o.ships;
    else merged.set(key, { from: o.from, to: o.to, ships: o.ships });
  }
  const out = [];
  const spent = new Map();
  for (const o of merged.values()) {
    const used = spent.get(o.from) ?? 0;
    const room = planets[o.from].forces[side] - 1 - used;
    if (room < 1) continue;
    if (o.ships > room) o.ships = room;
    if (arrive(o.ships, T2(o.from, o.to)) < 1) continue;
    spent.set(o.from, used + o.ships);
    out.push(o);
  }
  return out;
}

function guardFor(p, side, foe, theirs, inb, K, T2) {
  const dynamic = inb.foe > 0 ? inb.foe - inb.me + 3 : 0;
  if (p.homeOf === side) {
    let reach = 0;
    for (const q of theirs) {
      if (T2(q.id, p.id) <= 8) reach += Math.max(0, q.forces[foe] - 5);
    }
    return Math.max(K.homeGuard + Math.min(70, Math.ceil(reach * K.homeGuardReach)), dynamic);
  }
  if (p.kind === 'objective') return Math.max(K.objGuard, dynamic);
  const base = p.baseProduction >= 8 ? K.guardRich : p.baseProduction >= 5 ? K.guardMid : K.guardLight;
  return Math.max(base, dynamic);
}

function threatTo(target, foe, theirs, T2) {
  let total = 0;
  for (const q of theirs) {
    const T = T2(q.id, target.id);
    if (T > 7) continue;
    const force = q.forces[foe];
    if (force <= 8) continue;
    total += arrive(force - 5, T);
  }
  return total;
}

// 前沿集结点：离战略点最近的己方星球，用于把后方富余兵力前压
function pickStaging(objectives, sources, avail, pushMin, T2) {
  let best = null, bestKey = Infinity;
  for (const s of sources) {
    if (avail[s.id] < pushMin) continue;
    if (s.homeOf) continue; // 母星要留防守
    let nearest = 99;
    for (const o of objectives) {
      const T = T2(s.id, o.id);
      if (T < nearest) nearest = T;
    }
    if (nearest >= 99) continue;
    if (nearest < bestKey) { bestKey = nearest; best = s; }
  }
  return best;
}

// 开局快速通道：只做一次最近邻扫描，挑选性价比最高的中立星。
// 不做逐星球推演，开销极低，避免首回合超出时间预算。
function opening(planets, side, foe, K) {
  const home = planets.find(p => p.homeOf === side);
  if (!home) return [];
  const force = home.forces[side];
  const free = force - Math.max(1, K.homeGuard);
  if (free < 2) return [];
  const picks = [];
  for (const q of planets) {
    if (q.owner || q.id === home.id) continue;
    const T = duration(home, q);
    if (T > 8) continue;
    const need = q.forces.N + q.forces[foe] + 1;
    if (need <= 0) continue;
    const send = launchCost(need, T);
    if (send > free) continue;
    // 价值：产量越高越好，航程越短越好
    picks.push({ id: q.id, send, score: q.baseProduction * 30 / send - T * 2 });
  }
  if (!picks.length) return [];
  picks.sort((a, b) => b.score - a.score);
  const out = [];
  let left = free;
  // 开局要把可用兵力派满：闲置在母星既不产出也不占星，是纯浪费
  for (const p of picks) {
    if (out.length >= 4) break;
    if (p.send > left) continue;
    out.push({ from: home.id, to: p.id, ships: p.send });
    left -= p.send;
    if (left < 14) break;
  }
  return out;
}
