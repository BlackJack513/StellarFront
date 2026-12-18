import {git,parseBotName} from '../arena/store.mjs';

// Read ordinary, committed blobs only. Never import or bundle entry points from a PR.
export function readRoster(run=git) {
  const sources={},seen=new Set();
  const files=run('ls-tree','-z','HEAD','--','submissions/').split('\0');
  for(const file of files){
    const match=/^100644 blob ([a-f0-9]+)\tsubmissions\/([^/]+)\.mjs$/.exec(file);
    if(!match)continue;
    const [,hash,name]=match;
    parseBotName(name);
    if(seen.has(name.toLowerCase()))throw new Error('重复的 Bot 名 '+name);
    seen.add(name.toLowerCase());
    sources[name]=run('cat-file','blob',hash);
  }
  return sources;
}

// Keep every submission inside the non-executable JSON script, including literal end tags.
export const embedData=value=>JSON.stringify(value).replaceAll('<','\\u003c');
