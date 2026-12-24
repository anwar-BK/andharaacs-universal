// V5.4.2 bounded read-only monitoring. No provisions, CPE writes, or connection requests.
import {nbiRoot,engine,cwmpReachable} from './universal-engine.mjs';
const R='InternetGatewayDevice', W=R+'.WANDevice.1.', L=R+'.LANDevice.1.WLANConfiguration.';
const profiles={F460:{oui:'E0383F',service:'X_CMCC_ServiceList'},GM219:{oui:'1C25E1',service:'X_CT-COM_ServiceList',optic:'X_CT-COM_GponInterfaceConfig'},'GM220-S':{oui:'92F8C4',service:'X_CT-COM_ServiceList',optic:'X_CT-COM_GponInterfaceConfig'},HS8145C5:{oui:'00259E',service:'X_HW_SERVICELIST',optic:'X_GponInterafceConfig'}};

const AUTH_NAME='andhara-auto-auth-pilot';
export function reviewedAuth(presets, provisions=[]){
 if(!Array.isArray(presets))return false;
 if(!presets.length)return true;
 if(presets.length!==1||!Array.isArray(provisions))return false;
 const p=presets[0];
 if(p._id!==AUTH_NAME||p.weight!==0||p.channel!==AUTH_NAME||!p.events||Object.keys(p.events).length||p.schedule||!Array.isArray(p.configurations)||p.configurations.length!==1)return false;
 let q;try{q=JSON.parse(p.precondition);if(!q||Array.isArray(q)||typeof q!=='object'||(Object.keys(q).length!==0&&(Object.keys(q).length!==1||typeof q['DeviceID.ID']!=='string'||!/^[A-Za-z0-9_.%\-]{1,200}$/.test(q['DeviceID.ID']))))return false;}catch{return false;}
 const authId=q['DeviceID.ID'];
 const c=p.configurations[0];if(c.type!=='provision'||c.name!==AUTH_NAME||!Array.isArray(c.args)||c.args.length||Object.keys(c).length!==3)return false;
 const ps=provisions.filter(x=>x._id===AUTH_NAME);if(ps.length!==1||typeof ps[0].script!=='string')return false;
 const expected=`const id = declare("DeviceID.ID", {value:1}).value[0];
if (id !== "${authId}") return;

const daily = Date.now(86400000);
const root = "InternetGatewayDevice.ManagementServer.";

declare(root + "ConnectionRequestUsername",
    {value:daily}, {value:id});

declare(root + "ConnectionRequestPassword",
    {value:daily}, {value:"<PASSWORD>"});`;
 if(Object.keys(q).length===0){
  const prefix="const credentials = ", tail=";\nconst id = declare(\"DeviceID.ID\", {value:1}).value[0];\nif (!Object.prototype.hasOwnProperty.call(credentials, id)) return;\nconst entry = credentials[id];\nconst daily = Date.now(86400000);\nconst root = entry[0] + \".ManagementServer.\";\ndeclare(root + \"ConnectionRequestUsername\", {value:daily}, {value:id});\ndeclare(root + \"ConnectionRequestPassword\", {value:daily}, {value:entry[1]});";
  const s=ps[0].script;
  if(!s.startsWith(prefix)||!s.endsWith(tail))return false;
  try{
   const raw=s.slice(prefix.length,-tail.length), map=JSON.parse(raw), entries=Object.entries(map);
   if(!map||Array.isArray(map)||typeof map!=='object'||entries.length<1||entries.length>10000||JSON.stringify(map)!==raw)return false;
   const passwords=new Set();
   for(const [id,v] of entries){if(!/^[A-Za-z0-9_.%-]{1,200}$/.test(id)||!Array.isArray(v)||v.length!==2||!['InternetGatewayDevice','Device'].includes(v[0])||typeof v[1]!=='string'||!(/^[0-9a-f]{16}$/).test(v[1])||passwords.has(v[1]))return false;passwords.add(v[1]);}
   return true;
  }catch{return false;}
 }
 const s=ps[0].script.trim();
 const normalized=s.replace(/\{value:"[0-9a-f]{16}"\}\);$/, '{value:"<PASSWORD>"});');
 return normalized===expected && s!==normalized;
}

const numeric=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
const leaf=(d,p)=>p.split('.').reduce((v,k)=>v?.[k],d);
const val=(d,p)=>leaf(d,p)?._value;
const stamp=(d,p)=>Date.parse(leaf(d,p)?._timestamp)||0;
const model=d=>d?._deviceId?._ProductClass||'';
function profile(d){const p=profiles[model(d)];return p&&typeof d._id==='string'&&d._id.startsWith(p.oui+'-')?p:null;}
const round=n=>Math.round(n*100)/100;
// XSFG XSF609 (001141) reports signed dBm, not CT-COM scaled optical power.
// Cache-only support: do not add this model to the automatic refresh profiles.
export const XSFG_RX_PATH=W+'X_CT-COM_GponInterfaceConfig.RXPower';
const isXsfg609=d=>model(d)==='XSF609'&&typeof d?._id==='string'&&d._id.startsWith('001141-');
const signedRx=v=>{
 const n=typeof v==='number'||typeof v==='string'?numeric(v):null;
 return n!==null&&n>=-50&&n<0?n:null;
};
export function cachedXsfgRx(d,legacyRx,rxPath='VirtualParameters.RXPower'){
 if(!isXsfg609(d))return legacyRx??null;
 const raw=signedRx(val(d,XSFG_RX_PATH)), previous=signedRx(legacyRx);
 if(raw!==null&&(previous===null||stamp(d,XSFG_RX_PATH)>=stamp(d,rxPath)))return String(round(raw));
 return previous===null?null:String(round(previous));
}

export function cachedMetrics(d,legacy={}){
 const p=profile(d);
 const huaweiKnown=typeof d._id==='string'&&d._id.startsWith('00259E-')&&['HG8145V5','HS8145C5'].includes(model(d));
 const xsfg=isXsfg609(d);
 const optic=xsfg?'X_CT-COM_GponInterfaceConfig':p?.optic||(huaweiKnown?'X_GponInterafceConfig':null);
 const o=optic?W+optic+'.':null;
 const raw=o?Object.fromEntries(['RXPower','TXPower','TransceiverTemperature'].map(k=>[k,numeric(val(d,o+k))])):{};
 let rx=null,tx=null,temp=null;
 if(o&&!xsfg){
  const ct=optic.startsWith('X_CT-COM');
  const power=n=>n===null?null:ct?(n>0&&n<=65535?10*Math.log10(n)-40:null):n;
  rx=power(raw.RXPower);tx=power(raw.TXPower);temp=raw.TransceiverTemperature===null?null:ct?(raw.TransceiverTemperature>=0&&raw.TransceiverTemperature<=65535?(raw.TransceiverTemperature>=32768?raw.TransceiverTemperature-65536:raw.TransceiverTemperature)/256:null):raw.TransceiverTemperature;
  if(rx!==null&&(rx< -60||rx>0))rx=null;
  if(rx!==null&&stamp(d,o+'RXPower')<stamp(d,'VirtualParameters.RXPower'))rx=null;
  if(temp!==null&&stamp(d,o+'TransceiverTemperature')<stamp(d,'VirtualParameters.gettemp'))temp=null;if(tx!==null&&(tx< -30||tx>15))tx=null;if(temp!==null&&(temp< -40||temp>125))temp=null;
 }
 const rows=Object.entries(leaf(d,R+'.LANDevice.1.WLANConfiguration')||{}).filter(([k])=>/^\d+$/.test(k));
 let count=0,known=0;for(const [,w] of rows){const n=numeric(w?.TotalAssociations?._value);if(n!==null&&Number.isInteger(n)&&n>=0){known++;count+=n;}}
 const xsfgTemp=numeric(legacy.temperature);
 const legacyTemp=xsfg?(xsfgTemp!==null&&xsfgTemp!==0&&xsfgTemp>=-40&&xsfgTemp<=125?legacy.temperature:null):legacy.temperature??null;
 return {rx:xsfg?cachedXsfgRx(d,legacy.rx,legacy.rxPath):rx===null?legacy.rx??null:String(round(rx)),tx:tx===null?null:String(round(tx)),temperature:temp===null?legacyTemp:String(round(temp)),clients:known?String(count):legacy.clients??null,raw,estimated:rx!==null||tx!==null||temp!==null,opticalSource:o,clientSource:known?'cached-wlan-total':'legacy-cache'};
}
function groups(d){
 const p=profile(d);if(!p)return [];
 const wan=[];for(const k of ['WANIPConnection','WANPPPConnection']){const b=W+'WANConnectionDevice.*.'+k+'.*.';for(const f of [p.service,'ConnectionType','ExternalIPAddress',...(k==='WANIPConnection'?['AddressingType']:['Username'])])wan.push(b+f);}
 const optical=p.optic?['RXPower','TXPower','TransceiverTemperature'].map(k=>W+p.optic+'.'+k):[];
 const wifi=[L+'*.SSID',L+'*.TotalAssociations'];
 const base=['HardwareVersion','SoftwareVersion','UpTime'].map(k=>R+'.DeviceInfo.'+k);
 return [{name:'wan',paths:wan,period:30*60000},{name:'optical',paths:optical,period:15*60000},{name:'wifi',paths:wifi,period:15*60000},{name:'base',paths:base,period:60*60000}].filter(x=>x.paths.length);
}
// Evaluate known exact leaves and simple numeric wildcards in cache (not a CPE query).
function matching(d,p){let nodes=[d];for(const k of p.split('.')){nodes=nodes.flatMap(v=>k==='*'?Object.entries(v||{}).filter(([a])=>/^\d+$/.test(a)).map(([,b])=>b):v?.[k]?[v[k]]:[]);}return nodes;}
// Rank missing data ahead of routine refresh; don't treat absent WAN types as stale.
function groupState(d,g,at){
 const leaves=paths=>paths.flatMap(p=>matching(d,p).filter(v=>Object.hasOwn(v,'_value')&&v._value!==null&&v._value!==undefined&&String(v._value).trim()!==''));
 let relevant=[], complete=false;
 if(g.name==='wan'){
  const p=profile(d), rows=[];
  for(const [i,c] of Object.entries(leaf(d,W+'WANConnectionDevice')||{})){
   if(!/^\d+$/.test(i))continue;
   for(const kind of ['WANIPConnection','WANPPPConnection'])for(const [j,r] of Object.entries(c?.[kind]||{})){
    if(!/^\d+$/.test(j)||!String(r?.[p.service]?._value||'').toUpperCase().split(/[^A-Z0-9]+/).includes('INTERNET'))continue;
    const bridge=/bridge/i.test(String(r?.ConnectionType?._value||''));
    const fields=[p.service,'ConnectionType',...(bridge?[]:['ExternalIPAddress',...(kind==='WANIPConnection'?['AddressingType']:['Username'])])];
    const present=fields.map(k=>r?.[k]).filter(v=>v&&Object.hasOwn(v,'_value')&&v._value!==null&&String(v._value).trim()!=='');
    rows.push({present,complete:present.length===fields.length});
   }
  }
  complete=rows.some(r=>r.complete);relevant=rows.flatMap(r=>r.present);
 }else{
  const sets=g.paths.map(p=>leaves([p]));complete=sets.every(a=>a.length>0);relevant=sets.flat();
 }
 const times=relevant.map(v=>Date.parse(v._timestamp)||0);
 const newest=times.length?Math.max(...times):0;
 const oldest=times.length?Math.min(...times):0;
 return {complete,newest,stale:!complete||!oldest||at-oldest>=g.period};
}
function candidatesFor(d,at,retry){
 return groups(d).map((g,i)=>({...g,key:d._id+'|'+g.name,index:i,...groupState(d,g,at)}))
 .filter(g=>g.stale&&at>=(retry.get(g.key)?.next||0));
}
export function chooseGroup(d,at,last=new Map()){
 return candidatesFor(d,at,new Map([...last].map(([k,t])=>[k,{next:t+(groups(d).find(g=>k===d._id+'|'+g.name)?.period||0)}])))
 .sort((a,b)=>Number(a.complete)-Number(b.complete)||a.index-b.index)[0]||null;
}
const safePaths=new Set(Object.entries(profiles).flatMap(([m,p])=>groups({_id:p.oui+'-'+m+'-x',_deviceId:{_ProductClass:m}}).flatMap(g=>g.paths)));
export function isAutoPath(p){return safePaths.has(p);}
export function startAuto({tryLock,unlock,request=globalThis.fetch,now=Date.now,enabled=()=>engine().auto,cwmp=cwmpReachable,schedule=setInterval}={}){
 const retry=new Map(), served=new Map();let inflight=null,lastResult=null,paused=false,status='starting',submitted=0;
 async function api(path,opts={}){const r=await request(nbiRoot()+path,{...opts,redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
 async function tick(){
  if(!enabled()){status='disabled';return;}if(!tryLock())return;
  try{
   if(!await cwmp()){status='cwmp-off';return;}
   const [presets,tasks,faults]=await Promise.all(['/presets','/tasks','/faults'].map(x=>api(x)));
   if(![presets,tasks,faults].every(Array.isArray))throw Error('invalid NBI');
   if(!reviewedAuth(presets,presets.length?await api('/provisions'):[])||faults.length){status='paused-preset-or-fault';paused=true;console.warn('[V543] Auto paused: preset/fault');return;}
   paused=false;
   const at=now();
   const pending=tasks.filter(t=>!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>at);
   if(pending.length){status='waiting-task';return;}
   const query=new URLSearchParams({query:JSON.stringify({'_deviceId._ProductClass':{$in:Object.keys(profiles)}}),projection:['_id','_deviceId._ProductClass','_lastInform',R+'.WANDevice.1',R+'.LANDevice.1.WLANConfiguration',R+'.DeviceInfo'].join(',')});
   const ds=await api('/devices?'+query);if(!Array.isArray(ds))throw Error('invalid devices');
   if(inflight){
    const d=ds.find(x=>x._id===inflight.device),g=d&&groups(d).find(x=>x.name===inflight.group);
    const state=g?groupState(d,g,at):null;
    // A vanished task is not success: require fresh data and group completeness.
    const verified=!!(state?.complete&&state.newest>=inflight.at-1000&&state.newest>inflight.before);
    const prev=retry.get(inflight.key)?.failures||0,failures=verified?0:prev+1;
    const delay=verified?(g?.period||900000):failures===1?300000:failures===2?900000:3600000;
    retry.set(inflight.key,{next:at+delay,failures});
    lastResult={device:inflight.device,group:inflight.group,verified,at};
    console.info('[V543] '+(verified?'verified':'incomplete-or-unverified')+' '+inflight.device+' '+inflight.group+' retry-in='+Math.round(delay/1000)+'s');
    inflight=null;
   }
   const eligible=ds.filter(d=>profile(d)&&typeof d._id==='string'&&/^[A-Za-z0-9_.%\-]{1,200}$/.test(d._id)&&at-Date.parse(d._lastInform)>=0&&at-Date.parse(d._lastInform)<=600000);
   const work=eligible.flatMap(d=>candidatesFor(d,at,retry).map(g=>({d,g}))).sort((a,b)=>Number(a.g.complete)-Number(b.g.complete)||(served.get(a.d._id)||0)-(served.get(b.d._id)||0)||a.g.index-b.g.index||a.d._id.localeCompare(b.d._id));
   if(work.length){
    if(!enabled()){status='disabled';return;}
    const {d,g}=work[0];served.set(d._id,at);
    const task=await api('/devices/'+encodeURIComponent(d._id)+'/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'getParameterValues',parameterNames:g.paths,expiry:240})});
    if(typeof task?._id!=='string'||!task._id)throw Error('missing task id');
    inflight={device:d._id,group:g.name,key:g.key,at,before:g.newest,taskId:task._id};
    submitted++;status='queued';console.info('[V543] queued '+d._id+' '+g.name+' '+task._id);return;
   }status='idle';
  }catch(e){paused=true;status='paused-error';console.warn('[V543] Auto paused: '+e.message);}finally{unlock();}
 }
 const timer=schedule(()=>void tick(),90000);timer?.unref?.();
 return {tick,status:()=>({status,submitted,enabled:enabled(),paused,inflight,lastResult})};
}
