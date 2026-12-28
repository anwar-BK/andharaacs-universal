// Pilot: RouterOS read-only monitoring. No shell execution, scripts, or arbitrary API commands.
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHash,X509Certificate} from 'node:crypto';

const MAX_ROUTERS=8, MAX_ROWS=2500, MAX_BYTES=2*1024*1024, MAX_WORD=65536;
const PERIOD=30000, DETAIL_PERIOD=60000, FAIL_PERIOD=60000, HIGH_CPU=80;
const ID=/^[a-f0-9-]{36}$/;
const COMMANDS=new Set(['/login','/system/resource/print','/system/identity/print','/system/health/print','/interface/print','/ppp/active/print','/ip/hotspot/active/print','/log/print']);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const str=(v,n=160)=>typeof v==='string'?v.slice(0,n):'';
const number=v=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const bool=v=>['yes','true','1'].includes(String(v))?true:['no','false','0'].includes(String(v))?false:null;
const counter=v=>typeof v==='string'&&/^\d{1,25}$/.test(v)?v:null;

export function encodeLength(n){
 if(!Number.isInteger(n)||n<0||n>MAX_WORD)throw fail('Panjang data API tidak valid.');
 if(n<0x80)return Buffer.from([n]);
 if(n<0x4000){const b=Buffer.alloc(2);b.writeUInt16BE(n|0x8000);return b}
 const b=Buffer.alloc(3);b.writeUIntBE(n|0xc00000,0,3);return b;
}
export function encodeSentence(words){
 const parts=[];for(const word of words){const b=Buffer.from(String(word),'utf8');parts.push(encodeLength(b.length),b)}parts.push(Buffer.from([0]));return Buffer.concat(parts);
}
export function decodeLength(b,offset=0){
 if(offset>=b.length)return null;
 const x=b[offset];let size,n;
 if(!(x&0x80)){size=1;n=x}
 else if((x&0xc0)===0x80){size=2;if(b.length-offset<size)return null;n=b.readUInt16BE(offset)&0x3fff}
 else if((x&0xe0)===0xc0){size=3;if(b.length-offset<size)return null;n=b.readUIntBE(offset,3)&0x1fffff}
 else if((x&0xf0)===0xe0){size=4;if(b.length-offset<size)return null;n=b.readUInt32BE(offset)&0xfffffff}
 else if(x===0xf0){size=5;if(b.length-offset<size)return null;n=b.readUInt32BE(offset+1)}
 else throw fail('Format API RouterOS tidak valid.');
 if(n>MAX_WORD)throw fail('Respons API terlalu besar.');
 return {size,n};
}
export class ApiClient{
 constructor(socket){
  this.socket=socket;this.buffer=Buffer.alloc(0);this.words=[];this.pending=null;this.closed=false;
  socket.on('data',chunk=>{try{this.parse(chunk)}catch(e){this.stop(e)}});
  socket.on('error',()=>this.stop(fail('Koneksi API terputus.',502)));
  socket.on('close',()=>this.stop(fail('Koneksi API ditutup.',502)));
 }
 stop(error=fail('Koneksi API ditutup.',502)){
  this.closed=true;const p=this.pending;this.pending=null;
  if(p){clearTimeout(p.timer);p.reject(error)}
  if(!this.socket.destroyed)this.socket.destroy();
 }
 parse(chunk){
  if(!this.pending)throw fail('Respons API tidak diharapkan.');
  this.pending.bytes+=chunk.length;if(this.pending.bytes>MAX_BYTES)throw fail('Batas ukuran respons API terlampaui.',502);
  this.buffer=Buffer.concat([this.buffer,chunk]);let at=0;
  while(at<this.buffer.length){
   const length=decodeLength(this.buffer,at);if(!length||this.buffer.length-at-length.size<length.n)break;
   at+=length.size;
   if(length.n===0){if(this.words.length)this.sentence(this.words);this.words=[]}
   else{this.words.push(this.buffer.subarray(at,at+length.n).toString('utf8'));if(this.words.length>150)throw fail('Respons API terlalu banyak kolom.');at+=length.n}
  }
  this.buffer=this.buffer.subarray(at);
 }
 sentence(words){
  const p=this.pending;if(!p)throw fail('Respons API tidak diharapkan.');
  const fields=Object.create(null);
  for(const word of words.slice(1)){const i=word.indexOf('=',1);if(word.startsWith('=')&&i>1)fields[word.slice(1,i)]=word.slice(i+1)}
  switch(words[0]){
   case '!re':if(p.rows.length>=MAX_ROWS)throw fail('Batas jumlah data API terlampaui.',502);p.rows.push(fields);break;
   case '!trap':p.trapped=true;break;
   case '!empty':break;
   case '!fatal':this.stop(fail('RouterOS menutup sesi API.',502));break;
   case '!done':
    clearTimeout(p.timer);this.pending=null;
    if(p.trapped)p.reject(fail('Perintah baca tidak didukung atau izin API tidak cukup.',502));
    else p.resolve({rows:p.rows,done:fields});break;
   default:throw fail('Respons API RouterOS tidak dikenal.');
  }
 }
 command(command,words=[]){
  if(!COMMANDS.has(command)||this.closed||this.pending)return Promise.reject(fail('Sesi baca API tidak tersedia.',502));
  return new Promise((resolve,reject)=>{
   this.pending={resolve,reject,rows:[],bytes:0,trapped:false,timer:setTimeout(()=>this.stop(fail('Waktu baca API habis.',504)),4500)};
   try{this.socket.write(encodeSentence([command,...words]))}catch(e){this.stop(fail('Gagal mengirim permintaan API.',502))}
  });
 }
 async login(name,password){
  let response=await this.command('/login',['=name='+name,'=password='+password]);
  const challenge=response.done.ret;
  if(challenge!==undefined){if(!/^[a-f0-9]{32}$/i.test(challenge))throw fail('Challenge login API tidak valid.',502);
   const digest=createHash('md5').update(Buffer.concat([Buffer.from([0]),Buffer.from(password),Buffer.from(challenge,'hex')])).digest('hex');
   response=await this.command('/login',['=name='+name,'=response=00'+digest]);
   if(response.done.ret!==undefined)throw fail('Login RouterOS gagal.',502);
  }
 }
 read(command,fields,extra=[]){return this.command(command,['=.proplist='+fields.join(','),...extra]).then(d=>d.rows)}
}
export async function connectRouter(config,password){
 const secure=config.transport==='api-ssl';
 const port=config.port;
 if(!Number.isInteger(port)||port<1||port>65535)throw fail('Port API tidak valid.');
 const socket=secure?tls.connect({host:config.host,port,rejectUnauthorized:true,...(config.ca?{ca:config.ca}:{})}):net.createConnection({host:config.host,port});
 const client=new ApiClient(socket);
 try{
  await new Promise((resolve,reject)=>{
   const event=secure?'secureConnect':'connect';
   const timer=setTimeout(()=>{cleanup();reject(fail('Koneksi MikroTik timeout.',504))},4000);
   const done=()=>{cleanup();resolve()},error=()=>{cleanup();reject(fail(secure?'Koneksi API SSL atau verifikasi sertifikat gagal.':'Tidak dapat terhubung ke API MikroTik.',502))};
   function cleanup(){clearTimeout(timer);socket.off(event,done);socket.off('error',error);socket.off('close',error)}
   socket.once(event,done);socket.once('error',error);socket.once('close',error);
  });
  await client.login(config.user,password);return client;
 }catch(e){client.stop();throw e}
}

export function validateRouter(input,{local=Object.values(os.networkInterfaces()).flat().map(a=>a?.address)}={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail('Data router tidak valid.');
 const name=typeof input.name==='string'?input.name.trim():'',host=typeof input.host==='string'?input.host.trim():'';
 const user=typeof input.user==='string'?input.user.trim():'',password=input.password;
 const transport=input.transport;
 if(!name||name.length>70||/[\x00-\x1f\x7f]/.test(name+user)||!user||user.length>80||typeof password!=='string'||password.length<1||password.length>256)throw fail('Nama, username dan password wajib diisi.');
 if(!net.isIPv4(host))throw fail('Gunakan alamat IPv4 MikroTik.');
 const [a,b,c,d]=host.split('.').map(Number);
 if(a===0||a===127||a>=224||(a===169&&b===254)||local.includes(host)||d===255&&c===255)throw fail('Alamat tujuan tidak diizinkan.');
 if(!['api','api-ssl'].includes(transport))throw fail('Pilih API atau API SSL.');
 const rawPort=input.port===undefined?(transport==='api-ssl'?8729:8728):input.port;
 if(typeof rawPort!=='number'&&(typeof rawPort!=='string'||!/^\d{1,5}$/.test(rawPort)))throw fail('Port API harus berupa angka 1–65535.');
 const port=Number(rawPort);
 if(!Number.isInteger(port)||port<1||port>65535)throw fail('Port API harus berupa angka 1–65535.');
 if(transport==='api'&&input.trustedNetwork!==true)throw fail('API biasa hanya boleh digunakan pada jaringan manajemen tepercaya.');
 let ca='';
 if(transport==='api-ssl'&&input.ca){if(typeof input.ca!=='string'||input.ca.length>12000)throw fail('Sertifikat CA tidak valid.');try{new X509Certificate(input.ca);ca=input.ca}catch{throw fail('Sertifikat CA tidak valid.');}}
 return {config:{name,host,user,transport,ca,port},password};
}
function secureFile(f){
 const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||(st.mode&0o077)!==0||st.size>256*1024)throw fail('Penyimpanan monitoring tidak aman.',500);
 return fs.readFileSync(f);
}
export function createRouterStore(dir){
 const configFile=path.join(dir,'routers.json'),keyFile=path.join(dir,'key');
 function secureDir(){
  fs.mkdirSync(dir,{mode:0o700,recursive:true});
  const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw fail('Direktori monitoring tidak aman.',500);
 }
 function key(create=false){
  if(create){secureDir();try{fs.writeFileSync(keyFile,randomBytes(32),{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}}
  const b=secureFile(keyFile);if(b.length!==32)throw fail('Kunci monitoring tidak valid.',500);return b;
 }
 function list(){
  try{
   if(!fs.existsSync(dir))return [];
   secureDir();const rows=JSON.parse(secureFile(configFile).toString('utf8'));
   if(!Array.isArray(rows)||rows.length>MAX_ROUTERS||rows.some(r=>!ID.test(r?.id||'')||!r.secret||!['api','api-ssl'].includes(r.transport)||!net.isIPv4(r.host)||!Number.isInteger(r.port)||r.port<1||r.port>65535))throw fail('Konfigurasi monitoring tidak valid.',500);
   return rows;
  }catch(e){if(e.code==='ENOENT')return [];throw e}
 }
 function save(rows){
  secureDir();const tmp=path.join(dir,'routers-'+randomUUID()+'.tmp');
  try{fs.writeFileSync(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600});fs.renameSync(tmp,configFile)}finally{try{fs.unlinkSync(tmp)}catch{}}
 }
 function seal(password,id){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(true),iv);c.setAAD(Buffer.from(id));const data=Buffer.concat([c.update(password,'utf8'),c.final()]);
  return {iv:iv.toString('base64'),data:data.toString('base64'),tag:c.getAuthTag().toString('base64')};
 }
 function open(row){
  const c=createDecipheriv('aes-256-gcm',key(),Buffer.from(row.secret.iv,'base64'));c.setAAD(Buffer.from(row.id));c.setAuthTag(Buffer.from(row.secret.tag,'base64'));
  return Buffer.concat([c.update(Buffer.from(row.secret.data,'base64')),c.final()]).toString('utf8');
 }
 return {list,save,seal,open};
}
const publicConfig=r=>({id:r.id,name:r.name,host:r.host,user:r.user,transport:r.transport,port:r.port});
export function bitRate(current,previous,elapsedMs){
 if(!counter(current)||!counter(previous)||elapsedMs<1000)return null;
 const delta=BigInt(current)-BigInt(previous);if(delta<0n)return null;
 const rate=Number(delta)*8000/elapsedMs;return Number.isFinite(rate)&&rate<=1e13?Math.round(rate):null;
}
function resource(row={}){
 const total=number(row['total-memory']),free=number(row['free-memory']),disk=number(row['total-hdd-space']),freeDisk=number(row['free-hdd-space']);
 return {model:str(row['board-name']),version:str(row.version),uptime:str(row.uptime),cpu:number(row['cpu-load']),totalMemory:total,freeMemory:free,ram:total>0&&free!==null&&free<=total?Math.round((total-free)/total*100):null,totalDisk:disk,freeDisk};
}
const sessionRow=r=>({name:str(r.name||r.user),address:str(r.address),mac:str(r['caller-id']||r['mac-address']),uptime:str(r.uptime),service:str(r.service||r.server)});
const safeMessage=v=>/password|passwd|secret|token|private.key|api.key/i.test(String(v))?'[Pesan sensitif disembunyikan]':str(v,400);
async function optional(client,command,fields,extra=[]){try{return await client.read(command,fields,extra)}catch{return null}}
async function collect(config,password,previous,connect=connectRouter,now=Date.now){
 const client=await connect(config,password);
 const hard=setTimeout(()=>client.stop(),22000);
 try{
  const rows=await client.read('/system/resource/print',['board-name','version','uptime','cpu-load','total-memory','free-memory','total-hdd-space','free-hdd-space']);
  if(!rows.length)throw fail('Resource RouterOS tidak terbaca.',502);
  const at=now(),res=resource(rows[0]),detailsDue=!previous?.detailsAt||at-previous.detailsAt>=DETAIL_PERIOD;
  // Under high load, only resource is sampled; expensive lists are not requested.
  if(res.cpu!==null&&res.cpu>=HIGH_CPU)return {...previous,state:'online',at,resource:res,throttled:true};
  const raw=await optional(client,'/interface/print',['.id','name','type','running','disabled','rx-byte','tx-byte'],['=stats=','?dynamic=false']);
  const ifaces=raw===null?null:raw.slice(0,128).map(r=>{
   const name=str(r.name),id=str(r['.id']),rx=counter(r['rx-byte']),tx=counter(r['tx-byte']),old=previous?.interfaces?.find(i=>i.id===id&&i.name===name);
   const elapsed=previous?.interfaceAt?at-previous.interfaceAt:0;
   const rxBps=bitRate(rx,old?.rx,elapsed),txBps=bitRate(tx,old?.tx,elapsed);
   return {id,name,type:str(r.type),running:bool(r.running),disabled:bool(r.disabled),rx,tx,rxBps,txBps,history:[...(old?.history||[]),{at,rx:rxBps,tx:txBps}].slice(-24)};
  });
  const out={...previous,state:'online',at,resource:res,throttled:false,interfaces:ifaces,interfaceAt:raw===null?null:at,interfacesTruncated:raw!==null&&raw.length>128};
  if(detailsDue&&!client.closed){
   const health=await optional(client,'/system/health/print',['name','value','type','temperature','voltage','cpu-temperature','board-temperature1','board-temperature2']);
   const ppp=await optional(client,'/ppp/active/print',['name','service','caller-id','address','uptime'],['?service=pppoe']);
   const hotspot=await optional(client,'/ip/hotspot/active/print',['user','server','address','mac-address','uptime']);
   const logs=await optional(client,'/log/print',['.id','time','topics','message']);
   const pppoe=ppp===null?null:ppp.filter(r=>r.service===undefined||r.service==='pppoe');
   Object.assign(out,{detailsAt:at,health:health===null?null:health.slice(0,50).flatMap(r=>r.name?[{name:str(r.name),value:str(r.value,80),type:str(r.type,30)}]:Object.entries(r).filter(([k])=>k!=='id'&&k!=='.id').map(([name,value])=>({name:str(name),value:str(value,80),type:''}))),
    pppoe:pppoe===null?null:{count:pppoe.length,rows:pppoe.slice(0,120).map(sessionRow)},
    hotspot:hotspot===null?null:{count:hotspot.length,rows:hotspot.slice(0,120).map(sessionRow)},
    logs:logs===null?null:logs.filter(r=>!/(^|,)(debug|packet|raw)(,|$)/i.test(r.topics||'')).slice(-120).reverse().map(r=>({time:str(r.time,40),topics:str(r.topics,100),message:safeMessage(r.message)}))});
  }
  return out;
 }finally{clearTimeout(hard);client.stop()}
}
export function createMonitor({dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'.andhara-mikrotik'),connect=connectRouter,now=Date.now,enabled=()=>true,validate=validateRouter}={}){
 const store=createRouterStore(dir),cache=new Map(),due=new Map();
 let busy=false,writeBusy=false;
 const snapshot=r=>({ ...publicConfig(r),snapshot:cache.get(r.id)||{state:'pending',at:null}});
 async function tick(){
  if(busy||writeBusy||!enabled())return;
  let routers;try{routers=store.list()}catch{return}
  const r=routers.filter(x=>(due.get(x.id)||0)<=now()).sort((a,b)=>(due.get(a.id)||0)-(due.get(b.id)||0))[0];
  if(!r)return;busy=true;
  try{
   const data=await collect(r,store.open(r),cache.get(r.id),connect,now);
   cache.set(r.id,data);due.set(r.id,now()+(data.throttled?FAIL_PERIOD:PERIOD));
  }catch{
   cache.set(r.id,{...cache.get(r.id),state:'unreachable',error:'API tidak dapat dibaca. Periksa koneksi, izin dan sertifikat.',attemptAt:now()});
   due.set(r.id,now()+FAIL_PERIOD);
  }finally{busy=false}
 }
 async function saveRouter(input,id=null){
  if(busy||writeBusy)throw fail('Monitoring sedang membaca router. Coba kembali sebentar.',429);
  if(!enabled())throw fail('Monitoring belum tersedia.',403);
  const {config,password}=validate(input);
  const rows=store.list(),old=id===null?null:rows.find(r=>r.id===id);
  if(id!==null&&(!ID.test(id)||!old))throw fail('Router tidak ditemukan.',404);
  if(!old&&rows.length>=MAX_ROUTERS)throw fail('Maksimal '+MAX_ROUTERS+' router pada versi uji.');
  if(rows.some(r=>r.id!==id&&r.host===config.host&&r.port===config.port))throw fail('Router ini sudah terdaftar.',409);
  // Preserve a stored private CA only when the host and TLS mode are unchanged.
  if(old?.host===config.host&&old.transport==='api-ssl'&&config.transport==='api-ssl'&&!config.ca)config.ca=old.ca||'';
  writeBusy=true;
  let client;
  try{
   client=await connect(config,password);
   const res=await client.read('/system/resource/print',['board-name','version','uptime','cpu-load','total-memory','free-memory']);
   if(!res.length)throw fail('Login berhasil tetapi akses baca resource ditolak.',502);
   const routerId=old?.id||randomUUID(),r={...config,id:routerId,secret:store.seal(password,routerId)};
   // Only replace stored data after the new endpoint and credentials pass the read test.
   store.save(old?rows.map(x=>x.id===id?r:x):[...rows,r]);cache.set(routerId,{state:'online',resource:resource(res[0]),at:now()});due.set(routerId,0);
   return snapshot(r);
  }finally{client?.stop();writeBusy=false}
 }
 const add=input=>saveRouter(input);
 const edit=(id,input)=>saveRouter(input,id);
 function remove(id){
  if(!ID.test(id))throw fail('Router tidak valid.');
  if(busy||writeBusy)throw fail('Monitoring sedang membaca router. Coba lagi.',429);
  const list=store.list();if(!list.some(r=>r.id===id))throw fail('Router tidak ditemukan.',404);
  store.save(list.filter(r=>r.id!==id));cache.delete(id);due.delete(id);
 }
 return {list:()=>store.list().map(snapshot),get:id=>{const r=store.list().find(r=>r.id===id);if(!r)throw fail('Router tidak ditemukan.',404);return snapshot(r)},add,edit,remove,tick};
}
export function installMikrotikMonitor(app,auth,{adminCheck,enabled=()=>true,service=createMonitor({enabled}),start=true}){
 const handler=(method,route,action)=>app[method]('/api/andhara-mikrotik'+route,auth,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try{
   if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await adminCheck(req.user.userId).catch(()=>false)||!enabled())return res.status(403).json({success:false,message:'Khusus admin.'});
   if(method==='post'&&(!req.is('application/json')||!req.body||Array.isArray(req.body)||typeof req.body!=='object'))return res.status(400).json({success:false,message:'JSON diperlukan.'});
   return res.json({success:true,...await action(req)});
  }catch(e){return res.status(e.status||500).json({success:false,message:e.status?e.message:'Monitoring gagal; periksa konfigurasi lokal.'})}
 });
 handler('get','/routers',()=>({routers:service.list().map(r=>{const s=r.snapshot;return {...r,snapshot:{state:s.state,at:s.at,resource:s.resource,throttled:s.throttled,pppoe:s.pppoe?{count:s.pppoe.count}:null,hotspot:s.hotspot?{count:s.hotspot.count}:null}}})}));
 handler('get','/routers/:id',req=>({router:service.get(req.params.id)}));
 handler('post','/routers',async req=>({router:await service.add(req.body)}));
 handler('post','/routers/:id/edit',async req=>({router:await service.edit(req.params.id,req.body)}));
 handler('post','/routers/:id/remove',req=>{service.remove(req.params.id);return {}});
 if(start){const timer=setInterval(()=>{void service.tick().catch(()=>{})},5000);timer.unref?.()}
 return service;
}
