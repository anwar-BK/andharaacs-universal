import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const acs=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sources=['update-link.js','update.css','update.html','update-ui.js'];
const source=fs.readFileSync(path.join(acs,'public/update-link.js'),'utf8');
test('Universal and Detail R4 use identical integrated UI extensions',()=>{
  for(const name of sources)assert.equal(fs.readFileSync(path.join(acs,'public',name),'utf8'),fs.readFileSync(path.join(acs,'../detail-r4/files/public',name),'utf8'));
});
function harness(){
 const messages=[],requests=[],root={dataset:{},querySelectorAll:()=>[]},link={};
 let reply={enabled:true,current:'detail-r4.1.0',available:{version:'detail-r4.1.1',url:'https://github.com/anwar-BK/andharaacs-universal/releases/tag/detail-r4.1.1'},job:{phase:'idle'}};
 let code=source.replace('sync();void check(true);\n})();','globalThis.ui={check,install,pretty,replaceText,polishLan,findOutlet,getStatus:()=>status,getAllowed:()=>allowed,getWaiting:()=>waiting};\n})();');
 const sandbox={document:{createElement:()=>link,head:{append(){}},getElementById:()=>root,querySelectorAll:()=>[],addEventListener(){}},window:{confirm:m=>(messages.push(m),true),addEventListener(){}},Node:{TEXT_NODE:3},location:{hash:''},sessionStorage:{getItem:()=> 'test-token'},MutationObserver:class{observe(){}},requestAnimationFrame(){},setInterval(){},setTimeout(){},AbortSignal,URL,fetch:async(url,opts)=>(requests.push({url,opts}),{ok:true,status:200,json:async()=>reply})};
 vm.runInNewContext(code,sandbox);
 return {sandbox,ui:sandbox.ui,messages,requests,setReply:r=>{reply=r}};
}
test('LAN labels preserve text node identity and only the Huawei LAN confirmation is translated',()=>{
 const {sandbox,ui,messages}=harness();
 const node={nodeType:3,nodeValue:'Layer 3'},element={childNodes:[node]};
 ui.replaceText(element,'Layer 3','Router');
 assert.equal(element.childNodes[0],node);assert.equal(node.nodeValue,'Router');
 sandbox.window.confirm('Ubah LAN 3 ke Layer 2? Koneksi perangkat di port ini bisa terputus. Lanjutkan?');
 sandbox.window.confirm('Layer 2 settings?');
 assert.deepEqual(messages,['Ubah LAN 3 ke OFF (mode Bridge)? Koneksi perangkat di port ini bisa terputus. Lanjutkan?','Layer 2 settings?']);
 assert.equal(ui.pretty('detail-r4.1.1'),'Detail R4.1.1');
 assert.equal(ui.pretty('v5.7.0-rc.12.2'),'V5.7 RC12.2');
});
// Minimal React-like element fixture; original click, disabled and text nodes are preserved.
function element(tag,value='',children=[]){
 const text={nodeType:3,nodeValue:value},attributes={};
 return {tagName:tag,children,childNodes:[text],dataset:{},attributes,
   get firstElementChild(){return this.children[0]},get textContent(){return text.nodeValue},
   setAttribute(k,v){attributes[k]=String(v)},removeAttribute(k){delete attributes[k]},
   querySelectorAll(selector){return selector==='button'?children.filter(c=>c.tagName==='BUTTON'):[]},
   setText(v){text.nodeValue=v}
 };
}
test('LAN switches reflect verified ONT mode, keep native actions, and handle busy and read-only states',()=>{
 const {sandbox,ui}=harness();
 const h=element('H2','Port LAN · Layer 3 Huawei');
 h.nextElementSibling=element('P','Mode per port dari parameter ONT, bukan status kabel.');
 function port(n,mode,writable=true){
   const badge=element('SPAN',mode),button=element('BUTTON',mode==='Layer 3'?'Ubah ke Layer 2':'Ubah ke Layer 3');
   const click=()=>n;button.onclick=click;
   const actions=element('DIV','',writable?[badge,button]:[badge,element('SPAN','Hanya baca')]);
   const row=element('DIV','',[element('DIV','',[element('DIV','LAN '+n)]),actions]);
   return {row,actions,badge,button,click};
 }
 const on=port(1,'Layer 3'),off=port(2,'Layer 2'),unknown=port(3,'Belum terbaca',false),readOnly=port(4,'Layer 2',false);
 const body=element('DIV','',[on.row,off.row,unknown.row,readOnly.row]);
 const card=element('SECTION','',[element('DIV'),body]);h.closest=()=>card;
 sandbox.document.querySelectorAll=()=>[h];
 ui.polishLan();
 assert.equal(h.textContent,'Open Port LAN Huawei');
 assert.equal(on.button.dataset.lanSwitch,'on');assert.equal(on.button.textContent,'ON');
 assert.equal(on.button.attributes.role,'switch');assert.equal(on.button.attributes['aria-checked'],'true');assert.equal(on.button.onclick,on.click);
 assert.equal(off.button.dataset.lanSwitch,'off');assert.equal(off.button.textContent,'OFF');
 assert.equal(off.button.attributes['aria-checked'],'false');
 assert.equal(unknown.badge.textContent,'Belum terbaca');assert.equal(unknown.row.dataset.lanHasSwitch,'false');
 assert.equal(readOnly.badge.textContent,'OFF');assert.equal(readOnly.row.dataset.lanHasSwitch,'false');
 // A pending write does not change the confirmed state before the server responds.
 on.button.disabled=true;on.button.setText('Memproses…');ui.polishLan();
 assert.equal(on.button.textContent,'Memproses…');assert.equal(on.button.attributes['aria-checked'],'true');assert.equal(on.button.disabled,true);
 on.badge.setText('Layer 2');on.button.setText('Ubah ke Layer 3');on.button.disabled=false;ui.polishLan();
 assert.equal(on.button.textContent,'OFF');assert.equal(on.button.attributes['aria-checked'],'false');assert.equal(on.button.onclick,on.click);
 // Re-running the decoration is idempotent and cannot flip the switch.
 ui.polishLan();assert.equal(on.button.textContent,'OFF');assert.equal(on.badge.textContent,'OFF');
 assert.equal(on.button.attributes['aria-checked'],'false');
});
test('update checks, authenticated install, and completion use the existing API',async()=>{
 const {ui,requests,setReply}=harness();
 await ui.check(true);assert.equal(ui.getAllowed(),true);assert.equal(requests[0].url,'/api/andhara-update/status?check=1');
 await ui.install();assert.equal(requests[1].url,'/api/andhara-update/install');assert.equal(requests[1].opts.headers.Authorization,'Bearer test-token');assert.equal(JSON.parse(requests[1].opts.body).version,'detail-r4.1.1');assert.equal(ui.getWaiting(),true);
 setReply({enabled:true,current:'detail-r4.1.1',available:null,job:{phase:'success'}});
 await ui.check();assert.equal(ui.getStatus().current,'detail-r4.1.1');assert.equal(ui.getWaiting(),false);
});
test('sidebar and content selectors match the shipped Universal React shell',()=>{
 const bundle=fs.readFileSync(path.join(acs,'public/assets/index-BIwpXSQ6.js'),'utf8');
 assert.ok(bundle.includes('path:"/settings"'));assert.ok(bundle.includes('p-4 mx-auto max-w-(--breakpoint-2xl) md:p-6'));
 assert.ok(source.includes('parent.after(li)'));assert.ok(source.includes('outlet.append(view)'));
});
