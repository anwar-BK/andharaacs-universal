'use strict';
// Native Dashboard extension. No router credentials or commands are issued by the browser.
(()=>{
 const HASH='#andhara-mikrotik',API='/api/andhara-mikrotik/';
 const $=(selector,root=document)=>root.querySelector(selector);
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e};
 const token=()=>sessionStorage.getItem('auth_token')||'';
 const num=(v,suffix='')=>v===null||v===undefined?'—':v+suffix;
 const fmtTime=at=>at?new Date(at).toLocaleString('id-ID',{dateStyle:'short',timeStyle:'medium'}):'Belum terbaca';
 const rate=v=>v===null||v===undefined?'—':v>=1e9?(v/1e9).toFixed(2)+' Gbps':v>=1e6?(v/1e6).toFixed(2)+' Mbps':v>=1e3?(v/1e3).toFixed(1)+' Kbps':v+' bps';
 let outlet=null,tabs=null,panel=null,allowed=false,session='',list=[],selected='',detail=null,section='interfaces',interfaceId='',query='',topic='',last=0,busy=false,mutating=false,queued=false,error='';
 const route=()=>location.pathname==='/'||location.pathname==='/dashboard';
 const active=()=>route()&&location.hash===HASH;
 const button=(label,fn,cls='mk-button')=>{const b=el('button',cls,label);b.type='button';b.onclick=fn;return b};
 const text=(node,value)=>{if(node&&node.textContent!==String(value))node.textContent=String(value)};
 function reset(t){session=t;allowed=false;list=[];selected='';detail=null;last=0;error='';if(panel){panel.remove();panel=null}tabs?.remove();tabs=null}
 async function api(path,body,timeout=16000,t=token()){
  const r=await fetch(API+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+t,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',signal:AbortSignal.timeout(timeout)});
  const d=await r.json().catch(()=>({message:'Respons panel tidak valid.'}));
  if(t!==token())throw Error('Sesi login berubah.');
  if(!r.ok||!d.success){const e=Error(d.message||'Monitoring tidak tersedia.');e.auth=r.status===401||r.status===403;throw e}return d;
 }
 async function refresh(force=false){
  const t=token();if(t!==session)reset(t);
  if(!t||!route()||busy||mutating||(!force&&Date.now()-last<(active()?10000:45000)))return;
  busy=true;last=Date.now();
  try{
   const d=await api('routers',undefined,10000,t);if(t!==token())return;
   allowed=true;list=d.routers||[];if(!panel||$('[data-mk=form]',panel)?.hidden)error='';
   if(selected&&!list.some(r=>r.id===selected)){selected='';detail=null}
   if(active()&&selected){const id=selected;const result=await api('routers/'+encodeURIComponent(id),undefined,10000,t);if(selected===id)detail=result.router}
  }catch(e){if(t!==token())return;if(e.auth){allowed=false;list=[];detail=null}error=e.message}
  finally{busy=false;sync();if(active())render()}
 }
 function openTab(){location.hash=HASH}
 function closeTab(){if(location.hash===HASH)history.pushState(history.state,'',location.pathname+location.search);sync()}
 function makeTabs(){
  const n=el('div','mk-tabs');n.dataset.andharaMtTabs='1';n.setAttribute('aria-label','Jenis monitoring');
  n.append(button('Monitoring ONT',closeTab,'mk-tab'),button('Monitoring MikroTik',openTab,'mk-tab'));return n;
 }
 function makePanel(){
  const n=el('div','mk-panel');n.dataset.andharaMtPanel='1';
  n.innerHTML='<div class="mk-heading"><div><h2>Monitoring MikroTik</h2><p class="mk-muted">API baca saja · Resource dan interface setiap ±30 detik.</p></div><div class="mk-actions"><button type="button" class="mk-button mk-outline" data-mk="refresh">Muat ulang</button><button type="button" class="mk-button" data-mk="add">+ Tambah router</button></div></div>'+
   '<p data-mk="notice" class="mk-notice" role="status" hidden></p>'+
   '<form class="mk-card mk-form" data-mk="form" hidden><h3 data-mk="form-title">Tambah MikroTik</h3><div class="mk-form-grid"><label>Nama router<input name="name" maxlength="70" required placeholder="Core Router"></label><label>IP MikroTik<input name="host" required placeholder="Alamat IPv4" inputmode="decimal"></label><label>Username API<input name="user" maxlength="80" required autocomplete="off" placeholder="monitoring"></label><label>Password API<input name="password" type="password" required maxlength="256" autocomplete="new-password"></label><label>Koneksi<select name="transport"><option value="api">API</option><option value="api-ssl">API SSL</option></select></label><label>Port API<input name="port" type="number" min="1" max="65535" step="1" value="8728" required inputmode="numeric"></label></div>'+
   '<label class="mk-check" data-mk="trust"><input type="checkbox" name="trustedNetwork" required> Saya menggunakan jaringan manajemen tepercaya (API biasa tidak terenkripsi).</label><label data-mk="ca" hidden>Sertifikat CA (opsional untuk CA privat)<textarea name="ca" rows="3" maxlength="12000" placeholder="-----BEGIN CERTIFICATE-----"></textarea></label><p class="mk-muted">Gunakan akun RouterOS khusus read + api. Jangan gunakan akun admin penuh atau membuka API ke internet.</p><div class="mk-actions"><button type="submit" class="mk-button" data-mk="save">Uji koneksi &amp; simpan</button><button type="button" class="mk-button mk-outline" data-mk="cancel">Batal</button></div></form>'+
   '<div data-mk="stats" class="mk-summary"></div><div data-mk="routers" class="mk-router-grid"></div>'+
   '<section data-mk="detail" class="mk-card mk-detail" hidden><div class="mk-heading"><div><h3 data-mk="title"></h3><p class="mk-muted" data-mk="time"></p></div><div class="mk-actions"><button type="button" class="mk-button mk-outline" data-mk="edit">Edit koneksi</button><button type="button" class="mk-button mk-outline" data-mk="remove">Hapus router</button></div></div><div class="mk-detail-tabs" data-mk="detail-tabs"></div><div data-mk="filters" class="mk-actions" hidden><input data-mk="query" placeholder="Cari data…" aria-label="Cari data"><select data-mk="topic" aria-label="Kategori log"><option value="">Semua kategori</option><option>pppoe</option><option>interface</option><option>system</option><option>warning</option><option>error</option><option>hotspot</option></select></div><div data-mk="content"></div></section>';
  const q=k=>$('[data-mk="'+k+'"]',n),form=q('form');
  let editingId='',previousTransport='api';
  function toggleTransport(changePort=false){
   const secure=form.elements.transport.value==='api-ssl';
   if(changePort&&(!form.elements.port.value||Number(form.elements.port.value)===(previousTransport==='api-ssl'?8729:8728)))form.elements.port.value=secure?8729:8728;
   previousTransport=form.elements.transport.value;
   q('ca').hidden=!secure;q('trust').hidden=secure;form.elements.trustedNetwork.required=!secure;
  }
  function clearForm(){editingId='';form.reset();previousTransport='api';toggleTransport();text(q('form-title'),'Tambah MikroTik')}
  function showForm(r=null){
   if(mutating)return;clearForm();error='';form.hidden=false;
   if(r){editingId=r.id;text(q('form-title'),'Edit koneksi MikroTik');for(const field of ['name','host','user','transport','port'])form.elements[field].value=r[field]??'';toggleTransport();form.elements.password.placeholder='Masukkan kembali password API'}
   else form.elements.password.placeholder='';
   form.scrollIntoView({behavior:'smooth',block:'nearest'});form.elements.name.focus();
  }
  q('refresh').onclick=()=>refresh(true);q('add').onclick=()=>showForm();
  q('edit').onclick=()=>{const r=list.find(x=>x.id===selected);if(r)showForm(r)};
  q('cancel').onclick=()=>{if(!mutating){clearForm();form.hidden=true}};
  form.elements.transport.onchange=()=>toggleTransport(true);toggleTransport();
  form.onsubmit=async e=>{
   e.preventDefault();if(mutating)return;
   const data=Object.fromEntries(new FormData(form));data.trustedNetwork=form.elements.trustedNetwork.checked;
   mutating=true;error='';let saved=false;q('save').disabled=true;text(q('save'),'Menguji koneksi…');
   try{const r=await api(editingId?'routers/'+encodeURIComponent(editingId)+'/edit':'routers',data,16000);saved=true;selected=r.router.id;section='interfaces';interfaceId='';clearForm();form.hidden=true;last=0}
   catch(e){error=e.message}
   finally{form.elements.password.value='';mutating=false;q('save').disabled=false;text(q('save'),'Uji koneksi & simpan');render();if(saved)await refresh(true)}
  };
  q('remove').onclick=async()=>{if(!selected||mutating||!confirm('Hapus router ini dari monitoring? Konfigurasi MikroTik tidak diubah.'))return;mutating=true;let removed=false;try{await api('routers/'+encodeURIComponent(selected)+'/remove',{});removed=true;selected='';detail=null;last=0;error=''}catch(e){error=e.message}finally{mutating=false;render();if(removed)await refresh(true)}};
  for(const [key,label] of [['interfaces','Interface'],['resource','Resource'],['pppoe','PPPoE'],['hotspot','Hotspot'],['logs','Log']]){const b=button(label,()=>{section=key;query='';topic='';q('query').value='';q('topic').value='';renderDetail()},'mk-tab');b.dataset.mkSection=key;q('detail-tabs').append(b)}
  q('query').oninput=e=>{query=e.target.value.toLowerCase();renderDetail()};q('topic').onchange=e=>{topic=e.target.value.toLowerCase();renderDetail()};return n;
 }
 function metric(label,value){const box=el('div','mk-card mk-metric');box.append(el('span','mk-muted',label),el('strong','',value));return box}
 function state(s){return s.state==='online'?'API online':s.state==='unreachable'?'API tidak terjangkau':'Menunggu data'}
 function statusPill(s){return el('span','mk-pill '+(s.state==='online'?'mk-ok':s.state==='unreachable'?'mk-warn':''),state(s))}
 function render(){
  if(!panel)return;const q=k=>$('[data-mk="'+k+'"]',panel);
  q('notice').hidden=!error;text(q('notice'),error);q('refresh').disabled=busy||mutating;
  const online=list.filter(r=>r.snapshot?.state==='online').length,failed=list.filter(r=>r.snapshot?.state==='unreachable').length;
  q('stats').replaceChildren(metric('Router terdaftar',list.length),metric('API online',online),metric('API tidak terjangkau',failed));
  const cards=[];
  for(const r of list){const s=r.snapshot||{},c=el('div','mk-card mk-router'),top=el('div','mk-router-title'),info=el('div');info.append(el('h3','',r.name),el('p','mk-muted',r.host+':'+r.port+' · '+(s.resource?.model||'RouterOS')));top.append(info,statusPill(s));c.append(top);
   const m=el('div','mk-router-metrics');
   for(const [label,value] of [['CPU',num(s.resource?.cpu,'%')],['RAM',num(s.resource?.ram,'%')],['PPPoE',num(s.pppoe?.count)],['Hotspot',num(s.hotspot?.count)]]){const cell=el('div');cell.append(el('span','mk-muted',label),el('strong','',value));m.append(cell)}c.append(m,el('p','mk-muted','Data: '+fmtTime(s.at)+(s.throttled?' · Pemantauan diperlambat karena CPU tinggi':'')),button(selected===r.id?'Router dipilih':'Lihat detail',()=>{selected=r.id;detail=null;section='interfaces';interfaceId='';query='';topic='';render();void refresh(true)},'mk-button mk-outline'));
   if(selected===r.id)c.classList.add('mk-selected');cards.push(c);
  }
  if(!cards.length)cards.push(el('div','mk-card mk-empty','Belum ada MikroTik. Tambahkan router untuk mulai monitoring.'));
  q('routers').replaceChildren(...cards);renderDetail();
 }
 function table(headers,rows,empty='Data belum tersedia.'){
  if(!rows.length)return el('p','mk-muted',empty);
  const wrap=el('div','mk-table-wrap'),t=el('table','mk-table'),head=el('thead'),h=el('tr');
  headers.forEach(v=>h.append(el('th','',v)));head.append(h);const body=el('tbody');
  for(const row of rows){const tr=el('tr');for(const v of row)tr.append(el('td','',v??'—'));body.append(tr)}t.append(head,body);wrap.append(t);return wrap;
 }
 function chart(iface){
  const container=el('div','mk-graph');
  const bar=el('div','mk-graph-meta');bar.append(el('strong','',iface.name),el('span','mk-rx','RX '+rate(iface.rxBps)),el('span','mk-tx','TX '+rate(iface.txBps)));container.append(bar);
  const data=iface.history||[];
  if(data.filter(p=>p.rx!==null||p.tx!==null).length<2){container.append(el('p','mk-muted','Grafik tersedia setelah minimal dua sampel trafik.'));return container}
  const canvas=el('canvas');canvas.width=720;canvas.height=180;canvas.setAttribute('aria-label','Grafik RX dan TX interface '+iface.name);container.append(canvas);
  const ctx=canvas.getContext('2d');if(!ctx)return container;
  const max=Math.max(1,...data.flatMap(p=>[p.rx||0,p.tx||0])),w=canvas.width,h=canvas.height;
  ctx.strokeStyle='#8aa4aa55';ctx.lineWidth=1;for(let i=0;i<=4;i++){const y=10+i*(h-20)/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
  for(const [key,color] of [['rx','#079d87'],['tx','#2563eb']]){ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.beginPath();let connected=false;data.forEach((p,i)=>{const v=p[key];if(v===null||v===undefined){connected=false;return}const x=i*w/Math.max(1,data.length-1),y=h-10-v/max*(h-20);if(connected)ctx.lineTo(x,y);else ctx.moveTo(x,y);connected=true});ctx.stroke()}
  container.append(el('p','mk-muted','Puncak sampel: '+rate(max)+' · hingga 24 sampel di memori'));return container;
 }
 function renderDetail(){
  if(!panel)return;const q=k=>$('[data-mk="'+k+'"]',panel),visible=!!selected;q('detail').hidden=!visible;
  if(!visible)return;const r=detail?.id===selected?detail:list.find(x=>x.id===selected);if(!r)return;
  const s=r.snapshot||{},content=q('content'),parts=[];
  text(q('title'),r.name);text(q('time'),state(s)+' · '+r.host+':'+r.port+' · Data '+fmtTime(s.at)+' · Detail '+fmtTime(s.detailsAt));
  for(const b of q('detail-tabs').children)b.classList.toggle('mk-tab-active',b.dataset.mkSection===section);
  q('filters').hidden=!['pppoe','hotspot','logs'].includes(section);q('topic').hidden=section!=='logs';
  if(s.throttled)parts.push(el('p','mk-notice','CPU router ≥80%: daftar detail dan trafik ditunda. Data sebelumnya mungkin lama.'));
  if(s.state==='unreachable')parts.push(el('p','mk-notice','API tidak dapat diakses. Data berikut adalah pembacaan terakhir, bukan status live.'));
  if(section==='interfaces'){
   const rows=s.interfaces;
   if(rows?.length){
    const selector=el('select','mk-select');selector.setAttribute('aria-label','Interface grafik');if(!rows.some(i=>i.id===interfaceId))interfaceId=rows[0].id;
    for(const i of rows){const opt=el('option','',i.name);opt.value=i.id;selector.append(opt)}selector.value=interfaceId;selector.onchange=()=>{interfaceId=selector.value;renderDetail()};
    parts.push(selector,chart(rows.find(i=>i.id===interfaceId)||rows[0]),table(['Interface','Jenis','Status','RX','TX'],rows.map(i=>[i.name,i.type,i.disabled?'Nonaktif':i.running===true?'Up':i.running===false?'Down':'—',rate(i.rxBps),rate(i.txBps)])));
    if(s.interfacesTruncated)parts.push(el('p','mk-muted','Menampilkan maksimal 128 interface non-dinamis.'));
   }else parts.push(el('p','mk-muted',rows===null?'Interface tidak tersedia atau izin baca belum cukup.':'Menunggu pembacaan interface.'));
  }else if(section==='resource'){
   const x=s.resource;parts.push(x?table(['Resource','Nilai'],[['Model',x.model],['RouterOS',x.version],['Uptime',x.uptime],['CPU',num(x.cpu,'%')],['RAM',num(x.ram,'%')],['RAM bebas',x.freeMemory==null?'—':(x.freeMemory/1048576).toFixed(1)+' MiB'],['Storage bebas',x.freeDisk==null?'—':(x.freeDisk/1048576).toFixed(1)+' MiB']]):el('p','mk-muted','Resource belum terbaca.'));
   parts.push(el('h3','','Sensor perangkat'),table(['Sensor','Nilai','Satuan'],(s.health||[]).map(v=>[v.name,v.value,v.type]),'Sensor tidak tersedia pada perangkat atau izin ini.'));
  }else if(section==='logs'){
   const rows=(s.logs||[]).filter(l=>(!topic||l.topics.toLowerCase().split(',').includes(topic))&&(!query||(l.time+' '+l.topics+' '+l.message).toLowerCase().includes(query)));
   parts.push(el('p','mk-muted','Log buffer router terbaru (maks. 120, tanpa debug/packet/raw; tidak disimpan permanen).'));
   parts.push(table(['Waktu router','Kategori','Pesan'],rows.map(l=>[l.time,l.topics,l.message]),s.logs===null?'Log tidak dapat dibaca.':'Tidak ada log yang cocok.'));
  }else{
   const data=s[section],rows=(data?.rows||[]).filter(x=>!query||Object.values(x).join(' ').toLowerCase().includes(query));
   parts.push(el('p','mk-muted',data?'Total aktif: '+data.count+' · Maks. 120 sesi ditampilkan.':'Data belum tersedia atau fitur tidak digunakan.'));
   parts.push(table(['Username','IP','MAC','Uptime','Layanan'],rows.map(i=>[i.name,i.address,i.mac,i.uptime,i.service]),'Tidak ada sesi yang cocok.'));
  }
  content.replaceChildren(...parts);
 }
 function findOutlet(){const root=document.getElementById('root');return root&&[...root.querySelectorAll('div.p-4.mx-auto')].find(e=>e.classList.contains('max-w-(--breakpoint-2xl)')&&e.classList.contains('md:p-6'))}
 function sync(){
  if(session!==token())reset(token());
  const next=findOutlet();if(outlet&&outlet!==next){delete outlet.dataset.andharaMtOpen;tabs?.remove();panel?.remove()}outlet=next||null;
  if(!outlet||!route()||!token()||!allowed){if(outlet)delete outlet.dataset.andharaMtOpen;tabs?.remove();panel?.remove();return}
  if(!tabs)tabs=makeTabs();if(tabs.parentNode!==outlet)outlet.prepend(tabs);
  const open=active();tabs.children[0].classList.toggle('mk-tab-active',!open);tabs.children[1].classList.toggle('mk-tab-active',open);
  if(open){if(!panel){panel=makePanel();render()}if(panel.parentNode!==outlet)tabs.after(panel);outlet.dataset.andharaMtOpen='1'}
  else{delete outlet.dataset.andharaMtOpen;panel?.remove()}
 }
 const style=el('link');style.rel='stylesheet';style.href='/r4-mikrotik.css?v='+encodeURIComponent(new URL(document.currentScript?.src||location.href).searchParams.get('v')||'mikrotik-pilot-1');document.head.append(style);
 new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync()})}}).observe(document.getElementById('root')||document.body,{subtree:true,childList:true});
 window.addEventListener('hashchange',()=>{sync();if(active())void refresh(true)});
 window.addEventListener('popstate',()=>{sync();if(route())void refresh(true)});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 setInterval(()=>{sync();if(!document.hidden)void refresh()},3000);
 sync();void refresh(true);
})();
