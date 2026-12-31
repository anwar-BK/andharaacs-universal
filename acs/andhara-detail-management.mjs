// Administrator-triggered STB management. The legacy mutation guard remains intact.
import { readFileSync, lstatSync } from 'node:fs';
import { isIP } from 'node:net';
import { engine,normalizeNbi } from './universal-engine.mjs';
import { reviewedAuth } from './zak-v542-monitor.mjs';
import { allWan,getWanProfile,readBinding,portExists,csvBindingValue,flagMap,getWifiRows,chooseConnectionMode,isFiberHomeHG6145D2,globalBindingRoot,trimDot,getCapabilities } from './device-profile.mjs';

const R='InternetGatewayDevice', WLAN=R+'.LANDevice.1.WLANConfiguration';
const hostname=u=>u.hostname.replace(/^\[|\]$/g,'');
const managementUrl=d=>v(d,(d[R]?R:'Device')+'.ManagementServer.ConnectionRequestURL');
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_.%\-]{1,200}$/.test(id);
const rec=(o,k)=>o&&Object.hasOwn(o,k)?o[k]:undefined;
const leaf=(d,p)=>typeof p==='string'?p.split('.').reduce(rec,d):undefined;
const v=(d,p)=>leaf(d,p)?._value;
const rows=o=>Object.entries(o||{}).filter(([k,x])=>/^[1-9]\d*$/.test(k)&&x&&typeof x==='object');
const truth=x=>x===true||x===1||x==='1'||x==='true';
const falsehood=x=>x===false||x===0||x==='0'||x==='false';
const str=(x,max=128)=>typeof x==='string'&&x.length>0&&Buffer.byteLength(x)<=max&&!/[\u0000-\u001f\u007f]/.test(x);
const fail=(status,message,code='DETAIL_REFUSED')=>{throw Object.assign(new Error(message),{status,code});};
const numeric=x=>typeof x==='number'&&Number.isInteger(x)?x:typeof x==='string'&&/^\d+$/.test(x)?Number(x):NaN;
const ipOK=ip=>isIP(ip)===4&&(()=>{const [a,b]=ip.split('.').map(Number);return a>0&&a<224&&a!==127&&!(a===169&&b===254)&&ip!=='100.100.100.200';})();
export function parsePilot(raw){
 if(!raw||Object.keys(raw).sort().join()!=='deviceId,managementIp' || !validId(raw.deviceId)||!ipOK(raw.managementIp))return null;
 return {deviceId:raw.deviceId,managementIp:raw.managementIp};
}
export function readPilot(file=new URL('./detail-management-pilot.json',import.meta.url)){
 try{const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>1024||(s.mode&0o022))return null;return parsePilot(JSON.parse(readFileSync(file,'utf8')));}catch{return null;}
}
export function targetFromDevice(d,id,now=Date.now(),cfg=engine()){
 if(!validId(id)||d?._id!==id)fail(404,'ONT tidak ditemukan.');
 let u;try{u=new URL(managementUrl(d));}catch{fail(409,'Connection Request URL tidak tersedia.');}
 const ip=hostname(u);
 if(!isIP(ip)||!cfg.allows(ip))fail(409,'IP Connection Request di luar jaringan manajemen engine yang diizinkan. Tidak ada task dikirim.');
 const target={deviceId:id,managementIp:ip};allowTarget(d,target,now,cfg);return target;
}
function allowTarget(d,p,now,cfg){
 const t=Date.parse(d._lastInform),url=managementUrl(d);
 if(!Number.isFinite(t)||t>now||now-t>600000)fail(409,'Inform ONT lebih dari 10 menit atau belum diketahui. Tunggu Inform baru.');
 let u;try{u=new URL(url);}catch{fail(409,'Connection Request URL tidak tersedia.');}
 if(d._id!==p.deviceId||!['http:','https:'].includes(u.protocol)||hostname(u)!==p.managementIp||!cfg.allows(hostname(u))||u.username||u.password||u.hash)fail(409,'Alamat Connection Request berubah atau tidak diizinkan; tidak ada Task dikirim.');
 if(!d[R]&&!d.Device)fail(409,'Data model ONT belum dikenali.');
}
const connPattern=/^(InternetGatewayDevice\.WANDevice\.[1-9]\d*\.WANConnectionDevice\.[1-9]\d*\.(?:WANIPConnection|WANPPPConnection)\.[1-9]\d*)(?:\.(.+))?$/;
function wifiField(d,path){return getWifiRows(d).some(w=>[w.enabled,w.ssid,w.security,w.channel,...w.passwordPaths].includes(path))}
const bindingsPattern=/^X_HW_LANBIND\.(Lan[1-4]Enable|SSID[1-8]Enable)$/;
const staticFields=['ExternalIPAddress','SubnetMask','DefaultGateway','DNSServers'];
const ipv4Wan=x=>typeof x==='string'&&isIP(x)===4&&Number(x.split('.')[0])>0&&Number(x.split('.')[0])<224&&Number(x.split('.')[0])!==127;
const asInt=x=>x.split('.').reduce((n,a)=>(n*256+Number(a))>>>0,0);
function staticSettings(b){
 const ip=b.ExternalIPAddress,mask=b.SubnetMask,gw=b.DefaultGateway,dns=b.DNSServers;
 if(!ipv4Wan(ip)||!ipv4Wan(gw)||ip===gw)fail(400,'IP Static dan gateway harus IPv4 unicast yang valid dan berbeda.');
 if(typeof mask!=='string'||isIP(mask)!==4)fail(400,'Subnet mask IPv4 tidak valid.');
 const m=asInt(mask),inverse=(~m)>>>0;
 if(m===0||m===4294967295||((inverse&(inverse+1))>>>0)!==0)fail(400,'Subnet mask harus kontigu (/1–/31).');
 const a=asInt(ip),g=asInt(gw),net=(a&m)>>>0,br=(net|inverse)>>>0;
 if(((g&m)>>>0)!==net||(inverse>1&&(a===net||a===br||g===net||g===br)))fail(400,'IP dan gateway harus berada dalam subnet yang sama dan bukan alamat network/broadcast.');
 if(typeof dns!=='string'||dns.length>32)fail(400,'DNS harus berisi satu atau dua IPv4 valid.');
 const servers=dns.split(',').map(x=>x.trim());
 if(servers.length>2||!servers.every(ipv4Wan)||new Set(servers).size!==servers.length)fail(400,'Masukkan DNS primer IPv4 yang valid; DNS sekunder opsional dan harus berbeda.');
 return {ExternalIPAddress:ip,SubnetMask:mask,DefaultGateway:gw,DNSServers:servers.join(',')};
}
function staticAddressSafe(d,path,ip){
 let managementIp='';try{managementIp=hostname(new URL(managementUrl(d)));}catch{}
 if(ip===managementIp||allWan(d).some(w=>w.path!==path&&w.node.ExternalIPAddress?._value===ip))fail(409,'IP Static sama dengan IP manajemen atau WAN lain pada ONT. Pilih IP yang berbeda.');
}
function staticEdits(d,inputs){
 const grouped=new Map();
 for(const [path,value] of inputs){
  const m=connPattern.exec(path);
  if(!m||!staticFields.includes(m[2]))continue;
  if(!m[1].includes('.WANIPConnection.')||v(d,m[1]+'.AddressingType')!=='Static'||v(d,m[1]+'.ConnectionType')!=='IP_Routed')fail(403,'Perubahan IP hanya untuk WAN IP Static routed.');
  serviceSafe(d,m[1]);
  if(!grouped.has(m[1]))grouped.set(m[1],Object.fromEntries(staticFields.map(k=>[k,v(d,m[1]+'.'+k)])));
  grouped.get(m[1])[m[2]]=value;
 }
 if(grouped.size>1)fail(400,'Ubah satu WAN Static per permintaan.');
 for(const [path,raw] of grouped){const config=staticSettings(raw);staticAddressSafe(d,path,config.ExternalIPAddress);}
}
const mapping=flagMap;
function existsWritable(d,p){const x=leaf(d,p);if(!x||x._writable!==true||x._object===true)fail(409,'Parameter tidak ditemukan atau tidak writable: '+p);return x;}
function makeValue(d,p,value){
 const x=existsWritable(d,p),field=p.split('.').at(-1),type=x._type;
 if(!['xsd:string','xsd:boolean','xsd:int','xsd:unsignedInt'].includes(type))fail(409,'Tipe parameter belum didukung: '+p);
 if(type==='xsd:boolean'){if(!truth(value)&&!falsehood(value))fail(400,'Nilai boolean tidak valid.');value=truth(value);}
 if(type==='xsd:int'||type==='xsd:unsignedInt'){if(!Number.isInteger(numeric(value)))fail(400,'Nilai integer tidak valid.');value=numeric(value);}
 if(type==='xsd:string'){if(typeof value!=='string')fail(400,'Nilai string tidak valid.');if(!str(value,/(?:LanInterface|LANInterface)$/.test(field)?2048:256)&&value!=='')fail(400,'Karakter atau panjang nilai tidak valid.');}
 if(field==='SSID'&&!str(value,32))fail(400,'SSID harus 1–32 byte tanpa karakter kontrol.');
 if(['KeyPassphrase','PreSharedKey'].includes(field)&&!(typeof value==='string'&&((value.length>=8&&value.length<=63&&str(value,63))||/^[a-fA-F0-9]{64}$/.test(value))))fail(400,'Password WiFi harus 8–63 karakter atau 64 digit hex.');
 if(field==='BeaconType'&&!['None','WPA','11i','WPAand11i','WPA/WPA2'].includes(value))fail(400,'Mode security tidak didukung paket ini.');
 if(field==='ModeEnabled'&&!['None','WPA-Personal','WPA2-Personal','WPA-WPA2-Personal','WPA3-Personal','WPA2-WPA3-Personal'].includes(value))fail(400,'Mode keamanan TR-181 belum didukung.');
 if(field==='Channel'&&(!Number.isInteger(numeric(value))||numeric(value)>196||numeric(value)<0))fail(400,'Channel tidak valid.');
 if(/^(?:X_HW_VLAN|VLANID|VLANIDMark|X_[A-Za-z0-9_-]+_VLANID(?:Mark)?)$/.test(field)&&(!Number.isInteger(numeric(value))||numeric(value)<1||numeric(value)>4094))fail(400,'VLAN ID harus 1–4094.');
 if(field==='Name'&&/TR.?069|MGMT|MANAGEMENT|ACS/i.test(value))fail(400,'Nama WAN manajemen dicadangkan.');
 if(field==='Username'&&!str(value,128))fail(400,'Username PPPoE tidak valid.');
 if(field==='Password'&&!str(value,128))fail(400,'Password PPPoE tidak valid.');
 return [p,value,type];
}
function serviceSafe(d,path){
 const profile=getWanProfile(d,path),svc=profile?v(d,profile.servicePath):null;
 const name=String(v(d,path+'.Name')||'');let managementIp='';try{managementIp=hostname(new URL(managementUrl(d)));}catch{}
 if(/TR.?069|MGMT|MANAGEMENT|ACS/i.test(name)||(managementIp&&v(d,path+'.ExternalIPAddress')===managementIp))fail(409,'WAN jalur manajemen dilindungi.');
 const parts=typeof svc==='string'?svc.toUpperCase().split(/[,_+;\s]+/).filter(Boolean):[];
 if(!parts.length||parts.some(x=>!['INTERNET','OTHER'].includes(x)))fail(409,'WAN mengandung layanan manajemen/IPTV/VoIP atau service belum diketahui.');
 return profile;
}
// A narrowly scoped, demonstrably unused PPP slot may be completed instead of
// allocating another instance after a failed Add WAN. Unknown is not empty.
function emptyFiberPpp(d,path){
 const profile=getWanProfile(d,path),m=connPattern.exec(path);
 if(!m||m[2]||!path.includes('.WANPPPConnection.')||!isFiberHomeHG6145D2(d,path)||profile?.binding?.style!=='csv'||!profile.vlanPath)return false;
 if(allWan(d).filter(w=>w.parent===profile.parent).length!==1||!falsehood(v(d,path+'.Enable')))return false;
 if(v(d,profile.servicePath)!==''||v(d,path+'.Username')!==''||v(d,profile.binding.path)!==''||numeric(v(d,profile.vlanPath))!==0)return false;
 if(v(d,path+'.Name')!==''||!['',undefined,'0.0.0.0'].includes(v(d,path+'.ExternalIPAddress')))return false;
 const mode=v(d,path+'.ConnectionType');
 return mode===undefined||mode===''||mode==='Unconfigured'||mode==='PPPoE_Routed';
}
function guardBindings(d,path,values){
 for(const [key,on] of Object.entries(values)){
  if(typeof on!=='boolean'||!Object.hasOwn(mapping,key))fail(400,'Port binding tidak valid.');
  if(!on)continue;
  for(const w of allWan(d)){
   if(w.path===path)continue;
   const b=readBinding(d,getWanProfile(d,w.path));
   if(!b||b[key]!==false)fail(409,'Port '+key+' sudah terpakai atau binding WAN lain belum diketahui; tidak akan dipindahkan otomatis.');
  }
 }
}
function typedBinding(d,p,on){
 const x=existsWritable(d,p);return makeValue(d,p,x._type==='xsd:boolean'?on:x._type==='xsd:string'?(on?'1':'0'):(on?1:0));
}
function bindingValues(d,path,b){
 guardBindings(d,path,b);const profile=getWanProfile(d,path);
 if(!profile?.binding)fail(409,'Binding WAN belum ditemukan pada model ini.');
 if(profile.binding.style==='flags')return Object.entries(b).map(([k,on])=>typedBinding(d,profile.binding.path+'.'+mapping[k],on));
 let next;try{next=csvBindingValue(d,profile,b)}catch(e){fail(409,e.message);}
 return [makeValue(d,profile.binding.path,next)];
}
function paramInputs(body){
 if(Array.isArray(body.parameters)){if(body.parameters.length<1||body.parameters.length>12)fail(400,'Maksimal 12 parameter per permintaan.');return body.parameters.map(x=>[x?.path,x?.value]);}
 return [[body.parameterPath,body.parameterValue]];
}
function normalized(d,p,x){
 if(typeof p!=='string'||p.length>250)fail(400,'Path parameter tidak valid.');
 const m=connPattern.exec(p);
 if(m){
  const profile=serviceSafe(d,m[1]);
  if(m[2]==='X_HW_LANBIND'||m[2]==='AndharaBinding'){
   let obj=x;try{if(typeof obj==='string')obj=JSON.parse(obj);}catch{fail(400,'Port binding tidak valid.');}
   if(!obj||typeof obj!=='object'||Array.isArray(obj)||!Object.keys(obj).length||Object.keys(obj).length>12)fail(400,'Port binding tidak valid.');
   return bindingValues(d,m[1],obj);
  }
  if(bindingsPattern.test(m[2]||'')){
   const k=Object.keys(mapping).find(k=>mapping[k]===m[2].split('.').at(-1));
   if(!truth(x)&&!falsehood(x))fail(400,'Nilai binding salah.');
   return bindingValues(d,m[1],{[k]:truth(x)});
  }
  if(m[2]==='AndharaVlan'||p===profile.vlanPath){
   if(!profile.vlanPath)fail(409,'VLAN tidak dapat dipetakan secara aman.');
   p=profile.vlanPath;
   if(!Number.isInteger(numeric(x))||numeric(x)<1||numeric(x)>4094)fail(400,'VLAN ID harus 1–4094.');
  }else if(!['Username','Password','Enable','Name','NATEnabled',...staticFields].includes(m[2]))fail(403,'Parameter WAN di luar cakupan konfigurasi.');
  const type=leaf(d,p)?._type;if(type==='xsd:string'&&typeof x==='number')x=String(x);
  return [makeValue(d,p,x)];
 }
 if(!wifiField(d,p))fail(403,'Parameter WiFi di luar cakupan konfigurasi.');
 return [makeValue(d,p,x)];
}
function equivalent(a,b,type){if(type==='xsd:boolean')return (truth(a)&&truth(b))||(falsehood(a)&&falsehood(b));if(type==='xsd:int'||type==='xsd:unsignedInt')return numeric(a)===numeric(b);return a===b;}
export function createManager({request=globalThis.fetch,getPilot,now=Date.now,cfg=engine(),configuredNbi=async()=>cfg.devices,presetApproval=async()=>false,audit=()=>{}}={}){
 const ROOT=cfg.root;
 const query=(collection,obj,projection)=>'/'+collection+'?'+new URLSearchParams({query:JSON.stringify(obj),...(projection?{projection}:{})});
 const req=async(path,options={})=>request(ROOT+path,{redirect:'error',signal:AbortSignal.timeout(options.method==='POST'?22000:5000),...options});
 const read=async(path)=>{const r=await req(path);if(!r.ok)fail(502,'Gagal membaca GenieACS (HTTP '+r.status+').');const j=await r.json();if(!Array.isArray(j))fail(502,'Format respons GenieACS salah.');return j;};
 const device=async id=>{const a=await read(query('devices',{_id:id},['_id','_lastInform','_deviceId','InternetGatewayDevice.WANDevice','InternetGatewayDevice.LANDevice','InternetGatewayDevice.X_ZTE-COM_PortBinding','InternetGatewayDevice.ManagementServer.ConnectionRequestURL','Device.WiFi','Device.ManagementServer.ConnectionRequestURL'].join(',')));if(a.length!==1||a[0]._id!==id)fail(404,'ONT tidak ditemukan.');return a[0];};
 // Legacy explicit pilot is an opt-in, restricted test mode; production
 // admin uses the ordinary per-ONT path with no global approval gate.
 const pilotMode=getPilot!==undefined;
 const queue=async id=>{const q=await read(pilotMode?'/tasks':query('tasks',{device:id}));if(q.some(t=>t.device===id))fail(409,'ONT masih memiliki Task (termasuk fault/pending). Periksa antrean dahulu.');if(pilotMode&&q.length>=3)fail(409,'Antrean pilot penuh.');};
 const reviewPilot=async()=>{if(!pilotMode)return;const presets=await read('/presets'),provisions=presets.length?await read('/provisions'):[];if(!reviewedAuth(presets,provisions)&&!await presetApproval(presets,provisions))fail(409,'Preset/provision pilot belum disetujui.');};
 async function task(id,payload,pilot){
  const d=await device(id);allowTarget(d,pilot,now(),cfg);await queue(id);await reviewPilot();
  let r,j;try{r=await req('/devices/'+encodeURIComponent(id)+'/tasks?timeout=15000&connection_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,expiry:60})});try{j=await r.json();}catch{}}catch{fail(409,'Status Task belum pasti (timeout/koneksi). Periksa antrean dan konfigurasi ONT sebelum mencoba lagi.','DETAIL_UNCERTAIN');}
  if(r.status===202){
   let cancelled=false;
   if(/^[a-f0-9]{24}$/i.test(j?._id||'')&&j?.device===id&&!/fault/i.test(r.statusText||'')){try{const c=await req('/tasks/'+j._id,{method:'DELETE'});cancelled=c.status===200||c.status===404;}catch{}}
   fail(409,'ONT belum mengonfirmasi Task. '+(cancelled?'Task tersebut sudah terhapus atau tidak ditemukan; mungkin sudah dieksekusi. Periksa nilai aktual.':'Task mungkin masih tertunda; periksa antrean/fault.')+' Jangan mengulang sebelum verifikasi.','DETAIL_PENDING');
  }
  if(r.status!==200)fail(502,'Task ditolak GenieACS (HTTP '+r.status+'). Periksa fault; tidak ada retry otomatis.');
 }
 async function write(id,pilot,values,{allowBlindSecret=false}={}){
  if(!values.length||values.length>32)fail(400,'Jumlah parameter tidak valid.');
  if(new Set(values.map(a=>a[0])).size!==values.length)fail(400,'Parameter duplikat.');
  await task(id,{name:'setParameterValues',parameterValues:values},pilot);
  const after=await device(id);
  const unconfirmed=values.filter(([p,x,t])=>!equivalent(v(after,p),x,t));
  // A password can be write-only. Never pretend its value was verified.
  if(unconfirmed.length){if(allowBlindSecret&&unconfirmed.every(([p])=>/\.Password$/.test(p)))return {d:after,secretUnverified:true};fail(409,'GenieACS menyatakan task selesai, tetapi '+unconfirmed.length+' nilai belum sesuai/belum terbaca. Periksa data aktual.','DETAIL_UNVERIFIED');}
  return {d:after,secretUnverified:false};
 }
 async function add(id,pilot,d,parent,{expected=null}={}){
  const obj=leaf(d,parent);if(!obj||obj._object!==true||obj._writable!==true)fail(409,'ONT tidak mengizinkan tambah object pada '+parent+' (fixed slot atau metadata belum tersedia).');
  const before=new Set(rows(obj).map(([k])=>k));
  await task(id,{name:'addObject',objectName:parent},pilot);
  let after=await device(id),newRows=rows(leaf(after,parent)).filter(([k])=>!before.has(k));
  if(newRows.length!==1)fail(409,'Object baru belum terverifikasi unik. Periksa ONT; tidak mencoba slot lain.','DETAIL_UNVERIFIED');
  const actual=newRows[0][0],path=parent+'.'+actual;
  if(expected!==null&&actual!==String(expected))fail(409,'ONT membuat SSID '+actual+' (bukan slot '+expected+'). Periksa daftar SSID; tidak membuat ulang.','DETAIL_PARTIAL');
  return {d:after,path};
 }
 async function createWan(id,pilot,d,kind,b){
  if(!d[R])fail(409,'Tambah WAN TR-181 belum tersedia; jangan membuat struktur WAN dengan tebakan.');
  const known=[...new Set(allWan(d).map(w=>getWanProfile(d,w.path)?.id).filter(Boolean))];
  if(known.length!==1)fail(409,'Profil WAN model ini belum dapat dikenali secara unik. Segarkan data WAN terlebih dahulu.');
  const vlan=numeric(b.vlanId);if(!Number.isInteger(vlan)||vlan<1||vlan>4094)fail(400,'VLAN ID harus 1–4094.');
  const pp=kind==='ppp',bridge=kind==='bridge',ipRouted=kind==='static'||kind==='dhcp',ppSlot=pp||(bridge&&b.bridgeSlot==='ppp');
  if(bridge&&b.bridgeSlot!==undefined&&!['ip','ppp'].includes(b.bridgeSlot))fail(400,'Slot Bridge tidak valid.');
  if(!pp&&!bridge&&!ipRouted)fail(400,'Jenis WAN tidak didukung.');
  if(ipRouted&&b.natEnabled!==undefined&&typeof b.natEnabled!=='boolean')fail(400,'Status NAT harus boolean.');
  if(bridge&&b.service!==undefined&&!['INTERNET','OTHER'].includes(b.service))fail(400,'Service Bridge harus INTERNET atau OTHER.');
  const nat=ipRouted?b.natEnabled!==false:pp;
  const staticConfig=kind==='static'?staticSettings({ExternalIPAddress:b.ipAddress,SubnetMask:b.subnetMask,DefaultGateway:b.gateway,DNSServers:typeof b.dns1==='string'&&typeof (b.dns2??'')==='string'?[b.dns1,b.dns2].filter(Boolean).join(','):null}):null;
  if(staticConfig){
   if(!ipv4Wan(b.dns1))fail(400,'DNS primer IPv4 wajib diisi.');
   staticAddressSafe(d,null,staticConfig.ExternalIPAddress);
  }
  const name=b.name||'';if(name&&(!str(name,64)||/TR.?069|MGMT|MANAGEMENT|ACS/i.test(name)))fail(400,'Nama WAN tidak valid atau dicadangkan untuk manajemen.');
  if(pp&&(!str(b.username,128)||!str(b.password,128)))fail(400,'Username/password PPPoE wajib valid.');
  const bindings=b.bindings;if(!bindings||typeof bindings!=='object'||Array.isArray(bindings)||!Object.values(bindings).some(x=>x===true))fail(400,'Pilih port binding.');
  // Look for an already allocated, disabled FiberHome PPP slot. Refresh only
  // that exact object and recheck every empty-field condition before reuse.
  let resume=null;
  if(pp){
   const unfinished=allWan(d).filter(w=>w.kind==='WANPPPConnection'&&isFiberHomeHG6145D2(d,w.path)&&String(v(d,getWanProfile(d,w.path).servicePath)??'').trim()==='');
   if(unfinished.length>1)fail(409,'Ada lebih dari satu WAN PPPoE belum dikonfigurasi. Periksa detail WAN; tidak membuat WAN tambahan.');
   if(unfinished.length===1){
    const path=unfinished[0].path;
    await task(id,{name:'refreshObject',objectName:path},pilot);d=await device(id);
    if(!emptyFiberPpp(d,path))fail(409,'WAN PPPoE kosong belum dapat dipastikan aman untuk dilanjutkan. Periksa detail WAN yang tersisa; tidak membuat WAN tambahan.');
    resume=path;
   }
  }
  guardBindings(d,resume,bindings);
  if(allWan(d).some(w=>numeric(v(d,getWanProfile(d,w.path)?.vlanPath||''))===vlan||(pp&&w.node.Username?._value===b.username)||(name&&w.node.Name?._value===name)))fail(409,'WAN dengan VLAN, username, atau nama tersebut sudah ada; tidak membuat duplikat.');
  const type=ppSlot?'WANPPPConnection':'WANIPConnection',candidates=[];
  for(const [wi,w] of rows(d[R]?.WANDevice))for(const [ci,c] of rows(w.WANConnectionDevice)){
   // Only an empty existing container with explicitly writable child collection; never reuse management container.
   if(rows(c.WANIPConnection).length||rows(c.WANPPPConnection).length)continue;
   if(c[type]?._object===true&&c[type]?._writable===true)candidates.push(R+'.WANDevice.'+wi+'.WANConnectionDevice.'+ci+'.'+type);
  }
  if(!resume&&!candidates.length){
   const writableParents=rows(d[R]?.WANDevice).filter(([,w])=>w.WANConnectionDevice?._object===true&&w.WANConnectionDevice?._writable===true);
   if(writableParents.length!==1)fail(409,'Tidak ada parent WAN kosong atau WANDevice yang dapat dipilih secara pasti.');
   const parent=R+'.WANDevice.'+writableParents[0][0]+'.WANConnectionDevice';
   const freshContainer=await add(id,pilot,d,parent);
   try{
    await task(id,{name:'refreshObject',objectName:freshContainer.path},pilot);
    d=await device(id);
    const c=leaf(d,freshContainer.path);
    if(rows(c?.WANIPConnection).length||rows(c?.WANPPPConnection).length||c?.[type]?._object!==true||c?.[type]?._writable!==true)fail(409,'Container baru tidak menyediakan koleksi koneksi kosong yang writable.');
    candidates.push(freshContainer.path+'.'+type);
   }catch(e){fail(e.status||409,'Container baru '+freshContainer.path+' mungkin sudah dibuat. Periksa detail WAN; tidak mencoba container lain.','DETAIL_PARTIAL');}
  }
  if(!resume&&candidates.length!==1)fail(409,'Lebih dari satu container kosong; pemilihan WAN belum dapat dipastikan.');
  const fresh=resume?{path:resume,d}:await add(id,pilot,d,candidates[0]);const path=fresh.path;d=fresh.d;
  // Discover fields after creating the exact instance; never write to inferred slot.
  try{
   await task(id,{name:'refreshObject',objectName:path},pilot);d=await device(id);
   if(resume&&!emptyFiberPpp(d,path))fail(409,'WAN kosong berubah saat diperiksa; tidak ada konfigurasi ditulis.');
   if(!falsehood(v(d,path+'.Enable')))await write(id,pilot,[makeValue(d,path+'.Enable',false)]);
   d=await device(id);
   let profile=getWanProfile(d,path);
   if(!profile||profile.id!==known[0]||!profile.vlanPath)fail(409,'Object baru tidak memiliki service dan VLAN dengan profil yang telah dikenali.');
   const fiberPpp=pp&&isFiberHomeHG6145D2(d,path);
   if(fiberPpp&&leaf(d,path+'.ConnectionType')?._type!=='xsd:string'){
    // Some firmware exposes parameter names before their typed values are cached.
    await task(id,{name:'getParameterValues',parameterNames:[path+'.ConnectionType']},pilot);d=await device(id);
   }
   let modeChoice=chooseConnectionMode(d,path,kind);
   if(!modeChoice)fail(409,'Mode koneksi WAN tidak ditemukan sebagai nilai yang didukung firmware.');
   if(fiberPpp){
    if(!falsehood(v(d,path+'.Enable')))fail(409,'WAN baru tidak nonaktif; konfigurasi dihentikan.');
    // Set the proven mode in isolation while disabled. Avoid redundant writes
    // when firmware has already initialized the correct connection type.
    if(v(d,path+'.ConnectionType')!==modeChoice){
     await write(id,pilot,[makeValue(d,path+'.ConnectionType',modeChoice)]);
     await task(id,{name:'refreshObject',objectName:path},pilot);d=await device(id);
     if(!falsehood(v(d,path+'.Enable'))||v(d,path+'.ConnectionType')!==modeChoice)fail(409,'Mode PPPoE belum terverifikasi setelah refresh.');
     profile=getWanProfile(d,path);
     if(!profile||profile.id!==known[0]||!profile.vlanPath)fail(409,'Profil WAN berubah setelah pemilihan mode.');
    }
   }
   if(ipRouted){
    // Set the routed mode while disabled, then discover the fields that firmware exposes.
    const mode=[['ConnectionType',modeChoice],['AddressingType',kind==='static'?'Static':'DHCP']];
    const modeValues=mode.filter(([k,x])=>v(d,path+'.'+k)!==x).map(([k,x])=>makeValue(d,path+'.'+k,x));
    if(modeValues.length)await write(id,pilot,modeValues);
    await task(id,{name:'refreshObject',objectName:path},pilot);
    d=await device(id);
    if(!falsehood(v(d,path+'.Enable')))fail(409,'WAN baru tidak lagi nonaktif; konfigurasi lanjutan dihentikan.');
    if(v(d,path+'.ConnectionType')!=='IP_Routed'||v(d,path+'.AddressingType')!==(kind==='static'?'Static':'DHCP'))fail(409,'Mode WAN IP belum terverifikasi setelah refresh.');
    if(staticConfig)staticAddressSafe(d,path,staticConfig.ExternalIPAddress);
    profile=getWanProfile(d,path);
    if(!profile||profile.id!==known[0]||!profile.vlanPath)fail(409,'Profil WAN berubah setelah pemilihan mode.');
   }
   const absolute=[[profile.vlanPath,vlan],[profile.servicePath,bridge?(b.service||'INTERNET'):'INTERNET'],...(!ipRouted&&!fiberPpp?[[path+'.ConnectionType',modeChoice]]:[]),...(leaf(d,path+'.NATEnabled')?[[path+'.NATEnabled',nat]]:[]),...(pp?[[path+'.Username',b.username],[path+'.Password',b.password]]:[]),...(staticConfig?Object.entries(staticConfig).map(([k,x])=>[path+'.'+k,x]):[]),...(name?[[path+'.Name',name]]:[])];
   if(ipRouted&&!leaf(d,path+'.NATEnabled')&&nat)fail(409,'NAT belum tersedia pada WAN baru.');
   const optionalFlags=profile.vlanEnablePaths.filter(k=>leaf(d,k)?._writable===true&&k.startsWith(profile.parent+'.'));
   const vals=absolute.map(([p,x])=>makeValue(d,p,leaf(d,p)?._type==='xsd:string'&&typeof x==='number'?String(x):x));
   vals.push(...optionalFlags.map(p=>typedBinding(d,p,true)));
   if(staticConfig)for(const [k,x] of [['DNSEnabled',true],['DNSOverrideAllowed',false]]){
    const node=leaf(d,path+'.'+k);
    if(node?._writable===true)vals.push(typedBinding(d,path+'.'+k,x));
    else if(k==='DNSEnabled'&&node&&falsehood(node._value))fail(409,'DNS pada WAN baru tidak dapat diaktifkan.');
   }
   const selected=Object.fromEntries(Object.entries(bindings).filter(([,x])=>x===true));
   if(!profile.binding&&profile.id==='zte'){
    // Some ZTE firmware (including F670L-style relation tables) needs a distinct binding object.
    // Only create one if the existing table, relation shape and exact WAN references are proven.
    const table=leaf(d,globalBindingRoot);
    const evidence=allWan(d).filter(w=>w.path!==path).some(w=>getWanProfile(d,w.path)?.binding?.global===true);
    if(!evidence||table?._object!==true||table?._writable!==true)fail(409,'Tabel binding ZTE belum dapat ditentukan.');
    if(Object.keys(selected).some(k=>!portExists(d,k)))fail(409,'Port LAN/SSID tidak ditemukan pada ONT.');
    const rel=await add(id,pilot,d,globalBindingRoot);
    await task(id,{name:'refreshObject',objectName:rel.path},pilot);d=await device(id);
    const wanRef=v(d,rel.path+'.WANInterface'),lanRef=v(d,rel.path+'.LANInterface');
    if(typeof wanRef!=='string'||(wanRef!==''&&trimDot(wanRef)!==path)||lanRef!=='')fail(409,'Binding baru bukan relasi kosong; tidak mengubah konfigurasi.');
    if(wanRef===''){
     const refExample=rows(table).map(([,r])=>r.WANInterface?._value).find(x=>typeof x==='string'&&x);
     await write(id,pilot,[makeValue(d,rel.path+'.WANInterface',path+(refExample?.endsWith('.')?'.':''))]);
     d=await device(id);
    }
    profile=getWanProfile(d,path);
    if(profile?.binding?.path!==rel.path+'.LANInterface')fail(409,'Relasi WAN baru tidak terverifikasi unik.');
   }
   if(!profile?.binding)fail(409,'Port binding WAN baru belum ditemukan. Konfigurasi dihentikan dalam keadaan nonaktif.');
   vals.push(...bindingValues(d,path,selected));
   const result=await write(id,pilot,vals,{allowBlindSecret:true});
   serviceSafe(result.d,path);
   const enabled=await write(id,pilot,[makeValue(result.d,path+'.Enable',true)]);
   if(fiberPpp){
    if(v(enabled.d,path+'.ConnectionType')!==modeChoice||vals.some(([p,x,t])=>!p.endsWith('.Password')&&!equivalent(v(enabled.d,p),x,t)))fail(409,'WAN sudah aktif tetapi konfigurasi PPPoE belum terverifikasi setelah aktivasi. Periksa detail sebelum mengulang.');
    serviceSafe(enabled.d,path);
   }
   if(ipRouted){
    const requested=[...vals,...[['ConnectionType','IP_Routed'],['AddressingType',kind==='static'?'Static':'DHCP']].map(([k,x])=>[path+'.'+k,x,'xsd:string'])];
    if(requested.some(([p,x,t])=>!equivalent(v(enabled.d,p),x,t)))fail(409,'WAN sudah aktif tetapi konfigurasi IP belum terverifikasi setelah aktivasi. Periksa detail sebelum mengulang.');
    serviceSafe(enabled.d,path);
   }
   return {success:true,verified:true,connectionPath:path,secretUnverified:result.secretUnverified,message:(resume?'WAN PPPoE kosong dilanjutkan':'WAN dibuat')+' dan konfigurasi terbaca sudah diverifikasi'+(result.secretUnverified?'; password write-only belum dapat dibaca balik.':'. Status koneksi Internet belum diuji.')};
  }catch(e){fail(e.status||409,'WAN baru '+path+' mungkin sudah terbentuk. '+(e.status?e.message:'Status konfigurasi belum pasti.')+' Jangan ulangi Add WAN; periksa detail WAN.','DETAIL_PARTIAL');}
 }
 return async (op,body,id,actor)=>{
  let outcome='refused',code='DETAIL_REFUSED';
  try{
   if(!validId(id))fail(400,'Device ID tidak valid.');
   let p=null;
   if(getPilot!==undefined){
    p=getPilot();if(!p||p.deviceId!==id)fail(423,'Target tidak diizinkan.','DETAIL_LOCKED');
   }
   try{if(normalizeNbi(await configuredNbi())!==ROOT)throw Error('mismatch');}catch{fail(409,'URL NBI panel tidak sesuai engine terkonfigurasi.');}
   await reviewPilot();await queue(id);const d=await device(id);
   // The admin selects a device in the existing panel. No device allowlist or setup step is needed.
   if(!p)p=targetFromDevice(d,id,now(),cfg);
   allowTarget(d,p,now(),cfg);
   let result;
   if(op==='wifi-edit'||op==='wan-edit'){
    const inputs=paramInputs(body);
    if(inputs.some(([path])=>typeof path!=='string'||(op==='wifi-edit'?!wifiField(d,path):!connPattern.test(path))))fail(403,'Parameter tidak sesuai jenis konfigurasi.');
    if(op==='wan-edit'){if(new Set(inputs.map(([path])=>connPattern.exec(path)[1])).size!==1)fail(400,'Ubah satu WAN per permintaan.');staticEdits(d,inputs);}
   if(op==='wifi-edit'&&!getWifiRows(d).some(w=>inputs.every(([path])=>[w.enabled,w.ssid,w.security,w.channel,...w.passwordPaths].includes(path))))fail(400,'Ubah satu SSID per permintaan.');
    const vals=inputs.flatMap(([path,x])=>normalized(d,path,x));
    await write(id,p,vals);
    result={success:true,verified:true,message:'Konfigurasi berhasil ditulis dan nilai cache ACS sesuai. Periksa fungsi Internet/WiFi pada ONT.'};
   }else if(op==='wifi-add'){
    if(!d[R])fail(409,'Tambah SSID TR-181 memerlukan pengikatan Radio dan AccessPoint yang belum diverifikasi.');
    const idx=numeric(body.instance);if(!Number.isInteger(idx)||idx<1||idx>8)fail(400,'Pilih slot SSID 1–8.');
    if(leaf(d,WLAN+'.'+idx))fail(409,'Slot SSID sudah tersedia. Gunakan Edit/Aktifkan, bukan Add.');
    const x=await add(id,p,d,WLAN,{expected:idx});
    try{await task(id,{name:'refreshObject',objectName:x.path},p);const data=await device(id);if(!leaf(data,x.path+'.SSID')||!leaf(data,x.path+'.Enable'))fail(409,'Struktur SSID belum lengkap.');}
    catch{fail(409,'Object SSID mungkin sudah dibuat; metadata belum terverifikasi. Refresh detail WiFi dan jangan mengulang Add.','DETAIL_PARTIAL');}
    result={success:true,verified:true,instance:idx,message:'Object SSID terverifikasi. Buka detail untuk konfigurasi nama/password.'};
   }else if(['wan-ppp','wan-bridge','wan-static','wan-dhcp'].includes(op))result=await createWan(id,p,d,op.slice(4),body);
   else if(op==='wan-delete'){
    const path=body.path;const m=typeof path==='string'&&connPattern.exec(path);
    if(!m||m[2]||!leaf(d,path))fail(400,'Path WAN tidak valid.');
    if(leaf(d,path)._writable!==true)fail(409,'Object WAN tidak writable; penghapusan ditolak.');
    const profile=serviceSafe(d,path);
    const relation=profile.binding?.global?profile.binding.path.split('.').slice(0,-1).join('.'):null;
    await task(id,{name:'deleteObject',objectName:path},p);
    let after=await device(id);
    if(leaf(after,path))fail(409,'Penghapusan belum terverifikasi; periksa WAN sebelum mengulang.','DETAIL_UNVERIFIED');
    if(relation&&leaf(after,relation)){
     if(trimDot(v(after,relation+'.WANInterface'))!==path||leaf(after,relation)?._writable!==true)fail(409,'WAN sudah dihapus; relasi binding ZTE tersisa atau berubah. Periksa manual.','DETAIL_PARTIAL');
     await task(id,{name:'deleteObject',objectName:relation},p);
     after=await device(id);if(leaf(after,relation))fail(409,'WAN sudah dihapus, penghapusan relasi binding belum terverifikasi.','DETAIL_PARTIAL');
    }
    result={success:true,verified:true,message:'WAN terhapus dari data GenieACS.'};
   }else fail(400,'Operasi tidak dikenal.');
   outcome='verified';code='OK';return {status:200,body:result};
  }catch(e){code=e.code||'DETAIL_ERROR';return {status:e.status||502,body:{success:false,code,message:e.status?e.message:'Respons ACS belum pasti. Periksa antrean dan kondisi ONT sebelum mencoba ulang.'}};}
  finally{try{audit({at:new Date(now()).toISOString(),actor,deviceId:validId(id)?id:null,operation:op,outcome,code});}catch{}}
 };
}
export function installDetailManagement(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi}){
 const manage=createManager({configuredNbi,audit:row=>console.info('[DETAIL-MANAGEMENT]',JSON.stringify(row))});
 const mount=(path,op,fromParam=false)=>app.post(path,authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await adminCheck(req.user.userId).catch(()=>false))return res.status(403).json({success:false,message:'Admin required'});
  if(!req.is('application/json')||!req.body||Array.isArray(req.body)||typeof req.body!=='object')return res.status(400).json({success:false,message:'JSON required'});
  if(!tryLock())return res.status(429).json({success:false,message:'ACS sedang memproses Task lain; coba kembali.'});
  try{const r=await manage(op,req.body,fromParam?req.params.deviceId:req.body.deviceId,req.user.userId);res.status(r.status).json(r.body);}
  finally{unlock();}
 });
 for(const s of ['set-parameter','set-multiple-parameters']){mount('/api/ssid-config/'+s,'wifi-edit');mount('/api/wan-config/'+s,'wan-edit');}
 mount('/api/ssid-config/add-instance','wifi-add');
 for(const [name,op] of [['add-wan-ppp','wan-ppp'],['add-wan-bridge','wan-bridge'],['add-wan-static','wan-static'],['add-wan-dhcp','wan-dhcp']]){
  mount('/api/'+name+'/:deviceId',op,true);
  mount('/api/'+name+'/huawei/:deviceId',op,true);
 }
 mount('/api/delete-wan/:deviceId','wan-delete',true);
}
