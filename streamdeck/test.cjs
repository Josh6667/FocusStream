const {press,icon}=require('./com.local.focusstream.sdPlugin/plugin.js');
const assert=require('node:assert/strict');
(async()=>{
 for(const state of ['offline','error','disconnected','idle','starting','live','stopping']){
  for(const target of [null,{hwnd:'1234',pid:456}]){
   const sent=[];
   await press(async()=>target,async r=>{sent.push(r);return state},state);
   assert.deepEqual(sent.map(r=>r.op),state==='live'?['status','stop']:state==='idle'&&target?['status','start']:['status']);
   assert(icon(state).startsWith('data:image/svg+xml;base64,'));
  }
 }
 for(const [displayed,actual] of [['live','idle'],['idle','live'],['offline','idle']]){
   const calls=[];
   await press(()=>({hwnd:'123',pid:42}),async r=>{calls.push(r.op);return actual},displayed);
   assert.deepEqual(calls,['status']);
 }
 console.log('17 button cases passed');
})();
