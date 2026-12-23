// Network policy shared by bootstrap and runtime. Trust actual TCP peer, never proxy headers.
import {BlockList,isIP} from 'node:net';
const localRanges=['127.0.0.0/8','10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','100.64.0.0/10','169.254.0.0/16'];
export function parsePanelAccess(env={}){
 const mode=env.ACS_PANEL_ACCESS||'loopback',extra=env.ACS_PANEL_EXTRA_CIDRS||'';
 if(!['lan','loopback'].includes(mode))throw Error('ACS_PANEL_ACCESS harus lan atau loopback.');
 if(typeof extra!=='string'||extra.length>1024)throw Error('ACS_PANEL_EXTRA_CIDRS tidak valid.');
 if(mode==='loopback'&&extra)throw Error('CIDR tambahan hanya untuk akses lan.');
 const ranges=mode==='lan'?[...localRanges,...(extra?extra.split(','):[])]:['127.0.0.0/8'];
 const ipv4=new BlockList();
 for(const range of ranges){
  const [ip,bits,...rest]=range.split('/');
  if(rest.length||isIP(ip)!==4||!/^\d{1,2}$/.test(bits||'')||Number(bits)<8||Number(bits)>32)throw Error('CIDR panel harus IPv4 /8–/32.');
  const prefix=Number(bits),n=ip.split('.').reduce((a,b)=>(a*256+Number(b))>>>0,0),mask=(0xffffffff<<(32-prefix))>>>0;
  if(((n&mask)>>>0)!==n)throw Error('CIDR panel harus alamat network.');
  ipv4.addSubnet(ip,prefix,'ipv4');
 }
 const host=mode==='lan'?'0.0.0.0':'127.0.0.1';
 const allows=address=>typeof address==='string'&&isIP(address)===4&&ipv4.check(address,'ipv4');
 return Object.freeze({mode,host,ranges:Object.freeze(ranges),allows});
}
// Setup only accepts the actual local IPv4 destination, not arbitrary DNS hostnames.
export function setupRequestAllowed(req,port,access){
 const remote=req.socket?.remoteAddress,local=req.socket?.localAddress;
 if(!access.allows(remote)||isIP(local)!==4||!Number.isInteger(port)||port<1||port>65535)return false;
 const hosts=[local+':'+port];
 if(local==='127.0.0.1')hosts.push('localhost:'+port);
 return hosts.includes(req.headers?.host);
}
export function panelAccessGuard(access){
 return (req,res,next)=>{
  if(access.allows(req.socket?.remoteAddress))return next();
  return res.status(403).json({message:'Akses panel hanya dari jaringan yang diizinkan.'});
 };
}
