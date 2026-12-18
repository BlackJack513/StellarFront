import assert from 'node:assert/strict';
import {simulate,replay} from '#match';
import {bot,labels} from '#bots';

let games=0, turns=0, flights=0, threeWay=0;
const results={};
const styles=Object.keys(labels);
for (const seed of [71000,60442,28607,26708]) {
  const pairs=new Map();
  for (const a of styles) for (const b of styles) {
    const {states,record}=simulate(seed,{A:bot(a),B:bot(b)},{A:a,B:b});
    assert.deepEqual(replay(JSON.parse(JSON.stringify(record))).states,states);
    const {turn,scores:{A,B},result:{winner,reason}}=states.at(-1);
    const reverse=pairs.get(b+'-'+a);
    const winningBot=winner===null?null:winner==='A'?a:b;
    if (reverse) assert.deepEqual({turn,A:B,B:A,winningBot,reason},reverse);
    if (a===b) assert.equal(winner,null);
    pairs.set(a+'-'+b,{turn,A,B,winningBot,reason});
    results[reason]=(results[reason]??0)+1;
    games++;turns+=turn;
    for (const s of states) {
      assert(!s.events.some(e=>e.type==='invalid'));
      threeWay+=s.events.filter(e=>e.type==='battle' && e.active.length===3).length;
      flights+=s.events.filter(e=>e.type==='launch').length;
      for (const p of s.planets) {
        assert(p.carry>=0 && p.carry<1);
        assert(Object.values(p.forces).every(n=>Number.isInteger(n) && n>=0));
      }
    }
  }
}
console.log({games,turns,flights,threeWay,results});
