// Stellar Front entry — BlackJack513__Hy4-flash
// 高速扩张 + 要地预警防守 + 战略点优先。只用标准库与 #engine。
import { duration, remaining, fighting } from '#engine';

const EPS = 1e-9;
const garrisonCost = (need, T) => {
  const f = 0.98 ** T;
  let n = Math.max(1, Math.ceil((need + 100) / f - 100 - 1e-7));
  while (n < 10000 && Math.floor(remaining(n, T) + EPS) < need) n++;
  while (n > 1 && Math.floor(remaining(n - 1, T) + EPS) >= need) n--;
  return n;
};

export default function create() {
  return (state, side) => {
    const P = state.planets;
    const M = P.length;
    const enemy = side === 'A' ? 'B' : 'A';
    const turn = state.turn;
    const orders = [];
    const T = Array.from({ length: M }, () => new Uint8Array(M));
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) if (i !== j) T[i][j] = duration(P[i], P[j]);

    let horizon = 3;
    const arrivals = Array.from({ length: M }, () => new Map());
    const home = P.find(p => p.homeOf === side);
    const foeHome = P.find(p => p.homeOf === enemy);
    const threatTo = new Array(M).fill(0);
    for (const f of state.flights) {
      const step = f.duration - f.elapsed;
      if (step < 1) continue;
      const ships = Math.floor(remaining(f.initial, f.duration));
      if (ships < 1) continue;
      arrivals[f.to].set(f.side + step * 4, (arrivals[f.to].get(f.side + step * 4) ?? 0) + ships);
      if (step + 2 > horizon) horizon = Math.min(24, step + 2);
      if (f.side === enemy) threatTo[f.to] += ships;
    }
    const incoming = (id, s, who) => arrivals[id].get(who + s * 4) ?? 0;
    const H = horizon;

    function timeline(id, adds = []) {
      const p = P[id];
      let own = p.forces[side], foe = p.forces[enemy], nn = p.forces.N || 0;
      let owner = p.owner, carry = p.carry || 0;
      const out = [];
      let lost = -1, captured = -1;
      for (let s = 0; s <= H; s++) {
        if (s === 0) { out.push({ own, foe, nn, owner }); continue; }
        own += incoming(id, s, side);
        foe += incoming(id, s, enemy);
        for (const a of adds) if (a[0] === s) own += a[1];
        let loss = 0;
        const active = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (nn > 0 ? 1 : 0);
        if (active > 1) {
          const min = Math.min(own || Infinity, foe || Infinity, nn || Infinity);
          loss = Math.min(min, 10 + Math.ceil(min * 0.3));
          if (own) own -= loss;
          if (foe) foe -= loss;
          if (nn) nn -= loss;
        }
        const survivors = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (nn > 0 ? 1 : 0);
        const before = owner;
        if (survivors === 1) owner = own > 0 ? side : foe > 0 ? enemy : null;
        else if (!survivors && loss) owner = null;
        if (before !== owner) carry = 0;
        if (owner && !loss) {
          const total = Math.round((carry + p.baseProduction * 100 / (100 + (owner === side ? own : foe))) * 1e9) / 1e9;
          const growth = Math.floor(total);
          if (owner === side) own += growth; else foe += growth;
          carry = Math.round((total - growth) * 1e9) / 1e9;
        }
        if (lost < 0 && before === side && owner !== side) lost = s;
        if (captured < 0 && owner === side && before !== side) captured = s;
        out.push({ own, foe, nn, owner });
      }
      return { out, lost, captured };
    }

    const base = Array.from({ length: M }, (_, id) => timeline(id));
    const reserve = new Array(M).fill(2);
    const avail = new Array(M).fill(0);
    const busy = new Set();
    for (const f of state.flights) if (f.side === side) busy.add(f.to);
    for (const p of P) {
      if (p.owner !== side) continue;
      reserve[p.id] = p.homeOf
        ? Math.min(130, Math.max(22, Math.ceil(threatTo[p.id] * 0.8 + 12)))
        : p.kind === 'objective'
          ? Math.min(100, Math.max(12, Math.ceil(threatTo[p.id] * 0.8 + 8)))
          : p.baseProduction >= 8 ? 4 : 2;
      if (!fighting(p)) avail[p.id] = Math.max(0, p.forces[side] - reserve[p.id]);
    }
    const send = (src, dst, ships) => {
      if (ships < 1 || ships > avail[src]) return false;
      orders.push({ from: src, to: dst, ships });
      avail[src] -= ships;
      busy.add(dst);
      return true;
    };

    // 防守：在途敌军可能攻陷的要地，及时补 cheapest 援军。
    const threatened = [];
    for (const p of P) {
      if (p.owner !== side || base[p.id].lost < 0) continue;
      const value = (p.homeOf ? 1e6 : 0) + (p.kind === 'objective' ? 1e4 : 0) + p.baseProduction * 10;
      threatened.push({ id: p.id, lost: base[p.id].lost, value });
    }
    threatened.sort((a, b) => b.value - a.value || a.lost - b.lost);
    for (const t of threatened) {
      let best = null;
      for (const src of P) {
        const sid = src.id;
        if (sid === t.id || avail[sid] < 1 || src.owner !== side || fighting(src)) continue;
        const d = T[sid][t.id];
        if (d >= t.lost) continue;
        if (!best || d < best.d) best = { sid, d };
      }
      if (!best) continue;
      const holds = (n) => {
        const r = timeline(t.id, [[best.d, n]]);
        for (let s = best.d; s <= H; s++) if (r.out[s].owner !== side) return false;
        return true;
      };
      if (!holds(avail[best.sid])) continue;
      let lo = 1, hi = avail[best.sid];
      while (lo < hi) { const mid = (lo + hi) >> 1; if (holds(mid)) hi = mid; else lo = mid + 1; }
      const ships = garrisonCost(lo, best.d);
      if (ships <= avail[best.sid]) send(best.sid, t.id, ships);
    }

    // 集中攻坚：己方战略点不足两个时，集合附近兵力一次拿下目标。
    let held = P.filter(p => p.kind === 'objective' && p.owner === side).length;
    if (held < 2) {
      const targets = P.filter(p => p.kind === 'objective' && p.owner !== side && !busy.has(p.id));
      targets.sort((a, b) => (a.forces.N + a.forces[enemy]) - (b.forces.N + b.forces[enemy]));
      for (const q of targets) {
        const sources = [];
        for (const src of P) {
          const sid = src.id;
          if (src.owner !== side || avail[sid] < 5 || fighting(src) || base[sid].lost > 0) continue;
          const d = T[sid][q.id];
          if (d > 14) continue;
          sources.push({ sid, d, ships: avail[sid], arrival: Math.floor(remaining(avail[sid], d)) });
        }
        sources.sort((a, b) => a.d - b.d || b.arrival - a.arrival);
        let need = (q.forces.N || q.forces[enemy] || 0) + 20;
        for (let s = 1; s <= Math.min(H, 14); s++) need += Math.ceil(incoming(q.id, s, enemy) * 0.6);
        const chosen = [];
        for (const s of sources) {
          if (need <= 0) break;
          const ships = Math.min(s.ships, garrisonCost(need + 3, s.d));
          const arrival = Math.floor(remaining(ships, s.d));
          if (arrival < 5) continue;
          chosen.push({ sid: s.sid, ships });
          need -= arrival;
        }
        if (need > 0) continue;
        const adds = chosen.map(c => [T[c.sid][q.id], Math.floor(remaining(c.ships, T[c.sid][q.id]))]);
        if (timeline(q.id, adds).captured < 0) continue;
        for (const c of chosen) send(c.sid, q.id, c.ships);
        if (++held >= 2) break;
      }
    }

    // 战略点驻守：补足守军，避免刚占领就被反推。
    for (const q of P) {
      if (q.owner !== side || q.kind !== 'objective' || fighting(q)) continue;
      const target = Math.min(100, Math.max(45, Math.ceil(threatTo[q.id] * 0.9 + 10)));
      const need = target - q.forces[side] - incoming(q.id, 0, side);
      if (need < 10) continue;
      let best = null;
      for (const src of P) {
        const sid = src.id;
        if (sid === q.id || src.owner !== side || avail[sid] < 8 || fighting(src) || base[sid].lost > 0) continue;
        const d = T[sid][q.id];
        if (d > 10) continue;
        const ships = garrisonCost(need, d);
        if (ships > avail[sid]) continue;
        if (!best || d < best.d || (d === best.d && ships < best.ships)) best = { sid, d, ships };
      }
      if (best) send(best.sid, q.id, best.ships);
    }

    // 占领：中立与敌方星球统一按投入产出比排序。
    const cands = [];
    for (const src of P) {
      const sid = src.id;
      if (src.owner !== side || avail[sid] < 7 || fighting(src) || base[sid].lost > 0) continue;
      for (const q of P) {
        if (q.owner === side || busy.has(q.id)) continue;
        if (held >= 2 && q.owner) continue;
        const d = T[sid][q.id];
        if (d > 12) continue;
        const def = q.owner ? q.forces[enemy] : q.forces.N;
        let extra = 0;
        for (let s = 1; s <= Math.min(H, d + 1); s++) extra += incoming(q.id, s, enemy);
        const need = def + Math.ceil(def * 0.1) + Math.ceil(extra * 0.5) + 2;
        const ships = garrisonCost(need, d);
        if (ships > avail[sid] || Math.floor(remaining(ships, d)) < 10) continue;
        let value = q.baseProduction * 7 - d * 1.8 - ships * 0.13 + (q.kind === 'objective' ? (turn < 15 ? 15 : 75) : 0);
        if (q.owner) value -= 6;
        cands.push({ sid, qid: q.id, ships, value });
      }
    }
    cands.sort((a, b) => b.value - a.value);
    for (const c of cands) {
      if (busy.has(c.qid) || avail[c.sid] < c.ships) continue;
      send(c.sid, c.qid, c.ships);
    }

    // surplus：向最近敌星或母星持续施压；已控制两战略点时优先固守。
    for (const src of P) {
      const sid = src.id;
      if (held >= 2) break;
      if (src.owner !== side || avail[sid] < 22 || fighting(src) || base[sid].lost > 0) continue;
      let best = null;
      for (const q of P) {
        if (q.owner !== enemy) continue;
        const d = T[sid][q.id];
        const add = Math.floor(remaining(avail[sid], d));
        if (add < 16 || d > 16) continue;
        let metric = d * 3 + q.forces[enemy] * 0.6 - (q.kind === 'objective' ? 20 : 0) - (q.homeOf ? 8 : 0);
        if (!best || metric < best.metric) best = { id: q.id, metric };
      }
      if (best) send(sid, best.id, avail[sid]);
    }
    return orders;
  };
}
