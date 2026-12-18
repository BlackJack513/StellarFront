import {registry} from './store.mjs';
import {runSeries} from './schedule.mjs';

const [a,b]=process.argv.slice(2),db=registry();
const report=await runSeries(db.load(a),db.load(b),'.arena',(n,game)=>{
  console.log(n,game.seed,game.turns,game.winner?'PR #'+game.winner:'平局',game.reason);
});
console.log(report);
