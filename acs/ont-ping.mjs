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
export function icmp(ip) {
  if (!isIPv4(ip)) return Promise.resolve({status:'excluded'});
  return new Promise(resolve=>execFile('ping',['-n','-c','1','-W','1','-w','2',ip],{timeout:2500,maxBuffer:8192,env:{...process.env,LC_ALL:'C'}},(err,out,stderr)=>resolve(parseProbe(err,out,stderr))));
}
async function readInventory(root) {
  const url=new URL(root);
  if (!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash) throw Error('Invalid NBI root');
  const endpoint=new URL(url.href.replace(/\/$/,'')+'/devices');
  endpoint.searchParams.set('projection','_id,_lastInform,'+PARAMS.map(r=>r+'.ManagementServer.ConnectionRequestURL').join(','));
  endpoint.searchParams.set('limit','5001');
  const response=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if (!response.ok) throw Error('Inventory unavailable');
  const rows=await response.json();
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
      const next=new Map(), counts=new Map();
      for(const row of rows) {
        if(typeof row?._id!=='string'||!ID.test(row._id)) continue;
        const target=managementIp(row);
        if(target.ip) counts.set(target.ip,(counts.get(target.ip)||0)+1);
        const date=Date.parse(row._lastInform);
        next.set(row._id,{...target,date});
      }
      for(const target of next.values()) {
        if(target.ip&&counts.get(target.ip)>1) target.status='ambiguous';
        else if(target.ip&&!permitted(target.ip,ranges,local)) target.status='excluded';
      }
      inventory=next;rootKey=key;loadedAt=now();
      for(const [k,c] of cache) if(now()-c.checkedAt>60000||!valid(c.id,c.ip))cache.delete(k);
    })();
    try { await pendingRefresh; } finally { pendingRefresh=null; }
  }
  function targetFor(id) {
    const t=inventory.get(id);
    if(!t) return {status:'unknown'};
    if(t.status) return {status:t.status};
    if(!Number.isFinite(t.date)||now()-t.date>600000||t.date>now()+60000)return {status:'stale-inform'};
    return {ip:t.ip};
  }
  function valid(id,ip) { return targetFor(id).ip===ip; }
  function pump() {
    while(running<concurrency&&queue.size) {
      const [key,job]=queue.entries().next().value;queue.delete(key);
      if(!valid(job.id,job.ip))continue;
      active.add(key);running++;
      Promise.resolve().then(()=>probe(job.ip)).catch(()=>({status:'unavailable'})).then(result=>{
        if(valid(job.id,job.ip))cache.set(key,{...result,id:job.id,ip:job.ip,checkedAt:now()});
      }).finally(()=>{running--;active.delete(key);pump();});
    }
  }
  async function batch(ids,detail) {
    await refresh();
    const rows=[];
    for (const id of ids) {
      const t=targetFor(id);
      if(!t.ip){rows.push({id,status:t.status});continue;}
      const key=id+'|'+t.ip, sample=cache.get(key), fast=id===detail;
      if((!sample||now()-sample.checkedAt>=(fast?1800:4500))&&!active.has(key)&&!queue.has(key)&&queue.size<40) {
        const job={id,ip:t.ip};queue.set(key,job);
        if(fast){const rest=[...queue.entries()];queue.clear();queue.set(key,job);for(const [k,v] of rest)if(k!==key)queue.set(k,v);}
      }
      rows.push(sample&&now()-sample.checkedAt<=(fast?8000:15000)?{...sample,ageMs:Math.max(0,now()-sample.checkedAt)}:{id,ip:t.ip,status:sample?'stale':'pending'});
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
