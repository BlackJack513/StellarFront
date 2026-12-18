import {git,readSubmission,registry,verifyAuthor} from './store.mjs';
import {sandbox} from './runner.mjs';
import {initial} from '#engine';
import {snapshot} from '#match';

const [cmd,number,approved]=process.argv.slice(2);
const db=registry();
function describe({pr,name,commit,sha256}){return {pr,name,commit,sha256}}
if(cmd==='list') {
  console.table(db.list().map(describe));
} else if(cmd==='inspect'||cmd==='freeze'){
  const entry=readSubmission(number,git);
  console.log(describe(entry));
  if(cmd==='freeze' && entry.commit!==approved)
    throw new Error('请先 inspect 并核对作者及完整提交 SHA，PR 更新后需要重新确认');
  if(cmd==='freeze')await verifyAuthor(entry);
  const guest=sandbox(entry.source);
  try {
    const result=await guest.decide(JSON.stringify(snapshot(initial(71000))),'A');
    if(result.error)console.warn('首回合试跑异常，正式赛按规则累计判罚：'+result.error);
    else console.log('首回合试跑通过，指令数',result.orders.length);
  } finally {guest.close()}
  if(cmd==='freeze'){
    db.freeze(entry);
    console.log('已封存 PR #'+entry.pr);
  }
} else {
  console.log('npm run arena -- inspect <PR号> | freeze <PR号> <完整提交SHA> | list');
}
