import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initial} from '#engine';
import {snapshot,replay,adjudicate} from '#match';
import {labels} from '#bots';
import policy from '#policy' with {type:'json'};
import {sandbox,compete} from '../arena/runner.mjs';
import {schedule} from '../arena/schedule.mjs';
import {parseBotName,readSubmission,registry,verifyAuthor} from '../arena/store.mjs';

const input=JSON.stringify(snapshot(initial(71000)));
const example=readFileSync(new URL('../players/example.mjs',import.meta.url),'utf8');
async function probe(source) {
  const guest=sandbox(source);
  try{return await guest.decide(input,'A')}finally{guest.close()}
}
const strategy=body=>'export default ()=>()=>{'+body+'}';

test('isolated runtime exposes only the standard language and rule calculations',async()=>{
  const {orders}=await probe(example);
  assert(orders[0].ships===90);
  const test=await probe(strategy(`
    if ([typeof process,typeof require,typeof fetch,typeof Worker,typeof WebSocket,
      typeof global,typeof Deno,typeof Bun,typeof setTimeout].some(x=>x!=='undefined'))
      throw Error();
    return [];
  `));
  assert.deepEqual(test,{orders:[]});
  for(const name of ['node:fs','node:child_process','../players/example.mjs','https://example.com']){
    assert.equal((await probe('import "'+name+'";'+strategy('return []'))).error,'exception');
  }
});

test('VM memory and globals persist within one game, never across instances',async()=>{
  const source=`export default function create(){
    let n=0;
    return ()=>[{from:0,to:5,ships:++n}];
  }`;
  const p=sandbox(source);
  try{
    for(const n of [1,2])assert.equal((await p.decide(input,'A')).orders[0].ships,n);
    assert.equal((await probe(source)).orders[0].ships,1);
  }finally{p.close()}
});

test('the official projection API simulates an order against the public snapshot',async()=>{
  const result=await probe(`import {step} from '#engine';
    export default ()=>state=>{
      const order={from:0,to:3,ships:40};
      const future=step(state,{A:[order]});
      if(future.flights[0].id!==1||future.turn!==1||state.turn!==0)throw Error();
      return [order];
    };`);
  assert.deepEqual(result,{orders:[{from:0,to:3,ships:40}]});
});

test('time, memory, exception and format faults are classified and isolated',async()=>{
  assert.equal((await probe(strategy('for(;;){}'))).error,'timeout');
  assert.equal((await probe(strategy('new ArrayBuffer(300*1024*1024);return []'))).error,'memory');
  assert.equal((await probe(strategy('throw Error("bad")'))).error,'exception');
  assert.equal((await probe(strategy('return {}'))).error,'invalidResponse');
  assert.deepEqual(await probe(strategy('return []')),{orders:[]});
});

test('fault accumulation, penalty priority, double forfeit and deterministic replay',async()=>{
  const bad={name:'bad',source:strategy('return 42')};
  const record=await compete(42,bad,bad);
  assert.deepEqual(record.result,{winner:null,reason:'doubleForfeit'});
  assert.equal(replay(record).states.at(-1).turn,3);
  const oom=await compete(42,{name:'oom',source:strategy('new ArrayBuffer(300*1024*1024)')},{official:'score'});
  assert.deepEqual(oom.result,{winner:'B',reason:'forfeit'});
  assert.equal(replay(oom).states.at(-1).turn,1);
  const faults={A:0,B:0};
  let s=initial(42);
  for(const error of ['exception',null,'invalidResponse',null,'timeout']){
    if(error==='timeout')s.scores.A=100;
    s=adjudicate(s,{A:[],B:[],errors:{A:error}},faults);
  }
  assert.deepEqual(s.result,{winner:'B',reason:'forfeit'});
  assert.equal(faults.A,3);
});

test('official Bot IDs identify both a GitHub login and a model',()=>{
  assert.deepEqual(parseBotName('BlackJack513__gpt-5.4'),{login:'BlackJack513',model:'gpt-5.4'});
  assert.deepEqual(parseBotName('Pilot-1__model_v2.1'),{login:'Pilot-1',model:'model_v2.1'});
  for(const name of ['Pilot','__gpt-5','Pilot__','Pilot__a__b','Pilot___a','Pilot__a b',
    'Pilot__../x','-Pilot__a','Pilot__'+ 'x'.repeat(128)])assert.throws(()=>parseBotName(name));
});

test('freeze verifies the PR author and current head, not the commit author',async()=>{
  const entry={name:'Pilot__gpt-5.4',pr:123,commit:'abc'};
  const response=(login,sha)=>async url=>{
    assert.equal(url,'https://api.github.com/repos/BlackJack513/StellarFront/pulls/123');
    return Response.json({user:{login},head:{sha}});
  };
  await verifyAuthor(entry,response('Pilot','abc'));
  await assert.rejects(verifyAuthor(entry,response('Other','abc')),/作者/);
  await assert.rejects(verifyAuthor(entry,response('Pilot','def')),/更新/);
  await assert.rejects(verifyAuthor(entry,async()=>new Response(null,{status:403})),/未封存/);
});

test('official names longer than 40 characters survive replay verification',async()=>{
  const name='Long-GitHub-Username__model-family-2026-12-18';
  const bad={name,source:strategy('return 42')};
  const record=await compete(42,bad,{official:'rush'});
  assert.equal(replay(record).record.names.A,name);
});

test('PR parser permits a single plain submission, never executes its contents during import',t=>{
  const temp=mkdtempSync(join(tmpdir(),'stellar-front-registry-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const db=registry(temp);
  const files='A\0submissions/Pilot-1__gpt-5.4.mjs\0';
  const git=(changes=files,mode='100644')=>cmd=>({
    fetch:'', 'rev-parse':'a'.repeat(40),diff:changes,'ls-tree':mode+' blob 123','cat-file':example
  })[cmd];
  const entry=readSubmission('123',git());
  db.freeze(entry);
  assert.deepEqual(db.load(123),entry);
  assert.throws(()=>db.freeze({...entry,pr:124}));
  assert.throws(()=>db.freeze({...entry,pr:124,name:'pilot-1__GPT-5.4'}),/已封存/);
  db.freeze({...entry,pr:124,name:'Pilot-1__other-model'});
  db.freeze({...entry,pr:125,name:'Pilot-2__gpt-5.4'});
  assert.equal(db.list().length,3);
  assert.throws(()=>readSubmission(123,git(files.replace('__gpt-5.4',''))));
  assert.throws(()=>readSubmission('../123',git()));
  assert.throws(()=>readSubmission(123,git(files+files)));
  assert.throws(()=>readSubmission(123,git(files,'120000')));
  assert.throws(()=>readSubmission(123,git(files.replace('submissions','src'))));
  writeFileSync(join(temp,'entries','123.json'),JSON.stringify({...entry,source:'changed'}));
  assert.throws(()=>db.load(123));
});

test('fetch an actual Git PR ref, inspect and freeze an immutable source without checkout',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'stellar-pr-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const run=(bin,...args)=>execFileSync(bin,args,{cwd,encoding:'utf8',stdio:'pipe'}).trim();
  const git=(...args)=>run('git',...args);
  git('init','-b','main');
  git('config','user.name','Fixture');
  git('config','user.email','fixture@example.invalid');
  git('config','commit.gpgsign','false');
  git('commit','--allow-empty','-m','base');
  git('remote','add','origin','.');
  git('update-ref','refs/remotes/origin/main','HEAD');
  mkdirSync(join(cwd,'submissions'));
  writeFileSync(join(cwd,'submissions/Pilot__gpt-5.4.mjs'),example);
  git('add','submissions/Pilot__gpt-5.4.mjs');
  const tree=git('write-tree');
  const sha=git('commit-tree',tree,'-p','HEAD','-m','entry');
  // Keep the Git ref and CLI real, stub just the public GitHub metadata endpoint.
  writeFileSync(join(cwd,'github.mjs'),`globalThis.fetch=async()=>Response.json({
    user:{login:'Pilot'},head:{sha:'${sha}'}
  })`);
  const cli=(...args)=>run(process.execPath,'--import','./github.mjs',
    fileURLToPath(new URL('../arena/entries.mjs',import.meta.url)),...args);
  git('update-ref','refs/pull/23/head',sha);
  const before=git('rev-parse','HEAD');
  assert(cli('inspect','23').includes(sha));
  assert.throws(()=>cli('freeze','23',before));
  assert(cli('freeze','23',sha).includes('已封存'));
  assert.equal(registry(join(cwd,'.arena')).load(23).commit,sha);
  assert.equal(registry(join(cwd,'.arena')).load(23).name,'Pilot__gpt-5.4');
  assert.equal(git('rev-parse','HEAD'),before);
});

test('50 unique seeds, mirrored slots and 5 official opponents',()=>{
  const games=schedule(1,2);
  assert.equal(Object.keys(labels).length,policy.development.officialBotCount);
  assert.equal(games.length,100);
  assert.equal(new Set(games.map(g=>g.seed)).size,50);
  for(let i=0;i<100;i+=2){
    assert.deepEqual(games[i],{seed:games[i+1].seed,A:1,B:2});
    assert.deepEqual(games[i+1],{seed:games[i].seed,A:2,B:1});
  }
});
