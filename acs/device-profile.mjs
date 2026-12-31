// ANDHARAACS Universal: parameter-driven profiles. No network requests or writes.
export const IGD='InternetGatewayDevice', DEV='Device';
export const readLeaf=(d,p)=>typeof p==='string'?p.split('.').reduce((o,k)=>o&&Object.hasOwn(o,k)?o[k]:undefined,d):undefined;
export const readValue=(d,p)=>readLeaf(d,p)?._value;
export const instances=o=>Object.entries(o||{}).filter(([k,x])=>/^[1-9]\d*$/.test(k)&&x&&typeof x==='object');
export const truth=x=>x===true||x===1||x==='1'||x==='true';
export const falsehood=x=>x===false||x===0||x==='0'||x==='false';
export const connectionPattern=/^(InternetGatewayDevice\.WANDevice\.[1-9]\d*\.WANConnectionDevice\.[1-9]\d*\.(WANIPConnection|WANPPPConnection)\.[1-9]\d*)(?:\.(.+))?$/;
const serviceFields=['X_HW_SERVICELIST','X_FH_ServiceList','X_CMCC_ServiceList','X_ZTE-COM_ServiceList','X_CT-COM_ServiceList','X_CU_ServiceList'];
const profiles={
 'X_HW_SERVICELIST':{id:'huawei',vlan:['X_HW_VLAN'],bind:'X_HW_LANBIND',style:'flags',enable:[]},
 'X_FH_ServiceList':{id:'fiberhome',vlan:['VLANID','X_FH_VLANID'],bind:'X_FH_LanInterface',style:'csv',enable:['VLANEnable']},
 'X_CMCC_ServiceList':{id:'cmcc',vlan:['X_CMCC_VLANIDMark','X_CMCC_VLANID'],bind:'X_CMCC_LanInterface',style:'csv',enable:['X_CMCC_VLANEnable']},
 'X_ZTE-COM_ServiceList':{id:'zte',vlan:['X_ZTE-COM_VLANID'],bind:'X_ZTE-COM_LanInterface',style:'csv',enable:['X_ZTE-COM_VLANEnable']},
 'X_CT-COM_ServiceList':{id:'ctcom',vlan:['X_CT-COM_VLANIDMark','X_CT-COM_VLANID'],bind:'X_CT-COM_LanInterface',style:'csv',enable:['X_CT-COM_VLANEnabled']},
 'X_CU_ServiceList':{id:'cu',vlan:['X_CU_VLANIDMark','X_CU_VLANID'],bind:'X_CU_LanInterface',style:'csv',enable:['X_CU_VLANEnable']}
};
export const profileCatalog=Object.freeze(Object.entries(profiles).map(([service,p])=>Object.freeze({service,...p})));
export const bindingKeys=Object.freeze([...Array.from({length:4},(_,i)=>'lan'+(i+1)),...Array.from({length:8},(_,i)=>'ssid'+(i+1))]);
export const flagMap=Object.freeze(Object.fromEntries(bindingKeys.map(k=>[k,k.startsWith('lan')?'Lan'+k.slice(3)+'Enable':'SSID'+k.slice(4)+'Enable'])));
export const globalBindingRoot=IGD+'.X_ZTE-COM_PortBinding';
export const trimDot=x=>typeof x==='string'?x.replace(/\.$/,''):x;
const pathFor=k=>IGD+'.LANDevice.1.'+(k.startsWith('lan')?'LANEthernetInterfaceConfig.'+k.slice(3):'WLANConfiguration.'+k.slice(4));
const readable=(d,p)=>readLeaf(d,p)&&readLeaf(d,p)._object!==true;
const present=(d,p)=>!!readLeaf(d,p);
const validServiceField=(d,p)=>serviceFields.filter(k=>readable(d,p+'.'+k));
export function allWan(d){
 const out=[];
 for(const [wi,w] of instances(d[IGD]?.WANDevice))for(const [ci,c] of instances(w.WANConnectionDevice))for(const kind of ['WANPPPConnection','WANIPConnection'])for(const [i,x] of instances(c[kind]))out.push({path:IGD+'.WANDevice.'+wi+'.WANConnectionDevice.'+ci+'.'+kind+'.'+i,kind,node:x,parent:IGD+'.WANDevice.'+wi+'.WANConnectionDevice.'+ci});
 return out;
}
export function getWanProfile(d,path){
 const m=connectionPattern.exec(path);if(!m||m[1]!==path||!readLeaf(d,path))return null;
 const keys=validServiceField(d,path);
 const populated=keys.filter(k=>typeof readValue(d,path+'.'+k)==='string'&&readValue(d,path+'.'+k).trim());
 // Ambiguous vendor extensions are not interchangeable.
 const key=populated.length===1?populated[0]:!populated.length&&keys.length===1?keys[0]:null;
 if(!key)return null;
 const p=profiles[key],parent=path.split('.').slice(0,-2).join('.');
 const direct=p.vlan.filter(k=>readable(d,path+'.'+k));
 // Parent VLAN is shared by all connection instances. Do not expose it for edits with siblings.
 const parentKeys=p.id==='ctcom'||p.id==='cmcc'?[p.id==='ctcom'?'X_CT-COM_WANGponLinkConfig.VLANIDMark':'X_CMCC_WANGponLinkConfig.VLANIDMark',p.id==='ctcom'?'X_CT-COM_WANEponLinkConfig.VLANIDMark':'X_CMCC_WANEponLinkConfig.VLANIDMark']:p.id==='fiberhome'?['VLANID']:[];
 const parentMatches=allWan(d).filter(w=>w.parent===parent).length===1?parentKeys.filter(k=>readable(d,parent+'.'+k)):[];
 let vlanPath=null;
 if(direct.length===1)vlanPath=path+'.'+direct[0];
 if(!direct.length&&parentMatches.length===1)vlanPath=parent+'.'+parentMatches[0];
 // If dual GPON/EPON link objects are present, a single active positive-valued VLAN is evidence, not a guess.
 if(!direct.length&&parentMatches.length>1){
  const active=parentMatches.filter(k=>Number(readValue(d,parent+'.'+k))>0&&Number(readValue(d,parent+'.'+k))<=4094);
  if(active.length===1)vlanPath=parent+'.'+active[0];
 }
 let binding=null;
 if(p.style==='flags'&&present(d,path+'.'+p.bind))binding={style:'flags',path:path+'.'+p.bind};
 if(p.style==='csv'&&readable(d,path+'.'+p.bind))binding={style:'csv',path:path+'.'+p.bind};
 // F670L and similar ZTE firmware use a device-level relation table. Match the actual WAN path, not row index.
 if(!binding&&p.id==='zte'){
  const matches=instances(readLeaf(d,globalBindingRoot)).filter(([,n])=>trimDot(n.WANInterface?._value)===path&&n.LANInterface);
  if(matches.length===1)binding={style:'csv',path:globalBindingRoot+'.'+matches[0][0]+'.LANInterface',global:true};
 }
 const vlanEnablePaths=[...p.enable.map(k=>path+'.'+k),...parentKeys.map(k=>k.split('.')[0]+'.VLANEnable').map(k=>parent+'.'+k)].filter(k=>readable(d,k));
 return {id:p.id,path,parent,kind:m[2],servicePath:path+'.'+key,vlanPath,binding,vlanEnablePaths};
}
export function readBinding(d,profile){
 if(!profile?.binding)return null;
 const b=profile.binding,values={}; 
 if(b.style==='flags'){
  for(const key of bindingKeys){const raw=readValue(d,b.path+'.'+flagMap[key]);if(truth(raw)||falsehood(raw))values[key]=truth(raw);}
  return values;
 }
 const val=readValue(d,b.path);if(typeof val!=='string')return null;
 const parts=val.split(',').map(x=>trimDot(x.trim())).filter(Boolean);
 if(parts.some(x=>!bindingKeys.some(k=>pathFor(k)===x))||new Set(parts).size!==parts.length)return null;
 return Object.fromEntries(bindingKeys.map(k=>[k,parts.includes(pathFor(k))]));
}
export function portExists(d,key){return bindingKeys.includes(key)&&present(d,pathFor(key));}
export function csvBindingValue(d,profile,changes){
 const current=readBinding(d,profile);
 if(!current)throw Error('Binding WAN belum diketahui atau format tidak didukung.');
 const updated={...current,...changes};
 for(const [key,on] of Object.entries(changes))if(!bindingKeys.includes(key)||typeof on!=='boolean'||on&&!portExists(d,key))throw Error('Port LAN/SSID tidak ditemukan pada ONT.');
 return bindingKeys.filter(k=>updated[k]).map(pathFor).join(',');
}
export function getWifiRows(d){
 const rows=[];
 if(d[IGD]){
  for(const [lan,l] of instances(d[IGD].LANDevice))for(const [i,wl] of instances(l.WLANConfiguration)){
   const path=IGD+'.LANDevice.'+lan+'.WLANConfiguration.'+i;
   rows.push({root:'TR-098',index:Number(i),path,enabled:path+'.Enable',ssid:path+'.SSID',security:present(d,path+'.BeaconType')?path+'.BeaconType':null,passwordPaths:['KeyPassphrase','PreSharedKey.1.KeyPassphrase','PreSharedKey.1.PreSharedKey'].map(k=>path+'.'+k).filter(p=>readable(d,p)),channel:present(d,path+'.Channel')?path+'.Channel':null,stations:present(d,path+'.TotalAssociations')?path+'.TotalAssociations':null});
  }
 }else if(d[DEV]){
  for(const [i,wl] of instances(d[DEV]?.WiFi?.SSID)){
   const path=DEV+'.WiFi.SSID.'+i,aps=instances(d[DEV]?.WiFi?.AccessPoint).filter(([,ap])=>trimDot(ap.SSIDReference?._value)===path);
   const ap=aps.length===1?DEV+'.WiFi.AccessPoint.'+aps[0][0]:null;
   rows.push({root:'TR-181',index:Number(i),path,enabled:path+'.Enable',ssid:path+'.SSID',security:ap&&present(d,ap+'.Security.ModeEnabled')?ap+'.Security.ModeEnabled':null,passwordPaths:ap?['KeyPassphrase','PreSharedKey'].map(k=>ap+'.Security.'+k).filter(p=>readable(d,p)):[],channel:null,stations:ap&&present(d,ap+'.AssociatedDeviceNumberOfEntries')?ap+'.AssociatedDeviceNumberOfEntries':null});
  }
 }
 return rows;
}
const safeLeaf=(d,path)=>!!path&&readLeaf(d,path)?._writable===true&&readLeaf(d,path)?._object!==true;
export function getCapabilities(d){
 const wans=allWan(d).map(w=>{
  const profile=getWanProfile(d,w.path),binding=readBinding(d,profile);
  const fields={};for(const [key,f] of Object.entries({name:w.path+'.Name',username:w.path+'.Username',password:w.path+'.Password',enabled:w.path+'.Enable',vlan:profile?.vlanPath,nat:w.path+'.NATEnabled',ipAddress:w.path+'.ExternalIPAddress',subnetMask:w.path+'.SubnetMask',gateway:w.path+'.DefaultGateway',dns:w.path+'.DNSServers'}))if(safeLeaf(d,f))fields[key]=f;
  return {path:w.path,profile:profile?.id||null,service:profile?readValue(d,profile.servicePath)||null:null,fields,binding:profile?.binding&&binding?{...profile.binding,normalized:binding,writableKeys:bindingKeys.filter(k=>profile.binding.style==='flags'?safeLeaf(d,profile.binding.path+'.'+flagMap[k]):safeLeaf(d,profile.binding.path)&&portExists(d,k))}:null};
 });
 const wifi=getWifiRows(d).map(w=>({root:w.root,index:w.index,path:w.path,fields:Object.fromEntries(Object.entries({enabled:w.enabled,ssid:w.ssid,security:w.security,channel:w.channel}).filter(([,p])=>safeLeaf(d,p))),passwordPaths:w.passwordPaths.filter(p=>safeLeaf(d,p))}));
 const styles=[...new Set(wans.map(w=>w.profile).filter(Boolean))];
 return {root:d[IGD]?'TR-098':d[DEV]?'TR-181':'unknown',profiles:styles,wans,wifi,ports:bindingKeys.filter(k=>portExists(d,k)||wans.some(w=>w.binding?.writableKeys?.includes(k))),wanCreate:d[IGD]?styles.length===1:false,wifiAdd:!!d[IGD]?.LANDevice?.['1']?.WLANConfiguration?._writable,notes:!d[IGD]&&d[DEV]?['TR-181 cached WiFi edit supported when exact SSID/AccessPoint fields are discovered; WAN creation not yet verified.']:[]};
}
// The HG6145D2 exposes FiberHome extensions and may leave PossibleConnectionTypes empty.
export function isFiberHomeHG6145D2(d,path){
 return String(d?._deviceId?._ProductClass||'').trim().toUpperCase()==='HG6145D2'&&getWanProfile(d,path)?.id==='fiberhome';
}
export function chooseConnectionMode(d,path,kind){
 const m=connectionPattern.exec(path);if(!m)return null;
 const ppp=m[2]==='WANPPPConnection';
 const candidates=kind==='bridge'?(ppp?['PPPoE_Bridged','IP_Bridged']:['IP_Bridged']):(ppp?['PPPoE_Routed','IP_Routed']:['IP_Routed']);
 const allowed=readValue(d,path+'.PossibleConnectionTypes');
 if(typeof allowed==='string'&&allowed.trim()){
  const list=allowed.split(/[,;\s]+/).filter(Boolean);
  return candidates.find(x=>list.includes(x))||null;
 }
 const current=readValue(d,path+'.ConnectionType');
 if(candidates.includes(current))return current;
 // Match a known prior connection of the same collection type on this specific ONT.
 const modes=[...new Set(allWan(d).filter(w=>w.path!==path&&w.kind===m[2]).map(w=>readValue(d,w.path+'.ConnectionType')).filter(x=>candidates.includes(x)))];
 if(modes.length===1)return modes[0];
 if(modes.length>1)return null;
 // IP type is standard TR-098. PPP variants are only safe with observed/cached mode evidence or the known Huawei profile.
 if(!ppp)return candidates[0];
 if(getWanProfile(d,path)?.id==='huawei')return kind==='bridge'?'IP_Bridged':'IP_Routed';
 // Actual HG6145D2 PPP ConnectionType = PPPoE_Routed, with no advertised enum.
 // Apply only on this model and exact writable string field, not on other vendors
 // or on an explicitly incompatible supported-mode list.
 const mode=readLeaf(d,path+'.ConnectionType');
 if(kind==='ppp'&&isFiberHomeHG6145D2(d,path)&&mode?._writable===true&&mode._object!==true&&mode._type==='xsd:string'&&(current==null||current===''||current==='Unconfigured'))return 'PPPoE_Routed';
 return null;
}
