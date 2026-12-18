import {readFileSync,writeFileSync} from 'node:fs';
import {labels} from '#bots';
import {replay} from '#match';
import {compete} from './arena/runner.mjs';
import {parseBotName} from './arena/store.mjs';

function policy(id) {
  if (Object.hasOwn(labels,id)) return {official:id};
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) parseBotName(id);
  return {name:id,source:readFileSync(new URL('./players/'+id+'.mjs',import.meta.url),'utf8')};
}

const [seed='71000',a='expand',b='center',file]=process.argv.slice(2);
const record = seed==='--replay'
  ? JSON.parse(readFileSync(a,'utf8'))
  : await compete(Number(seed),policy(a),policy(b));
const {states}=replay(record);
if (file) writeFileSync(file,JSON.stringify(record),{flag:'wx'});
const {turn,scores,result}=states.at(-1);
console.log(JSON.stringify({seed:record.seed,names:record.names,turn,scores,result,
  invalid:states.reduce((sum,s)=>sum+s.events.filter(e=>e.type==='invalid').length,0)},null,2));
