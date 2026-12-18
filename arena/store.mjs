import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';

const digest=source=>createHash('sha256').update(source).digest('hex');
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
  const match=/^A\0submissions\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\.mjs\0$/.exec(changes);
  if(!match)throw new Error('报名 PR 只能新增 submissions/<GitHub用户名>.mjs 一个文件');
  const name=match[1],path='submissions/'+name+'.mjs';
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
    return entry;
  }
  function list(){
    return readdirSync(dir).filter(s=>/^[1-9]\d*\.json$/.test(s)).map(s=>load(s.split('.')[0]));
  }
  function freeze(entry) {
    if(list().some(e=>e.name.toLowerCase()===entry.name.toLowerCase()))
      throw new Error('此选手已有冻结版本');
    const pr=prNumber(entry.pr);
    writeFileSync(join(dir,pr+'.json'),JSON.stringify(entry),{flag:'wx',mode:0o600});
  }
  return {load,freeze,list};
}
