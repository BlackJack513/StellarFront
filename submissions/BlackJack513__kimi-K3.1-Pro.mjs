import { duration, remaining, fighting } from '#engine';

const OWN = 0;
const FOE = 1;
const NEUTRAL = 2;

function launchCost(arrivalShips, turns) {
  if (arrivalShips <= 0) return 0;
  const factor = 0.98 ** turns;
  let ships = Math.max(1, Math.ceil((arrivalShips + 100) / factor - 100 - 1e-8));
  while (Math.floor(remaining(ships, turns)) < arrivalShips) ships++;
  while (ships > 1 && Math.floor(remaining(ships - 1, turns)) >= arrivalShips) ships--;
  return ships;
}

export default function create() {
  return (state, side) => {
    const enemy = side === 'A' ? 'B' : 'A';
    const planets = state.planets;
    const orders = [];
    const available = planets.map(p => p.owner === side && !fighting(p) ? p.forces[side] - 1 : 0);
    const arrivals = planets.map(() => []);
    const planned = planets.map(() => []);
    let lastArrival = 0;

    for (const flight of state.flights) {
      const time = flight.duration - flight.elapsed;
      const ships = Math.floor(remaining(flight.initial, flight.duration));
      if (time > 0 && ships > 0) {
        arrivals[flight.to].push({ time, side: flight.side, ships });
        if (time > lastArrival) lastArrival = time;
      }
    }

    function project(p, extra = null) {
      let own = p.forces[side];
      let foe = p.forces[enemy];
      let neutral = p.forces.N;
      let owner = p.owner;
      let carry = p.carry;
      let capturedAt = owner === side ? 0 : -1;
      let lostAt = -1;
      let ownZeroAt = own > 0 ? -1 : 0;
      const additions = extra ? planned[p.id].concat(extra) : planned[p.id];
      const horizon = Math.max(lastArrival, additions.length ? Math.max(...additions.map(a => a.time)) : 0) + 16;
      for (let time = 1; time <= horizon; time++) {
        for (const a of arrivals[p.id]) {
          if (a.time !== time) continue;
          if (a.side === side) own += a.ships;
          else foe += a.ships;
        }
        for (const a of additions) if (a.time === time) own += a.ships;
        const previousOwner = owner;
        const active = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (neutral > 0 ? 1 : 0);
        let loss = 0;
        if (active > 1) {
          const smallest = Math.min(...[own, foe, neutral].filter(n => n > 0));
          loss = Math.min(smallest, 10 + Math.ceil(smallest * 0.3));
          if (own > 0) own -= loss;
          if (foe > 0) foe -= loss;
          if (neutral > 0) neutral -= loss;
        }
        const survivors = (own > 0 ? 1 : 0) + (foe > 0 ? 1 : 0) + (neutral > 0 ? 1 : 0);
        if (survivors === 1) owner = own > 0 ? side : foe > 0 ? enemy : null;
        else if (survivors === 0 && loss > 0) owner = null;
        if (owner !== previousOwner) carry = 0;
        if (owner && loss === 0) {
          const forces = owner === side ? own : foe;
          const total = Math.round((carry + p.baseProduction * 100 / (100 + forces)) * 1e9) / 1e9;
          const produced = Math.floor(total);
          if (owner === side) own += produced;
          else foe += produced;
          carry = Math.round((total - produced) * 1e9) / 1e9;
        }
        if (capturedAt < 0 && owner === side) capturedAt = time;
        if (p.owner === side && lostAt < 0 && owner !== side) lostAt = time;
        if (ownZeroAt < 0 && own === 0) ownZeroAt = time;
      }
      return { owner, own, foe, neutral, capturedAt, lostAt, ownZeroAt };
    }

    function send(from, to, ships) {
      if (ships <= 0 || available[from] < ships) return false;
      orders.push({ from, to, ships });
      available[from] -= ships;
      planned[to].push({ time: duration(planets[from], planets[to]), ships: Math.floor(remaining(ships, duration(planets[from], planets[to]))) });
      return true;
    }

    function cheapestDefense(p, lossTime) {
      let best = null;
      for (const source of planets) {
        if (source.id === p.id || available[source.id] <= 0 || source.owner !== side || fighting(source)) continue;
        const time = duration(source, p);
        if (time > lossTime || available[source.id] < 2) continue;
        let low = 1;
        let high = available[source.id];
        let safe = false;
        while (low <= high) {
          const mid = (low + high) >> 1;
          const arrival = Math.floor(remaining(mid, time));
          const result = project(p, [{ time, ships: arrival }]);
          const okay = result.lostAt < 0 && (!p.homeOf || result.ownZeroAt < 0);
          if (okay) {
            safe = true;
            high = mid - 1;
          } else low = mid + 1;
        }
        if (!safe) continue;
        const ships = high + 1;
        if (!best || ships < best.ships || (ships === best.ships && time < best.time)) best = { source, ships, time };
      }
      return best;
    }

    // First preserve planets that known fleets can actually take from us.
    const threats = [];
    for (const p of planets) {
      if (p.owner !== side || !arrivals[p.id].some(a => a.side === enemy)) continue;
      const result = project(p);
      if (result.lostAt > 0 || (p.homeOf && result.ownZeroAt >= 0)) {
        threats.push({ p, time: result.lostAt > 0 ? result.lostAt : result.ownZeroAt });
      }
    }
    threats.sort((a, b) => {
      const value = x => (x.p.homeOf === side ? 1e8 : 0) + (x.p.kind === 'objective' ? 1e5 : 0) + x.p.baseProduction * 100;
      return value(b) - value(a) || a.time - b.time;
    });
    for (const threat of threats) {
      let result = project(threat.p);
      let guard = 0;
      while ((result.lostAt >= 0 || (threat.p.homeOf && result.ownZeroAt >= 0)) && guard++ < 5) {
        const lossTime = result.lostAt > 0 ? result.lostAt : Math.max(1, result.ownZeroAt);
        const rescue = cheapestDefense(threat.p, lossTime);
        if (!rescue) break;
        send(rescue.source.id, threat.p.id, rescue.ships);
        result = project(threat.p);
      }
    }

    const home = planets.find(p => p.homeOf === side);
    const enemyHome = planets.find(p => p.homeOf === enemy);
    const objectives = planets.filter(p => p.kind === 'objective');
    const heldObjectives = objectives.filter(p => p.owner === side).length;
    const enemyObjectives = objectives.filter(p => p.owner === enemy).length;
    const ownCount = planets.filter(p => p.owner === side).length;

    // Keep a modest home buffer without freezing early economic growth.
    if (home && available[home.id] > 0) {
      const earlyReserve = state.turn < 8 ? 20 : ownCount < 4 ? 28 : 36;
      available[home.id] = Math.max(0, available[home.id] - earlyReserve);
    }

    if (state.turn === 0 && home) {
      const target = objectives.slice().sort((a, b) => duration(home, a) - duration(home, b))[0];
      const time = duration(home, target);
      const ships = launchCost(target.forces.N + 2, time);
      if (ships <= available[home.id]) send(home.id, target.id, ships);
    }

    // Secure a scoring pair before discretionary economic expansion. Planned
    // fleets are visible to project(), so several planets can join one attack.
    const claimed = new Set(state.flights.map(f => f.to));
    for (const p of planets) if (planned[p.id].length) claimed.add(p.id);
    if (ownCount >= 3 && (heldObjectives < 2 || enemyObjectives >= 2)) {
      const candidates = objectives.filter(p => p.owner !== side && project(p).owner !== side);
      candidates.sort((a, b) => {
        const rank = p => {
          const enemyPriority = p.owner === enemy && enemyObjectives >= 2 ? -180 : p.owner === enemy ? 70 : 0;
          const committedPenalty = claimed.has(p.id) && p.owner !== enemy ? 90 : 0;
          const distancePenalty = home ? duration(home, p) * 2 : 0;
          return enemyPriority + committedPenalty + p.forces[enemy] + p.forces.N + distancePenalty;
        };
        return rank(a) - rank(b);
      });
      const target = candidates[0];
      if (target) {
        let best = null;
        for (const source of planets) {
          if (source.owner !== side || source.id === target.id || fighting(source) || available[source.id] < 8) continue;
          const time = duration(source, target);
          let low = 1;
          let high = available[source.id];
          let possible = false;
          while (low <= high) {
            const mid = (low + high) >> 1;
            const arrival = Math.floor(remaining(mid, time));
            const result = project(target, [{ time, ships: arrival }]);
            if (result.owner === side && result.capturedAt > 0) {
              possible = true;
              high = mid - 1;
            } else low = mid + 1;
          }
          if (!possible) continue;
          const ships = high + 1;
          if (!best || ships < best.ships || (ships === best.ships && time < best.time)) best = { source, ships, time };
        }
        if (best) send(best.source.id, target.id, Math.min(available[best.source.id], best.ships + 2));
      }
    }

    const securedObjectives = objectives.filter(p => p.owner === side || project(p).owner === side).length;
    if (securedObjectives < 2 && ownCount >= 3) {
      for (const p of planets) if (p.owner === side) available[p.id] = 0;
    }

    // Expand ordinary planets with exact travel-loss calculations.
    const expansion = [];
    for (const source of planets) {
      if (source.owner !== side || fighting(source) || available[source.id] < 2) continue;
      for (const target of planets) {
        if (target.owner !== null || target.kind === 'objective' || target.forces[side] || target.forces[enemy] || claimed.has(target.id)) continue;
        if (arrivals[target.id].some(a => a.side === enemy)) continue;
        const time = duration(source, target);
        const ships = launchCost(target.forces.N + 2, time);
        if (ships > available[source.id]) continue;
        const score = target.baseProduction * 100 / (ships + time * 2.2) - time * 0.08;
        expansion.push({ source, target, ships, time, score });
      }
    }
    expansion.sort((a, b) => b.score - a.score || a.time - b.time || a.target.id - b.target.id);
    for (const item of expansion) {
      if (claimed.has(item.target.id) || available[item.source.id] < item.ships) continue;
      if (send(item.source.id, item.target.id, item.ships)) claimed.add(item.target.id);
    }

    // Reinforce held scoring planets before launching discretionary attacks.
    if (heldObjectives >= 2) {
      const targets = objectives.filter(p => p.owner === side && !fighting(p))
        .sort((a, b) => a.forces[side] - b.forces[side]);
      for (const target of targets) {
        const desired = enemyObjectives > 0 ? 55 : 38;
        if (target.forces[side] + planned[target.id].reduce((s, a) => s + a.ships, 0) >= desired) continue;
        let best = null;
        for (const source of planets) {
          if (source.id === target.id || source.owner !== side || fighting(source) || available[source.id] < 4) continue;
          const time = duration(source, target);
          const ships = launchCost(desired - target.forces[side], time);
          if (ships <= available[source.id] && (!best || ships < best.ships)) best = { source, ships };
        }
        if (best) send(best.source.id, target.id, best.ships);
      }
    }

    // Take weak enemy assets. Precise probes avoid sending fleets that cannot
    // survive the voyage; the home is prioritized when a real finish is possible.
    for (const source of planets) {
      if (source.owner !== side || fighting(source) || available[source.id] < 12) continue;
      const candidates = planets.filter(p => p.owner === enemy && p.id !== source.id);
      let best = null;
      for (const target of candidates) {
        const time = duration(source, target);
        if (remaining(available[source.id], time) < 4) continue;
        let low = 1;
        let high = available[source.id];
        let possible = false;
        while (low <= high) {
          const mid = (low + high) >> 1;
          const arrival = Math.floor(remaining(mid, time));
          const result = project(target, [{ time, ships: arrival }]);
          if (result.owner === side && result.capturedAt > 0) {
            possible = true;
            high = mid - 1;
          } else low = mid + 1;
        }
        if (!possible) continue;
        const ships = high + 1;
        const urgency = target.homeOf === enemy ? 100000 : target.kind === 'objective' ? 3000 + enemyObjectives * 1500 : target.baseProduction * 80;
        const value = urgency / (ships + time * 3) - time * 0.1;
        if (!best || value > best.value) best = { target, ships, time, value };
      }
      if (best && (best.target.homeOf === enemy || best.target.kind === 'objective' || available[source.id] >= 24)) {
        send(source.id, best.target.id, Math.min(available[source.id], best.ships + 2));
      }
    }

    return orders;
  };
}
