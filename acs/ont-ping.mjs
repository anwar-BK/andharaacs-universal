// Read-only ICMP latency: no TR-069 task, no arbitrary request-supplied IP.
import { execFile } from 'node:child_process';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';

const DEFAULT_RANGES = ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','100.64.0.0/10'];
const PARAMS = ['InternetGatewayDevice','Device'];
const ID = /^[A-Za-z0-9_.%:-]{1,240}$/;
const number = ip => ip.split('.').reduce((n,x)=>(n*256+Number(x))>>>0,0);
export function parseRanges(input) {
  const entries = Array.isArray(input) ? input : String(input||'').split(',');
  const result = [];
  for (const entry of entries) {
    if (['all','0.0.0.0/0'].includes(String(entry).trim())) {result.push({network:0,mask:0,prefix:0});continue;}
    const [ip,prefix,...extra] = String(entry).trim().split('/');
    if (extra.length || !isIPv4(ip) || !/^(?:[1-9]|[12]\d|3[0-2])$/.test(prefix||'')) continue;
    const mask = (0xffffffff << (32-Number(prefix)))>>>0;
    result.push({network:(number(ip)&mask)>>>0,mask,prefix:Number(prefix)});
  }
  return result;
}
const contains = (ip,r) => ((number(ip)&r.mask)>>>0)===r.network;
export function permitted(ip,ranges,local=[]) {
  if (!isIPv4(ip)||local.includes(ip)) return false;
  const n=number(ip), first=n>>>24, second=(n>>>16)&255;
  if (first===0||first===127||first>=224||(first===169&&second===254)||ip==='100.100.100.200'||ip==='168.63.129.16') return false;
  return ranges.some(r=>contains(ip,r)&&(r.prefix>=31||(n!==r.network&&n!==((r.network|(~r.mask))>>>0))));
}
export function managementIp(device) {
  const values = PARAMS.map(root=>device?.[root]?.ManagementServer?.ConnectionRequestURL?._value).filter(x=>typeof x==='string'&&x.trim());
  const ips=new Set();
  for (const value of values) {
    try {
      const u=new URL(value);
      if (!['http:','https:'].includes(u.protocol)||u.username||u.password||!isIPv4(u.hostname)) return {status:'no-ip'};
      ips.add(u.hostname);
    } catch { return {status:'no-ip'}; }
  }
  return ips.size===1?{ip:[...ips][0]}:{status:ips.size?'ambiguous':'no-ip'};
}
// Explicit TR-069 service WAN only. Do not treat an Internet-only WAN as ACS management.
const numericEntries=o=>Object.entries(o||{}).filter(([k,v])=>/^\d+$/.test(k)&&v&&typeof v==='object');
const value=(o,k)=>o?.[k]?._value;
export function tr069Ips(device) {
  const ips=new Set();
  for(const [,wd] of numericEntries(device?.InternetGatewayDevice?.WANDevice)){
    for(const [,wc] of numericEntries(wd.WANConnectionDevice)){
      for(const kind of ['WANIPConnection','WANPPPConnection']){
        for(const [,conn] of numericEntries(wc[kind])){
          const enabled=value(conn,'Enable');
          if(enabled===false||enabled===0||/^(false|0)$/i.test(String(enabled)))continue;
          if(/bridge/i.test(String(value(conn,'ConnectionType')||'')))continue;
          const labels=Object.entries(conn).filter(([k])=>/(?:^|[_-])servicelist$/i.test(k)).map(([,v])=>String(v?._value||'').toUpperCase().replace(/TR[-_ ]?069/g,'TR069')).flatMap(v=>v.split(/[^A-Z0-9]+/));
          if(!labels.includes('TR069'))continue;
          const ip=String(value(conn,'ExternalIPAddress')||'').trim();
          if(isIPv4(ip)&&ip!=='0.0.0.0')ips.add(ip);
        }
      }
    }
  }
  return [...ips];
}
export function candidateTarget(device) {
  const ips=tr069Ips(device),cr=managementIp(device);
  if(ips.length===1)return {ip:ips[0],source:'tr069'};
  if(ips.length>1){
    if(cr.ip&&ips.includes(cr.ip))return {ip:cr.ip,source:'tr069'};
    return {status:'ambiguous',source:'tr069'};
  }
  return {...cr,source:'management'};
}
export function selectTarget(device,ranges,local=[]) {
  const target=candidateTarget(device);
  if(target.ip&&!permitted(target.ip,ranges,local))return {...target,status:'excluded'};
  return target;
}
// Addresses shared by multiple ONTs cannot establish a per-ONT measurement.
export function inventoryTargets(rows,ranges,local=[]) {
  const next=new Map(),owners=new Map();
  for(const row of rows){
    const id=row?._id;
    if(typeof id!=='string'||!ID.test(id))continue;
    const ips=tr069Ips(row),cr=managementIp(row);
    for(const ip of new Set([...ips,...(cr.ip?[cr.ip]:[])])){
      if(!owners.has(ip))owners.set(ip,new Set());
      owners.get(ip).add(id);
    }
    next.set(id,{...selectTarget(row,ranges,local),date:Date.parse(row._lastInform)});
  }
  for(const target of next.values())if(!target.status&&target.ip&&owners.get(target.ip)?.size>1)target.status='ambiguous';
  return next;
}
// Installer auto-scope: only private/CGNAT /24s corroborated by two unique
// fresh registrations. Public IPs and ambiguous/single-address subnets need
// an explicit administrator-provided scope.
export function discoverManagementCidrs(rows,local=[],now=Date.now()) {
  const candidates=inventoryTargets(rows,parseRanges(DEFAULT_RANGES),local), groups=new Map();
  for(const t of candidates.values()){
    if(t.status||!t.ip||!Number.isFinite(t.date)||now-t.date>600000||t.date>now+60000)continue;
    const range=t.ip.split('.').slice(0,3).join('.')+'.0/24';
    if(!permitted(t.ip,parseRanges([range]),local))continue;
    if(!groups.has(range))groups.set(range,new Set());
    groups.get(range).add(t.ip);
  }
  return [...groups].filter(([,ips])=>ips.size>=2).map(([cidr])=>cidr).sort();
}
export function parseProbe(error, stdout='', stderr='') {
  const out=String(stdout)+'\n'+String(stderr);
  if (error?.code==='ENOENT') return {status:'unavailable'};
  if (/permission denied|operation not permitted/i.test(out)||['EACCES','EPERM'].includes(error?.code)) return {status:'permission'};
  if (/destination .*unreachable|network is unreachable|no route to host|host is down/i.test(out)) return {status:'unreachable'};
  if (!error) {
    const m=out.match(/\btime\s*([=<])\s*(\d+(?:\.\d+)?)\s*ms\b/i);
    if (m&&Number.isFinite(Number(m[2]))) return {status:'ok',ms:Number(m[2]),lessThan:m[1]==='<'};
  }
  if (error?.code===1||error?.killed||error?.signal==='SIGTERM') return {status:'timeout'};
  return {status:'unavailable'};
}
// Linux ICMP datagram socket does not need CAP_NET_RAW when the service GID
// is in ping_group_range. Use it if iputils cannot execute under NNP.
const DGRAM_PING = String.raw`
import ipaddress,json,os,socket,struct,sys,time,errno
try:
 ip=str(ipaddress.IPv4Address(sys.argv[1]))
 with socket.socket(socket.AF_INET,socket.SOCK_DGRAM,socket.IPPROTO_ICMP) as sock:
  seq=int.from_bytes(os.urandom(2),"big")
  token=os.urandom(12)
  packet=struct.pack("!BBHHH",8,0,0,0,seq)+token
  start=time.monotonic()
  sock.settimeout(1.0)
  sock.sendto(packet,(ip,0))
  result={"status":"timeout"}
  while time.monotonic()-start<1.0:
   sock.settimeout(max(0.001,1.0-(time.monotonic()-start)))
   data,addr=sock.recvfrom(128)
   if addr[0]==ip and len(data)>=20 and data[0]==0 and data[1]==0 and struct.unpack("!H",data[6:8])[0]==seq and data[8:20]==token:
    result={"status":"ok","ms":round((time.monotonic()-start)*1000,3),"lessThan":False}
    break
except PermissionError:
 result={"status":"permission"}
except (socket.timeout,TimeoutError):
 result={"status":"timeout"}
except OSError as e:
 result={"status":"unreachable" if e.errno in (errno.ENETUNREACH,errno.EHOSTUNREACH,errno.ECONNREFUSED) else "unavailable"}
except Exception:
 result={"status":"unavailable"}
print(json.dumps(result))
`;
const probeEnv=()=>({...process.env,PATH:'/usr/bin:/bin',LC_ALL:'C'});
function datagramProbe(ip){
  return new Promise(resolve=>execFile('python3',['-c',DGRAM_PING,ip],{timeout:2500,maxBuffer:8192,env:probeEnv()},(err,out)=>{
    if(err)return resolve({status:'unavailable'});
    try{const r=JSON.parse(out);if(r.status==='ok'&&Number.isFinite(r.ms)&&r.ms>=0)return resolve({status:'ok',ms:r.ms,lessThan:false});if(['permission','timeout','unreachable','unavailable'].includes(r.status))return resolve({status:r.status});}catch{}
    resolve({status:'unavailable'});
  }));
}
export async function icmp(ip) {
  if (!isIPv4(ip)) return {status:'excluded'};
  const r=await new Promise(resolve=>execFile('ping',['-4','-n','-c','1','-W','1','-w','2',ip],{timeout:2500,maxBuffer:8192,env:probeEnv()},(err,out,stderr)=>resolve(parseProbe(err,out,stderr))));
  if(r.status!=='permission'&&r.status!=='unavailable')return r;
  const fallback=await datagramProbe(ip);
  return fallback.status==='unavailable'&&r.status==='permission'?r:fallback;
}
export async function readInventory(root) {
  const url=new URL(root);
  if (!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash) throw Error('Invalid NBI root');
  const endpoint=new URL(url.href.replace(/\/$/,'')+'/devices');
  endpoint.searchParams.set('projection','_id,_lastInform,InternetGatewayDevice.WANDevice,'+PARAMS.map(r=>r+'.ManagementServer.ConnectionRequestURL').join(','));
  endpoint.searchParams.set('limit','5001');
  const response=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if (!response.ok) throw Error('Inventory unavailable');
  // TR-069 service identification needs the WANDevice tree. Never log or
  // return it; bound the response to protect low-memory STBs.
  const reader=response.body?.getReader();
  if(!reader)throw Error('Missing inventory body');
  let total=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16*1024*1024){await reader.cancel();throw Error('Inventory too large');}chunks.push(value);}}finally{reader.releaseLock();}
  const rows=JSON.parse(Buffer.concat(chunks,total).toString('utf8'));
  if (!Array.isArray(rows)||rows.length>5000) throw Error('Inventory exceeds safe limit');
  return rows;
}
const ownIps=()=>Object.values(networkInterfaces()).flat().filter(Boolean).map(i=>i.address);
export function createOntPing({getNbi,managementCidrs=()=>[],getLocal=ownIps,extraLocal=()=>[],read=readInventory,probe=icmp,now=Date.now,concurrency=4}={}) {
  let inventory=new Map(), loadedAt=-Infinity, rootKey='', pendingRefresh=null, running=0;
  const queue=new Map(), active=new Set(), cache=new Map();
  async function refresh() {
    const root=String(await getNbi());
    const explicit=process.env.ACS_PING_CIDRS;
    const managed=await managementCidrs();
    const ranges=parseRanges(explicit!==undefined?explicit:managed);
    if (explicit===undefined&&!ranges.length) ranges.push(...parseRanges(DEFAULT_RANGES));
    const local=[...getLocal(),...await extraLocal()];
    try { local.push(new URL(root).hostname); } catch { throw Error('Invalid NBI'); }
    const key=JSON.stringify([root,ranges,local.sort()]);
    if (key===rootKey&&now()-loadedAt<15000) return;
    if (pendingRefresh) { await pendingRefresh; if(key!==rootKey) return refresh(); return; }
    pendingRefresh=(async()=>{
      const rows=await read(root);
      if(!Array.isArray(rows)||rows.length>5000)throw Error('Inventory exceeds safe limit');
      const next=inventoryTargets(rows,ranges,local);
      inventory=next;rootKey=key;loadedAt=now();
      for(const [k,c] of cache) if(now()-c.checkedAt>60000||!valid(c.id,c.ip))cache.delete(k);
    })();
    try { await pendingRefresh; } finally { pendingRefresh=null; }
  }
  function targetFor(id) {
    const t=inventory.get(id);
    if(!t) return {status:'unknown'};
    if(t.status) return {status:t.status,source:t.source,displayIp:t.ip};
    if(!Number.isFinite(t.date)||now()-t.date>600000||t.date>now()+60000)return {status:'stale-inform'};
    return {ip:t.ip,source:t.source};
  }
  function valid(id,ip) { return targetFor(id).ip===ip; }
  function pump() {
    while(running<concurrency&&queue.size) {
      const [key,job]=queue.entries().next().value;queue.delete(key);
      if(!valid(job.id,job.ip))continue;
      active.add(key);running++;
      Promise.resolve().then(()=>probe(job.ip)).catch(()=>({status:'unavailable'})).then(result=>{
        if(valid(job.id,job.ip))cache.set(key,{...result,id:job.id,ip:job.ip,source:targetFor(job.id).source,checkedAt:now()});
      }).finally(()=>{running--;active.delete(key);pump();});
    }
  }
  async function batch(ids,detail) {
    await refresh();
    const rows=[];
    for (const id of ids) {
      const t=targetFor(id);
      if(!t.ip){rows.push({id,status:t.status,source:t.source,...(t.displayIp?{ip:t.displayIp}:{})});continue;}
      const key=id+'|'+t.ip, sample=cache.get(key), fast=id===detail;
      if((!sample||now()-sample.checkedAt>=(fast?1800:4500))&&!active.has(key)&&!queue.has(key)&&queue.size<40) {
        const job={id,ip:t.ip};queue.set(key,job);
        if(fast){const rest=[...queue.entries()];queue.clear();queue.set(key,job);for(const [k,v] of rest)if(k!==key)queue.set(k,v);}
      }
      rows.push(sample&&now()-sample.checkedAt<=(fast?8000:15000)?{...sample,ageMs:Math.max(0,now()-sample.checkedAt)}:{id,ip:t.ip,source:t.source,status:sample?'stale':'pending'});
    }
    pump();
    return rows;
  }
  return {batch};
}
export function installOntPing(app,auth,options) {
  const service=createOntPing(options);
  app.post('/api/andhara-ping/batch',auth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      if(!Number.isInteger(req.user?.userId)||req.user?.portal||req.user?.tokenType||!await options.adminCheck(req.user.userId))return res.status(403).json({message:'Administrator required'});
      const {ids,detail}=req.body||{};
      if(!Array.isArray(ids)||!ids.length||ids.length>24||ids.some(id=>typeof id!=='string'||!ID.test(id))||(detail!=null&&!ids.includes(detail)))return res.status(400).json({message:'Invalid device selection'});
      return res.json({rows:await service.batch([...new Set(ids)],detail)});
    }catch{return res.status(503).json({message:'Inventory/ping unavailable'});}
  });
}
