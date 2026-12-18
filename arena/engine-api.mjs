import {readFileSync} from 'node:fs';
import rules from '#rules' with {type:'json'};
const path=relative=>new URL(relative,import.meta.url);
// Embed the exact same rule functions inside the guest for local projections.
export const api=readFileSync(path('../src/engine.mjs'),'utf8')
  .replace(/^import rules .*$/m,'const rules='+JSON.stringify(rules)+';')
  .replace(/^import .* from '#map';$/m,'')
  .replace(/export function initial[\s\S]*?(?=export function stats)/,'');
