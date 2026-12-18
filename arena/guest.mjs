import {getQuickJS} from 'quickjs-emscripten';
import {createGuest} from './guest-vm.mjs';

const decide=createGuest(await getQuickJS());
process.on('message',msg=>process.send(decide(msg)));
process.send({ready:true});
