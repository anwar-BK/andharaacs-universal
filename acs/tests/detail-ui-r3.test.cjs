const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const bundle=fs.readFileSync('public/assets/index-BIwpXSQ6.js','utf8');
const source=bundle.split('/* ANDHARA_DETAIL_FORMS_R3 */')[1].split('/* END_ANDHARA_DETAIL_FORMS_R3 */')[0];
function harness(response={success:true,verified:true,message:'verified'}){
 let states=[],counter=0,requests=[],toasts=[],closed=0,refreshed=0;
 const jsx=(tag,props,key)=>({tag,props,key});
 const context=vm.createContext({s:{jsx,jsxs:jsx},Y:{useState:init=>{const i=counter++;if(!(i in states))states[i]=typeof init==='function'?init():init;return [states[i],v=>states[i]=typeof v==='function'?v(states[i]):v]},useEffect:()=>{}},Os:()=>({showToast:(...x)=>toasts.push(x)}),sessionStorage:{getItem:()=> 'test-token'},fetch:async(url,options)=>{requests.push([url,JSON.parse(options.body)]);return {ok:true,status:200,json:async()=>response}},TextEncoder,zakWanMode551:w=>w.type==='WANPPPConnection'?'PPPoE':w.addressingType?.value==='Static'?'Static':w.addressingType?.value==='DHCP'?'DHCP':'Bridge'});
 vm.runInContext(source+'; globalThis.forms={zakR3SSID,zakR3WAN}',context);
 function render(form,props){counter=0;return context.forms[form]({isOpen:true,deviceId:'test-device',onClose:()=>closed++,onSuccess:()=>refreshed++,...props})}
 function find(node,tag,predicate=()=>true){if(!node)return;if(Array.isArray(node)){for(const n of node){const f=find(n,tag,predicate);if(f)return f}return}if(node.tag===tag&&predicate(node.props))return node;return find(node.props?.children,tag,predicate)}
 const change=(tree,label,value)=>{const f=find(tree,'label',p=>p.children?.[0]?.props?.children===label);assert.ok(f,label);const control=f.props.children[1];control.props.onChange({target:{value,checked:value}})};
 const submit=tree=>find(tree,'form').props.onSubmit({preventDefault(){}});
 return {render,find,change,submit,requests,toasts,get closed(){return closed},get refreshed(){return refreshed},get states(){return states}};
}
let root='InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.';
const ssid={exists:true,ssid:{value:'ANDHARA',path:root+'SSID'},enabled:{value:true,path:root+'Enable'},security:{rawValue:'11i',path:root+'BeaconType'},password:{value:null,path:root+'PreSharedKey.1.KeyPassphrase'}};
test('actual detail mounts R3 forms, not preview; disabled vendor gate removed',()=>{
 assert.match(bundle,/s\.jsx\(zakR3SSID,\{isOpen:S,onClose:Ht,deviceId:e/);
 assert.equal((bundle.match(/s\.jsx\(zakR3WAN,\{isOpen:/g)||[]).length,2);
 assert.doesNotMatch(bundle,/disabled:R&&P===gt\|\|!z/);
 assert.doesNotMatch(bundle,/function zakWanForm551/);
 assert.match(bundle,/wt\(me\)\}catch\(xt\)\{console.error\(`\[Add SSID\]/);
});
test('SSID without security profile submits actual new SSID and refreshes after verified response',async()=>{
 const h=harness(),props={ssidIndex:1,ssidData:ssid};
 let t=h.render('zakR3SSID',props);assert.equal(h.find(t,'button',p=>p.type==='submit').props.disabled,false);
 h.change(t,'Nama jaringan','ANDHARA-TEST');t=h.render('zakR3SSID',props);await h.submit(t);
 assert.deepEqual(h.requests,[['/api/ssid-config/set-multiple-parameters',{deviceId:'test-device',parameters:[{path:root+'SSID',value:'ANDHARA-TEST'}]}]]);
 assert.equal(h.closed,1);assert.equal(h.refreshed,1);
});
test('SSID unknown password not resubmitted; new password uses actual data path; nonverified remains open',async()=>{
 const h=harness({success:true,verified:false,message:'Belum terverifikasi'}),props={ssidIndex:1,ssidData:ssid};
 let t=h.render('zakR3SSID',props);h.change(t,'Password WiFi baru','a-new-password');t=h.render('zakR3SSID',props);await h.submit(t);
 assert.deepEqual(h.requests[0][1].parameters,[{path:ssid.password.path,value:'a-new-password'}]);assert.equal(h.closed,0);assert.equal(h.refreshed,0);assert.equal(h.toasts.length,0);
 t=h.render('zakR3SSID',props);assert.equal(h.find(t,'p',p=>p.role==='alert').props.children,'Belum terverifikasi');
});
test('WAN creation for PPPoE/Bridge uses real API and only explicitly selected port',async()=>{
 for(const mode of ['PPPoE','Bridge']){
 const h=harness(),props={existingConnections:[]};let t=h.render('zakR3WAN',props);
 h.change(t,'Jenis WAN',mode);t=h.render('zakR3WAN',props);h.change(t,'VLAN ID','150');t=h.render('zakR3WAN',props);
 if(mode==='PPPoE'){h.change(t,'Username PPPoE','pppoe-test');h.change(t,'Password PPPoE','test-password')}
 t=h.render('zakR3WAN',props);const port=h.find(t,'label',p=>p.children?.[1]==='LAN1');port.props.children[0].props.onChange({target:{checked:true}});
 t=h.render('zakR3WAN',props);await h.submit(t);
 assert.equal(h.requests[0][0],'/api/add-wan-'+(mode==='PPPoE'?'ppp':'bridge')+'/test-device');
 assert.deepEqual(h.requests[0][1].bindings,{lan1:true});assert.equal(h.closed,1);
 }
});
test('WAN edit submits only changed fields; management WAN sends nothing',async()=>{
 const base='InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1';
 const row={type:'WANPPPConnection',path:base,name:{path:base+'.Name',value:'INTERNET'},serviceList:{serviceList:{value:'INTERNET'}},vlanInfo:{path:base+'.X_HW_VLAN',value:150},username:{path:base+'.Username',value:'old'},lanBinding:{path:base+'.X_HW_LANBIND',normalized:{lan1:true,lan2:false}}};
 let h=harness(),props={wanData:row,wanName:'INTERNET',allWANConnections:[row]};let t=h.render('zakR3WAN',props);
 h.change(t,'VLAN ID','151');t=h.render('zakR3WAN',props);h.find(t,'label',p=>p.children?.[1]==='LAN2').props.children[0].props.onChange({target:{checked:true}});
 t=h.render('zakR3WAN',props);await h.submit(t);assert.deepEqual(h.requests,[['/api/wan-config/set-multiple-parameters',{deviceId:'test-device',parameters:[{path:base+'.X_HW_VLAN',value:'151'},{path:base+'.X_HW_LANBIND',value:{lan2:true}}]}]]);
 h=harness();t=h.render('zakR3WAN',{...props,wanData:{...row,serviceList:{serviceList:{value:'TR069_INTERNET'}}}});assert.equal(h.find(t,'button',p=>p.type==='submit').props.disabled,true);await h.submit(t);assert.equal(h.requests.length,0);
});

test('shared SSID/WAN footer submit has explicit high contrast and visible button style',()=>{
 for(const [form,props] of [['zakR3SSID',{ssidIndex:1,ssidData:ssid}],['zakR3WAN',{existingConnections:[]}]]){
 const h=harness();const t=h.render(form,props);
 const btn=h.find(t,'button',p=>p.type==='submit');
 assert.equal(btn.props.style.backgroundColor,'#087c79');
 assert.equal(btn.props.style.color,'#ffffff');
 assert.equal(btn.props.style.display,'inline-flex');
 assert.equal(btn.props.style.opacity,1);
 assert.ok(btn.props.children);
 assert.notEqual(btn.props.disabled,true);
 }
});

test('IP Static form appears and posts complete IP settings with NAT to static endpoint',async()=>{
 const h=harness(),props={existingConnections:[]};
 let t=h.render('zakR3WAN',props);h.change(t,'Jenis WAN','Static');t=h.render('zakR3WAN',props);
 for(const [label,value] of [['VLAN ID','200'],['Alamat IP','192.0.2.10'],['Subnet mask','255.255.255.0'],['Gateway','192.0.2.1'],['DNS primer','1.1.1.1'],['DNS sekunder (opsional)','8.8.8.8']]){
 h.change(t,label,value);t=h.render('zakR3WAN',props)
 }
 h.find(t,'label',p=>p.children?.[1]==='LAN1').props.children[0].props.onChange({target:{checked:true}});
 t=h.render('zakR3WAN',props);await h.submit(t);
 assert.deepEqual(h.requests,[['/api/add-wan-static/test-device',{name:'',vlanId:'200',bindings:{lan1:true},natEnabled:true,ipAddress:'192.0.2.10',subnetMask:'255.255.255.0',gateway:'192.0.2.1',dns1:'1.1.1.1',dns2:'8.8.8.8'}]]);
 assert.equal(h.closed,1);
});
test('DHCP form omits manual IP and sends only VLAN, NAT, binding, name',async()=>{
 const h=harness(),props={existingConnections:[]};let t=h.render('zakR3WAN',props);h.change(t,'Jenis WAN','DHCP');t=h.render('zakR3WAN',props);
 assert.equal(h.find(t,'label',p=>p.children?.[0]?.props?.children==='Alamat IP'),undefined);
 h.change(t,'VLAN ID','201');h.change(t,'Aktifkan NAT',false);t=h.render('zakR3WAN',props);
 h.find(t,'label',p=>p.children?.[1]==='LAN2').props.children[0].props.onChange({target:{checked:true}});
 t=h.render('zakR3WAN',props);await h.submit(t);assert.deepEqual(h.requests,[['/api/add-wan-dhcp/test-device',{name:'',vlanId:'201',bindings:{lan2:true},natEnabled:false}]]);
});
test('static WAN edit presents existing values and only sends changed static parameter',async()=>{
 const base='InternetGatewayDevice.WANDevice.1.WANConnectionDevice.2.WANIPConnection.1';
 const row={type:'WANIPConnection',path:base,name:{path:base+'.Name',value:'static'},serviceList:{serviceList:{value:'INTERNET'}},vlanInfo:{path:base+'.X_HW_VLAN',value:200},addressingType:{value:'Static'},externalIPAddress:{value:'192.0.2.10'},subnetMask:{value:'255.255.255.0'},defaultGateway:{value:'192.0.2.1'},dnsServers:{value:'1.1.1.1,8.8.8.8'},natEnabled:{value:true}};
 const h=harness(),props={wanData:row,wanName:'static',allWANConnections:[row]};let t=h.render('zakR3WAN',props);h.change(t,'Alamat IP','192.0.2.11');t=h.render('zakR3WAN',props);await h.submit(t);
 assert.deepEqual(h.requests,[['/api/wan-config/set-multiple-parameters',{deviceId:'test-device',parameters:[{path:base+'.ExternalIPAddress',value:'192.0.2.11'}]}]]);
});
