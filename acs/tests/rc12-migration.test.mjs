import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {patchSafetySource} from '../tools/prepare-lan-rc12.mjs';
import {activeDeviceTasks} from '../andhara-lan-layer3.mjs';

const queued="t.name!=='getParameterValues'||!Array.isArray(t.parameterNames)||!t.parameterNames.length||t.parameterNames.length>48||t.parameterNames.some(p=>!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p))||typeof t.device!=='string'";
const guard="   if(existing.some(ownsAutoCrTask))return result(409,'AutoCR sedang menyinkronkan kredensial ONT ini. Tunggu Inform berikutnya; tidak membuat Task duplikat.');\n";
function old(autoCr){
 return "async function manual(id){\n"+
 "   const [presets,tasks]=await Promise.all(['/presets','/tasks'].map(read));\n"+
 "   if(!Array.isArray(presets)||!Array.isArray(tasks))throw Error('Invalid NBI');\n"+
 "   const provisions=presets.length?await read('/provisions'):[];if(!reviewedAuth(presets,provisions)&&!await presetApproval(presets,provisions))return result(409,'Preset belum disetujui; Summon ditahan.');\n"+
 "   if(tasks.some(t=>"+(autoCr?"!ownsAutoCrTask(t)&&("+queued+")":queued)+"))return result(409,'Ada Task di luar pembacaan aman; audit dahulu.');\n"+
 "   const pending=tasks.filter(t=>!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>now());\n"+
 "   const existing=pending.filter(t=>t.device===id);\n"+
 (autoCr?guard:'')+
 "   if(!existing.length&&pending.length>=3)return result(409,'Antrean penuh (3 Task).');\n"+
 "   return result(200,'ok');\n}\nfunction mount(){\n  installDetailManagement(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi,presetApproval});\n}\n";
}
const id='SYNTHETIC-ONT',now=()=>Date.now();
function execute(src,tasks,{approve=true}={}){
 const queries=[];
 const ctx=vm.createContext({activeDeviceTasks,URLSearchParams,now,read:async url=>{queries.push(url);return url==='/presets'?['preset']:url==='/provisions'?[]:tasks},
  result:(status,message)=>({status,message}),reviewedAuth:()=>false,presetApproval:async()=>approve,ownsAutoCrTask:t=>t.autoCr===true,
  isManualPath:p=>p==='valid',isAutoPath:()=>false,isDetailPath:()=>false,isLanLayer3Path:p=>p==='LAN'});
 vm.runInContext(src.replace(/^import .*\n/,'')+'\nglobalThis.run=manual;',ctx);
 return {run:()=>ctx.run(id),queries};
}
for(const auto of [false,true]){
 test('legacy RC11 '+(auto?'with AutoCR':'without AutoCR')+' migrates without weakening target or preset guards',async()=>{
  const patched=patchSafetySource(old(auto));
  assert.equal(patchSafetySource(patched),patched);
  assert.equal(patched.includes(guard),auto);
  assert.match(patched,/installLanLayer3\(app,authenticateToken,\{tryLock,unlock,adminCheck,configuredNbi,licenseActive,presetApproval\}\)/);
  const unrelated=execute(patched,[{device:'OTHER',name:'reboot'},{device:id,name:'reboot',expiry:new Date(now()-10000).toISOString()}]);
  assert.equal((await unrelated.run()).status,200);
  assert.deepEqual(unrelated.queries.slice(0,2),['/presets','/tasks?'+new URLSearchParams({query:JSON.stringify({device:id})})]);
  assert.equal((await execute(patched,[{device:id,name:'reboot'}]).run()).status,409);
  assert.equal((await execute(patched,[{device:id,name:'getParameterValues',parameterNames:['LAN']}]).run()).status,200);
  assert.equal((await execute(patched,[],{approve:false}).run()).status,409);
  if(auto){
   const owned=await execute(patched,[{device:id,name:'getParameterValues',parameterNames:['valid'],autoCr:true}]).run();
   assert.match(owned.message,/AutoCR sedang/);
   assert.equal((await execute(patched,[{device:'OTHER',name:'setParameterValues',autoCr:true}]).run()).status,200);
  }
 });
}
test('unrecognized legacy policy refuses migration instead of excising it',()=>{
 assert.throws(()=>patchSafetySource(old(true).replace(guard,guard+"   if(customPolicy())return result(409,'blocked');\n")),/tidak dikenali/);
});
