// Explicit administrator operations only. Legacy security/firewall/credential routers remain locked.
import { networkInterfaces } from 'node:os';
import { createConnection } from 'node:net';
import { parseRanges, permitted, managementIp } from './ont-ping.mjs';
import { reviewedAuth } from './zak-v542-monitor.mjs';
const ROOT='InternetGatewayDevice', ACL=ROOT+'.X_HW_Security.AclServices';
export const WEB_PATHS=Object.freeze({http:ACL+'.HTTPWanEnable',https:ACL+'.HTTPSWanEnable'});
const CR=['InternetGatewayDevice.ManagementServer.ConnectionRequestURL','Device.ManagementServer.ConnectionRequestURL'];
const ID=/^[A-Za-z0-9_.%:-]{1,200}$/;
const leaf=(d,p)=>p.split('.').reduce((x,k)=>x&&Object.hasOwn(x,k)?x[k]:undefined,d);
const bool=v=>[true,1,'1','true'].includes(v)?true:[false,0,'0','false'].includes(v)?false:null;
const err=(status,message,code='SYSTEM_REFUSED')=>{throw Object.assign(Error(message),{status,code})};
const origin=v=>{const u=new URL(v);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||!['/','/devices','/devices/'].includes(u.pathname))throw Error('Invalid NBI');return u.origin};
const localIps=()=>Object.values(networkInterfaces()).flat().filter(x=>x?.family==='IPv4'||x?.family===4).map(x=>x.address);
const huawei=d=>/huawei/i.test(d?._deviceId?._Manufacturer||'')||/^00259E-/i.test(d?._id||'');
function webInfo(d,key){
 const row=leaf(d,WEB_PATHS[key]), value=bool(row?._value);
 return {value,available:!!row&&row._object!==true&&value!==null, writable:!!row&&row._object!==true&&row._writable===true&&value!==null&&['xsd:boolean','xsd:int','xsd:unsignedInt','xsd:string'].includes(row._type)};
}
function exactBool(row,on){
 switch(row._type){case 'xsd:boolean':return on;case 'xsd:int':case 'xsd:unsignedInt':return on?1:0;case 'xsd:string':return ['true','false'].includes(row._value)?String(on):on?'1':'0';default:err(409,'Tipe parameter belum didukung.');}
}
const tcp=(ip,port)=>new Promise(resolve=>{
 let socket;try{socket=createConnection({host:ip,port,family:4})}catch{return resolve(false)}
 const done=ok=>{socket.destroy();resolve(ok)};
 socket.setTimeout(1500);socket.once('connect',()=>done(true));socket.once('timeout',()=>done(false));socket.once('error',()=>done(false));
});
export function createSystemControl({root,managementCidrs,configuredNbi,request=globalThis.fetch,now=Date.now,getLocal=localIps,extraLocal=()=>[],presetApproval=async()=>false,probe=tcp,enabled=()=>true,audit=()=>{}}){
 const cooldown=new Map();
 async function base(){if(!enabled())err(423,'Kontrol sistem dinonaktifkan.');let r,c;try{r=origin(await root());c=origin(await configuredNbi())}catch{err(409,'NBI panel belum valid.')}if(r!==c)err(409,'NBI tidak sesuai engine yang dikonfigurasi.');return r;}
 async function fetchNbi(base,p,options={}){return request(base+p,{redirect:'error',signal:AbortSignal.timeout(options.method==='POST'?20000:5000),...options});}
 async function read(base,p){const r=await fetchNbi(base,p);if(!r.ok)err(502,'GenieACS HTTP '+r.status);const data=await r.json();if(!Array.isArray(data))err(502,'Data GenieACS tidak valid.');return data;}
 const query=(path,where,projection)=>path+'?'+new URLSearchParams({query:JSON.stringify(where),projection});
 async function device(base,id){
  const a=await read(base,query('/devices',{_id:id},['_id','_lastInform','_deviceId',...CR,ACL].join(',')));
  if(a.length!==1||a[0]?._id!==id||String(a[0]._deviceId?._ProductClass||'').toUpperCase()==='DISCOVERYSERVICE')err(404,'ONT tidak ditemukan.');
  return a[0];
 }
 async function target(base,d){
  const urls=[...new Set(CR.map(p=>leaf(d,p)?._value).filter(v=>typeof v==='string'&&v.trim()))];
  if(urls.length!==1)err(409,'Connection Request tidak unik atau belum terbaca.');
  let u;try{u=new URL(urls[0])}catch{err(409,'Connection Request belum valid.')}
  const cr=managementIp(d), local=[...await getLocal(),...await extraLocal(),new URL(base).hostname];
  if(!cr.ip||u.hash||u.username||u.password||!permitted(cr.ip,parseRanges(await managementCidrs()),local))err(409,'IP Connection Request di luar scope TR-069 yang diizinkan.');
  const t=Date.parse(d._lastInform);if(!Number.isFinite(t)||t>now()||now()-t>600000)err(409,'Inform ONT belum segar (maksimal 10 menit).');
  // Same management IP on multiple registered ONTs is ambiguous, even on different ports.
  const all=await read(base,query('/devices',{},['_id',...CR].join(',')));
  if(all.some(row=>row?._id!==d._id&&CR.some(p=>{try{return new URL(leaf(row,p)?._value).hostname===cr.ip}catch{return false}})))err(409,'Alamat Connection Request dipakai lebih dari satu ONT.');
  return cr.ip;
 }
 async function safety(base,id){
  const [tasks,presets]=await Promise.all([read(base,'/tasks'),read(base,'/presets')]);
  if(tasks.some(t=>t.device===id)||tasks.length>=3)err(409,'Antrean ONT/ACS masih aktif. Tunggu dan periksa task.');
  const provisions=presets.length?await read(base,'/provisions'):[];
  if(!reviewedAuth(presets,provisions)&&!await presetApproval(presets,provisions))err(409,'Preset belum disetujui. Tidak ada task baru.');
 }
 async function submit(base,id,payload){
  // expiry is relative seconds in GenieACS; no retry and no unbounded queue.
  let response,data;
  try{response=await fetchNbi(base,'/devices/'+encodeURIComponent(id)+'/tasks?timeout=12000&connection_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,expiry:25})});try{data=await response.json()}catch{}}
  catch{err(409,'Respons task belum pasti. Task dibatasi expiry 25 detik; periksa antrean dan ONT, jangan ulangi.','SYSTEM_UNCERTAIN')}
  if(response.status===200)return;
  if(response.status===202){
   let removed=false;
   if(/^[a-f0-9]{24}$/i.test(data?._id||'')&&data?.device===id&&data?.name===payload.name){
    try{const c=await fetchNbi(base,'/tasks/'+data._id,{method:'DELETE'});removed=[200,204,404].includes(c.status)}catch{}
   }
   err(409,'Task tidak dikonfirmasi langsung. '+(removed?'Task dibatalkan/tidak ditemukan; mungkin sudah diproses.':'Expiry 25 detik; periksa antrean.')+' Jangan ulangi sebelum verifikasi.','SYSTEM_PENDING');
  }
  err(502,'GenieACS menolak task (HTTP '+response.status+'). Periksa fault.');
 }
 function status(d,ip=null){return {success:true,managementIp:ip||null,http:webInfo(d,'http'),https:webInfo(d,'https'),huawei:huawei(d)}}
 return async (op,id,body={},actor=null)=>{
  let outcome='refused',code='SYSTEM_REFUSED';
  try{
   if(typeof id!=='string'||!ID.test(id))err(400,'Device ID tidak valid.');
   const r=await base(),d=await device(r,id);
   if(op==='status'){
    let ip=null;try{ip=managementIp(d).ip;const l=[...await getLocal(),...await extraLocal(),new URL(r).hostname];if(!ip||!permitted(ip,parseRanges(await managementCidrs()),l))ip=null;}catch{}
    return {status:200,body:status(d,ip)};
   }
   if(!['refresh','web','reboot','check'].includes(op))err(400,'Operasi tidak dikenal.');
   if(op==='web'&&(!['http','https'].includes(body.protocol)||typeof body.enabled!=='boolean'||(body.enabled&&body.restrictedNetwork!==true)))err(400,'Pilih HTTP/HTTPS dan konfirmasi pembatasan jaringan manajemen.');
   if(op==='reboot'&&body.confirmed!==true)err(400,'Konfirmasi reboot diperlukan.');
   if((op==='web'||op==='refresh')&&!huawei(d))err(409,'Mapping akses WAN belum terverifikasi untuk firmware ini.');
   const ip=await target(r,d);
   if(op==='check'){
    const [http,https]=await Promise.all([probe(ip,80),probe(ip,443)]);
    outcome='checked';code='OK';
    return {status:200,body:{...status(d,ip),ports:{http:http===true,https:https===true},message:'Pemeriksaan TCP port 80/443 selesai; bukan bukti autentikasi web.'}};
   }
   await safety(r,id);
   if(op==='refresh'){
    // Only the mapped Huawei ACL object. No root refresh, no credential reads.
    await submit(r,id,{name:'refreshObject',objectName:ACL});
    outcome='verified';code='OK';return {status:200,body:{...status(await device(r,id),ip),message:'Pembacaan akses WAN selesai.'}};
   }
   if(op==='web'){
    const info=webInfo(d,body.protocol),p=WEB_PATHS[body.protocol],row=leaf(d,p);
    if(!info.writable)err(409,'Parameter '+body.protocol.toUpperCase()+' WAN belum terbaca atau tidak writable. Segarkan akses WAN dahulu.');
    if(info.value!==body.enabled){
     await submit(r,id,{name:'setParameterValues',parameterValues:[[p,exactBool(row,body.enabled),row._type]]});
     if(webInfo(await device(r,id),body.protocol).value!==body.enabled)err(409,'Task selesai tetapi nilai belum terverifikasi. Segarkan, jangan ulangi.','SYSTEM_UNVERIFIED');
    }
    const result=status(await device(r,id),ip);outcome='verified';code='OK';
    return {status:200,body:{...result,message:'Nilai '+body.protocol.toUpperCase()+' WAN terverifikasi. Akses web masih bergantung pada routing/ACL dan port ONT.'}};
   }
   for(const [key,t] of cooldown)if(now()-t>=180000)cooldown.delete(key);
   if(cooldown.has(id))err(429,'Reboot dibatasi satu kali per ONT dalam 3 menit.');
   cooldown.set(id,now());await submit(r,id,{name:'reboot'});
   outcome='accepted';code='OK';return {status:200,body:{success:true,message:'GenieACS mengonfirmasi task reboot. Tunggu ONT Inform kembali; status online belum diverifikasi.'}};
  }catch(e){code=e.code||'SYSTEM_ERROR';return {status:e.status||502,body:{success:false,code,message:e.status?e.message:'Respons ACS belum pasti. Periksa ONT dan antrean.'}};}
  finally{try{audit({actor,deviceId:typeof id==='string'&&ID.test(id)?id:null,op,outcome,code,at:new Date(now()).toISOString()})}catch{}}
 };
}
export function installSystemControl(app,auth,{tryLock,unlock,adminCheck,...options}){
 const manage=createSystemControl({...options,audit:r=>console.info('[ANDHARA-SYSTEM]',JSON.stringify(r))});
 const mount=(method,path,op)=>app[method](path,auth,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await adminCheck(req.user.userId).catch(()=>false))return res.status(403).json({success:false,message:'Admin required'});
  if(method==='post'&&(!req.is('application/json')||!req.body||typeof req.body!=='object'||Array.isArray(req.body)))return res.status(400).json({success:false,message:'JSON required'});
  if(method==='post'&&!tryLock())return res.status(429).json({success:false,message:'ACS sedang memproses task lain.'});
  try{const r=await manage(op,req.params.id,req.body,req.user.userId);return res.status(r.status).json(r.body)}finally{if(method==='post')unlock()}
 });
 mount('get','/api/andhara-system/:id','status');
 for(const op of ['refresh','web','reboot','check'])mount('post','/api/andhara-system/:id/'+op,op);
}
