import rules from '#rules' with { type: 'json' };
const { map: cfg, travel } = rules;
const { width, height, margin, home, objective } = cfg;
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const rotate = p => ({ ...p, x: width - p.x, y: height - p.y });
const withinBounds = p => p.x >= margin && p.x <= width - margin
  && p.y >= margin && p.y <= height - margin;


export function generate(seed, spacing = cfg.minDistance) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('无效的地图种子');
  let state = seed;
  function integer(lo, hi) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return lo + Math.floor((hi - lo + 1) * state / 2 ** 32);
  }
  // 距离下限可以取等号，回合下限要求 d 严格大于 (minTurns - 1) × speed。
  const separated = (a, b) => distance2(a, b) >= spacing ** 2
    && distance2(a, b) > ((travel.minTurns - 1) * travel.speed) ** 2;
  const fixed = [
    { ...home, kind: 'home', owner: 'A' },
    { ...rotate(home), kind: 'home', owner: 'B' },
    ...[-1, 0, 1].map(i => ({
      x: width / 2, y: height / 2 + i * objective.offsetY,
      kind: 'objective', owner: null, ships: objective.ships, baseProduction: objective.baseProduction
    }))
  ];
  if (!fixed.every((p, i) => withinBounds(p) && fixed.slice(0, i).every(q => separated(p, q)))) throw new Error('固定星球位置与边界、间距或航时参数冲突');
  const tiers = cfg.ordinary.flatMap(t => Array(t.pairs).fill(t));
  const starter = tiers.splice(tiers.findIndex(t => t.tier === 'light'), 1)[0];
  if (starter?.tier !== 'light') throw new Error('缺少轻防星球');
  for (let layout = 0; layout < cfg.maxLayouts; layout++) {
    const planets = [...fixed];
    const order = [...tiers];
    for (let i = order.length - 1; i > 0; i--) {
      const j = integer(0, i);
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.unshift(starter);
    for (const [index, { tier, ships, baseProduction }] of order.entries()) {
      let placed = false;
      for (let attempt = 0; attempt < cfg.attemptsPerPair; attempt++) {
        const p = {
          x: integer(margin, width / 2 - 1), y: integer(margin, height - margin),
          kind: 'ordinary', owner: null, tier, ships, baseProduction
        };
        if (index === 0 && distance2(p, home) > cfg.maxStarterDistance ** 2) continue;
        const q = rotate(p);
        if (!separated(p, q) || !planets.every(r => separated(p, r) && separated(q, r))) continue;
        planets.push(p, q);
        placed = true;
        break;
      }
      if (!placed) break;
    }
    if (planets.length === fixed.length + order.length * 2) {
      return planets.map((p, id) => ({ id, ...p }));
    }
  }
  throw new Error('地图生成超出尝试上限，seed=' + seed);
}
