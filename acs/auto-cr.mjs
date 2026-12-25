// One-time Connection Request enrollment; never changes ACS auth, WAN, WiFi or Inform settings.
// Shared panel lock, NBI origin pinning and durable write-ahead state. No direct connections to ONTs.
import {createHash,randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {trustedConnection} from './universal-engine.mjs';

const ROOTS=['InternetGatewayDevice','Device'];
const FIELDS=['ConnectionRequestUsername','ConnectionRequestPassword'];
const VALID_ID=/^[A-Za-z0-9_.%\-]{1,200}$/;
const TASK_ID=/^[a-f0-9]{24}$/i;
const MAX_PENDING=3, MAX_SCAN=25, FRESH=600000;
const terminal=new Set(['ready','credentials-applied','review','unsupported','protected']);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const leaf=(d,p)=>p.split('.').reduce((v,k)=>v?.[k],d);
const taskFingerprint=t=>hash([t.name,t.parameterValues??null,t.parameterNames??null,t.objectName??null]);
const knownRoot=d=>{
 const available=ROOTS.filter(r=>record(d[r]?.ManagementServer));
 const ready=available.filter(r=>FIELDS.every(f=>d[r].ManagementServer[f]?._writable===true));
 if(ready.length===1)return {root:ready[0],kind:'writable'};
 if(ready.length>1)return {kind:'ambiguous'};
 const possible=available.filter(r=>!FIELDS.some(f=>d[r].ManagementServer[f]?._writable===false));
 if(possible.length===1)return {root:possible[0],kind:'discover'};
 if(possible.length>1)return {kind:'ambiguous'};
 if(available.length)return {kind:'unsupported'};
 const roots=ROOTS.filter(r=>record(d[r]));
 return roots.length===1?{root:roots[0],kind:'discover'}:{kind:'wait'};
};
const knownTask=t=>record(t)&&typeof t._id==='string'&&TASK_ID.test(t._id)&&typeof t.device==='string'&&VALID_ID.test(t.device);
const fresh=(stamp,at)=>Number.isFinite(Date.parse(stamp))&&Date.parse(stamp)<=at&&at-Date.parse(stamp)<=FRESH;
const wildcardScope=cfg=>cfg.ranges.some(x=>['all','0.0.0.0/0','::/0'].includes(x));
const connectionHost=value=>{try{return new URL(value).hostname;}catch{return null;}};
function atomic(file,state){
 const tmp=file+'.tmp-'+randomBytes(12).toString('hex');let fd;
 try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify(state)+'\n');fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,file);
  // Durability of write-ahead record across power loss.
  fd=openSync(join(file,'..'),'r');fsyncSync(fd);closeSync(fd);fd=undefined;
 }finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e;}}
}
function readState(file,cfg,defaultEnabled){
 try{
  const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.mode&0o077||st.size>32*1024*1024)throw Error('unsafe state');
  const s=JSON.parse(readFileSync(file,'utf8'));
  if(s.version!==1||s.origin!==cfg.root||s.mode!==cfg.mode||typeof s.enabled!=='boolean'||(s.baselineAt!==null&&!Number.isSafeInteger(s.baselineAt))||
     !Array.isArray(s.protected)||!s.protected.every(x=>typeof x==='string')||!record(s.entries)||Object.entries(s.entries).some(([id,e])=>!VALID_ID.test(id)||!record(e)||typeof e.stage!=='string'||!Array.isArray(e.owned)))throw Error('invalid state');
  s.entries=Object.assign(Object.create(null),s.entries);return s;
 }catch(e){if(e.code!=='ENOENT')throw e;return {version:1,origin:cfg.root,mode:cfg.mode,enabled:defaultEnabled,baselineAt:null,protected:[],entries:Object.create(null)};}
}
const projection=['_id','_registered','_lastInform',...ROOTS.flatMap(r=>[r+'._object',r+'.ManagementServer'])].join(',');
export function createAutoCr({dir,cfg,defaultEnabled=false,licenseActive=()=>false,presetApproval=async()=>false,
 request=globalThis.fetch,now=Date.now,tryLock=()=>true,unlock=()=>{},legacy=()=>existsSync('/etc/systemd/system/andhara-autocr-v1.timer'),
 schedule=setInterval,log=console.info}={}){
 if(!dir||!cfg?.root)throw Error('AutoCR requires a pinned engine and state directory');
 const file=join(dir,'auto-cr-state.json');
 let state,error=false,busy=false,health='starting',unknownRegistration=0;
 try{state=readState(file,cfg,defaultEnabled&&cfg.mode==='managed-local')}catch{error=true;health='state-error';}
 const save=()=>{try{atomic(file,state)}catch{error=true;health='state-error';throw Error('state-error');}};
 const entries=()=>Object.entries(state?.entries||{});
 const getEntry=id=>Object.hasOwn(state.entries,id)?state.entries[id]:null;
 const status=()=>{
  const counts={};for(const [,e] of entries())counts[e.stage]=(counts[e.stage]||0)+1;
  return {enabled:state?.enabled===true,status:legacy()?'legacy-worker':health,baselineAt:state?.baselineAt??null,protected:state?.protected?.length??0,unknownRegistration,counts,manualRefresh:cfg.manual===true,automaticVerification:cfg.manual===true&&cfg.ranges.length>0,intervalSeconds:60,
   attention:entries().filter(([,e])=>e.stage==='review'||e.stage==='unsupported'||e.stage==='credentials-applied').slice(-30).map(([device,e])=>({device,stage:e.stage,reason:e.reason||null}))};
 };
 const canWrite=()=>!error&&state.enabled&&licenseActive()&&!legacy();
 const ownsTask=t=>{
  if(error||!state||!knownTask(t))return false;
  const e=getEntry(t.device);
  return !!e&&e.owned.some(o=>o.id===t._id&&o.digest===taskFingerprint(t));
 };
 const read=async(path)=>{
  const r=await request(cfg.root+path,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('nbi-read');const j=await r.json();if(!Array.isArray(j))throw Error('nbi-format');return j;
 };
 const q=(collection,query,projection)=>'/'+collection+'?'+new URLSearchParams({query:JSON.stringify(query),...(projection?{projection}:{})});
 const update=(id,e,stage,reason=null)=>{e.stage=stage;e.reason=reason;e.changed=now();save();log('[AUTOCR] '+id+' '+stage+(reason?' '+reason:''));};
 const baseline=async()=>{
  const list=await read(q('devices',{},'_id'));
  if(list.some(d=>!record(d)||typeof d._id!=='string'))throw Error('nbi-format');
  state.protected=[...new Set(list.map(d=>d._id))];state.baselineAt=now();save();health='baseline-saved';
 };
 const setEnabled=async(enabled)=>{
  if(typeof enabled!=='boolean'||error||!state)throw Error('AutoCR state tidak aman.');
  if(busy||!tryLock())throw Error('ACS sedang memproses task; coba lagi.');
  busy=true;
  try{
   if(enabled&&legacy())throw Error('Timer AutoCR standalone masih terpasang; hentikan dan hapus unit lama sebelum mengaktifkan modul panel.');
   if(enabled&&state.baselineAt===null)await baseline();
   state.enabled=enabled;save();health=enabled?'enabled':'disabled';
   return status();
  }finally{busy=false;unlock();}
 };
 async function submit(id,e,payload,stage,verify=false){
  if(!canWrite())return false;
  // If interrupted after writing this record, do not attempt another credential write.
  const digest=taskFingerprint(payload);
  e.intent={digest,stage};update(id,e,'submitting');
  try{
   if(!canWrite()){update(id,e,'review','enrollment-dihentikan-sebelum-kirim');return false;}
   const r=await request(cfg.root+'/devices/'+encodeURIComponent(id)+'/tasks'+(verify?'?connection_request&timeout=5000':''),{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(verify?15000:8000)});
   const t=await r.json();
   if(![200,202].includes(r.status)||!knownTask(t)||t.device!==id||taskFingerprint(t)!==digest)throw Error('task-response');
   e.owned.push({id:t._id,digest});e.taskId=t._id;e.http=r.status;delete e.intent;update(id,e,stage);
   if(verify&&r.status===200)update(id,e,'ready','summon-http-200');
  }catch{if(!error)update(id,e,'review','hasil-submit-tidak-pasti');}
  return true;
 }
 async function tick(){
  if(error||!state){health='state-error';return;}if(!state.enabled){health='disabled';return;}if(legacy()){health='legacy-worker';return;}
  if(busy||!tryLock())return;busy=true;
  try{
   if(state.baselineAt===null){await baseline();return;}
   if(!canWrite()){health='license-inactive';return;}
   const rows=await read(q('devices',{},'_id,_registered,_lastInform'));
   if(rows.some(d=>!record(d)||typeof d._id!=='string'))throw Error('nbi-format');
   const protectedIds=new Set(state.protected),at=now();
   const candidates=[];let discovered=false;unknownRegistration=0;
   for(const d of rows){
    const id=d._id;
    if(!VALID_ID.test(id)||protectedIds.has(id))continue;
    let e=getEntry(id);
    if(!e){
     const registered=Date.parse(d._registered);
     if(!Number.isFinite(registered)||registered<state.baselineAt){
      // Unknown or old registration is not a new enrollment, e.g. imported backup.
      if(Number.isFinite(registered)){state.entries[id]={stage:'protected',owned:[],changed:at,reason:'registrasi-sebelum-baseline'};discovered=true;}else{unknownRegistration++;}
      continue;
     }
     e=state.entries[id]={stage:'new',owned:[],changed:at,reason:null};discovered=true;
    }
    if(!terminal.has(e.stage))candidates.push({d,e});
   }
   if(discovered)save();
   if(!candidates.length){health='idle';return;}
   // Never execute against a newly changed or unreviewed provisioning policy.
   const presets=await read('/presets'),provisions=presets.length?await read('/provisions'):[];
   if(presets.length&&!await presetApproval(presets,provisions)){health='preset-review-required';return;}
   // Even a reviewed, existing credential writer must not compete with this worker.
   const crReference=/ConnectionRequest(?:Username|Password)/i;
   if(presets.length&&(presets.some(p=>crReference.test(JSON.stringify(p.configurations||[])))||provisions.some(p=>crReference.test(String(p.script||''))))){health='credential-policy-conflict';return;}
   const tasks=await read('/tasks');
   if(tasks.some(t=>!record(t)||typeof t.device!=='string'||typeof t.name!=='string'))throw Error('nbi-format');
   const pending=tasks.filter(t=>!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>at);
   const foreignWrite=pending.some(t=>!ownsTask(t)&&t.name!=='getParameterValues');
   candidates.sort((a,b)=>(a.e.lastScan||0)-(b.e.lastScan||0));
   for(const {d,e} of candidates.slice(0,MAX_SCAN)){
    if(!canWrite())break;
    const id=d._id;e.lastScan=at;
    if(e.stage==='submitting'){update(id,e,'review','interupsi-saat-submit');continue;}
    if(!fresh(d._lastInform,at))continue;
    const other=pending.some(t=>t.device===id);
    if(['discover-queued','write-queued','verify-queued'].includes(e.stage)){
     const task=tasks.find(t=>t._id===e.taskId);
     if(task){
      // Expired/faulted tasks are not removed or retried; preserve operator evidence.
      if(!ownsTask(task)||at-e.changed>86400000)update(id,e,'review','task-tertunda-atau-berubah');
      continue;
     }
     if(e.stage==='verify-queued'){update(id,e,'credentials-applied','summon-belum-terverifikasi');continue;}
     if(e.stage==='discover-queued'){update(id,e,'discovered');}
     if(e.stage==='write-queued'){
      const details=await read(q('devices',{_id:id},projection));
      if(details.length!==1||details[0]._id!==id)continue;
      const username=leaf(details[0],e.root+'.ManagementServer.'+FIELDS[0])?._value;
      if(username!==e.username){
       if(at-e.changed>FRESH)update(id,e,'review','username-cache-belum-cocok');
       continue;
      }
      const urls=[...new Set(ROOTS.map(r=>leaf(details[0],r+'.ManagementServer.ConnectionRequestURL')?._value).filter(v=>typeof v==='string'&&v))];
      if(!cfg.manual||urls.length!==1||!trustedConnection(urls[0],Date.parse(details[0]._lastInform),at,cfg)){
       update(id,e,'credentials-applied','uji-summon-perlu-alamat-management-dan-inform-valid');continue;
      }
      if(other||pending.length>=MAX_PENDING||foreignWrite)continue;
      if(wildcardScope(cfg)){
       // Wildcard permits all registered ONT networks, not duplicate or arbitrary targets.
       const host=connectionHost(urls[0]);
       const inventory=await read(q('devices',{},['_id',...ROOTS.map(r=>r+'.ManagementServer.ConnectionRequestURL')].join(',')));
       if(inventory.some(row=>!record(row)||typeof row._id!=='string'))throw Error('nbi-format');
       if(inventory.filter(row=>row._id===id&&ROOTS.some(r=>connectionHost(leaf(row,r+'.ManagementServer.ConnectionRequestURL')?._value)===host)).length!==1||
          inventory.some(row=>row._id!==id&&ROOTS.some(r=>connectionHost(leaf(row,r+'.ManagementServer.ConnectionRequestURL')?._value)===host))){
        update(id,e,'credentials-applied','alamat-management-tidak-unik');continue;
       }
      }
      await submit(id,e,{name:'getParameterValues',parameterNames:[e.root+'.ManagementServer.ConnectionRequestURL'],expiry:300},'verify-queued',true);break;
     }
    }
    if(other||pending.length>=MAX_PENDING||foreignWrite)continue;
    const details=await read(q('devices',{_id:id},projection));
    if(details.length!==1||details[0]._id!==id||!fresh(details[0]._lastInform,at))continue;
    const capability=knownRoot(details[0]);
    if(capability.kind==='unsupported'||capability.kind==='ambiguous'){update(id,e,'unsupported','parameter-cr-tidak-writable-atau-root-ambigu');continue;}
    if(capability.kind==='wait')continue;
    const root=capability.root;
    if(capability.kind==='discover'){
     if(e.stage==='discovered')continue;
     await submit(id,e,{name:'refreshObject',objectName:root+'.ManagementServer',expiry:3600},'discover-queued');break;
    }
    e.root=root;e.username='andhara-'+createHash('sha256').update(id).digest('hex').slice(0,20);
    const password=randomBytes(12).toString('hex');
    await submit(id,e,{name:'setParameterValues',parameterValues:[[root+'.ManagementServer.'+FIELDS[0],e.username,'xsd:string'],[root+'.ManagementServer.'+FIELDS[1],password,'xsd:string']],expiry:86400},'write-queued');break;
   }
   save();health='active';
  }catch{if(!error)health='nbi-or-policy-error';}finally{busy=false;unlock();}
 }
 const timer=schedule(()=>void tick(),60000);timer?.unref?.();
 return {tick,status,setEnabled,ownsTask,stop:()=>clearInterval(timer)};
}
