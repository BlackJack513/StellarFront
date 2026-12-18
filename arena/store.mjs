import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, readdirSync, unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import policy from '#policy' with {type:'json'};

const digest=source=>createHash('sha256').update(source).digest('hex');

export function parseBotName(name) {
  const {separator,maxLength}=policy.botName;
  const [login,model,...extra]=typeof name==='string'?name.split(separator):[];
  if(!login || !model || extra.length || name.length>maxLength || login.length>39 ||
     !/^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(login) ||
     !/^[a-zA-Z0-9]+(?:[._-][a-zA-Z0-9]+)*$/.test(model)) {
    throw new Error('Bot 名应为 GitHub用户名__模型名，例如 BlackJack513__gpt-5.4');
  }
  return {login,model};
}

// A Git commit's author field is not the GitHub identity that submitted the PR.
export async function verifyAuthor(entry,request=fetch) {
  const {login}=parseBotName(entry.name);
  const url='https://api.github.com/repos/BlackJack513/StellarFront/pulls/'+prNumber(entry.pr);
  const response=await request(url,{signal:AbortSignal.timeout(10000),redirect:'error',
    headers:{'User-Agent':'StellarFront-referee','Accept':'application/vnd.github+json'}});
  if(!response.ok)throw new Error('无法核对 GitHub PR 作者，未封存。HTTP '+response.status);
  const pr=await response.json();
  if(pr.head?.sha!==entry.commit)throw new Error('PR 已更新，请重新 inspect');
  if(pr.user?.login!==login)throw new Error('Bot 用户名必须与 GitHub PR 作者完全一致');
}
export function prNumber(value) {
  if (!/^[1-9][0-9]{0,9}$/.test(String(value))) throw new Error('请使用正整数 PR 编号');
  return Number(value);
}

// Read Git objects only. No checkout, dependency installation or PR scripts.
export function readSubmission(number, git, base='origin/main') {
  const pr=prNumber(number);
  const ref='refs/pull/'+pr+'/head';
  git('fetch','--no-tags','--no-recurse-submodules','origin',ref);
  const commit=git('rev-parse','--verify','FETCH_HEAD^{commit}').trim();
  if(!/^[a-f0-9]{40,64}$/.test(commit))throw new Error('提交标识无效');
  const changes=git('diff','--no-ext-diff','--no-textconv','--no-renames','--name-status','-z',base+'...'+commit);
  const match=/^A\0submissions\/([^/\0]+)\.mjs\0$/.exec(changes);
  if(!match)throw new Error('报名 PR 只能新增 submissions/<GitHub用户名>__<模型名>.mjs 一个文件');
  const name=match[1],path='submissions/'+name+'.mjs';
  parseBotName(name);
  if(!git('ls-tree',commit,'--',path).startsWith('100644 blob '))throw new Error('只接受普通文本文件');
  const source=git('cat-file','blob',commit+':'+path);
  if(!source.trim() || source.includes('\0'))throw new Error('请提交非空 JavaScript 文本');
  return {pr,commit,name,source,sha256:digest(source)};
}
export function git(...args) {
  return execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','inherit'],maxBuffer:16*1024*1024});
}

export function registry(root='.arena') {
  const dir=join(root,'entries');
  mkdirSync(dir,{recursive:true,mode:0o700});
  function load(number) {
    const pr=prNumber(number);
    const entry=JSON.parse(readFileSync(join(dir,pr+'.json'),'utf8'));
    if(entry.pr!==pr || digest(entry.source)!==entry.sha256)throw new Error('提交记录与源码摘要不符');
    parseBotName(entry.name);
    return entry;
  }
  function list(){
    return readdirSync(dir).filter(s=>/^[1-9]\d*\.json$/.test(s)).map(s=>load(s.split('.')[0]));
  }
  function freeze(entry) {
    parseBotName(entry.name);
    const pr=prNumber(entry.pr);
    // Concurrent PRs with different numbers must not claim the same Bot.
    const key=entry.name.toLowerCase();
    const claim=join(dir,key+'.lock');
    writeFileSync(claim,String(pr),{flag:'wx',mode:0o600});
    try {
      if(list().some(e=>e.name.toLowerCase()===key))
        throw new Error('该 GitHub 用户与模型组合已封存，每个组合只允许一个 Bot');
      writeFileSync(join(dir,pr+'.json'),JSON.stringify(entry),{flag:'wx',mode:0o600});
    } finally {unlinkSync(claim)}
  }
  return {load,freeze,list};
}
