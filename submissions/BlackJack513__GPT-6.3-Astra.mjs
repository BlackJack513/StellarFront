import { duration, remaining } from '#engine';

// Invert the travel loss so a launch can win by exactly one ship.
const cost = (n, d) => Math.ceil((n + 100) / 0.98 ** d - 100 - 1e-9);
const land = (n, d) => Math.floor(remaining(n, d));
const round = n => Math.round(n * 1e9) / 1e9;

// Resolve arrivals and play out any ongoing defense. Positive balance
// means we outlast both the opposing fleet and any remaining neutral guard.
function project(q, withdraw = 0) {
  let a = q.us - withdraw, b = q.them, n = q.guard;
  let owner = q.owner, carry = q.p.carry, lost = 0;
  for (let t = 1; t <= q.last || (owner === 1 && a && b); t++) {
    a += q.allies[t] || 0;
    b += q.rivals[t] || 0;
    const battle = (a && b) || (n && (a || b));
    if (battle) {
      const small = Math.min(a || Infinity, b || Infinity, n || Infinity);
      const hit = Math.min(small, 10 + Math.ceil(3 * small / 10));
      if (a) a -= hit;
      if (b) b -= hit;
      if (n) n -= hit;
    }
    const prev = owner;
    if (!n && !(a && b)) owner = a ? 1 : b ? -1 : 0;
    if (prev !== owner) carry = 0;
    if (prev === 1 && owner !== 1 && !lost) {
      lost = t;
      if (q.home) break;
    }
    if (owner && !battle) {
      const total = round(carry + 100 * q.prod / (100 + a + b));
      const growth = Math.floor(total);
      if (owner > 0) a += growth;
      else b += growth;
      carry = round(total - growth);
    }
  }
  // If the two other armies are still fighting, a later wave faces
  // only their surviving difference.
  return {balance: a ? a - Math.max(b, n) : -Math.abs(b - n), lost};
}

export default function create() {
  const routes = [];
  return (state, side) => {
    const foe = side === 'A' ? 'B' : 'A';
    const {planets, turn, scores} = state;
    // Only the two homes and our own bases need outgoing routes.
    for (const p of planets) {
      if (p.homeOf || p.owner === side) {
        routes[p.id] ??= planets.map(q => duration(p, q));
      }
    }
    const nodes = planets.map(p => ({
      p, id: p.id, dist: routes[p.id], home: !!p.homeOf, goal: p.kind === 'objective',
      owner: p.owner === side ? 1 : p.owner ? -1 : 0, prod: p.baseProduction,
      us: p.forces[side], them: p.forces[foe], guard: p.forces.N,
      allies: [], rivals: [], last: 0, threat: 0, sent: 0, free: 0, range: Infinity
    }));
    const home = nodes.find(q => q.p.homeOf === side);
    const base = nodes.find(q => q.p.homeOf === foe);
    const own = nodes.filter(q => q.owner > 0);
    const orders = [];
    for (const f of state.flights) {
      const q = nodes[f.to], t = f.duration - f.elapsed;
      const ships = land(f.initial, f.duration);
      if (!ships) continue;
      const arrivals = f.side === side ? q.allies : q.rivals;
      arrivals[t] = (arrivals[t] || 0) + ships;
      q.last = Math.max(q.last, t);
      if (f.side !== side) q.threat = Math.max(q.threat, t);
    }

    for (const q of nodes) {
      const {balance, lost} = project(q);
      q.balance = balance;
      q.deadline = lost || q.threat || 1;
      if (q.owner !== 1 || q.them || q.guard) continue;
      q.free = q.us - 1;
      if (!q.threat) continue;
      // Find the largest safe withdrawal, including growth after dispatch.
      let lo = 0, hi = q.free;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const outcome = project(q, mid);
        if (outcome.balance > 0 && !outcome.lost) lo = mid;
        else hi = mid - 1;
      }
      q.free = lo;
    }

    // All phases share one launch budget per source. Track arrivals after
    // attrition so later choices can see what has already been committed.
    function send(s, q, ships) {
      orders.push({from: s.id, to: q.id, ships});
      s.free -= ships;
      q.sent += land(ships, s.dist[q.id]);
    }

    const sources = own.filter(s => s.free > 0);
    // Save the home first. A reinforcement can still join a prolonged battle.
    const danger = own.filter(q => (q.threat || q.them) && q.balance <= 0);
    const priority = q => q.home ? 1000 : q.goal ? 15 : q.prod;
    danger.sort((a, b) => priority(b) - priority(a) || a.deadline - b.deadline);
    for (const q of danger) {
      let need = 1 - q.balance;
      const donors = sources.filter(s => s !== q && s.free >= 5 &&
        s.dist[q.id] <= q.deadline + (q.home ? 0 : 2));
      const price = s => s.dist[q.id] + (land(s.free, s.dist[q.id]) < need ? 6 : 0) - 0.05 * s.free;
      donors.sort((a, b) => price(a) - price(b));
      const support = donors.reduce((n, s) => n + land(s.free, s.dist[q.id]), 0);
      if (support < need && !q.home) {
        if (!q.them && !q.guard && q.deadline <= 2) q.free = q.us - 1;
        continue;
      }
      const buffer = q.home ? 10 : q.goal ? 76 : 52;
      for (const s of donors) {
        const d = s.dist[q.id];
        const ships = Math.min(s.free, cost(need + buffer, d));
        const help = land(ships, d);
        if (!help || (!q.home && help < 19)) continue;
        send(s, q, ships);
        need -= help;
        if (need <= 0) break;
      }
    }

    // Price single and paired launches. For a pair, fill the shorter route
    // first and invert attrition again for the remaining ships.
    const neutral = nodes.filter(q => !q.owner && !q.goal && !q.last && !q.us && !q.them);
    const ready = own.filter(s => s.free >= 10);
    ready.sort((a, b) => b.free - a.free);
    const plans = [];
    for (const q of neutral) {
      // Delay exposed settlements near the middle until we have support.
      if (turn < 33 && base.dist[q.id] <= home.dist[q.id] + 4) continue;
      const need = 1 + q.guard;
      const offers = [];
      for (const s of ready) {
        const d = s.dist[q.id];
        if (d > 12 || base.dist[q.id] + 3 < d) continue;
        const ships = cost(need, d);
        const wait = Math.max(0, (ships - s.free) / s.prod);
        const score = d + (q.guard > 14 ? 1 : 0) + 1.3 * ships / q.prod - 1.5 * q.prod;
        if (wait <= 7) plans.push({s, q, ships, score: score + wait});
        if (ships <= s.free) continue;
        const hit = land(s.free, d);
        if (hit < 6) continue;
        for (const o of offers) {
          if (o.hit + hit < need || Math.abs(d - o.d) > 4) continue;
          const first = d <= o.d ? s : o.s;
          const second = first === s ? o.s : s;
          const extra = cost(need - (first === s ? hit : o.hit), second.dist[q.id]);
          const penalty = (first.free + extra - ships) * 1.3 / q.prod;
          plans.push({s: first, q, ships: first.free, second, extra,
            score: score + Math.max(0, o.d - d) + penalty});
        }
        offers.push({s, d, hit});
      }
    }
    plans.sort((a, b) => a.score - b.score);
    for (const {q, s, ships, second, extra} of plans) {
      if (q.sent || !s.free) continue;
      if (second && (s.free < ships || second.free < extra)) continue;
      if (s.free < ships) {
        // Save up for this route if it will become affordable soon.
        if (ships - s.free <= s.prod * 3) s.free = 0;
        continue;
      }
      send(s, q, ships);
      if (second) send(second, q, extra);
    }

    // Intercept an enemy landing just as the neutral garrison is depleted.
    for (const q of nodes) {
      if (q.owner || !q.threat || q.goal || q.balance > 0 || q.allies.length) continue;
      const finish = q.last + (q.guard > 14 ? 1 : 0);
      let best, price = Infinity;
      for (const s of ready) {
        const d = s.dist[q.id];
        if (d <= finish || d > finish + 4 || d > 10) continue;
        const need = 1 - q.balance + Math.max(0, d - finish - 1) * q.prod;
        const ships = cost(need, d);
        if (ships <= s.free && ships < price && ships <= 12 + 6 * q.prod) {
          price = ships;
          best = s;
        }
      }
      if (best) send(best, q, price);
    }

    const secured = nodes.filter(q => q.goal && q.balance + q.sent > 0).length;
    const urgent = scores[foe] >= 65 && secured < 2;
    // First disrupt production, then contest points. Switch to a long-range
    // response if the opponent is approaching a score victory.
    const pointValue = urgent ? 30 : turn < 43 ? -12 : scores[foe] < 36 ? 1.5 : 4;
    const enemies = nodes.filter(q => q.balance + q.sent <= 0 &&
      (q.owner === -1 || q.them || q.threat || q.goal));
    const front = own.filter(q => q.balance + q.sent > 0);
    for (const q of front) {
      q.range = Math.min(...enemies.map(e => q.dist[e.id] + (e.goal ? 2 : 0)));
    }

    // Group nearby attacks around the same production centres. Account for
    // the defenders they can build before the incoming wave lands.
    for (const s of ready) {
      if (s.free < 59) continue;
      let best, rank = -Infinity;
      for (const q of enemies) {
        const d = s.dist[q.id], hit = land(s.free, d);
        if (s === q || hit < 13 || d > (urgent && q.goal ? 17 : 10)) continue;
        const defenders = Math.max(0, -q.balance);
        const growth = (q.owner < 0 || q.threat) ?
          Math.max(0, d - q.last - 1) * q.prod / (1 + defenders / 100) : 0;
        const need = defenders + growth - q.sent + 1;
        if (need <= 0 || (q.goal && secured >= 2)) continue;
        if (!q.owner && !q.threat && !q.them && hit < need) continue;
        const value = q.home ? 17 : q.goal ? pointValue : q.prod;
        const score = value * 3.5 - 4 * d - Math.max(0, need - hit) * 0.06 +
          (hit >= need ? 7 : 0) + (q.sent || q.allies.length ? 8 : 0);
        if (score > rank) { best = q; rank = score; }
      }
      if (best && rank > -13) {
        send(s, best, s.free);
        continue;
      }

      // Move the back line forward in economical batches.
      if (s.free < 72) continue;
      best = null;
      for (const q of front) {
        const d = s.dist[q.id];
        if (s === q || q.range >= s.range || d > 9 || q.threat) continue;
        const score = -q.range - 0.6 * d - 0.02 * (q.us + q.sent);
        if (!best || score > rank) { best = q; rank = score; }
      }
      if (best) send(s, best, s.free);
    }
    return orders;
  };
}
