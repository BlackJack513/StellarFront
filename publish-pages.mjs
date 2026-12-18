// Publish the self-contained simulator only, without checking out the Pages branch.
import './build.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const cwd=new URL('.',import.meta.url);
function git(args,input){
  return execFileSync('git',args,{cwd,input,encoding:'utf8',stdio:['pipe','pipe','inherit']}).trim();
}
const ref='refs/heads/gh-pages';
const current=git(['ls-remote','--heads','origin',ref]).split(/\s/)[0];
if(current){
  git(['fetch','--no-tags','origin',ref]);
  const paths=git(['ls-tree','--name-only',current]).split('\n');
  if(paths.some(path=>!['.nojekyll','index.html'].includes(path)))
    throw new Error('gh-pages 已有其他内容，请先核对部署目录。');
}
const html=readFileSync(new URL('stellar-front.html',cwd));
const blob=data=>git(['hash-object','-w','--stdin'],data);
const tree=git(['mktree'],'100644 blob '+blob('')+'\t.nojekyll\n100644 blob '+blob(html)+'\tindex.html\n');
if(current && git(['rev-parse',current+'^{tree}'])===tree){
  console.log('观战页已是最新版本');
}else{
  const args=['commit-tree',tree,'-m','Publish Stellar Front spectator page'];
  if(current)args.push('-p',current);
  const commit=git(args);
  git(['push','origin',commit+':'+ref]);
  console.log('gh-pages',commit);
}
