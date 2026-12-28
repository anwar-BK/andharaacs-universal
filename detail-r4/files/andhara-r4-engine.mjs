// Only the standard local GenieACS NBI. The installed R4 owns target validation.
const root='http://127.0.0.1:7557';
const cfg=Object.freeze({root,devices:root+'/devices',manual:true});
export const engine=()=>cfg;
export function normalizeNbi(s){
 if(![root+'/devices','http://localhost:7557/devices'].includes(String(s).replace(/\/$/,'')))throw Error('NBI bukan GenieACS lokal R4');
 return root;
}
