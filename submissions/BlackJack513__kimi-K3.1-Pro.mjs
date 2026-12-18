// Stellar Front entry — BlackJack513__kimi-K3.1-Pro
// Exact travel-loss expansion, in-flight-aware combat defense, objective
// garrison top-up, and score-responsive offense against enemy strategic points.
import { remaining, duration, fighting } from '#engine';

const EPS = 1e-9;
function costToArrive(need, T) {
  const f = 0.98 ** T;
  let n = Math.max(1, Math.ceil((need + 100) / f - 100 - 1e-7));
  while (Math.floor(remaining(n, T) + EPS) < need) n++;
  while (n > 1 && Math.floor(remaining(n - 1, T) + EPS) >= need) n--;
  return n;
}

export default function create() {
  return (state, side) => {
    const planets = state.planets;
    const N = planets.length;
    const enemy = side === 'A' ? 'B' : 'A';
    const orders = [];
    const avail = new Array(N).fill(0);
    const arrOwn = Array.from({ length: N }, () => []);
    const arrFoe = Array.from({ length: N }, () => []);
    let horizon = 0;
    for (const f of state.flights) {
      const ships = Math.floor(remaining(f.initial, f.duration));
      if (ships <= 0) continue;
      const step = f.duration - f.elapsed;
      if (step <= 0) continue;
      (f.side === side ? arrOwn : arrFoe)[f.to].push([step, ships]);
      if (step > horizon) horizon = step;
    }
    for (const p of planets) if (p.owner === side && !fighting(p) && !arrFoe[p.id].length) avail[p.id] = p.forces[side] - 1;
    const H0 = horizon + 4;

    // Simulate a planet (with known in-flight arrivals) over H steps.
    function sim(p, add, addStep) {
      let own = p.forces[side], foe = p.forces[enemy], nn = p.forces.N || 0;
      let owner = p.owner, carry = p.carry || 0;
      let firstOwn = owner === side ? 0 : -1, lostAt = -1;
      const H = Math.max(H0, addStep < 1e7 ? addStep + 1 : 0);
      for (let s = 1; s <= H; s++) {
        for (const a of arrOwn[p.id]) if (a[0] === s) own += a[1];
        for (const a of arrFoe[p.id]) if (a[0] === s) foe += a[1];
        if (s === addStep) own += add;
        const prevOwner = owner;
        const active = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (nn > 0 ? 1 : 0);
        let loss = 0;
        if (active > 1) {
          const m = Math.min(own > 0 ? own : Infinity, foe > 0 ? foe : Infinity, nn > 0 ? nn : Infinity);
          loss = Math.min(m, 10 + Math.ceil(m * 0.3));
          if (own > 0) own -= loss;
          if (foe > 0) foe -= loss;
          if (nn > 0) nn -= loss;
        }
        const surv = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (nn > 0 ? 1 : 0);
        if (surv === 1) owner = own > 0 ? side : foe > 0 ? enemy : null;
        else if (!surv && loss) owner = null;
        if (owner !== prevOwner) carry = 0;
        if (owner === side && !loss) {
          const total = Math.round((carry + p.baseProduction * 100 / (100 + own)) * 1e9) / 1e9;
          const g = Math.floor(total);
          own += g;
          carry = Math.round((total - g) * 1e9) / 1e9;
        }
        if (firstOwn < 0 && owner === side) firstOwn = s;
        if (firstOwn >= 0 && owner !== side && lostAt < 0) lostAt = s;
      }
      return { firstOwn, lostAt, own, foe, nn, owner };
    }

    // ---- threats ----
    const threats = [];
    for (const p of planets) {
      if (p.owner === side) {
        if (!arrFoe[p.id].length) continue;
        const r = sim(p, 0, 1e8);
        if (r.lostAt > 0) threats.push({ p, lostAt: r.lostAt, value: (p.homeOf ? 1e9 : 0) + (p.kind === 'objective' ? 1e6 : 0) + p.baseProduction });
      } else if (arrOwn[p.id].length) {
        const r = sim(p, 0, 1e8);
        if (r.firstOwn > 0 && r.lostAt > r.firstOwn) {
          threats.push({ p, lostAt: r.lostAt, value: 0.8 * ((p.homeOf ? 1e9 : 0) + (p.kind === 'objective' ? 1e6 : 0) + p.baseProduction) });
        }
      }
    }
    threats.sort((a, b) => b.value - a.value);
    for (const t of threats) {
      const p = t.p;
      let best = null;
      for (const src of planets) {
        if (src.owner !== side || src.id === p.id || fighting(src) || arrFoe[src.id].length) continue;
        const d = duration(src, p);
        if (d > t.lostAt) continue;
        if (avail[src.id] < 1) continue;
        if (sim(p, Math.floor(remaining(avail[src.id], d)), d).lostAt > 0) continue;
        let lo = 1, hi = Math.floor(remaining(avail[src.id], d));
        while (lo < hi) { const mid = (lo + hi) >> 1; if (sim(p, mid, d).lostAt < 0) hi = mid; else lo = mid + 1; }
        const add = lo;
        const cost = costToArrive(add, d);
        if (cost > avail[src.id]) continue;
        if (!best || cost < best.cost || (cost === best.cost && avail[src.id] > avail[best.src.id])) best = { src, cost, d };
      }
      if (best) {
        orders.push({ from: best.src.id, to: p.id, ships: best.cost });
        avail[best.src.id] -= best.cost;
      }
    }

    // ---- expansion ----
    const busy = new Set(state.flights.map(f => f.to));
    for (const o of orders) busy.add(o.to);
    const cands = [];
    for (const p of planets) {
      if (p.owner !== side || fighting(p) || avail[p.id] < 6) continue;
      for (const q of planets) {
        if (q.owner || busy.has(q.id) || q === p) continue;
        const T = duration(p, q);
        const cost = costToArrive(q.forces.N + 1, T);
        if (cost > avail[p.id]) continue;
        const val = q.baseProduction + (q.kind === 'objective' ? 1.5 : 0);
        const score = val / cost - T * 0.004;
        cands.push({ p, q, cost, T, score });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const taken = new Set();
    for (const c of cands) {
      if (taken.has(c.q.id) || busy.has(c.q.id)) continue;
      if (avail[c.p.id] < c.cost) continue;
      avail[c.p.id] -= c.cost;
      taken.add(c.q.id);
      orders.push({ from: c.p.id, to: c.q.id, ships: c.cost });
    }

    // ---- objective garrison top-up ----
    for (const q of planets) {
      if (q.kind !== 'objective' || q.owner !== side || fighting(q)) continue;
      const need = 45 - q.forces[side];
      if (need <= 0) continue;
      let best = null;
      for (const src of planets) {
        if (src.owner !== side || src.id === q.id || fighting(src) || avail[src.id] < 3) continue;
        const d = duration(src, q);
        const cost = costToArrive(need, d);
        if (cost > avail[src.id]) continue;
        if (!best || cost < best.cost) best = { src, cost, d };
      }
      if (best) { orders.push({ from: best.src.id, to: q.id, ships: best.cost }); avail[best.src.id] -= best.cost; }
    }

    // ---- offense: expand-style all-surplus attacks ----
    const enemyScoring = planets.filter(p => p.kind === 'objective' && p.owner === enemy).length >= 2;
    for (const src of planets) {
      if (src.owner !== side || fighting(src) || avail[src.id] < 25) continue;
      const d0 = src.x, e0 = src.y;
      let best = null;
      for (const q of planets) {
        if (q.owner !== enemy) continue;
        const objectiveBonus = q.kind === 'objective' ? (enemyScoring ? 1400 : 300) : 0;
        const metric = Math.hypot(q.x - d0, q.y - e0) + Math.max(0, q.forces[enemy]) * 2 - objectiveBonus - (q.homeOf ? 400 : 0);
        if (!best || metric < best.metric) best = { q, metric };
      }
      if (!best) continue;
      const d = duration(src, best.q);
      if (Math.floor(remaining(avail[src.id], d)) < 12) continue;
      orders.push({ from: src.id, to: best.q.id, ships: avail[src.id] });
      avail[src.id] = 0;
    }
    return orders;
  };
}
