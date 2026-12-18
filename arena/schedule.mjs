import {randomInt} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import policy from '#policy' with {type:'json'};
import {compete} from './runner.mjs';
import {replay} from '#match';

export function schedule(a,b) {
  const {mapsPerPair,gamesPerPair,swapSides}=policy.series;
  if(!swapSides||mapsPerPair*2!==gamesPerPair)throw new Error('赛制参数不一致');
  const seeds=new Set();
  while(seeds.size<mapsPerPair)seeds.add(randomInt(2**32));
  return [...seeds].flatMap(seed=>[{seed,A:a,B:b},{seed,A:b,B:a}]);
}

export async function runSeries(a,b,root='.arena',onGame=()=>{}) {
  if(a.pr===b.pr || a.name.toLowerCase()===b.name.toLowerCase())throw new Error('需要两个不同 Bot');
  const dir=join(root,'series',a.pr+'-'+b.pr+'-'+Date.now());
  mkdirSync(dir,{recursive:true,mode:0o700});
  const save=(file,data)=>writeFileSync(join(dir,file+'.json'),JSON.stringify(data),{flag:'wx',mode:0o600});
  const games=schedule(a.pr,b.pr);
  const entries=new Map([[a.pr,a],[b.pr,b]]);
  const metadata=({pr,name,commit,sha256})=>({pr,name,commit,sha256});
  const entrants=[metadata(a),metadata(b)];
  save('schedule',{entrants,games});
  const wins={[a.pr]:0,[b.pr]:0},results=[];
  let draws=0;
  for (const game of games) {
    const record=await compete(game.seed,entries.get(game.A),entries.get(game.B));
    replay(record);
    const winner=game[record.result.winner]??null;
    if (winner) wins[winner]++; else draws++;
    const summary={...game,winner,turns:record.orders.length,reason:record.result.reason};
    results.push(summary);
    save(String(results.length).padStart(3,'0'),record);
    onGame(results.length,summary);
  }
  save('results',{entrants,wins,draws,results});
  return {dir,wins,draws};
}
