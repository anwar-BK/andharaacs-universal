import { installSystemControl } from './andhara-system-control.mjs';
import {installDetailManagement} from './andhara-detail-management.mjs';
import {createAutoCr} from './auto-cr.mjs';
// V5.3.1 - cached panel; manual pilot is disabled unless explicitly configured.
import {startAuto,isAutoPath,reviewedAuth} from './zak-v542-monitor.mjs';
const LOCKED = 'Safe Monitoring: data tersimpan saja; tidak ada Task dikirim ke ONT.';
const blocked = new Set(['summon-device','summon-detaildevice','add-wan-ppp','add-wan-bridge','add-wan-static','add-wan-dhcp','delete-wan','delete-device','delete-faults','ssid-config','wan-config','credential-config','reboot-device','security-config']);
export function blockedRoute(path, method) {
  const parts = path.toLowerCase().split('/').filter(Boolean);
  if (parts[0] !== 'api') return false;
  if (blocked.has(parts[1])) return true;
  if (parts[1] === 'devices' && !['GET','HEAD','OPTIONS'].includes(method)) return true;
  if (parts[1] === 'telegram-bot' && !['GET','HEAD','OPTIONS'].includes(method)) return true;
  return false;
}
export function guard(req,res,next) {
  if (blockedRoute(req.path,req.method)) return res.status(423).json({success:false,code:'ZAK_SAFE_LOCK',message:LOCKED,error:LOCKED,alerts:[{type:'warning',message:LOCKED}]});
  next();
}
import {nbiRoot,engine,trustedConnection} from './universal-engine.mjs';
const paths=['InternetGatewayDevice.DeviceInfo.HardwareVersion','InternetGatewayDevice.DeviceInfo.SoftwareVersion','InternetGatewayDevice.DeviceInfo.UpTime','Device.DeviceInfo.HardwareVersion','Device.DeviceInfo.SoftwareVersion','Device.DeviceInfo.UpTime'];
const validId=id=>typeof id==='string' && /^[A-Za-z0-9_.%\-]{1,200}$/.test(id);
export function makePilot({pilotId='',request=globalThis.fetch,now=Date.now}={}) {
  let busy=false, last=null;
  const enabled=validId(pilotId);
  const reply=(status,body)=>({status,body});
  async function api(path,options={}) {
    const r=await request(nbiRoot()+path,{...options,redirect:'error',signal:AbortSignal.timeout(5000)});
    if (!r.ok) throw new Error('NBI HTTP '+r.status);
    return r.json();
  }
  const q=(path,query,projection)=>{const p=new URLSearchParams({query:JSON.stringify(query)});if(projection)p.set('projection',projection);return path+'?'+p;};
  return {
    status:()=>({version:'5.3.1',mode:enabled?'pilot_ready':'cached_only',automaticRefresh:false,managementLocked:true,telegramLocked:true,pilotEnabled:enabled,minRefreshSeconds:60,maxPendingTasks:1}),
    async queue(id) {
      if(!enabled || id!==pilotId) return reply(423,{success:false,message:LOCKED});
      if(busy || (last!==null && now()-last<60000)) return reply(429,{success:false,message:'Refresh dibatasi 60 detik.'});
      busy=true;
      try {
        const presets=await api('/presets');
        const tasks=await api('/tasks');
        if(!Array.isArray(presets)||!Array.isArray(tasks)) throw new Error('Invalid NBI response');
        if(presets.length) return reply(409,{success:false,message:'Preset aktif ditemukan; pilot diblokir.'});
        if(tasks.length) return reply(409,{success:false,message:'Masih ada task dalam antrean; tidak membuat task baru.'});
        const devices=await api(q('/devices',{_id:id},['_id',...paths].join(',')));
        if(!Array.isArray(devices)||devices.length!==1||devices[0]._id!==id) return reply(404,{success:false,message:'ONT pilot tidak ditemukan.'});
        const d=devices[0];
        const existing=paths.filter(p=>{const leaf=p.split('.').reduce((a,k)=>a?.[k],d);return leaf && Object.hasOwn(leaf,'_value') && leaf._value!==null;}).slice(0,3);
        if(!existing.length) return reply(409,{success:false,message:'Belum ada parameter standar yang terverifikasi dalam cache.'});
        last=now(); // even ambiguous network errors must not cause immediate retry
        const task=await api('/devices/'+encodeURIComponent(id)+'/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'getParameterValues',parameterNames:existing})});
        return reply(202,{success:true,queued:true,taskId:task?._id??null,parameterCount:existing.length,message:'Task mengantre untuk Inform berikutnya; belum dieksekusi.'});
      } catch {return reply(503,{success:false,message:'NBI tidak tersedia atau hasil antrean tidak pasti; periksa tasks sebelum mencoba lagi.'});}
      finally {busy=false;}
    }
  };
}
// V5.3.2: manual list refresh only; no connection request or virtual parameters.
// V5.4.4 - direct, bounded manual refresh (no CPE writes).
const manualPatterns=[
 /^(?:InternetGatewayDevice|Device)\.DeviceInfo\.(?:HardwareVersion|SoftwareVersion|UpTime)$/,
 /^InternetGatewayDevice\.LANDevice\.\d+\.WLANConfiguration\.\d+\.(?:SSID|TotalAssociations)$/,
 /^Device\.WiFi\.(?:SSID\.\d+\.SSID|AccessPoint\.\d+\.AssociatedDeviceNumberOfEntries)$/,
 /^InternetGatewayDevice\.WANDevice\.\d+\.WANConnectionDevice\.\d+\.WAN(?:IP|PPP)Connection\.\d+\.(?:ExternalIPAddress|ConnectionType|AddressingType|Username|Enable|ConnectionStatus|X_[A-Za-z0-9_-]*(?:ServiceList|SERVICELIST))$/i,
 /^InternetGatewayDevice\.WANDevice\.\d+\.(?:X_[A-Za-z0-9_-]+\.)?(?:OpticalTransceiver\.)?(?:RXPower|TXPower|TransceiverTemperature|Temperature)$/i
];
const isManualPath=p=>typeof p==='string'&&p.length<=240&&manualPatterns.some(r=>r.test(p));
function selectManualPaths(d,root){
 const known=[];
 function walk(n,p=''){
  if(!n||typeof n!=='object')return;
  if(Object.hasOwn(n,'_value')){if(isManualPath(p))known.push(p);return;}
  for(const [k,v] of Object.entries(n))if(!k.startsWith('_')&&v&&typeof v==='object')walk(v,p?p+'.'+k:k);
 }
 walk(d[root],root);
 const leaf=p=>p.split('.').reduce((a,k)=>a?.[k],d);
 const isInternet=p=>{const row=leaf(p.split('.').slice(0,-1).join('.'));return Object.entries(row||{}).some(([k,v])=>/servicelist/i.test(k)&&String(v?._value||'').toUpperCase().split(/[^A-Z0-9]+/).includes('INTERNET'));};
 const selected=[];const add=p=>{if(p&&!selected.includes(p))selected.push(p);};
 // Prefer visible, known monitoring leaves, not passwords or virtual parameters.
 const first=(re,filter=()=>true)=>known.find(p=>re.test(p)&&filter(p));
 add(first(/\.RXPower$/i)); add(first(/\.TXPower$/i));add(first(/\.(?:TransceiverTemperature|Temperature)$/i));
 add(first(/\.ExternalIPAddress$/,isInternet));add(first(/\.AddressingType$/,isInternet));add(first(/\.ConnectionType$/,isInternet));add(first(/\.Username$/,isInternet));
 add(first(/\.SSID$/));add(first(/\.(?:TotalAssociations|AssociatedDeviceNumberOfEntries)$/));
 add(first(/\.UpTime$/));add(first(/\.SoftwareVersion$/));add(first(/\.HardwareVersion$/));
 // If no confirmed Internet row exists, ask the already-tested vendor profile for WAN discovery.
 const oui=String(d._id||'').split('-')[0];
 const vendor={E0383F:'X_CMCC_ServiceList','1C25E1':'X_CT-COM_ServiceList','92F8C4':'X_CT-COM_ServiceList','00259E':'X_HW_SERVICELIST'}[oui];
 if(root==='InternetGatewayDevice'&&vendor&&!first(/\.ExternalIPAddress$/,isInternet)){
  for(const kind of ['WANIPConnection','WANPPPConnection'])for(const f of [vendor,'ExternalIPAddress','ConnectionType',kind==='WANIPConnection'?'AddressingType':'Username']){
   const p=root+'.WANDevice.1.WANConnectionDevice.*.'+kind+'.*.'+f;if(isAutoPath(p))add(p);
  }
 }
 if(root==='InternetGatewayDevice'&&!first(/\.RXPower$/i)){
  const optic={
   '1C25E1':'X_CT-COM_GponInterfaceConfig','92F8C4':'X_CT-COM_GponInterfaceConfig','00259E':'X_GponInterafceConfig'
  }[oui];
  if(optic)for(const field of ['RXPower','TXPower','TransceiverTemperature']){const p=root+'.WANDevice.1.'+optic+'.'+field;if(isAutoPath(p))add(p);}
 }
 if(!selected.length)add(root+'.DeviceInfo.SoftwareVersion');
 return selected.slice(0,16);
}

// V5.4.9: detail refresh reads only server-selected monitoring leaves.
const DR='InternetGatewayDevice';
const DL=DR+'.LANDevice.1.';
const DW=DR+'.WANDevice.*.WANConnectionDevice.*.';
const detailWifi=['Enable','SSID','BeaconType','TotalAssociations','Channel','KeyPassphrase','PreSharedKey.1.KeyPassphrase','PreSharedKey.1.PreSharedKey'].map(f=>DL+'WLANConfiguration.*.'+f);
const detailWifi181=['Enable','SSID'].map(f=>'Device.WiFi.SSID.*.'+f).concat(['SSIDReference','AssociatedDeviceNumberOfEntries','Security.ModeEnabled','Security.ModesSupported','Security.KeyPassphrase','Security.PreSharedKey'].map(f=>'Device.WiFi.AccessPoint.*.'+f));
const detailSystem181=['HardwareVersion','SoftwareVersion','UpTime'].map(f=>'Device.DeviceInfo.'+f);
const detailZteBinding=['WANInterface','LANInterface'].map(f=>DR+'.X_ZTE-COM_PortBinding.*.'+f);
const detailHosts=['Active','HostName','IPAddress','MACAddress'].map(f=>DL+'Hosts.Host.*.'+f);
const detailSystem=['HardwareVersion','SoftwareVersion','UpTime'].map(f=>DR+'.DeviceInfo.'+f).concat([DL+'LANEthernetInterfaceConfig.1.MACAddress',DR+'.WANDevice.1.WANEthernetInterfaceConfig.MACAddress']);
const detailVendors={X_HW:['X_HW_SERVICELIST','X_HW_VLAN',...Array.from({length:4},(_,i)=>'X_HW_LANBIND.Lan'+(i+1)+'Enable'),...Array.from({length:8},(_,i)=>'X_HW_LANBIND.SSID'+(i+1)+'Enable')], 'X_CT-COM':['X_CT-COM_ServiceList','X_CT-COM_LanInterface'], X_CMCC:['X_CMCC_ServiceList','X_CMCC_VLANID','X_CMCC_VLANIDMark','X_CMCC_LanInterface'],X_FH:['X_FH_ServiceList','VLANID','VLANEnable','X_FH_LanInterface'], 'X_ZTE-COM':['X_ZTE-COM_ServiceList','X_ZTE-COM_LanInterface','X_ZTE-COM_VLANID','X_ZTE-COM_VLANEnable'],X_CU:['X_CU_ServiceList','X_CU_VLANIDMark','X_CU_VLANID','X_CU_LanInterface']};
const wanFields={WANIPConnection:['Enable','ConnectionStatus','ExternalIPAddress','AddressingType','ConnectionType','Name','NATEnabled','SubnetMask','DefaultGateway','DNSServers'],WANPPPConnection:['Enable','ConnectionStatus','ExternalIPAddress','Username','ConnectionType','Name','NATEnabled','DNSServers','LastConnectionError']};
const linkFields=['VLANID','X_CT-COM_WANEponLinkConfig.VLANIDMark','X_CT-COM_WANGponLinkConfig.VLANIDMark','X_CMCC_WANEponLinkConfig.VLANIDMark','X_CMCC_WANGponLinkConfig.VLANIDMark'];
const detailAllowed=new Set([...detailWifi181,...detailSystem181,...detailZteBinding,...detailWifi,...detailHosts,...detailSystem,...linkFields.map(f=>DW+f),...Object.entries(wanFields).flatMap(([k,fs])=>[...fs,...Object.values(detailVendors).flat()].map(f=>DW+k+'.*.'+f))]);
export const isDetailPath=p=>detailAllowed.has(p);
export function selectDetailPaths(d,root,groups){
 if(root==='Device'){const selected=new Set(groups);return [...(selected.has('wifi')?detailWifi181:[]),...(selected.has('system')||selected.has('virtual')?detailSystem181:[])];}
 if(root!==DR)return [];
 const requested=new Set(groups), out=[];const add=(ps)=>{for(const p of ps)if(!out.includes(p))out.push(p);};
 if(requested.has('hosts'))add(detailHosts);
 if(requested.has('wifi'))add(detailWifi);
 if(requested.has('wan')){
  if(d[DR]?.['X_ZTE-COM_PortBinding'])add(detailZteBinding);
  const kinds=new Set(), vendors=new Set();
  for(const w of Object.values(d[DR]?.WANDevice||{}))for(const c of Object.values(w?.WANConnectionDevice||{}))for(const k of Object.keys(wanFields)){
   if(!c?.[k]||!Object.keys(c[k]).some(i=>/^\d+$/.test(i)))continue;
   kinds.add(k);
   for(const row of Object.values(c[k]))for(const f of Object.keys(row||{}))for(const [v,fs] of Object.entries(detailVendors))if(fs.includes(f)||fs.some(x=>x.startsWith(f+'.')))vendors.add(v);
  }
  if(!kinds.size){kinds.add('WANIPConnection');kinds.add('WANPPPConnection');}
  const oui=String(d._id||'').split('-')[0];
  if(!vendors.size){const v={ '00259E':'X_HW','000AC2':'X_FH','E0383F':'X_CMCC','1C25E1':'X_CT-COM','92F8C4':'X_CT-COM','20E882':'X_CMCC','E4CA12':'X_CMCC','58D312':'X_CMCC'}[oui];if(v)vendors.add(v);}
  // ZTE F672Y and related known ZTE OUIs: probe alternate vendor leaves, never write.
  if(['58D312','E0383F','20E882','E4CA12'].includes(oui)){
   for(const v of ['X_CMCC','X_CT-COM','X_ZTE-COM'])vendors.add(v);
   // Prioritize all VLAN/link candidates ahead of the optional detail fields.
   add(linkFields.map(f=>DW+f));
   for(const k of kinds){const p=DW+k+'.*.';for(const v of ['X_CMCC','X_CT-COM','X_ZTE-COM'])add(detailVendors[v].map(f=>p+f));}
  }
  // Standard status and known vendor identity/VLAN first, optional bindings last.
  for(const k of kinds){const p=DW+k+'.*.';add(wanFields[k].map(f=>p+f));for(const v of vendors)add(detailVendors[v].filter(f=>!f.includes('LANBIND.')).map(f=>p+f));}
  if(vendors.has('X_CT-COM'))add(linkFields.filter(f=>f.startsWith('X_CT-COM_')).map(f=>DW+f));if(vendors.has('X_FH'))add([DW+'VLANID']);
  if(vendors.has('X_HW'))for(const k of kinds)add(detailVendors.X_HW.filter(f=>f.includes('LANBIND.')).map(f=>DW+k+'.*.'+f));
 }
 if(requested.has('system')||requested.has('virtual')){add(detailSystem);add(selectManualPaths(d,root).filter(p=>/\.(?:RXPower|TXPower|TransceiverTemperature|Temperature)$/i.test(p)));}
 return out.slice(0,48);
}

// Direct manual requests report the underlying GenieACS result; no deferred manual queue on a definite failure.
function directReason(statusText) {
 const s=String(statusText||'');
 if(/incorrect connection request credentials/i.test(s))return 'Username/password Connection Request tidak cocok';
 if(/basic http authentication not allowed/i.test(s))return 'ONT meminta Basic Auth yang tidak diizinkan ACS';
 if(/device is offline/i.test(s))return 'Port Connection Request ONT tidak dapat dijangkau (bukan bukti internet pelanggan putus)';
 if(/invalid connection request url/i.test(s))return 'Connection Request URL atau protokol tidak valid';
 if(/task faulted/i.test(s))return 'ONT mengembalikan fault saat membaca parameter';
 if(/task queued but not processed/i.test(s))return 'Sesi TR-069 belum menyelesaikan pembacaan';
 const code=s.match(/\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN)\b/i);
 if(code)return 'Koneksi ke ONT gagal: '+code[0].toUpperCase();
 const http=s.match(/unexpected status code (\d{3})/i);
 if(http)return 'ONT menjawab HTTP '+http[1];
 if(/socket hang up/i.test(s))return 'ONT menutup koneksi HTTP';
 if(/unrecognized auth method|error parsing www-authenticate/i.test(s))return 'Metode autentikasi ONT tidak didukung';
 return 'GenieACS belum mengonfirmasi pembacaan langsung';
}
export function makeManual({request=globalThis.fetch,now=Date.now,presetApproval=async()=>false,ownsAutoCrTask=()=>false}={}) {
 let busy=false;
 const result=(status,message,extra={})=>({status,body:{success:status===200,message,alerts:[{type:status===200?'success':'warning',message}],...extra}});
 const read=async path=>{const r=await request(nbiRoot()+path,{redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('NBI HTTP '+r.status);return r.json();};
 const leaf=(d,p)=>p.split('.').reduce((a,k)=>a?.[k],d);
 return async (id,detail=null)=>{
  if(!engine().manual)return result(409,'Summon dinonaktifkan pada konfigurasi engine ini.');
  if(!validId(id))return result(400,'Device ID tidak valid.');
  if(busy)return result(429,'Summon lain sedang diproses.');
  busy=true;
  try{
   const [presets,tasks]=await Promise.all(['/presets','/tasks'].map(read));
   if(!Array.isArray(presets)||!Array.isArray(tasks))throw Error('Invalid NBI');
   const provisions=presets.length?await read('/provisions'):[];if(!reviewedAuth(presets,provisions)&&!await presetApproval(presets,provisions))return result(409,'Preset belum disetujui; Summon ditahan.');
   if(tasks.some(t=>!ownsAutoCrTask(t)&&(t.name!=='getParameterValues'||!Array.isArray(t.parameterNames)||!t.parameterNames.length||t.parameterNames.length>48||t.parameterNames.some(p=>!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p))||typeof t.device!=='string')))return result(409,'Ada Task di luar pembacaan aman; audit dahulu.');
   const pending=tasks.filter(t=>!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>now());
   const existing=pending.filter(t=>t.device===id);
   if(existing.some(ownsAutoCrTask))return result(409,'AutoCR sedang menyinkronkan kredensial ONT ini. Tunggu Inform berikutnya; tidak membuat Task duplikat.');
   if(!existing.length&&pending.length>=3)return result(409,'Antrean penuh (3 Task).');
   const q=new URLSearchParams({query:JSON.stringify({_id:id}),projection:['_id','_lastInform','InternetGatewayDevice.WANDevice','InternetGatewayDevice.LANDevice','InternetGatewayDevice.X_ZTE-COM_PortBinding','InternetGatewayDevice.DeviceInfo','InternetGatewayDevice.ManagementServer.ConnectionRequestURL','Device.DeviceInfo','Device.WiFi','Device.ManagementServer.ConnectionRequestURL'].join(',')});
   const ds=await read('/devices?'+q);
   if(!Array.isArray(ds)||ds.length!==1||ds[0]._id!==id)return result(404,'ONT tidak ditemukan.');
   const d=ds[0],at=Date.parse(d._lastInform);
   const roots=['InternetGatewayDevice','Device'];
   const urls=[...new Set(roots.map(r=>leaf(d,r+'.ManagementServer.ConnectionRequestURL')?._value).filter(v=>typeof v==='string'&&v.length))];
   // An old DHCP address could belong to a different ONT; never probe arbitrary addresses.
   const trusted=urls.length===1&&trustedConnection(urls[0],at,now());
   if(!trusted)return result(409,'Connection Request belum aman: IP manajemen tidak dikenal atau Inform lama. Tidak membuat antrean baru. Periksa jalur TR-069 ONT.');
   const root=roots.find(r=>d[r]);if(!root)return result(409,'Model TR-069 belum diketahui.');
   if(detail&&existing.length)return result(409,'ONT ini masih memiliki Task aktif. Tidak membuat Task duplikat.');
   const parameterNames=detail?selectDetailPaths(d,root,detail):selectManualPaths(d,root);
   if(!parameterNames.length)return result(409,'Parameter detail belum didukung model ini. Tidak mengirim Task.');
   const taskPath='/devices/'+encodeURIComponent(id)+'/tasks?timeout=8000&connection_request';
   const startedAt=now();
   // If scheduler already queued this device, wake its session without creating a duplicate.
   const opts={method:'POST',redirect:'error',signal:AbortSignal.timeout(25000)};
   if(!existing.length){opts.headers={'Content-Type':'application/json'};opts.body=JSON.stringify({name:'getParameterValues',parameterNames,expiry:60});}
   const r=await request(nbiRoot()+taskPath,opts);
   if(existing.length){
    if(r.status===200){
     const after=await read('/devices?'+q);const fresh=after.find(x=>x._id===id);
     const rx=parameterNames.find(p=>/\.RXPower$/i.test(p)&&!p.includes('*'));
     const old=rx?Date.parse(leaf(d,rx)?._timestamp)||0:0, stamp=rx?Date.parse(leaf(fresh,rx)?._timestamp)||0:0;
     if(rx&&stamp>old&&stamp>=startedAt-1000)return result(200,'Summon berhasil: RX Power diperbarui.',{queued:false,taskId:existing[0]._id??null});
     return result(202,'Connection Request diterima; RX Power belum terverifikasi. Task sebelumnya tidak diubah.',{queued:true,taskId:existing[0]._id??null});
    }
    const reason=directReason(r.statusText);
    console.info('[V545] '+id+' existing '+r.status+' '+reason);
    return result(202,'Summon belum berhasil: '+reason+'. Task sebelumnya tidak diubah.',{queued:true,taskId:existing[0]._id??null});
   }
   let task=null;try{task=await r.json();}catch{}
   if(r.status===200){
    const after=await read('/devices?'+q);const fresh=after.find(x=>x._id===id);
    function matches(obj,path){let ns=[obj];for(const k of path.split('.'))ns=ns.flatMap(n=>k==='*'?Object.entries(n||{}).filter(([i])=>/^\d+$/.test(i)).map(([,v])=>v):n?.[k]?[n[k]]:[]);return ns;}
    const refreshed=parameterNames.filter(p=>{const old=Math.max(0,...matches(d,p).map(n=>Date.parse(n?._timestamp)||0));return matches(fresh,p).some(n=>Object.hasOwn(n,'_value')&&(Date.parse(n._timestamp)||0)>old&&Date.parse(n._timestamp)>=startedAt-1000);}).length;
    const rxRequested=parameterNames.filter(p=>/\.RXPower$/i.test(p));
    const rxFresh=rxRequested.some(p=>{const old=Math.max(0,...matches(d,p).map(n=>Date.parse(n?._timestamp)||0));return matches(fresh,p).some(n=>Object.hasOwn(n,'_value')&&(Date.parse(n._timestamp)||0)>old&&Date.parse(n._timestamp)>=startedAt-1000);});
    if(detail){
     if(!refreshed)return result(202,'Tidak ada timestamp parameter detail yang diperbarui.',{queued:false,refreshed,parameterCount:parameterNames.length});
     const partial=refreshed<parameterNames.length;
     return result(200,partial?'Sebagian parameter diperbarui ('+refreshed+'/'+parameterNames.length+' pola); sisanya belum terverifikasi.':'Data detail terbaru berhasil dibaca.',{queued:false,refreshed,partial,parameterCount:parameterNames.length});
    }
    if(rxRequested.length&&!rxFresh)return result(202,'Summon selesai sebagian; RX Power belum diperbarui.',{queued:false,taskId:task?._id??null,refreshed});
    if(!refreshed)return result(202,'GenieACS melaporkan Task selesai, tetapi timestamp data baru belum terverifikasi.',{queued:false,taskId:task?._id??null,parameterCount:parameterNames.length});
    return result(200,'Summon berhasil: '+refreshed+' pola parameter diperbarui.',{queued:false,taskId:task?._id??null,parameterCount:parameterNames.length,refreshed});
   }
   if(r.status===202){
    const reason=directReason(r.statusText);
    const taskId=String(task?._id??'');
    let cleared=false;
    // Delete only the exact task created by this request. NBI refuses deletion during an active CWMP session.
    // Preserve fault evidence; do not delete a faulted task automatically.
    if(/^[a-f0-9]{24}$/i.test(taskId)&&task?.device===id&&!/fault/i.test(r.statusText||'')){
     try{
      const cancel=await request(nbiRoot()+'/tasks/'+taskId,{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(4000)});
      cleared=cancel.status===200||cancel.status===404;
     }catch{}
    }
    console.info('[V545] '+id+' HTTP 202 '+reason+'; task cleared='+cleared);
    return result(202,'Summon belum berhasil: '+reason+'. '+(cleared?'Task manual tidak ditahan dalam antrean.':'Task belum dapat dibatalkan dengan aman; lihat status antrean.'),{queued:!cleared,taskId:taskId||null,parameterCount:parameterNames.length});
   }
   return result(409,'Connection Request gagal (HTTP '+r.status+'); periksa koneksi TR-069.');
  }catch{return result(409,'Respons Summon belum pasti. Periksa antrean sebelum mencoba lagi.');}
  finally{busy=false;}
 };
}

// V5.3.4 queue observer: no mutation, no connection request.
export async function queueSnapshot(request=globalThis.fetch, now=Date.now) {
  const r=await request(nbiRoot()+'/tasks',{redirect:'error',signal:AbortSignal.timeout(3500)});
  if(!r.ok) throw Error('NBI unavailable');
  const raw=await r.json();
  if(!Array.isArray(raw)) throw Error('Invalid task list');
  const at=now();
  const rows=raw.map(t=>{
    const stamp=Date.parse(t.timestamp), expiry=Date.parse(t.expiry);
    const device=typeof t.device==='string'?t.device:'Unknown';
    const serial=device.split('-').at(-1);
    return {id:String(t._id??''),device,serial,type:String(t.name??''),
      createdAt:Number.isFinite(stamp)?stamp:null,
      expiresAt:Number.isFinite(expiry)?expiry:null,
      expired:Number.isFinite(expiry)&&expiry<=at,
      parameterCount:Array.isArray(t.parameterNames)?t.parameterNames.length:null};
  });
  const active=rows.filter(t=>!t.expired).length;
  return {at,active,limit:3,expired:rows.length-active,tasks:rows};
}

export function installSafety(app,authenticateToken,{licenseActive=()=>false,adminCheck=async()=>false,configuredNbi=async()=>engine().devices,presetApproval=async()=>false,autoCrDir=null,autoCrDefault=false}={}) {
  // This release hard-locks pilot mode. A later reviewed change is required to enable it.
  const pilot=makePilot({pilotId:''});
  let sharedBusy=false;
  const tryLock=()=>{if(sharedBusy)return false;sharedBusy=true;return true;};
  const unlock=()=>{sharedBusy=false;};
  const auto=startAuto({tryLock,unlock,enabled:()=>engine().auto&&licenseActive()});
  const autoCr=autoCrDir?createAutoCr({dir:autoCrDir,cfg:engine(),defaultEnabled:autoCrDefault,licenseActive,presetApproval,tryLock,unlock}):null;
  const manual=makeManual({presetApproval,ownsAutoCrTask:t=>autoCr?.ownsTask(t)===true});
  const verified=async req=>req.user?.role==='admin'&&!req.user?.portal&&!req.user?.tokenType&&Number.isInteger(req.user?.userId)&&await adminCheck(req.user.userId).catch(()=>false);
  if(autoCr){
    app.get('/api/autocr/status',authenticateToken,async(req,res)=>{res.set('Cache-Control','no-store, private');if(!await verified(req))return res.status(403).json({message:'Admin required'});return res.json(autoCr.status());});
    app.put('/api/autocr/status',authenticateToken,async(req,res)=>{res.set('Cache-Control','no-store, private');if(!await verified(req))return res.status(403).json({message:'Admin required'});if(!req.is('application/json')||typeof req.body?.enabled!=='boolean'||Object.keys(req.body).sort().join(',')!=='acknowledge,enabled'||(req.body.enabled&&req.body.acknowledge!==true))return res.status(400).json({message:'Konfirmasi aktivasi diperlukan.'});try{return res.json(await autoCr.setEnabled(req.body.enabled));}catch(e){return res.status(409).json({message: 'Status AutoCR tidak dapat diubah. Periksa timer standalone, baseline NBI, atau task yang sedang berjalan.'});}});
  }
  app.post('/api/summon-device',authenticateToken,async(req,res)=>{
    if(!await verified(req)) return res.status(403).json({success:false,message:'Admin required'});
    if(!req.is('application/json')) return res.status(415).json({success:false,message:'JSON required'});
    if(!tryLock())return res.json({success:false,message:"Antrean sedang diperiksa; coba kembali.",alerts:[{type:"warning",message:"Antrean sedang diperiksa; coba kembali."}]});
    let r;try{r=await manual(req.body?.device_id);}finally{unlock();}
    // Old frontend shows generic errors for non-2xx. Return structured warning for normal refusal.
    res.status([409,429].includes(r.status)?200:r.status).json(r.body);
  });
  app.post('/api/summon-detaildevice/:deviceId',authenticateToken,async(req,res)=>{
    if(!await verified(req))return res.status(403).json({success:false,message:'Admin required'});
    if(!req.is('application/json'))return res.status(415).json({success:false,message:'JSON required'});
    const groups=req.body?.parameters;
    if(!Array.isArray(groups)||!groups.length||groups.some(x=>!['wifi','wan','virtual','system','hosts','credentials'].includes(x)))return res.status(400).json({success:false,message:'Kategori refresh tidak valid.'});
    const selected=groups.filter(x=>x!=='credentials');
    if(!selected.length)return res.json({success:false,message:'Refresh kredensial admin ONT masih dikunci; informasi sistem dapat disegarkan dari tab informasi.'});
    if(!tryLock())return res.json({success:false,message:'Permintaan ACS lain sedang diproses; tidak membuat Task duplikat.'});
    let r;try{r=await manual(req.params.deviceId,selected);}finally{unlock();}
    res.status([409,429].includes(r.status)?200:r.status).json(r.body);
  });
  app.get('/api/zak-safety/queue',authenticateToken,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!await verified(req)) return res.status(403).json({message:'Admin required'});
    try {return res.json({...await queueSnapshot(),automatic:auto.status(),autoCR:autoCr?.status()??null});}
    catch {return res.status(503).json({message:'Antrean tidak dapat dibaca. Coba lagi.'});}
  });
  installDetailManagement(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi,presetApproval});
  installSystemControl(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi,presetApproval,root:()=>engine().root,managementCidrs:()=>engine().ranges,extraLocal:()=>engine().cwmp?[new URL(engine().cwmp).hostname]:[],enabled:()=>engine().manual&&licenseActive()});
  app.use(guard);
  app.get('/api/zak-safety/status',authenticateToken,(req,res)=>res.json({...pilot.status(),version:"5.4.9",mode:"direct_manual_monitoring",manualRefresh:engine().manual,maxPendingTasks:3,queueObserver:true,automatic: auto.status()}));
  app.post('/api/zak-safety/pilot-refresh',authenticateToken,async(req,res)=>{
    if(!await verified(req)) return res.status(403).json({success:false,message:'Admin required'});
    if(!req.is('application/json')) return res.status(415).json({success:false,message:'JSON required'});
    const result=await pilot.queue(req.body?.deviceId);
    res.status(result.status).json(result.body);
  });
  return {autoCr};
}
