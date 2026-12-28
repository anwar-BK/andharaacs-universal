'use strict';
(()=>{const $=id=>document.getElementById(id),token=sessionStorage.getItem('auth_token');if(!token){location.replace('/');return}
let available=null,busy=false,installing=false;
async function api(path,opts={}){const res=await fetch('/api/andhara-update/'+path,{...opts,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000)});if(res.status===401||res.status===403){if(installing)throw Error('Sesi login perlu diperbarui');location.replace('/');throw Error('Login diperlukan')}const d=await res.json();if(!res.ok)throw Error(d.message||'HTTP '+res.status);return d}
async function refresh(force=false){if(busy)return;busy=true;$('check').disabled=true;try{const d=await api('status'+(force?'?check=1':''));$('current').textContent=d.current;
 const running=['queued','checking','prepared','applying','restarting','rolling-back'].includes(d.job?.phase);installing=running;
 $('notice').textContent=!d.enabled?'Update Manager belum diaktifkan.':d.error|| (running?'Pembaruan sedang diproses.':d.available?'Pembaruan baru tersedia.':'Aplikasi sudah menggunakan versi terbaru yang tersedia.');
 available=d.available;$('release').hidden=!available||running;if(available){$('version').textContent=available.version;$('notes').textContent=available.notes;$('details').href=available.url}
 $('job').hidden=!d.job||d.job.phase==='idle';$('progress').textContent=d.job?.message||'';$('when').textContent=d.job?.time||'';$('install').disabled=running;
 }catch(e){$('notice').textContent=installing?'Panel sedang dimulai ulang; menunggu koneksi…':e.message;}finally{busy=false;$('check').disabled=false}}
$('check').onclick=()=>refresh(true);$('install').onclick=async()=>{if(!available||installing||!confirm('Pasang '+available.version+'? Panel akan dimulai ulang sementara.'))return;
 installing=true;$('install').disabled=true;try{await api('install',{method:'POST',body:JSON.stringify({version:available.version})});$('notice').textContent='Pembaruan dijadwalkan.';$('release').hidden=true;setTimeout(()=>refresh(),1200)}catch(e){$('notice').textContent=e.message;installing=false;$('install').disabled=false}};
refresh();setInterval(()=>{if(installing)refresh()},3000);})();
