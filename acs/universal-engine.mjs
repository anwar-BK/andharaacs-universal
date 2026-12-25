// V5.7 RC1: one engine per panel database, explicit operator configuration.
import {isIP, BlockList, createConnection} from 'node:net';
import {networkInterfaces} from 'node:os';
const invalid=()=>new Error('URL NBI tidak valid: gunakan origin HTTP/HTTPS, opsional /devices, tanpa kredensial atau query.');
export function normalizeNbi(value){
 if(typeof value!=='string'||!value.trim()||value.length>2048)throw invalid();
 let u;try{u=new URL(value.trim());}catch{throw invalid();}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||!['/','/devices','/devices/'].includes(u.pathname))throw invalid();
 return u.origin;
}
function bool(env,key){const v=env[key]??'false';if(!['true','false'].includes(v))throw Error(key+' harus true/false');return v==='true';}
export function parseEngine(env){
 const root=normalizeNbi(env.ACS_NBI_URL),mode=env.ACS_ENGINE_MODE||'existing-local';
 if(!['managed-local','existing-local','external'].includes(mode))throw Error('ACS_ENGINE_MODE tidak valid');
 const cwmp=env.ACS_CWMP_URL?normalizeNbi(env.ACS_CWMP_URL):null;
 const list=new BlockList();const ranges=[],hostRanges=[];
 const entries=(env.ACS_MANAGEMENT_CIDRS||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(!entries.length)entries.push('all');
 const all=entries.includes('all'),all4=all||entries.includes('0.0.0.0/0'),all6=all||entries.includes('::/0');
 const blocked4=new BlockList(),blocked6=new BlockList();
 for(const [ip,prefix] of [['0.0.0.0',8],['127.0.0.0',8],['169.254.0.0',16],['224.0.0.0',3],['100.100.100.200',32],['168.63.129.16',32]])blocked4.addSubnet(ip,prefix,'ipv4');
 for(const [ip,prefix] of [['::',96],['::ffff:0:0',96],['fe80::',10],['ff00::',8],['fd00:ec2::254',128]])blocked6.addSubnet(ip,prefix,'ipv6');
 for(const entry of [...new Set(entries)]){
  if(['all','0.0.0.0/0','::/0'].includes(entry)){ranges.push(entry);continue;}
  const [ip,p,...rest]=entry.split('/');const prefix=Number(p);
  if(rest.length||isIP(ip)!==4||!/^\d{1,2}$/.test(p||'')||prefix<8||prefix>32)throw Error('CIDR manajemen IPv4 tidak valid');
  const n=ip.split('.').reduce((a,b)=>(a*256+Number(b))>>>0,0), mask=(0xffffffff<<(32-prefix))>>>0;
  if(((n&mask)>>>0)!==n)throw Error('CIDR harus alamat jaringan');
  // Explicit IPv4 CIDRs still cannot overlap special-use ranges.
  const special=[[0,8],[127*16777216,8],[169*16777216+254*65536,16],[224*16777216,3]];
  if(special.some(([base,bits])=>{const m=(0xffffffff<<(32-Math.min(prefix,bits)))>>>0;return (n&m)===(base&m);}))throw Error('CIDR manajemen terlarang');
  list.addSubnet(ip,prefix,'ipv4');ranges.push(entry);hostRanges.push([n,prefix,mask]);
 }
 const manual=bool(env,'ACS_MANUAL_REFRESH'), auto=bool(env,'ACS_AUTO_REFRESH');
 if(auto&&(mode!=='managed-local'||!cwmp))throw Error('Auto hanya untuk managed-local dengan CWMP terkonfigurasi');
 const protectedHosts=new Set([root,cwmp].filter(Boolean).map(v=>new URL(v).hostname.replace(/^\[|\]$/g,'')));
 try{for(const nic of Object.values(networkInterfaces()).flat().filter(Boolean)){const ip=nic.address.split('%')[0];protectedHosts.add(isIP(ip)===6?new URL('http://['+ip+']/').hostname.slice(1,-1):ip);}}catch{/* Some isolated runtimes deny interface enumeration; engine and special hosts remain blocked. */}
 return Object.freeze({root,devices:root+'/devices',mode,cwmp,ranges:Object.freeze(ranges),manual,auto,allows(host){
  if(typeof host!=='string')return false;host=host.replace(/^\[|\]$/g,'');
  if(protectedHosts.has(host))return false;
  const family=isIP(host);
  if(family===6)return all6&&!blocked6.check(host,'ipv6');
  if(family!==4||blocked4.check(host,'ipv4'))return false;
  if(all4)return true;
  if(!list.check(host,'ipv4'))return false;
  const n=host.split('.').reduce((a,b)=>(a*256+Number(b))>>>0,0);
  return hostRanges.some(([base,prefix,mask])=>((n&mask)>>>0)===base&&(prefix>=31||(n!==base&&n!==((base|~mask)>>>0))));
 }});
}
let active;
export function configureEngine(env=process.env){if(active)throw Error('Engine sudah dikunci');active=parseEngine(env);return active;}
export function engine(){if(!active)throw Error('Engine belum dikonfigurasi');return active;}
export function nbiRoot(){return engine().root;}
export function trustedConnection(url,inform,now=Date.now(),cfg=engine()){
 if(!cfg.manual||!Number.isFinite(inform)||now-inform<0||now-inform>600000)return false;
 try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.hash&&cfg.allows(u.hostname);}catch{return false;}
}
export async function probeNbi(cfg=engine(),request=globalThis.fetch){
 const response=await request(cfg.devices+'?limit=1&projection=_id',{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
 if(!response.ok)throw Error('NBI HTTP '+response.status);
 const rows=await response.json();if(!Array.isArray(rows)||rows.some(x=>typeof x?._id!=='string'))throw Error('Format NBI tidak valid');
 return {success:true,deviceSample:rows.length};
}
export async function cwmpReachable(cfg=engine()){
 if(!cfg.cwmp)return false;const u=new URL(cfg.cwmp);
 return new Promise(resolve=>{const socket=createConnection({host:u.hostname.replace(/^\[|\]$/g,''),port:Number(u.port)||(u.protocol==='https:'?443:80)});const done=v=>{socket.destroy();resolve(v)};socket.setTimeout(1000);socket.once('connect',()=>done(true));socket.once('error',()=>done(false));socket.once('timeout',()=>done(false));});
}
// DB adapter passed by server; never silently migrate mappings to another engine.
export async function bindEngine({all,run},cfg=engine()){
 await run('BEGIN IMMEDIATE');
 try{
  await run('CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
  await run('CREATE TABLE IF NOT EXISTS andhara_engine_binding (id INTEGER PRIMARY KEY CHECK(id=1), origin TEXT NOT NULL)');
  const pin=(await all('SELECT origin FROM andhara_engine_binding WHERE id=1'))[0];
  const previous=(await all('SELECT value FROM settings WHERE key=?',['genieAcsUrl']))[0];
  if((pin&&pin.origin!==cfg.root)||(previous&&normalizeNbi(previous.value)!==cfg.root))throw Error('Database terikat ke engine berbeda. Gunakan instalasi/database terpisah.');
  if(!pin&&!previous){const tables=await all("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('zak_customer_names','mapping_nodes','mapping_edges')");for(const t of tables){if((await all('SELECT 1 FROM '+t.name+' LIMIT 1')).length)throw Error('Database memiliki pemetaan tanpa identitas engine; migrasi manual diperlukan.');}}
  await run('INSERT OR IGNORE INTO andhara_engine_binding(id,origin) VALUES(1,?)',[cfg.root]);
  await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',['genieAcsUrl',cfg.devices]);
  await run('COMMIT');
 }catch(e){await run('ROLLBACK');throw e;}
}
