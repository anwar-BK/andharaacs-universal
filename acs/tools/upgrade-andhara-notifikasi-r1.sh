#!/usr/bin/env bash
# ANDHARAACS Notification R1 — preserve Ping FIX3, record per-admin reads.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2; exit 1; }
script=$(realpath "$0");tmp=''
trap '[[ -z $tmp ]] || rm -rf -- "$tmp"' EXIT
base=/var/backups/andharaacs-notification-r1
modified=(server.js public/index.html public/assets/index-BIwpXSQ6.js)
added=(notification-read.mjs)
all=("${modified[@]}" "${added[@]}")
unpack(){
 tmp=$(mktemp -d)
 awk '/^__ANDHARA_PAYLOAD_BELOW__$/ {p=1;next} p' "$script" | base64 -d | tar -xz --no-same-owner -C "$tmp"
 (cd "$tmp" && sha256sum -c PAYLOAD.sha256)
}
usage(){ cat <<'TXT'
ANDHARAACS Notification R1 (R4 + Ping FIX3)
  bash upgrade-andhara-notifikasi-r1.sh --panel-url http://IP-PANEL:1998
  bash upgrade-andhara-notifikasi-r1.sh --rollback /var/backups/andharaacs-notification-r1/BACKUP
TXT
}
check_source(){
 local app=$1 f
 [[ -d $app && -f $app/package.json && -d $app/public/assets && ! -L $app/public && ! -L $app/public/assets ]] || return 1
 for f in "${modified[@]}" ont-ping.mjs public/andhara-ping-ui.js public/andhara-ping-ui.css;do [[ -f $app/$f && ! -L $app/$f ]]||return 1;done
 node "$tmp/prepare.mjs" "$app" "$tmp/staged"
}
valid_service(){
 [[ $1 =~ ^[a-zA-Z0-9_.@-]+\.service$ && $1 =~ [Aa][Cc][Ss] && $1 =~ [Pp][Aa][Nn][Ee][Ll] && ! $1 =~ (cwmp|mongo|nbi|genieacs-fs) ]] || die 'Bukan service panel.'
 [[ $(systemctl show "$1" -p LoadState --value) == loaded ]] || die 'Service tidak ditemukan.'
}
resolve_app(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value)
 [[ $wd == /* && $wd != / && -d $wd ]] || return 1
 realpath "$wd"
}
atomic_copy(){
 local from=$1 to=$2 ref=$3 new
 [[ -f $from && ! -L $from && ! -L $to && -f $ref && ! -L $ref ]] || return 1
 new=$(mktemp "$(dirname "$to")/.andhara-notification.XXXXXX") || return 1
 if ! cat "$from" > "$new" || ! chmod --reference="$ref" "$new" || ! chown --reference="$ref" "$new" || ! mv -f -- "$new" "$to";then rm -f -- "$new";return 1;fi
}
# Select a working HTTP origin BEFORE changing the source. Its bundle must match
# the active panel's physical asset, so a different site/port cannot pass.
fetch_asset(){
 local url=$1 asset=$2 target=$3
 curl --noproxy '*' -fsS --compressed --max-time 4 -H 'Cache-Control: no-cache' "$url/$asset?andhara_health=$$-$RANDOM" -o "$target"
}
valid_url(){
 node -e 'try{let u=new URL(process.argv[1]);if(u.protocol!=="http:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash)process.exit(1);console.log(u.origin)}catch{process.exit(1)}' "$1"
}
verify_asset(){
 fetch_asset "$1" "$2" "$tmp/served" 2>/dev/null && cmp -s "$tmp/served" "$3"
}
discover_panel(){
 local pid port addr url
 local -a candidates=()
 if [[ -n ${requested_url:-} ]];then candidates+=("$(valid_url "$requested_url")")||return 1;fi
 pid=$(systemctl show "$service" -p MainPID --value)
 if command -v ss >/dev/null && [[ $pid =~ ^[1-9][0-9]*$ ]];then
  while read -r addr;do
   port=${addr##*:};[[ $port =~ ^[0-9]+$ ]]||continue
   candidates+=("http://127.0.0.1:$port" "http://[::1]:$port")
  done < <(ss -H -ltnp 2>/dev/null | awk -v needle="pid=$pid," 'index($0,needle){print $4}')
 fi
 port=$(node -e 'const fs=require("fs");try{const m=fs.readFileSync(process.argv[1]+"/.env","utf8").match(/^PORT\s*=\s*["\x27]?(\d+)/m);if(m)console.log(m[1]);}catch{}' "$app")
 if [[ $port =~ ^[0-9]+$ ]];then candidates+=("http://127.0.0.1:$port");fi
 candidates+=("http://127.0.0.1:1997" "http://127.0.0.1:1998" "http://127.0.0.1:1945")
 local -A tried=()
 for url in "${candidates[@]}";do
  [[ -n $url && ! ${tried[$url]+set} ]]||continue
  tried[$url]=1
  if verify_asset "$url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js";then panel_url=$url;echo "Panel terverifikasi sebelum upgrade: $panel_url";return 0;fi
 done
 return 1
}
verify_panel(){
 local code
 verify_asset "$panel_url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js"||return 1
 verify_asset "$panel_url" andhara-ping-ui.js "$app/public/andhara-ping-ui.js"||return 1
 verify_asset "$panel_url" andhara-ping-ui.css "$app/public/andhara-ping-ui.css"||return 1
 verify_asset "$panel_url" index.html "$app/public/index.html"||return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/ping-api-health.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST --data '{"ids":["test-health-no-auth"]}' "$panel_url/api/andhara-ping/batch" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]] || return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/notification-api-health.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST --data '{"events":[]}' "$panel_url/api/andhara-notifications/read" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]]
}
start_panel(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75)) pid
 echo "Menunggu panel siap (maksimal 75 detik): $panel_url"
 while (( SECONDS < end ));do
  pid=$(systemctl show "$service" -p MainPID --value)
  if systemctl is-active --quiet "$service" && [[ $pid =~ ^[1-9][0-9]*$ ]] && verify_panel;then
   echo "Panel, API Ping, dan autentikasi notifikasi terverifikasi.";return 0
  fi
  sleep 2
 done
 echo "Panel/API belum siap: $panel_url" >&2
 journalctl -u "$service" -n 20 --no-pager >&2 || true
 return 1
}
restore(){
 local f
 for f in "${modified[@]}";do atomic_copy "$backup/original/$f" "$app/$f" "$backup/original/$f"||return 1;done
 for f in "${added[@]}";do [[ ! -L $app/$f ]]||return 1;rm -f -- "$app/$f"||return 1;done
 (cd "$app" && sha256sum -c "$backup/original.sha256")
}
restart_original(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75))
 while (( SECONDS < end ));do
  if systemctl is-active --quiet "$service" && verify_asset "$panel_url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js" && verify_asset "$panel_url" index.html "$app/public/index.html";then return 0;fi
  sleep 2
 done
 return 1
}
[[ $# -gt 0 ]] || { usage;exit 1; }
if [[ $1 == --help ]];then usage;exit 0;fi
for bin in node sha256sum tar base64 realpath;do command -v "$bin" >/dev/null||die "Dependency: $bin";done
node -e 'if(Number(process.versions.node.split(".")[0])<18)process.exit(1)'||die 'Node.js >=18 diperlukan.'
unpack
if [[ $1 == --validate-source ]];then
 [[ $# == 2 ]]||die 'Format --validate-source PATH';check_source "$(realpath "$2")"||die 'Panel tidak kompatibel.';exit 0
fi
[[ $EUID -eq 0 ]]||die 'Jalankan sebagai root.'
for bin in systemctl curl flock cmp;do command -v "$bin" >/dev/null||die "Dependency: $bin";done
exec 9>/run/lock/andharaacs-detail-pilot.lock;flock -n 9||die 'Installer lain sedang berjalan.'
if [[ $1 == --rollback ]];then
 [[ $# == 2 ]]||die 'Tentukan path backup.'
 backup=$(realpath "$2")
 [[ $backup == "$base/"* && -f $backup/app && -f $backup/service && -f $backup/panel-url ]]||die 'Backup tidak valid.'
 app=$(cat "$backup/app");service=$(cat "$backup/service");panel_url=$(valid_url "$(cat "$backup/panel-url")")||die 'Backup URL tidak valid.'
 valid_service "$service";[[ $(resolve_app "$service") == "$app" ]]||die 'Path panel berbeda.'
 (cd "$app" && sha256sum -c "$backup/installed.sha256")||die 'File telah diubah; rollback otomatis ditolak.'
 (cd "$backup/original" && sha256sum -c "$backup/original.sha256")||die 'Backup tidak utuh.'
 systemctl stop "$service"||die 'Panel tidak dapat dihentikan.'
 restore && restart_original||die "Pemulihan belum selesai: $backup"
 echo 'Rollback selesai.';exit 0
fi
[[ $# == 2 && $1 == --panel-url ]]||die 'Gunakan --panel-url URL'
requested_url=$(valid_url "$2")||die 'Panel URL harus berupa origin HTTP.'
service=zakandhra-acs-test2-panel.service
if ! systemctl is-active --quiet "$service";then
 candidates=()
 while read -r unit _;do
  [[ $unit =~ ^[a-zA-Z0-9_.@-]+\.service$ && $unit =~ [Aa][Cc][Ss] && $unit =~ [Pp][Aa][Nn][Ee][Ll] && ! $unit =~ (cwmp|mongo|nbi|genieacs-fs) ]]||continue
  wd=$(resolve_app "$unit")||continue
  if check_source "$wd" >/dev/null 2>&1;then candidates+=("$unit");fi
 done < <(systemctl list-units --type=service --state=running --plain --no-legend --no-pager)
 [[ ${#candidates[@]} == 1 ]]||die 'Tidak ditemukan tepat satu panel R4 aktif. Tidak ada perubahan.'
 service=${candidates[0]}
fi
valid_service "$service";app=$(resolve_app "$service")||die 'WorkingDirectory tidak valid.'
check_source "$app"||die 'Source berbeda atau notifikasi sudah terpasang. Tidak ada perubahan.'
discover_panel||die 'Tidak menemukan URL HTTP yang menyajikan bundle panel asli. Tidak ada restart/perubahan.'
install -d -m 0700 "$base";backup=$(mktemp -d "$base/backup-$(date +%Y%m%d-%H%M%S)-XXXXXX")
printf '%s\n' "$app" > "$backup/app";printf '%s\n' "$service" > "$backup/service";printf '%s\n' "$panel_url" > "$backup/panel-url"
for f in "${modified[@]}";do mkdir -p "$backup/original/$(dirname "$f")";cp -a "$app/$f" "$backup/original/$f";done
(cd "$backup/original" && sha256sum "${modified[@]}") > "$backup/original.sha256"
(cd "$tmp/staged" && sha256sum "${all[@]}") > "$backup/installed.sha256"
(cd "$app" && sha256sum -c "$backup/original.sha256")||die 'Source berubah selama persiapan.'
[[ ! -e $app/notification-read.mjs && ! -L $app/notification-read.mjs ]]||die 'Modul sudah ada. Tidak ada perubahan.'
systemctl stop "$service"||die 'Gagal menghentikan panel.'
rollback_failure(){ trap - INT TERM;systemctl stop "$service"||true;restore && restart_original||die "Pemulihan gagal: $backup";die 'Upgrade gagal. Source asli sudah dipulihkan.'; }
trap rollback_failure INT TERM
for f in "${modified[@]}";do atomic_copy "$tmp/staged/$f" "$app/$f" "$app/$f"||rollback_failure;done
for f in "${added[@]}";do atomic_copy "$tmp/staged/$f" "$app/$f" "$app/server.js"||rollback_failure;done
(cd "$app" && sha256sum -c "$backup/installed.sha256")||rollback_failure
start_panel||rollback_failure
trap - INT TERM
echo 'NOTIFIKASI R1 AKTIF. Tekan Ctrl+F5, lalu buka lonceng notifikasi.'
echo 'Hanya panel direstart. Tidak ada task TR-069 dan tidak ada perubahan ONT.'
echo "Riwayat ONT, scope ping, dan database GenieACS tidak diubah. Status baca tersimpan di SQLite panel."
echo "Backup: $backup"
echo "Rollback: bash $script --rollback $backup"
exit 0
__ANDHARA_PAYLOAD_BELOW__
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
