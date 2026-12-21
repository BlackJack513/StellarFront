// Space-Bunny · 星际前线参赛算法
//
// ── 全部结论均由 src/engine.mjs 推演验证 ──────────────────────────────
//  1. 战斗为对称消耗：每回合各方各损 min(S, 10+⌈30%·S⌉)（S 为存活方最小兵力），
//     兵力差严格守恒。故"攻方抵达总兵力 > 守方总兵力"即拿下该星；
//     "守方总兵力 > 来犯总兵力"即守住该星（守方净损来犯兵力那么多）。
//  2. 母星被清空即判对手胜（哪怕同归于尽、归属变中立也算塌陷）；
//     反过来打穿敌方母星亦即刻判胜 —— 这是比 100 分积分更快的胜路。
//  3. 产能 = 基础产能 ÷ (1 + 驻军/100)。普通星球驻军 ≤ 20 时产能几乎无损；
//     战略点基础产能仅 1，驻军数百也只损失约 0.75/回合。故重兵宜堆战略点，
//     母星驻军则很贵（驻军 90 时母星产能从 10 掉到 5.3）。
//  4. 全图仅 3 颗战略点，先占 2 颗即令对手永远无法得分（对手至多 1 颗）。
//     占住 2 颗满 100 分即胜，故主胜线 = 抢点 + 守住。
//  5. 地图 180° 严格旋转对称，故决策在旋转归一坐标系中进行，换边表现一致。
//  6. 三颗战略点距双方母星同为 11~12 回合，是纯粹的对称竞速。
//  7. 航行损耗 = 每回合固定 2 艘 + 2%。小队走远路几乎全灭（25 艘走 10 回合
//     只剩 2 艘），故要么用小股打近距离目标，要么集中大兵力打远距离目标。
//
// ── 战略 ──────────────────────────────────────────────────────────────
//  A. 母星防守（失守即负，最高优先）：看见敌方来袭舰队即提前抽调增援，
//     增援量按"累计来犯兵力"计算（每次守住都要净损来犯兵力那么多）。
//  B. 经济扩张：每颗己方星球各自可连下多道指令，先占近处廉价星把星球数
//     与产能尽快堆起来；这是与陪练 economy 竞赛的核心。
//  C. 余兵出击：官方陪练只救援自己的母星与战略点，普通星球几乎无人增援，
//     故攻下敌方普通星极便宜（其驻军仅 5~12 艘）—— 把余兵倒过去最划算。
//  D. 战略点攻防：用多源汇聚 + 精确战斗推演定量求"能赢"的最小兵力；
//     兵力不足时坚决不发起（实测小兵力攻点会白送数百艘）。
//  E. 择机打穿敌方母星：陪练从不驻守敌方母星（常年只留二三十艘），
//     一支集中兵力抵达即可直接判胜。
import { duration, remaining, fighting } from '#engine';

// —— 冻结规则常量（docs/parameters/v1.json · 版本 1.0.0）——
const CB = 10;    // combat.baseLoss
const CP = 30;    // combat.lossPercent
const TR = 0.98;  // travel.lossPercentPerTurn / 100
const TO = 100;   // travel.fixedLossPerTurn ÷ (lossPercentPerTurn/100) = 2 ÷ 0.02

// —— 策略参数 ——
export const PARAMS = {
  homeKeep: 40,        // 母星常驻守军（母星驻军很贵，只做应急底座）
  objKeep: 40,         // 战略点常驻守军（产能仅 1，驻军近乎免费）
  ordKeep: 5,          // 普通星球常驻守军（驻军 ≤20 时产能几乎无损）
  defMargin: 10,       // 防守冗余
  atkMargin: 12,       // 攻点冗余（对方可在我方投送途中增援）
  strikeMin: 80,       // 攻点最小抵达兵力：低于此兵力必定白送，不发起
  objFeed: 12,         // 战略点增援可接受的最大航程（回合）
  expandCost: 0.55,    // 扩张的兵力成本系数
  hubBonus: 40,        // 前压枢纽（近战略点）的加成系数
  horizon: 112,        // 产能折算回合数（约等于抢到点后攒满 100 分所需）
  maxExpand: 18,       // 每回合最多扩张数
  maxExpandDist: 12,   // 扩张的最大航程
  raidMin: 60,         // 发起袭击所需的最小余兵
  maxRaidDist: 12,     // 袭击的最大航程
  homeStrike: 1,       // 1 = 允许打穿敌方母星
  homeStrikeMin: 40,   // 打穿敌方母星所需的最小抵达兵力
  homeStrikeMax: 120,  // 敌方母星驻军低于此值才值得打
  homeStrikeTurn: 6,   // 最早尝试打穿敌方母星的回合
  growthFactor: 0.3,   // 敌方驻守星球的自然增兵折算（陪练不断把兵外送）
  myGrowth: 0.7,       // 我方母星的自然增兵折算
  maxOrders: 20,       // 每回合指令上限
  maxStrike: 2,        // 每回合最多发起的战略点攻势数
};

// 反推：走 turns 回合后仍剩 x 艘，出发至少需要多少艘
const needArrive = (x, turns) =>
  x <= 0 ? 0 : Math.ceil((x + TO) / TR ** turns - TO - 1e-9);

export default function create() {
  // 航程矩阵在局内固定，按地图签名缓存
  let hopCache = null;
  let hopSig = '';

  return (state, side) => {
    const K = PARAMS;
    const foe = side === 'A' ? 'B' : 'A';
    const P = state.planets;
    const n = P.length;
    const T = state.turn;

    // ── 归一化到 A 方视角（B 方作 180° 旋转，与官方陪练同一约定）──
    //    旋转中心取两母星中点，不依赖任何具体地图参数。
    let view = P;
    if (side === 'B') {
      const hA = P.find(p => p.homeOf === 'A');
      const hB = P.find(p => p.homeOf === 'B');
      const cx = (hA.x + hB.x) / 2, cy = (hA.y + hB.y) / 2;
      const byPos = new Map(P.map(p => [p.x + ',' + p.y, p]));
      view = P.map(p => byPos.get((2 * cx - p.x) + ',' + (2 * cy - p.y)) ?? p);
    }
    const idx = new Map();
    for (let j = 0; j < n; j++) idx.set(view[j].id, j);

    // ── 战场快照 ──
    const myF = new Array(n), foeF = new Array(n), neuF = new Array(n);
    const own = new Array(n), bas = new Array(n);
    for (let j = 0; j < n; j++) {
      const p = view[j];
      myF[j] = p.forces[side]; foeF[j] = p.forces[foe]; neuF[j] = p.forces.N;
      own[j] = p.owner; bas[j] = p.baseProduction;
    }
    // 在途舰队（抵达回合 + 抵达兵力）
    const myIn = Array.from({ length: n }, () => []);
    const foeIn = Array.from({ length: n }, () => []);
    for (const f of state.flights) {
      const j = idx.get(f.to);
      if (j === undefined) continue;
      const turn = T + (f.duration - f.elapsed);
      const str = Math.max(0, Math.floor(remaining(f.initial, f.duration)));
      (f.side === side ? myIn : foeIn)[j].push([turn, str]);
    }

    // ── 航程矩阵 ──
    const sig = n + ':' + P[0].x + ',' + P[0].y + ',' + P[n - 1].x + ',' + P[n - 1].y;
    if (sig !== hopSig) {
      hopSig = sig;
      hopCache = new Array(n * n);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) hopCache[i * n + j] = duration(view[i], view[j]);
      }
    }
    const hop = hopCache;

    let homeJ = -1, foeHomeJ = -1;
    const objJ = [];
    for (let j = 0; j < n; j++) {
      if (view[j].homeOf === side) homeJ = j;
      else if (view[j].homeOf === foe) foeHomeJ = j;
      else if (view[j].kind === 'objective') objJ.push(j);
    }
    if (homeJ < 0 || foeHomeJ < 0 || !objJ.length) return [];

    // ── 指令管理 ──
    const plan = new Map();          // from*n+to → {from,to,ships}
    const spent = new Array(n).fill(0);
    const sentTo = Array.from({ length: n }, () => []);  // 本回合已投送出的抵达兵力

    function keepOf(j) {
      const p = view[j];
      if (p.homeOf) return K.homeKeep;
      if (p.kind === 'objective') return K.objKeep;
      return K.ordKeep;
    }
    const avail = j => myF[j] - keepOf(j) - spent[j];

    function send(from, to, want) {
      const room = myF[from] - 1 - spent[from];
      const ships = Math.min(Math.floor(want), room);
      if (ships <= 0) return 0;
      const key = from * n + to;
      const cur = plan.get(key);
      if (cur) cur.ships += ships; else plan.set(key, { from, to, ships });
      spent[from] += ships;
      return ships;
    }

    // 某回合时我方在该星的总兵力（含在途抵达）
    function myAt(j, t) {
      let s = myF[j];
      for (const [a, f] of myIn[j]) if (a <= t) s += f;
      for (const [a, f] of sentTo[j]) if (a <= t) s += f;
      return s;
    }
    // 某回合时敌方在该星的总兵力（含在途抵达）
    function foeAt(j, t) {
      let s = foeF[j];
      for (const [a, f] of foeIn[j]) if (a <= t) s += f;
      return s;
    }
    const rate = (j, g) => bas[j] * 100 / (100 + g);

    // ── 战斗推演：我在 o 的波次 vs 守方，判断能否拿下 ──
    //    A > 0 且守方与中立守军皆灭 → 我方获胜（对母星而言即为判胜）
    function battle(o, waves) {
      const neu = own[o] === null ? neuF[o] : 0;
      const myArr = waves.map(w => [w.turn, w.force]);
      const foeArr = foeIn[o].map(([a, f]) => [a, f]);
      let first = T + 1;
      for (const [a] of myArr) first = Math.min(first, a);
      for (const [a] of foeArr) first = Math.min(first, a);
      let last = first;
      for (const [a] of myArr) last = Math.max(last, a);
      for (const [a] of foeArr) last = Math.max(last, a);
      // 守方在我抵达前的自然增兵：只有守方确实驻守该星才会增长，
      // 且陪练不断把兵外送，故按 growthFactor 折算；
      // 母星例外 —— 陪练从不驻守敌方母星，它常年只留二三十艘。
      let A = 0, N = neu;
      let D = foeF[o];
      if (own[o] === foe && view[o].kind !== 'home') {
        D += (first - T) * rate(o, foeF[o]) * K.growthFactor;
      }
      // 只有两方以上同时在场才交战；须交战后方可判定归属
      for (let t = first; t <= last + 40; t++) {
        for (const [a, f] of myArr) if (a === t) A += f;
        for (const [a, f] of foeArr) if (a === t) D += f;
        const live = [A, D, N].filter(v => v > 0);
        if (live.length < 2) continue;
        const S = Math.min(...live);
        const loss = Math.min(S, CB + Math.ceil(S * CP / 100));
        if (A > 0) A -= loss;
        if (D > 0) D -= loss;
        if (N > 0) N -= loss;
        const surv = [A, D, N].filter(v => v > 0);
        if (surv.length <= 1) return { win: A > 0 && D === 0 && N === 0, turn: t };
      }
      return { win: false, turn: last + 40 };
    }

    // ── 汇聚派兵：从候选来源凑出"抵达时"的指定兵力 ──
    //    order='near' 先用近处来源（早抵达），order='far' 先用远处来源（主力早到）
    function buildWaves(groups, order, want) {
      const seq = order === 'near' ? groups : [...groups].reverse();
      const waves = [];
      let left = want;
      for (const g of seq) {
        for (const c of g.list) {
          if (left <= 0) break;
          const take = Math.min(c.a, needArrive(left, g.d));
          if (take <= 0) continue;
          const force = Math.floor(remaining(take, g.d));
          if (force <= 0) continue;
          waves.push({ from: c.i, ships: take, turn: T + g.d, force });
          left -= force;
        }
        if (left <= 0) break;
      }
      return left > 0 ? null : waves;
    }

    // ── 攻点方案：定量求出足以拿下的最小兵力（返回波次，不下令）──
    function planAttack(o, opts = {}) {
      const cands = [];
      for (let i = 0; i < n; i++) {
        if (i === o || own[i] !== side || fighting(view[i])) continue;
        const a = opts.loose ? myF[i] - 1 - spent[i] : avail(i);
        if (a <= 0) continue;
        const d = hop[i * n + o];
        if (d > 20) continue;
        cands.push({ i, d, a });
      }
      if (!cands.length) return null;
      cands.sort((x, y) => x.d - y.d || y.a - x.a);
      const groups = [];
      for (const c of cands) {
        const g = groups.find(g => g.d === c.d);
        if (g) g.list.push(c); else groups.push({ d: c.d, list: [c] });
      }
      // 方案集合：单独某一航程组，或最前面若干组组合
      const plans = [];
      for (const g of groups.slice(0, 4)) plans.push([g]);
      if (!opts.singleWave) {
        for (let k = 2; k <= Math.min(groups.length, 3); k++) plans.push(groups.slice(0, k));
      }
      let best = null;
      for (const gs of plans) {
        for (const order of ['near', 'far']) {
          let cap = 0;
          for (const g of gs) for (const c of g.list) cap += Math.floor(remaining(c.a, g.d));
          if (cap <= 0) continue;
          // 二分"能打赢"的最小抵达兵力
          let lo = Math.max(1, opts.minForce ?? 1), hi = cap, good = null;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const w = buildWaves(gs, order, mid);
            if (!w) { hi = mid - 1; continue; }
            const r = battle(o, w);
            if (r.win) { good = { w, r }; hi = mid - 1; } else lo = mid + 1;
          }
          if (!good) continue;
          if (!best || good.r.turn < best.r.turn ||
              (good.r.turn === best.r.turn && good.w.length < best.w.length)) {
            best = { w: good.w, r: good.r };
          }
          break; // 同一方案集只取先成功的顺序
        }
      }
      return best;
    }

    // 下达攻点指令
    function commit(o, waves) {
      for (const w of waves) {
        const got = send(w.from, o, w.ships);
        if (got > 0) {
          const d = hop[w.from * n + o];
          sentTo[o].push([T + d, Math.floor(remaining(got, d))]);
        }
      }
    }

    // ── 抽调增援：把其他星球的兵力送到 target，使其在 deadline 回合拥有 need 兵力 ──
    //    loose = 不留任何底座（母星告急时用）
    function reinforce(target, need, deadline, loose = false) {
      let want = need - myAt(target, deadline);
      if (want <= 0) return 0;
      const cands = [];
      for (let i = 0; i < n; i++) {
        if (i === target || own[i] !== side || fighting(view[i])) continue;
        const a = loose ? myF[i] - 1 - spent[i] : avail(i);
        if (a <= 0) continue;
        const d = hop[i * n + target];
        if (T + d > deadline) continue;
        cands.push({ i, d, a });
      }
      cands.sort((x, y) => x.d - y.d || y.a - x.a);
      let got = 0;
      for (const c of cands) {
        if (want <= 0) break;
        const take = Math.min(c.a, needArrive(want, c.d));
        if (take <= 0) continue;
        const s = send(c.i, target, take);
        if (s <= 0) continue;
        const force = Math.floor(remaining(s, c.d));
        sentTo[target].push([T + c.d, force]);
        want -= force;
        got += force;
      }
      return got;
    }

    // ══ 任务 1：母星防守（母星塌陷即判负，最高优先）════════════
    // 官方陪练互打时 52% 的对局以母星塌陷收场，故母星攻防就是本局主战场。
    let homeDanger = false;
    {
      const threats = foeIn[homeJ];
      if (threats.length) {
        homeDanger = true;
        const turns = [...new Set(threats.map(t => t[0]))].sort((a, b) => a - b);
        for (const ta of turns) {
          // 敌方在母星方向的总兵力。敌方并不驻守我的母星，故无自然增长可算；
          // 我方母星则会持续产兵，故按 myGrowth 折算。
          const theirs = foeAt(homeJ, ta);
          const mine = myAt(homeJ, ta) + (ta - T) * rate(homeJ, myF[homeJ]) * K.myGrowth;
          if (mine < theirs + K.defMargin) {
            reinforce(homeJ, theirs + K.defMargin, ta, true);
          }
        }
      }
      // 底线守军
      if (myAt(homeJ, T + 10) < K.homeKeep) {
        reinforce(homeJ, K.homeKeep, T + 10, homeDanger);
      }
    }

    // ══ 任务 2：守住已占战略点（驻军近乎免费，厚守即可）════════
    for (const o of objJ) {
      if (own[o] !== side) continue;
      const threats = foeIn[o];
      if (threats.length) {
        const turns = [...new Set(threats.map(t => t[0]))].sort((a, b) => a - b);
        for (const ta of turns) {
          const theirs = foeAt(o, ta);
          const mine = myAt(o, ta);
          if (mine < theirs + K.defMargin) reinforce(o, theirs + K.defMargin, ta, true);
        }
      }
      // 母星告急时不与母星抢兵力
      if (!homeDanger) {
        const have = myAt(o, T + K.objFeed);
        if (have < K.objKeep) reinforce(o, K.objKeep, T + K.objFeed);
      }
    }

    // ══ 任务 3：择机打穿敌方母星（守军全灭即判胜）════════════
    if (K.homeStrike && T >= K.homeStrikeTurn && own[foeHomeJ] === foe &&
        foeF[foeHomeJ] <= K.homeStrikeMax && plan.size < K.maxOrders) {
      const best = planAttack(foeHomeJ, { minForce: K.homeStrikeMin });
      if (best) commit(foeHomeJ, best.w);
    }

    // ══ 任务 4：攻取战略点 ═══════════════════════════════════
    {
      const mine = objJ.filter(j => own[j] === side);
      const theirs = objJ.filter(j => own[j] === foe);
      // 敌方占 2 颗时必须打掉其一，否则永远无法得分
      let targets = [];
      if (theirs.length >= 2) {
        targets = [theirs.slice().sort((a, b) => foeF[a] - foeF[b])[0]];
      } else if (mine.length < 2) {
        const need = 2 - mine.length;
        const cands = objJ.filter(j => own[j] !== side).map(j => {
          let best = 99;
          for (let i = 0; i < n; i++) {
            if (own[i] !== side) continue;
            best = Math.min(best, hop[i * n + j]);
          }
          const mid = view[j].y === view[homeJ].y ? 0 : 1;
          return { j, cost: best * 12 + (foeF[j] + neuF[j]) * 0.6 + mid * 30 };
        }).sort((a, b) => a.cost - b.cost);
        targets = cands.slice(0, need).map(c => c.j);
      }
      let used = 0;
      for (const o of targets) {
        if (own[o] === side) continue;
        if (used >= K.maxStrike) break;
        if (plan.size >= K.maxOrders) break;
        if (homeDanger) break;                    // 母星告急时不另开战线
        // 单波出击：多波组合会让先头那波被守军吃掉而白送
        const best = planAttack(o, { singleWave: true, minForce: K.strikeMin });
        if (!best) continue;
        commit(o, best.w);
        used++;
      }
    }

    // ══ 任务 5：经济扩张 ═════════════════════════════════════
    // 每颗己方星球各自挑目标，一颗源星可连下多道指令；
    // 先占近处廉价星，把星球数与产能尽快堆起来，这是产能竞赛的核心。
    {
      const dObj = j => Math.min(...objJ.map(o => hop[j * n + o]));
      const usedTarget = new Set();
      const cands = [];
      for (let j = 0; j < n; j++) {
        if (own[j] !== null) continue;
        if (view[j].kind === 'objective') continue;              // 战略点交给攻点任务
        if (hop[j * n + foeHomeJ] <= hop[j * n + homeJ]) continue;  // 不进敌方腹地
        const dHome = hop[j * n + homeJ];
        const prod = bas[j] * 100 / 101;
        const life = Math.max(20, K.horizon - T - dHome);
        const loss = neuF[j] + 4;
        const hub = Math.max(0, 9 - dObj(j));
        const score = prod * life - loss * K.expandCost + hub * K.hubBonus + bas[j] * 3;
        const ships = needArrive(neuF[j] + 4, dHome);
        cands.push({ j, score, ratio: score / Math.max(1, ships) });
      }
      cands.sort((a, b) => b.ratio - a.ratio);
      const srcs = [];
      for (let i = 0; i < n; i++) {
        if (own[i] !== side || fighting(view[i])) continue;
        if (homeDanger) continue;                  // 母星告急：全部兵力回防
        srcs.push(i);
      }
      srcs.sort((a, b) => avail(b) - avail(a));
      for (const i of srcs) {
        for (const c of cands) {
          if (usedTarget.has(c.j)) continue;
          if (plan.size >= K.maxOrders) break;
          const d = hop[i * n + c.j];
          if (d > K.maxExpandDist) continue;
          const want = neuF[c.j] + foeAt(c.j, T + d) + 2;
          const ships = needArrive(want, d);
          if (ships > avail(i)) continue;
          if (send(i, c.j, ships) <= 0) continue;
          usedTarget.add(c.j);
          if (avail(i) <= 0) break;
        }
      }

      // ── 余兵出击：扩张用不完的兵力投向敌方薄弱星球 ──────────
      // 官方陪练只救援自己的母星与战略点，普通星球几乎无人增援，
      // 故攻下敌方普通星极便宜（其驻军仅 5~12 艘）。
      // 把余兵一次性倒过去最划算：源星产能因此回升，目标星也到手。
      for (let i = 0; i < n; i++) {
        if (own[i] !== side || fighting(view[i])) continue;
        if (homeDanger) continue;
        const surplus = avail(i);
        if (surplus < K.raidMin) continue;
        if (plan.size >= K.maxOrders) break;
        let best = null;
        for (let j = 0; j < n; j++) {
          if (own[j] !== foe) continue;
          if (view[j].homeOf) continue;              // 母星另由专用任务处理
          if (view[j].kind === 'objective') continue; // 战略点另由攻点任务处理
          const d = hop[i * n + j];
          if (d > K.maxRaidDist) continue;
          const theirG = foeF[j] + foeAt(j, T + d);
          if (remaining(surplus, d) <= theirG) continue;   // 打不动
          const score = bas[j] * 2 + (12 - d) * 4 - theirG * 0.4;
          if (!best || score > best.score) best = { j, score };
        }
        if (best) send(i, best.j, surplus);
      }
    }

    // ── 输出 ──
    const orders = [];
    for (const o of plan.values()) orders.push({ from: view[o.from].id, to: view[o.to].id, ships: o.ships });
    return orders;
  };
}
