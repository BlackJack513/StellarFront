import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,stats,remaining,duration,fighting} from '#engine';
import {bot} from '#bots';
import {simulate,replay} from '#match';

function occupy(s,id,side,ships=30){
  const p=s.planets[id];
  p.owner=side;
  p.forces={A:0,B:0,N:0,[side??'N']:ships};
  return p;
}
function arriving(s,side,to,amount){
  // A real two-turn flight, positioned one turn before landing.
  let initial=amount;
  while(Math.floor(remaining(initial,2))<amount)initial++;
  s.flights.push({side,id:s.nextId++,from:side==='A'?0:1,to,elapsed:1,
    ships:remaining(initial,1),initial,duration:2});
}
const orders=(...ships)=>({A:ships.map((n,i)=>({from:0,to:5+i,ships:n}))});

test('minimum distance, fixed routes and deterministic seed',()=>{
  const s=initial(71000);
  assert.deepEqual(initial(71000),s);
  assert.deepEqual(s.planets.slice(1,5).map(q=>duration(s.planets[0],q)),[22,12,11,12]);
  assert.equal(s.planets.length,41);
  for(const a of s.planets)for(const b of s.planets)if(a!==b)assert(duration(a,b)>=2);
  assert.throws(()=>initial(-1));
});
test('all orders from an overspent planet fail without affecting other sources',()=>{
  const s=initial(42);occupy(s,8,'A');
  const batch=orders(55,45);
  batch.A.push({from:8,to:1,ships:29});
  const after=step(s,batch);
  assert.deepEqual(after.flights.map(f=>f.from),[8]);
  assert.equal(after.events[0].reason,'reserve');
  assert.equal(step(s,orders(55,44)).flights.length,2);
  assert.equal(step(s,orders(100)).flights.length,0);
  assert.equal(s.planets[0].forces.A,100);
});
test('reject illegal amounts, invalid targets, impersonation and launches during combat',()=>{
  const s=initial(0);
  const batch=orders(0,-1,1.5,Infinity,NaN);
  batch.A.push({from:1,to:5,ships:1},{from:0,to:0,ships:2},{from:0,to:100,ships:1});
  assert.equal(step(s,batch).events.filter(e=>e.type==='invalid').length,8);
  s.planets[0].forces.B=1;
  assert.equal(step(s,orders(3)).events[0].reason,'battle');
});
test('unlimited orders, canonical execution and independent attrition',()=>{
  const s=initial(9);
  const batch=orders(15,10,25);
  const state=step(s,batch);
  batch.A.reverse();
  assert.deepEqual(step(s,batch),state);
  const many=Array.from({length:99},()=>({from:0,to:5,ships:1}));
  assert.equal(step(s,{A:many}).events.filter(e=>e.type==='launch').length,99);
  assert.equal(remaining(6,2),1.8024);
  assert.equal(remaining(5,2),.842);
  assert.equal(remaining(1,1),0);
});
test('launch turn counts, surviving harassment blocks one production cycle, attrition does not',()=>{
  const s=initial(26708);
  occupy(s,27,'B',10);
  const run=n=>step(s,{A:[{from:0,to:27,ships:n}]});
  const first=run(6);
  assert.equal(first.flights[0].elapsed,1);
  assert.equal(first.flights[0].duration,2);
  const hit=step(first),p=hit.planets[27];
  assert.equal(p.loss,1);
  assert.equal(p.forces.B,first.planets[27].forces.B-1);
  assert.equal(p.carry,first.planets[27].carry);
  assert.equal(fighting(p),false);
  assert(step(hit).planets[27].forces.B>p.forces.B);
  const miss=step(run(5));
  assert.equal(miss.planets[27].loss,0);
  assert(miss.events.some(e=>e.type==='spent'));
});
test('one three-way battle per turn, then simultaneous two-way combat',()=>{
  const s=initial(71000);
  occupy(s,5,null,10);
  arriving(s,'A',5,60);arriving(s,'B',5,85);
  const t=step(s);
  assert.deepEqual(t.planets[5].forces,{N:0,A:50,B:75});
  assert.equal(t.planets[5].owner,null);
  assert.equal(t.planets[5].loss,10);
  assert.deepEqual(step(t).planets[5].forces,{N:0,A:25,B:50});
  let final=t;
  while(fighting(final.planets[5]))final=step(final);
  assert.equal(final.planets[5].owner,'B');
  assert.equal(final.planets[5].forces.B,25);
});
test('same-turn defenders merge before loss and the order of arrivals is immaterial',()=>{
  const s=initial(30);occupy(s,5,'A',10);
  arriving(s,'B',5,55);arriving(s,'A',5,80);arriving(s,'B',5,5);
  const t=step(s);
  assert.deepEqual(t.planets[5].forces,{A:62,B:32,N:0});
  s.flights.reverse();
  assert.deepEqual(step(s).planets,t.planets);
});
test('all three forces can be destroyed, empty neutral planets do not produce',()=>{
  const s=initial(13);
  const p=occupy(s,5,null,10);p.forces.A=p.forces.B=10;
  const t=step(step(s));
  assert.deepEqual(t.planets[5].forces,{A:0,B:0,N:0});
  assert.equal(t.planets[5].owner,null);
  arriving(t,'A',5,1);
  assert.equal(step(t).planets[5].owner,'A');
});
test('production carry accumulates, freezes in battle and clears on capture',()=>{
  const s=initial(1),p=occupy(s,5,'A',100);
  p.baseProduction=3;
  const t=step(s);
  assert.equal(t.planets[5].carry,.5);
  assert.equal(t.planets[5].forces.A,101);
  assert.equal(step(t).planets[5].forces.A,102);
  t.planets[5].forces.A=2;
  arriving(t,'B',5,12);
  const q=step(t).planets[5];
  assert.equal(q.carry,0);assert.equal(q.owner,'B');assert.equal(q.forces.B,10);
});
test('contested points count for the defender, 3 points still earn only one per turn, win at 100',()=>{
  const s=initial(42);
  for(const i of [2,3,4])occupy(s,i,'B',100);
  s.planets[3].forces.A=150;s.planets[4].forces.A=150;
  s.scores.B=49;
  const t=step(s);assert.equal(t.scores.B,50);assert.equal(t.result,null);
  t.scores.B=99;
  const end=step(t);
  assert.deepEqual(end.result,{winner:'B',reason:'score'});
  assert.throws(()=>step(end));
});
test('annihilating a home beats reaching 100 points, both homes lost is a draw',()=>{
  const s=initial(42);
  for(const i of [2,3])occupy(s,i,'A');
  s.scores.A=99;
  occupy(s,0,'A',10).forces.B=10;
  assert.deepEqual(step(s).result,{winner:'B',reason:'home'});
  occupy(s,1,'B',10).forces.A=10;
  assert.deepEqual(step(s).result,{winner:null,reason:'bothHomes'});
});
test('turn 1000 resolves points, capacity, all forces including in-flight or draw',()=>{
  const s=initial(0);s.turn=999;
  assert.deepEqual(step(s).result,{winner:null,reason:'draw'});
  const t=step(s,orders(20));
  assert.equal(stats(t,'A').ships,t.planets[0].forces.A+t.flights[0].ships);
  assert.deepEqual(t.result,{winner:'B',reason:'limit-ships'});
  occupy(s,8,'A',1);s.planets[1].forces.B=400;
  assert.deepEqual(step(s).result,{winner:'A',reason:'limit-capacity'});
  s.scores.B=1;
  assert.deepEqual(step(s).result,{winner:'B',reason:'limit-score'});
});
test('players see independent snapshots of the same turn and replay regenerates all states',()=>{
  let observed;
  const strategy=bot('expand'),other=bot('center');
  const run=simulate(71000,{
    A:(s,side)=>{observed=structuredClone(s);const batch=strategy(s,side);s.planets.length=0;return batch},
    B:(s,side)=>{assert.deepEqual(s,observed);return other(s,side)}
  },{A:'a',B:'b'});
  assert.equal(run.record.result.winner,'A');
  const stored=JSON.parse(JSON.stringify(run.record));
  assert.deepEqual(replay(stored).states,run.states);
  stored.result.winner='B';assert.throws(()=>replay(stored));
  stored.version='other';assert.throws(()=>replay(stored));
});
