import {readFileSync,writeFileSync} from 'node:fs';
import {bot,labels} from '#bots';
import {simulate,replay} from '#match';

async function policy(id) {
  if (Object.hasOwn(labels,id)) return bot(id);
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) throw new Error('仅可指定陪练或本地 players 下的策略名');
  const {default:create} = await import('./players/'+id+'.mjs');
  return create();
}

const [seed='71000',a='expand',b='center',file]=process.argv.slice(2);
const {states,record} = seed==='--replay'
  ? replay(JSON.parse(readFileSync(a,'utf8')))
  : simulate(Number(seed),{A:await policy(a),B:await policy(b)},{A:labels[a]??a,B:labels[b]??b});
if (file) writeFileSync(file,JSON.stringify(record),{flag:'wx'});
const {turn,scores,result}=states.at(-1);
console.log(JSON.stringify({seed:record.seed,names:record.names,turn,scores,result,
  invalid:states.reduce((sum,s)=>sum+s.events.filter(e=>e.type==='invalid').length,0)},null,2));
