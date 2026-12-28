'use strict';
// Presentation-only extension for the existing panel. The update broker and LAN actions remain unchanged.
(function boot(skipVersionedLoad=false){
  const HASH='#andhara-update', API='/api/andhara-update/', POLL=60*1000;
  const buildPattern=/^(?:v5\.7\.0-rc\.\d+\.\d+|detail-r4\.\d+\.\d+)$/;
  const buildKey='andhara-ui-build';
  // The old index has a fixed script URL. After a successful update, the
  // version-aware loader requests a fresh URL instead of relying on that cache.
  const pageBuild=new URLSearchParams(location.search||'').get('andhara-build')||sessionStorage.getItem(buildKey)||'';
  const versioned=buildPattern.test(pageBuild);
  const scriptBuild=document.currentScript?.src?new URL(document.currentScript.src,location.href).searchParams.get('build'):'';
  if(versioned&&!skipVersionedLoad&&scriptBuild!==pageBuild){
    const fresh=document.createElement('script');
    fresh.src='/update-link.js?build='+encodeURIComponent(pageBuild);
    fresh.onerror=()=>boot(true);
    document.head.append(fresh);
    return;
  }
  const runningPhases=new Set(['queued','checking','prepared','applying','restarting','rolling-back']);
  const token=()=>sessionStorage.getItem('auth_token')||'';
  const css=document.createElement('link');css.rel='stylesheet';css.href='/update.css?v='+encodeURIComponent(versioned?pageBuild:'auto-reload-1');document.head.append(css);
  if(document.documentElement){
    const extension=document.createElement('script');
    extension.src='/r4-mikrotik-ui.js?v='+encodeURIComponent(versioned?pageBuild:'mikrotik-pilot-2');
    document.head.append(extension);
  }
  let session='',status=null,allowed=false,checking=false,submitting=false,waiting=false,error='',last=0,view=null,outlet=null,scheduled=false,initialVersion='',requestedVersion='',reloading=false;
  const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
  const running=()=>waiting||submitting||runningPhases.has(status?.job?.phase);
  const opened=()=>location.hash===HASH&&allowed&&!!token();
  const pretty=v=>String(v||'—').replace(/^v5\.7\.0-rc\./,'V5.7 RC').replace(/^detail-r4\./,'Detail R4.');
  function setText(e,v){if(e&&e.textContent!==v)e.textContent=v}
  function icon(){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'22',height:'22',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
    const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d','M20 11a8 8 0 0 0-14-5L3 9m0 0V3m0 6h6m-5 4a8 8 0 0 0 14 5l3-3m0 0v6m0-6h-6');svg.append(p);return svg;
  }
  function resetSession(t){
    session=t;status=null;allowed=false;waiting=false;submitting=false;error='';last=0;initialVersion='';requestedVersion='';reloading=false;
  }
  async function api(path,options,t){
    const r=await fetch(API+path,{...options,headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(r.status===401||r.status===403){const e=Error('Sesi tidak valid atau bukan admin.');e.auth=true;throw e}
    let d;try{d=await r.json()}catch{throw Error('Respons panel tidak valid (HTTP '+r.status+').')}
    if(!r.ok)throw Error(d.message||'HTTP '+r.status);return d;
  }
  async function check(force=false){
    const t=token();if(t!==session)resetSession(t);
    if(!t||checking||submitting||reloading)return;
    checking=true;last=Date.now();render();sync();
    try{
      const d=await api('status'+(force?'?check=1':''),{},t);
      if(t!==token())return;
      if(typeof d.current!=='string')throw Error('Status versi tidak valid.');
      status=d;allowed=true;error='';if(!initialVersion)initialVersion=d.current;
      if(waiting&&d.job&&d.job.phase!=='idle')waiting=false;
      if(d.job?.phase==='failed')requestedVersion='';
      if(shouldReload(d,requestedVersion,opened()))void reloadDashboard(d.current);
    }catch(e){
      if(t!==token())return;
      if(e.auth&&!running()){allowed=false;status=null}
      error=running()?'Panel sedang dimulai ulang; menunggu koneksi…':e.message;
    }finally{checking=false;if(t!==token())resetSession(token());render();sync()}
  }
  async function install(){
    const release=status?.available,t=token();
    if(!release||!status.enabled||checking||running()||!t)return;
    if(!window.confirm('Pasang '+pretty(release.version)+'? Panel akan dimulai ulang sementara. Lanjutkan?'))return;
    submitting=true;error='';render();sync();
    try{
      await api('install',{method:'POST',body:JSON.stringify({version:release.version})},t);
      if(t!==token())return;waiting=true;requestedVersion=release.version;
      // Do not mistake a previous completed task for this new request.
      status={...status,job:{phase:'queued',message:'Pembaruan dijadwalkan. Jangan matikan server.'}};
    }catch(e){if(t===token())error=e.message}
    finally{submitting=false;render();sync();if(t===token()&&waiting)setTimeout(()=>check(),1200)}
  }
  function shouldReload(d,requested,inUpdateView){
    // Never reload for an old success, a failed/rolled-back job, or just a
    // version-file change during restart. Only reload the initiating view.
    return !!requested&&inUpdateView&&buildPattern.test(requested)&&d?.current===requested&&d?.job?.phase==='success'&&(!d.job.version||d.job.version===requested);
  }
  async function refreshShellCache(version){
    // Refresh the same-origin HTML and its static entrypoints before navigation.
    // No external URLs, APIs, credentials, or ONT requests are included.
    const put=new URL('/',location.origin);put.searchParams.set('andhara-build',version);
    const r=await fetch(put.href,{cache:'reload',signal:AbortSignal.timeout(7000)});
    if(!r.ok)return;
    const parsed=new DOMParser().parseFromString(await r.text(),'text/html');
    const urls=new Set();
    for(const e of parsed.querySelectorAll('script[src],link[rel="stylesheet"][href],link[rel="modulepreload"][href]')){
      try{
        const u=new URL(e.getAttribute('src')||e.getAttribute('href'),location.origin);
        if(u.origin===location.origin&&/^\/(?:assets\/)?[A-Za-z0-9_.-]+\.(?:js|mjs|css)$/.test(u.pathname)&&u.pathname!=='/update-link.js')urls.add(u.href);
      }catch{}
    }
    await Promise.allSettled([...urls].slice(0,16).map(async url=>{
      const response=await fetch(url,{cache:'reload',signal:AbortSignal.timeout(7000)});
      if(response.ok)await response.arrayBuffer();
    }));
  }
  async function reloadDashboard(version){
    if(reloading||!buildPattern.test(version||''))return;
    const t=token();reloading=true;render();
    try{sessionStorage.setItem(buildKey,version)}catch{}
    try{await refreshShellCache(version)}catch{}
    if(t!==token()){reloading=false;return}
    const url=new URL(location.href);
    url.searchParams.set('andhara-build',version);
    url.hash=HASH;
    // Replace rather than add a stale page to browser history.
    location.replace(url.href);
  }
  function makeView(){
    const v=el('div','andhara-update-view');v.id='andhara-update-view';
    v.innerHTML='<div class="au-heading"><div><h1>Pembaruan aplikasi</h1><p>Kelola versi AndharaACS dari GitHub.</p></div><button type="button" data-au="check" class="au-button au-outline">Cek pembaruan</button></div>'+
    '<div class="au-grid"><section class="au-card"><p class="au-muted">Versi terpasang</p><h2 data-au="current">Memuat…</h2><span class="au-pill" data-au="pill">Memeriksa</span></section>'+
    '<section class="au-card"><p class="au-muted">Versi terbaru</p><h2 data-au="latest">—</h2><p class="au-muted" data-au="channel"></p></section></div>'+
    '<section class="au-card"><h2 class="au-section-title">Status pembaruan</h2><p data-au="notice" role="status" aria-live="polite"></p><div data-au="job" class="au-job" hidden><p data-au="progress"></p><p data-au="when" class="au-muted"></p></div><button type="button" class="au-button" data-au="reload" hidden>Muat ulang dashboard</button></section>'+
    '<section class="au-card" data-au="release" hidden><h2 class="au-section-title">Pembaruan tersedia</h2><h3 data-au="version"></h3><p data-au="notes" class="au-notes"></p><a data-au="details" target="_blank" rel="noopener noreferrer">Lihat detail di GitHub</a><p class="au-callout">Panel akan dimulai ulang sementara. Jangan matikan server selama proses pembaruan.</p><button type="button" data-au="install" class="au-button">Perbarui sekarang</button></section>';
    v.querySelector('[data-au=check]').onclick=()=>check(true);
    v.querySelector('[data-au=install]').onclick=install;
    v.querySelector('[data-au=reload]').onclick=()=>reloadDashboard(status?.current);
    return v;
  }
  function render(){
    if(!view)return;
    const q=k=>view.querySelector('[data-au="'+k+'"]'),d=status,r=d?.available,j=d?.job,busy=running();
    setText(q('current'),pretty(d?.current));setText(q('latest'),d?.error||!d?.enabled?'—':pretty(r?.version||d?.current));
    setText(q('channel'),d?.current?.startsWith('detail-r4.')?'Detail R4':d?'Universal':'');
    const label=reloading?'Memuat ulang dashboard':busy?'Sedang memperbarui':error||d?.error?'Periksa koneksi':!d?'Memeriksa':!d.enabled?'Belum aktif':r?'Versi baru tersedia':'Sudah terbaru';
    setText(q('pill'),label);q('pill').dataset.kind=r&&!busy?'new':busy?'busy':(error||d?.error||!d?.enabled)?'warn':'ok';
    setText(q('notice'),reloading?'Pembaruan berhasil. Dashboard akan dimuat ulang otomatis…':error||(!d?'Memeriksa versi…':!d.enabled?'Update Manager belum diaktifkan.':busy?'Pembaruan sedang diproses.':d.error|| (r?'Versi baru tersedia. Anda dapat memasangnya dari halaman ini.':'Aplikasi sudah menggunakan versi terbaru yang tersedia.')));
    q('check').disabled=checking||busy||reloading;setText(q('check'),checking?'Memeriksa…':'Cek pembaruan');
    q('job').hidden=!j||j.phase==='idle';setText(q('progress'),j?.message||'');setText(q('when'),j?.time||'');
    q('release').hidden=!r||busy||!d?.enabled;setText(q('version'),pretty(r?.version));setText(q('notes'),r?.notes||'');
    // The only permitted external destination is the GitHub release returned by the server.
    const a=q('details');let safe=false;try{const u=new URL(r?.url||'');safe=u.origin==='https://github.com'&&u.pathname.startsWith('/anwar-BK/andharaacs-universal/releases/tag/');if(safe)a.href=u.href}catch{}if(!safe)a.removeAttribute('href');a.hidden=!safe;
    q('install').disabled=busy||checking||reloading;
    q('reload').hidden=reloading||!(j?.phase==='success'&&d?.current!==initialVersion&&!busy);
  }
  function findOutlet(){
    const root=document.getElementById('root');
    return root&&[...root.querySelectorAll('div.p-4.mx-auto')].find(e=>e.classList.contains('max-w-(--breakpoint-2xl)')&&e.classList.contains('md:p-6'));
  }
  function menu(nav,settings){
    const parent=settings.closest('li');if(!parent)return;
    let li=nav.querySelector('[data-andhara-update-menu]');
    if(!allowed||!token()){li?.remove();return}
    if(!li){
      li=el('li');li.dataset.andharaUpdateMenu='1';
      const link=el('a','menu-item menu-item-inactive');link.href=HASH;link.title='Pembaruan';link.setAttribute('aria-label','Pembaruan');
      const symbol=el('span','menu-item-icon-size menu-item-icon-inactive');symbol.append(icon());
      const label=el('span','menu-item-text','Pembaruan'),badge=el('span','au-menu-badge','BARU');badge.hidden=true;
      link.append(symbol,label,badge);li.append(link);parent.after(li);
      link.addEventListener('click',()=>{
        // The native sidebar closes when its mobile backdrop is clicked.
        document.querySelector('#root .fixed.inset-0.z-40.lg\\:hidden')?.click();
        if(location.hash===HASH){sync();window.scrollTo({top:0})}
        if(!checking)void check(true);
      });
    }
    const link=li.firstElementChild,symbol=link.firstElementChild,label=link.querySelector('.menu-item-text'),badge=link.querySelector('.au-menu-badge');
    const open=opened(),compact=!settings.querySelector('.menu-item-text'),hasNew=!!status?.available&&!running();
    link.classList.toggle('menu-item-active',open);link.classList.toggle('menu-item-inactive',!open);
    symbol.classList.toggle('menu-item-icon-active',open);symbol.classList.toggle('menu-item-icon-inactive',!open);
    link.classList.toggle('au-menu-compact',compact);label.hidden=compact;badge.hidden=!hasNew;
    const name=hasNew?'Pembaruan – versi baru tersedia':'Pembaruan';
    link.setAttribute('aria-label',name);link.title=name;if(open)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  }
  // Preserve React's text nodes and handlers. Only translate the specific Huawei card.
  function replaceText(e,from,to){
    if(!e||from===to)return;
    for(const n of e.childNodes)if(n.nodeType===Node.TEXT_NODE&&n.nodeValue===from)n.nodeValue=to;
  }
  // Style the original React action as a switch; do not replace its click handler
  // or bypass the server's verification, expected-value check, or busy/disabled state.
  function polishLan(){
    for(const h of document.querySelectorAll('#root section h2')){
      if(!['Port LAN · Layer 3 Huawei','Port LAN Huawei','Open Port LAN Huawei'].includes(h.textContent))continue;
      const card=h.closest('section');if(!card)continue;
      card.dataset.andharaLan='1';
      replaceText(h,'Port LAN · Layer 3 Huawei','Open Port LAN Huawei');
      replaceText(h,'Port LAN Huawei','Open Port LAN Huawei');
      const subtitle='ON = dicentang pada modem (mode Router). OFF = tidak dicentang (mode Bridge). Bukan status kabel atau sakelar port fisik.';
      replaceText(h.nextElementSibling,'Mode per port dari parameter ONT, bukan status kabel.',subtitle);
      replaceText(h.nextElementSibling,'Router: mode routing ONT. Bridge: mode penerusan koneksi. Pengaturan WAN menentukan hasilnya; ini bukan status kabel.',subtitle);
      const body=card.children[1];if(!body)continue;body.dataset.lanGrid='1';
      for(const row of body.children){
        const name=row.firstElementChild?.firstElementChild;
        if(!/^LAN [1-9][0-9]*$/.test(name?.textContent||''))continue;
        row.dataset.lanPort='1';
        const actions=row.children[1];if(!actions)continue;
        const badge=actions.firstElementChild;
        if(badge?.tagName!=='SPAN')continue;
        const mode=['Layer 3','Router','ON'].includes(badge.textContent)?'on':['Layer 2','Bridge','OFF'].includes(badge.textContent)?'off':'unknown';
        const known=mode!=='unknown',on=mode==='on';
        if(known)replaceText(badge,badge.textContent,on?'ON':'OFF');
        badge.dataset.lanMode=mode;
        const buttons=actions.querySelectorAll('button');
        row.dataset.lanHasSwitch=String(known&&buttons.length>0);
        for(const b of buttons){
          if(!known){
            delete b.dataset.lanSwitch; b.removeAttribute('role');b.removeAttribute('aria-checked');b.removeAttribute('aria-label');
            continue;
          }
          b.dataset.lanSwitch=mode;
          // Value comes exclusively from the last verified/read ONT parameter.
          // Keep "Memproses…" visible and let React own the native disabled state.
          if(['Ubah ke Layer 2','Ubah ke Layer 3','Ubah ke Bridge','Ubah ke Router','ON','OFF'].includes(b.textContent))
            replaceText(b,b.textContent,on?'ON':'OFF');
          b.setAttribute('role','switch');
          b.setAttribute('aria-checked',String(on));
          b.setAttribute('aria-label',name.textContent+' mode Router');
          b.title=on?'Ubah ke OFF (mode Bridge)':'Ubah ke ON (mode Router)';
        }
      }
      for(const b of card.children[0]?.querySelectorAll('button')||[]){
        replaceText(b,'Baca cache','Data tersimpan');replaceText(b,'Segarkan LAN','Segarkan');
      }
    }
  }
  const nativeConfirm=window.confirm.bind(window);
  window.confirm=message=>nativeConfirm(typeof message==='string'&&/^Ubah LAN \d+ ke Layer [23]\? Koneksi perangkat di port ini bisa terputus\. Lanjutkan\?$/.test(message)?message.replace('Layer 3','ON (mode Router)').replace('Layer 2','OFF (mode Bridge)'):message);
  function sync(){
    if(session!==token())resetSession(token());
    for(const nav of document.querySelectorAll('#root aside nav')){
      const settings=nav.querySelector('a[href="/settings"]');if(settings)menu(nav,settings);
    }
    const next=findOutlet();
    if(outlet&&outlet!==next){delete outlet.dataset.andharaUpdateOpen;view?.remove()}
    outlet=next||null;
    if(opened()&&outlet){
      if(!view)view=makeView();
      if(view.parentNode!==outlet)outlet.append(view);
      outlet.dataset.andharaUpdateOpen='1';document.getElementById('root').dataset.andharaUpdateOpen='1';render();
    }else{
      if(outlet)delete outlet.dataset.andharaUpdateOpen;
      view?.remove();const root=document.getElementById('root');if(root)delete root.dataset.andharaUpdateOpen;
    }
    polishLan();
    if(status?.current){
      const current=pretty(status.current);
      for(const p of document.querySelectorAll('#root aside p')){
        if(/^Aurora Teal • (?:V5\.7 RC\d+(?:\.\d+)?|Detail R4(?:\.\d+)*)$/.test(p.textContent)){
          replaceText(p,p.textContent,'Aurora Teal • '+current);
        }
      }
    }
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;sync()})}}
  // Observe only structure/text changes, not our own style or data attributes.
  new MutationObserver(schedule).observe(document.getElementById('root')||document.body,{subtree:true,childList:true,characterData:true});
  window.addEventListener('hashchange',()=>{sync();if(opened()){window.scrollTo({top:0});if(!checking)void check(true)}});
  window.addEventListener('popstate',schedule);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token()&&(Date.now()-last>=POLL||!allowed))void check(true)});
  setInterval(()=>{
    if(session!==token()){resetSession(token());sync()}
    if(!token()||reloading||document.hidden&&!running())return;
    if(running())void check();
    else if(Date.now()-last>=(allowed?POLL:30000))void check(true);
  },3000);
  sync();void check(true);
})();
