import assert from 'node:assert/strict';
import { generate } from '#map';
import rules from '#rules' with { type: 'json' };
const { map: cfg, travel } = rules;
const { width, height, margin, home, objective } = cfg;
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const withinBounds = p => p.x >= margin && p.x <= width - margin
  && p.y >= margin && p.y <= height - margin;

function validate(planets, spacing) {
  const homes = planets.filter(p => p.kind === 'home');
  assert.deepEqual(homes.map(p => p.owner), ['A', 'B']);
  assert.equal(planets.filter(p => p.kind === 'objective').length, 3);
  for (const t of cfg.ordinary) {
    assert.equal(planets.filter(p => p.tier === t.tier).length, 2 * t.pairs);
  }
  for (const h of homes) {
    assert(planets.some(p => p.tier === 'light' && distance2(p, h) <= cfg.maxStarterDistance ** 2));
  }
  let shortest = Infinity;
  for (const [i, p] of planets.entries()) {
    assert(withinBounds(p));
    const other = planets.find(q => p.x + q.x === width && p.y + q.y === height);
    assert(other && p.kind === other.kind && p.tier === other.tier && p.ships === other.ships
      && p.baseProduction === other.baseProduction);
    assert.equal(other.owner, p.owner === 'A' ? 'B' : p.owner === 'B' ? 'A' : null);
    for (const q of planets.slice(i + 1)) {
      const d = Math.sqrt(distance2(p, q));
      assert(d >= spacing);
      shortest = Math.min(shortest, Math.ceil(d / travel.speed));
    }
  }
  assert(shortest >= travel.minTurns);
  return shortest;
}

const [mode = '--check', arg] = process.argv.slice(2);
const n = Number(arg ?? (mode === '--check' ? 1000 : 42));
assert(Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff, '参数应为无符号 32 位整数');
if (mode === '--seed') {
  const planets = generate(n);
  validate(planets, cfg.minDistance);
  console.log(JSON.stringify({ seed: n, planets }, null, 2));
} else {
  assert(mode === '--check' && n > 0, '用法：node map.mjs --check 1000 或 --seed 42');
  for (let seed = 0; seed < n; seed++) {
    const planets = generate(seed);
    validate(planets, cfg.minDistance);
    assert.deepEqual(generate(seed), planets);
  }
  // 额外验证更稀疏的地图，不把最短航时等于 minTurns 当作验收条件。
  const spacing = Math.max(cfg.minDistance, travel.minTurns * travel.speed + 1);
  const shortest = validate(generate(42, spacing), spacing);
  assert(shortest > travel.minTurns);
  console.log('通过 ' + n + ' 个种子。额外稀疏地图的最短航时为 ' + shortest + ' 回合。');
}
