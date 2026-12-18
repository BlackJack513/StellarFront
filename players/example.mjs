// 每次调用工厂得到一个独立的决策函数，局内记忆可放在闭包中。
import { distance, duration, remaining, fighting } from '#engine';

export default function create() {
  return (state,side) => {
    const orders=[];
    for(const p of state.planets) {
      if(p.owner!==side || fighting(p) || p.forces[side]<45) continue;
      const target=state.planets.filter(q=>q.owner!==side)
        .sort((a,b)=>distance(p,a)-distance(p,b))[0];
      const ships=p.forces[side]-10;
      if (target && remaining(ships,duration(p,target))>=1)
        orders.push({from:p.id,to:target.id,ships});
    }
    return orders;
  };
}
