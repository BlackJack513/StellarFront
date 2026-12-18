import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readRoster,embedData} from '../web/roster.mjs';
import {playMatch,decodeOrders} from '#match';

test('the page includes only committed submission files, safely embedded as inert text',()=>{
  const source='</ScRiPt><script>throw Error()</script>\nexport default ()=>()=>[]';
  const run=(...args)=>{
    if(args[0]==='ls-tree'){
      assert.deepEqual(args.slice(1),['-z','HEAD','--','submissions/']);
      return [
        '100644 blob abc\tsubmissions/User__model-1.mjs',
        '120000 blob def\tsubmissions/User__link.mjs',
        '100644 blob fed\tsubmissions/README.md',
        '040000 tree fff\tsubmissions/nested'
      ].join('\0');
    }
    assert.deepEqual(args,['cat-file','blob','abc']);
    return source;
  };
  const json=embedData(readRoster(run));
  assert.ok(!json.includes('<'));
  assert.deepEqual(JSON.parse(json),{'User__model-1':source});
});

test('roster rejects invalid or ambiguous identifiers',()=>{
  const run=names=>cmd=>cmd==='ls-tree'?names.map(name=>
    '100644 blob abc\tsubmissions/'+name+'.mjs').join('\0'):'';
  assert.throws(()=>readRoster(run(['noModel'])),/Bot 名/);
  assert.throws(()=>readRoster(run(['User__Model','user__model'])),/重复/);
});

test('only integer order fields pass from the guest into the shared referee',()=>{
  assert.deepEqual(decodeOrders('[[1,2,3],[4,"5",{}]]'),{orders:[
    {from:1,to:2,ships:3},{from:4,to:null,ships:null}
  ]});
  assert.deepEqual(decodeOrders('{}'),{error:'invalidResponse'});
});

test('cancelling a simulation closes both players without starting another turn',async()=>{
  const controller=new AbortController(),closed=[];
  const players=['A','B'].map(side=>({decide:()=>({orders:[]}),close:()=>closed.push(side)}));
  await assert.rejects(playMatch(71000,players,{A:'A',B:'B'},{
    signal:controller.signal,onTurn:n=>{assert.equal(n,1);controller.abort()}
  }),{name:'AbortError'});
  assert.deepEqual(closed,['A','B']);
});
