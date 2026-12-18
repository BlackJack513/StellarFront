import {newQuickJSWASMModuleFromVariant,newVariant} from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import binary from '@jitl/quickjs-wasmfile-release-sync/wasm';
import {createGuest} from '../arena/guest-vm.mjs';

newQuickJSWASMModuleFromVariant(newVariant(variant,{
  wasmBinary:binary,wasmLocation:'inline.wasm'
})).then(qjs=>{
  const decide=createGuest(qjs);
  self.onmessage=({data})=>self.postMessage(decide(data));
  self.postMessage({ready:true});
}).catch(()=>self.postMessage({ready:false}));
