// Inline local modules in an import map so a match can run directly from disk.
import {readFileSync, writeFileSync} from 'node:fs';
import pkg from './package.json' with {type:'json'};

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const imports = {};
for (const [key,path] of Object.entries(pkg.imports)) {
  const type = path.endsWith('.json') ? 'application/json' : 'text/javascript';
  imports[key] = 'data:'+type+';base64,'+Buffer.from(read(path)).toString('base64');
}
const html = read('web/index.html')
  .replace('/* CSS */',()=>read('web/style.css'))
  .replace('<!-- modules -->',()=>'<script type="importmap">'+JSON.stringify({imports})+'</script>')
  .replace('/* APP */',()=>read('web/app.mjs'));
writeFileSync(new URL('stellar-front.html',import.meta.url),html);
console.log('已生成 stellar-front.html');
