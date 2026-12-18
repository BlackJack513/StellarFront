// Inline local modules in an import map so a match can run directly from disk.
import {readFileSync, writeFileSync} from 'node:fs';
import pkg from './package.json' with {type:'json'};
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {api} from './arena/engine-api.mjs';
import {readRoster,embedData} from './web/roster.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const sources=readRoster();
const bundle=await build({
  absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),
  entryPoints:['web/guest-worker.mjs'],bundle:true,write:false,format:'iife',
  define:{'import.meta.url':'self.location.href'},
  platform:'browser',minify:true,loader:{'.wasm':'binary'},target:'es2022'
});
const community=embedData({sources,api,worker:bundle.outputFiles[0].text,
  license:read('node_modules/@jitl/quickjs-wasmfile-release-sync/LICENSE')});
const imports = {};
for (const [key,path] of Object.entries(pkg.imports)) {
  const type = path.endsWith('.json') ? 'application/json' : 'text/javascript';
  imports[key] = 'data:'+type+';base64,'+Buffer.from(read(path)).toString('base64');
}
const html = read('web/index.html')
  .replace('/* CSS */',()=>read('web/style.css'))
  .replace('<!-- modules -->',()=>'<script type="importmap">'+JSON.stringify({imports})+'</script>')
  .replace('/* APP */',()=>read('web/app.mjs'))
  .replace('/* COMMUNITY */',()=>community);
writeFileSync(new URL('stellar-front.html',import.meta.url),html);
console.log('已生成 stellar-front.html');
