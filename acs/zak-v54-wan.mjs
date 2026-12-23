// Read-only WAN classification from cached GenieACS TR-098 records.
import {isIPv4} from 'node:net';
const entries = o => Object.entries(o || {}).filter(([k,v]) => /^\d+$/.test(k) && v && typeof v === 'object');
const val = (o,k) => o?.[k]?._value;
const clean = v => typeof v === 'string' ? v.trim() : '';
const userClean = v => { const s=clean(v); return /^(n\/a|-|unknown|null|undefined)$/i.test(s)?'':s; };
const ipClean = v => {const s=clean(v);return isIPv4(s)&&s!=='0.0.0.0'?s:'';};
const typeSet=new Set(['Static','DHCP','PPPoE','Bridge','Unknown']);
const serviceNames=new Set(['x_hw_servicelist','x_cmcc_servicelist','x_fh_servicelist','x_zte-com_servicelist','x_ct-com_servicelist','x_d0542d_servicelist']);
export function cachedWan(d, legacyUser=null, legacyBridge=null){
 const rows=[]; const users=new Set(); let internetSeen=false;
 for(const [,wd] of entries(d?.InternetGatewayDevice?.WANDevice)){
  for(const [,wc] of entries(wd.WANConnectionDevice)){
   for(const kind of ['WANIPConnection','WANPPPConnection']){
    for(const [,conn] of entries(wc[kind])){
     const labels=Object.entries(conn).filter(([k])=>serviceNames.has(k.toLowerCase())).flatMap(([,v])=>clean(v?._value).toUpperCase().split(/[^A-Z0-9]+/));
     if(!labels.includes('INTERNET')) continue;
     internetSeen=true;
     const enabled=val(conn,'Enable');
     if(enabled===false || enabled===0 || /^(false|0)$/i.test(String(enabled))) continue;
     const c=clean(val(conn,'ConnectionType')),a=clean(val(conn,'AddressingType'));
     const type=/bridge/i.test(c)?'Bridge':kind==='WANPPPConnection'?'PPPoE':/^static$/i.test(a)?'Static':/^dhcp$/i.test(a)?'DHCP':'Unknown';
     const ip=type==='Bridge'?'':ipClean(val(conn,'ExternalIPAddress'));
     if(type==='PPPoE'){const u=userClean(val(conn,'Username'));if(u)users.add(u);}
     if(!rows.some(r=>r.type===type&&r.ip===ip))rows.push({type,ip,verified:true});
    }
   }
  }
 }
 if(internetSeen){
  const wan=rows.slice(0,12);
  // Preserve a cached username only for a verified PPPoE WAN, when no new username is available.
  const ppp=users.size?[...users].join(', '):(wan.some(r=>r.type==='PPPoE')?userClean(legacyUser):'');
  const bridge=wan.some(r=>r.type==='Bridge')?'✅ Bridge':wan.length&&wan.every(r=>r.type!=='Unknown')?'No Bridge':null;
  return {wan,ppp:ppp||null,bridge,source:'cached-internet-label'};
 }
 // Historical panel summary: preserve verified Internet records only; never promote unverified IPs.
 let wan=[];
 try {const raw=JSON.parse(val(d?.VirtualParameters,'ZakWanSummary')||'[]');if(Array.isArray(raw))wan=raw.filter(x=>x?.verified===true&&typeSet.has(x.type)).slice(0,12).map(x=>({type:x.type,ip:x.type==='Bridge'?'':ipClean(x.ip),verified:true}));}catch{}
 return {wan,ppp:userClean(legacyUser)||null,bridge:legacyBridge,source:wan.length?'legacy-cache':'unknown'};
}
