import { fighting, duration, remaining, distance } from '#engine';
import rules from '#rules' with {type:'json'};

export const labels = {expand:'近邻扩张', center:'中线争夺', rush:'直袭母星',
  fortress:'堡垒防守', score:'战略积分'};

// Find the cheapest launch that arrives with enough ships to take a neutral.
function cost(need, turns) {
  const rate = rules.travel.lossPercentPerTurn / 100;
  const fixed = rules.travel.fixedLossPerTurn;
  if (!rate) return need + turns * fixed;
  return Math.ceil((need + fixed/rate)/(1-rate)**turns - fixed/rate - 1e-9);
}

export function bot(style) {
  if (!Object.hasOwn(labels,style)) throw new Error('未知陪练：'+style);
  return (state, side) => {
    const enemy = side === 'A' ? 'B' : 'A';
    // Give both sides the same tie-breaking order in their own rotated view.
    // Public IDs stay unchanged. The map emits two homes, three objectives,
    // then opposite pairs of ordinary planets.
    const {flights} = state;
    const planets = side==='A' ? state.planets : state.planets.map((_,i)=>
      state.planets[i<5 ? [1,0,4,3,2][i] : i%2 ? i+1 : i-1]);
    const own = planets.filter(p=>p.owner===side);
    const home = own.find(p=>p.homeOf===side);
    const objectives = planets.filter(p=>p.kind==='objective');
    const held = objectives.filter(p=>p.owner===side);
    const fortress = style==='fortress', scoring = style==='score';
    const enemyHome = planets.find(p=>p.homeOf===enemy);
    const committed = new Set(flights.filter(f=>f.side===side).map(f=>f.to));
    const pressure = state.planets.map(p=>p.forces[enemy]-p.forces[side]);
    for(const f of flights) {
      pressure[f.to] += (f.side===side ? -1:1)*Math.floor(remaining(f.initial,f.duration));
    }
    const commands = [];
    for (const p of own) {
      if (fighting(p)) continue;
      const guard = p.homeOf ? (fortress ? 48 : 20) :
        p.kind==='objective' ? (scoring ? 70 : 24) : (fortress ? 12 : 5);
      const reserve = guard + Math.max(0,pressure[p.id]+p.forces[side]);
      const available = p.forces[side] - reserve;
      if (available < 14) continue;
      const send = (q,n) => {
        commands.push({from:p.id,to:q.id,ships:n});
        pressure[q.id]-=Math.floor(remaining(n,duration(p,q)));
        committed.add(q.id);
      };
      const nearest = (targets,rank) => targets.sort((a,b)=>rank(a)-rank(b))[0];
      // Build a home reserve before committing to a counterattack.
      if (fortress && p!==home && pressure[home.id]>-100 && available>=22 &&
          remaining(available,duration(p,home))>=8) {
        send(home, available);
        continue;
      }
      const rescue = nearest(own.filter(q=>q!==p && pressure[q.id]>0 && (q.homeOf || q.kind==='objective')),
        q=>distance(p,q)-(q.homeOf?500:0));
      if (rescue && remaining(available,duration(p,rescue)) >= 6) {
        send(rescue,available);
        continue;
      }
      const push = style==='rush' && (own.length>=4 || state.turn>=28);
      if (push && remaining(available,duration(p,enemyHome)) >= 15) {
        send(enemyHome,available);
        continue;
      }
      // Once two objectives are held, reinforce the weaker one instead of pursuing kills.
      if (scoring && own.length>=4 && available>=26) {
        const defending = held.length>=rules.match.objectivesRequired;
        const targets = defending ? held.filter(q=>q!==p) : objectives.filter(q=>q.owner!==side);
        const q=nearest(targets,q=>distance(p,q)+(defending ? -pressure[q.id] :
          pressure[q.id]+q.forces.N+(committed.has(q.id)?45:0))*4);
        if (q && remaining(available,duration(p,q))>=12 &&
            (defending || q.owner===enemy || committed.has(q.id) || available>=cost(q.forces.N+4,duration(p,q)))) {
          send(q,available);
          continue;
        }
      }
      const neutral = planets.filter(q=>!q.owner && !committed.has(q.id) && !q.forces[side] &&
        cost(q.forces.N+4,duration(p,q))<=available);
      const rank = q=>distance(p,q)-q.baseProduction*9-
        (q.kind==='objective' ? (style==='center'?650:80) : 0);
      const target = nearest(neutral,rank);
      if (target && (!push || own.length<6) &&
          (target.kind==='objective'||rank(target)<400||own.length<4||style==='expand')) {
        send(target, cost(target.forces.N+4,duration(p,target)));
        continue;
      }
      const foes = planets.filter(q=>q.owner===enemy);
      const goals = planets.filter(q=>q.kind==='objective' && q.owner!==side);
      const q = style==='center' && goals.length
        ? nearest(goals,q=>distance(p,q)+Math.max(0,-pressure[q.id])*4)
        : nearest(foes,q=>distance(p,q)+Math.max(0,q.forces[enemy])*2);
      if (scoring && held.length>=rules.match.objectivesRequired) continue;
      if (!push && q && available>=(fortress?50:25) && remaining(available,duration(p,q))>=12) send(q,available);
    }
    return commands;
  };
}
