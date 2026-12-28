import {installMikrotikMonitor} from './andhara-r4-mikrotik.mjs';
import {engine, normalizeNbi, trustedConnection} from './universal-engine.mjs';
import {reviewedAuth} from './zak-v542-monitor.mjs';

const ROOT='InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig';
const CR=['InternetGatewayDevice.ManagementServer.ConnectionRequestURL','Device.ManagementServer.ConnectionRequestURL'];
const ID=/^[A-Za-z0-9_.%:-]{1,200}$/;
const PORT=/^[1-9][0-9]{0,2}$/;
const TYPES=new Set(['xsd:boolean','xsd:int','xsd:unsignedInt','xsd:string']);
const leaf=(obj,path)=>path.split('.').reduce((a,k)=>a&&Object.hasOwn(a,k)?a[k]:undefined,obj);
export const isLanLayer3Path=p=>typeof p==='string'&&/^InternetGatewayDevice\.LANDevice\.1\.LANEthernetInterfaceConfig\.[1-9][0-9]{0,2}\.X_HW_L3Enable$/.test(p);
const mode=x=>[true,1,'1','true'].includes(x)?true:[false,0,'0','false'].includes(x)?false:null;
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};

// Use the same target-only queue policy for Summon and LAN. Unknown rows block
// instead of silently assuming their device; expired ISO timestamps are ignored.
export function activeDeviceTasks(tasks,id,now=Date.now()){
 if(!Array.isArray(tasks)||tasks.some(t=>!t||typeof t.device!=='string'||!t.device))throw Error('Format antrean tidak valid.');
 return tasks.filter(t=>{
  if(t.device!==id)return false;
  const expiry=typeof t.expiry==='string'?Date.parse(t.expiry):NaN;
  return !Number.isFinite(expiry)||expiry>now;
 });
}

function inspect(d,enabled=true){
 const table=leaf(d,ROOT);
 const ports=Object.entries(table||{}).filter(([k,v])=>PORT.test(k)&&v&&typeof v==='object').sort(([a],[b])=>Number(a)-Number(b)).map(([port,row])=>{
  const field=row.X_HW_L3Enable, value=mode(field?._value);
  const available=!!field&&field._object!==true&&value!==null;
  const updatedAt=Date.parse(field?._timestamp);
  return {port:Number(port),value:available?value:null,available,writable:available&&field._writable===true&&TYPES.has(field._type)&&enabled,updatedAt:Number.isFinite(updatedAt)?updatedAt:null};
 });
 const manufacturer=d?._deviceId?._Manufacturer||leaf(d,'InternetGatewayDevice.DeviceInfo.Manufacturer')?._value||'';
 const supported=ports.some(p=>p.available);
 const candidate=supported||ports.some(p=>!!leaf(d,ROOT+'.'+p.port+'.X_HW_L3Enable'))||/huawei/i.test(String(manufacturer));
 return {success:true,candidate,supported,canRefresh:candidate&&enabled,ports};
}
function typed(row,enabled){
 if(row._type==='xsd:boolean')return enabled;
 if(row._type==='xsd:string')return ['true','false'].includes(row._value)?String(enabled):enabled?'1':'0';
 return enabled?1:0;
}
export function createLanLayer3({cfg=engine(),request=globalThis.fetch,now=Date.now,configuredNbi=async()=>cfg.devices,enabled=()=>cfg.manual,presetApproval=null,audit=()=>{}}={}){
 const query=(name,query,projection)=>'/'+name+'?'+new URLSearchParams({query:JSON.stringify(query),...(projection?{projection}:{})});
 const fetchNbi=(path,opts={})=>request(cfg.root+path,{redirect:'error',signal:AbortSignal.timeout(opts.method==='POST'?22000:5000),...opts});
 async function read(path){
  const r=await fetchNbi(path);if(!r.ok)fail(502,'Gagal membaca GenieACS (HTTP '+r.status+').');const j=await r.json();if(!Array.isArray(j))fail(502,'Respons GenieACS tidak valid.');return j;
 }
 async function device(id){
  const ds=await read(query('devices',{_id:id},['_id','_lastInform','_deviceId',ROOT,'InternetGatewayDevice.DeviceInfo.Manufacturer',...CR].join(',')));
  if(ds.length!==1||ds[0]._id!==id)fail(404,'ONT tidak ditemukan.');return ds[0];
 }
 async function target(d,id){
  const urls=[...new Set(CR.map(p=>leaf(d,p)?._value).filter(v=>typeof v==='string'&&v))];
  if(!enabled()||urls.length!==1||!trustedConnection(urls[0],Date.parse(d._lastInform),now(),cfg))fail(409,'Connection Request tidak aman atau Inform lama. Segarkan setelah ONT Inform kembali.');
  const tasks=await read(query('tasks',{device:id}));
  if(activeDeviceTasks(tasks,id,now()).length)fail(409,'ONT ini masih memiliki Task aktif. Tunggu sampai selesai, lalu segarkan.');
  // Older safety versions required explicit preset approval. Preserve that gate on those installations.
  if(presetApproval){const presets=await read('/presets'),provisions=presets.length?await read('/provisions'):[];if(!reviewedAuth(presets,provisions)&&!await presetApproval(presets,provisions))fail(409,'Preset belum disetujui; operasi ditahan.');}
 }
 async function submit(id,payload){
  let r,j;try{r=await fetchNbi('/devices/'+encodeURIComponent(id)+'/tasks?timeout=12000&connection_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,expiry:25})});try{j=await r.json()}catch{}}
  catch{fail(409,'Status Task belum pasti. Periksa ONT dan antrean; jangan langsung mengulang.');}
  if(r.status===200)return;
  if(r.status===202){
   // Only delete the exact task generated here if not faulted; never touch another task.
   let cleared=false;
   if(/^[a-f0-9]{24}$/i.test(j?._id||'')&&j?.device===id&&j?.name===payload.name&&!/fault/i.test(r.statusText||'')){
    try{cleared=[200,204,404].includes((await fetchNbi('/tasks/'+j._id,{method:'DELETE'})).status)}catch{}
   }
   fail(409,'ONT belum mengonfirmasi Task. '+(cleared?'Task sudah dibatalkan atau tidak ditemukan; mungkin telah diproses.':'Task memiliki expiry 25 detik; periksa antrean.')+' Segarkan status sebelum mengulang.');
  }
  fail(502,'Task ditolak GenieACS (HTTP '+r.status+').');
 }
 return async (op,id,body={},actor=null)=>{
  let outcome='refused';
  try{
   if(typeof id!=='string'||!ID.test(id))fail(400,'Device ID tidak valid.');
   try{if(normalizeNbi(await configuredNbi())!==cfg.root)throw Error('mismatch')}catch{fail(409,'URL NBI panel tidak sesuai konfigurasi.');}
   const d=await device(id), state=inspect(d,enabled());
   if(op==='status')return {status:200,body:state};
   if(!state.candidate)fail(409,'Parameter LAN Layer 3 Huawei belum teridentifikasi pada ONT ini.');
   if(op==='refresh'){
    if(Object.keys(body).length)fail(400,'Permintaan refresh tidak valid.');
    await target(d,id);
    // Only the LAN Ethernet table, no broad root refresh or writes. Discovery
    // is needed if the firmware has not yet exposed this vendor parameter.
    const paths=state.ports.filter(p=>p.available).map(p=>ROOT+'.'+p.port+'.X_HW_L3Enable');
    const discover=!paths.length||state.ports.some(p=>!p.available);
    if(state.ports.length>48)fail(409,'Jumlah port terlalu besar untuk refresh aman.');
    const started=now();
    await submit(id,discover?{name:'refreshObject',objectName:ROOT}:{name:'getParameterValues',parameterNames:paths});
    const next=inspect(await device(id),enabled());
    const fresh=next.ports.some(p=>p.available&&p.updatedAt!==null&&p.updatedAt>=started-1000&&p.updatedAt>(state.ports.find(q=>q.port===p.port)?.updatedAt??0));
    outcome=fresh?'refreshed':'unverified';
    return {status:200,body:{...next,verified:fresh,message:fresh?'Data LAN terbaru berhasil dibaca.':next.supported?'GenieACS melaporkan selesai; timestamp baru belum terverifikasi. Nilai yang tampil adalah cache.':'Parameter Layer 3 belum terbaca pada firmware ini.'}};
   }
   if(op!=='set'||Object.keys(body).sort().join(',')!=='confirmed,enabled,expected,port'||body.confirmed!==true||!Number.isSafeInteger(body.port)||!PORT.test(String(body.port))||typeof body.enabled!=='boolean'||typeof body.expected!=='boolean')fail(400,'Pilih port, mode, nilai sebelumnya, dan konfirmasi perubahan.');
   const info=state.ports.find(p=>p.port===body.port);
   if(!info?.writable)fail(409,'Parameter LAN tidak tersedia atau hanya dapat dibaca.');
   if(info.value!==body.expected)fail(409,'Nilai LAN berubah. Segarkan dahulu sebelum mengubah.');
   if(body.expected===body.enabled)return {status:200,body:{...state,verified:true,message:'Mode LAN sudah sesuai; tidak ada Task dikirim.'}};
   // Read again immediately before write to reject changed targets or state.
   const before=await device(id), current=inspect(before,enabled()).ports.find(p=>p.port===body.port);
   if(!current?.writable||current.value!==body.expected)fail(409,'Nilai atau dukungan port berubah. Segarkan dahulu.');
   const urlBefore=CR.map(p=>leaf(before,p)?._value),urlOriginal=CR.map(p=>leaf(d,p)?._value);
   if(JSON.stringify(urlBefore)!==JSON.stringify(urlOriginal))fail(409,'Alamat manajemen berubah. Segarkan dahulu.');
   await target(before,id);
   const path=ROOT+'.'+body.port+'.X_HW_L3Enable',field=leaf(before,path);
   await submit(id,{name:'setParameterValues',parameterValues:[[path,typed(field,body.enabled),field._type]]});
   const next=inspect(await device(id),enabled());
   if(next.ports.find(p=>p.port===body.port)?.value!==body.enabled)fail(409,'Task selesai tetapi nilai port belum terverifikasi. Periksa ONT sebelum mengulang.');
   outcome='verified';
   return {status:200,body:{...next,verified:true,message:'Mode LAN '+body.port+' terverifikasi. Periksa koneksi perangkat yang terhubung ke port tersebut.'}};
  }catch(e){return {status:e.status||502,body:{success:false,message:e.status?e.message:'Respons ACS belum pasti. Periksa antrean dan kondisi ONT.'}};}
  finally{if(op!=='status')try{audit({actor,deviceId:typeof id==='string'&&ID.test(id)?id:null,operation:op,outcome,at:new Date(now()).toISOString()})}catch{}}
 };
}
export function installLanLayer3(app,auth,{tryLock,unlock,adminCheck,configuredNbi,licenseActive,presetApproval=null}){
 const manage=createLanLayer3({configuredNbi,presetApproval,enabled:()=>engine().manual&&licenseActive(),audit:r=>console.info('[ANDHARA-LAN]',JSON.stringify(r))});
 const mount=(method,op,suffix)=>app[method]('/api/andhara-lan/:id'+suffix,auth,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await adminCheck(req.user.userId).catch(()=>false))return res.status(403).json({success:false,message:'Admin required'});
  if(method==='post'&&(!req.is('application/json')||!req.body||Array.isArray(req.body)||typeof req.body!=='object'))return res.status(400).json({success:false,message:'JSON required'});
  if(method==='post'&&!tryLock())return res.status(429).json({success:false,message:'ACS sedang memproses Task lain. Coba lagi.'});
  try{const r=await manage(op,req.params.id,req.body||{},req.user.userId);return res.status(r.status).json(r.body)}
  finally{if(method==='post')unlock()}
 });
 mount('get','status','');mount('post','refresh','/refresh');mount('post','set','/set');
 installMikrotikMonitor(app,auth,{adminCheck,enabled:()=>licenseActive()});
}
