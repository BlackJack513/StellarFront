import {registry} from './store.mjs';
import {runSeries} from './schedule.mjs';

const [a,b]=process.argv.slice(2),db=registry();
const left=db.load(a),right=db.load(b);
const names=new Map([left,right].map(entry=>[entry.pr,entry.name]));
const report=await runSeries(left,right,'.arena',(n,game)=>{
  console.log(n,game.seed,game.turns,game.winner?names.get(game.winner):'平局',game.reason);
});
console.log(report);
