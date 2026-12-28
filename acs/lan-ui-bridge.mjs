// Insert a scoped React card into the existing detail view without replacing the shipped bundle.
const UI=String.raw`function andharaLanLayer3RC12({deviceId}){
 const [data,setData]=Y.useState(null),[message,setMessage]=Y.useState(""),[error,setError]=Y.useState(false),[busy,setBusy]=Y.useState(""),[needsCheck,setNeedsCheck]=Y.useState(false),lock=Y.useRef(false),epoch=Y.useRef(0);
 const route="/api/andhara-lan/"+encodeURIComponent(deviceId);
 async function api(op,body){
  const token=sessionStorage.getItem("auth_token");if(!token)throw Error("Login diperlukan.");
  const response=await fetch(route+(op?"/"+op:""),{method:op?"POST":"GET",headers:{Authorization:"Bearer "+token,...(op?{"Content-Type":"application/json"}:{})},...(op?{body:JSON.stringify(body||{})}:{}),cache:"no-store",signal:AbortSignal.timeout(45000)});
  let result;try{result=await response.json()}catch{throw Error("Respons panel tidak valid (HTTP "+response.status+").")}
  if(!response.ok||!result.success)throw Error(result.message||"HTTP "+response.status);
  if(token!==sessionStorage.getItem("auth_token"))throw Error("Sesi berubah. Silakan masuk kembali.");
  return result;
 }
 Y.useEffect(()=>{let live=true;epoch.current++;setData(null);setMessage("");setError(false);setNeedsCheck(false);api("").then(d=>{if(live)setData(d)}).catch(e=>{if(live){setMessage(e.message);setError(true)}});return()=>{live=false;epoch.current++}},[deviceId]);
 async function action(op,body){
  if(lock.current)return;const stamp=epoch.current;lock.current=true;setBusy(op||"status");setError(false);setMessage("");
  try{const d=await api(op,body);if(stamp!==epoch.current)return;setData(d);setNeedsCheck(false);setMessage(d.message||"Status konfigurasi dibaca dari cache ACS.");}
  catch(e){if(stamp===epoch.current){setError(true);setNeedsCheck(true);setMessage(e.message)}}
  finally{lock.current=false;if(stamp===epoch.current)setBusy("")}
 }
 function change(p){if(!p.writable||needsCheck||busy)return;const enabled=!p.value;const target=enabled?"Layer 3":"Layer 2";if(!window.confirm("Ubah LAN "+p.port+" ke "+target+"? Koneksi perangkat di port ini bisa terputus. Lanjutkan?"))return;void action("set",{port:p.port,enabled,expected:p.value,confirmed:true})}
 const button=(label,onClick,disabled)=>s.jsx("button",{type:"button",disabled:!!disabled,onClick,className:"px-3 py-2 rounded-lg text-sm font-semibold border border-teal-600 text-teal-700 dark:text-teal-300 disabled:opacity-40 disabled:cursor-not-allowed",children:label});
 if(data&&!data.candidate)return null;
 if(!data&&!message)return null;
 const fmt=t=>t?new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(t)+" WIB":"Belum terbaca";
 return s.jsxs("section",{className:"rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden",children:[s.jsxs("div",{className:"flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-200 dark:border-gray-700",children:[s.jsxs("div",{children:[s.jsx("h2",{className:"text-base font-bold text-gray-900 dark:text-white",children:"Port LAN · Layer 3 Huawei"}),s.jsx("p",{className:"text-xs text-gray-500 dark:text-gray-400 mt-1",children:"Mode per port dari parameter ONT, bukan status kabel."})]}),s.jsxs("div",{className:"flex flex-wrap items-center gap-2",children:[button(busy==="status"?"Memuat…":"Baca cache",()=>void action(""),busy),button(busy==="refresh"?"Menyegarkan…":"Segarkan LAN",()=>void action("refresh",{}),busy||!data?.canRefresh)]})]}),s.jsxs("div",{className:"p-4 space-y-2",children:[data&&!data.ports.length?s.jsx("p",{className:"text-sm text-gray-500",children:"Port belum terbaca. Segarkan LAN untuk mencari parameter yang didukung."}):null,...(data?.ports||[]).map(p=>s.jsxs("div",{className:"flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-700 p-3",children:[s.jsxs("div",{children:[s.jsx("div",{className:"font-medium text-gray-900 dark:text-white",children:"LAN "+p.port}),s.jsx("div",{className:"text-xs text-gray-500",children:fmt(p.updatedAt)})]}),s.jsxs("div",{className:"flex flex-wrap gap-2 items-center",children:[s.jsx("span",{className:"px-2 py-1 rounded-lg text-sm font-medium "+(!p.available?"bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300":p.value?"bg-emerald-100 text-emerald-800":"bg-blue-100 text-blue-800"),children:!p.available?"Belum terbaca":p.value?"Layer 3":"Layer 2"}),p.available&&!p.writable?s.jsx("span",{className:"text-xs text-gray-500",children:"Hanya baca"}):null,p.writable?button(busy==="set"?"Memproses…":p.value?"Ubah ke Layer 2":"Ubah ke Layer 3",()=>change(p),busy||needsCheck):null]})]},p.port)),message?s.jsx("p",{role:"status",className:"text-sm "+(error?"text-red-600 dark:text-red-400":"text-teal-700 dark:text-teal-300"),children:message}):null,needsCheck?s.jsx("p",{className:"text-xs text-gray-500",children:"Baca cache atau segarkan sebelum mengubah lagi."}):null]})]});
}`;
const anchor='s.jsx("div",{className:"p-4",children:s.jsx(dw,{deviceId:e,tags:oe,onTagsUpdated:$})})]}),';
export function patchLanBundle(source){
 if(source.includes('function andharaLanLayer3RC12('))return source;
 if(source.split('function andhara569NewRows(v){').length!==2||source.split(anchor).length!==2)throw Error('Bundle detail RC11 tidak dikenali.');
 return source.replace('function andhara569NewRows(v){',UI+'\nfunction andhara569NewRows(v){').replace(anchor,anchor+'s.jsx(andharaLanLayer3RC12,{deviceId:e,key:e}),').replace('Aurora Teal • V5.7 RC11','Aurora Teal • V5.7 RC12');
}
