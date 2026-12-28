#!/usr/bin/env bash
# ANDHARAACS RC12.1: LAN + Update Manager; update panel files only.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2;exit 1; }
mode=apply
service=''
requested=''
case "${1:-}" in
 --validate-source) [[ $# == 2 ]]||die 'Gunakan --validate-source DIR';mode=validate;requested=$(realpath "$2");;
 --service) [[ $# == 2 && $2 =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||die 'Gunakan --service nama.service';service=$2;;
 '') :;;
 *) die 'Gunakan tanpa argumen atau --service nama.service';;
esac
tmp=$(mktemp -d)
files=(zak-v53-safety.mjs public/index.html public/assets/index-BIwpXSQ6.js andhara-lan-layer3.mjs lan-ui-bridge.mjs server.js update-manager.mjs update-version.json updater/protocol.mjs public/update-link.js public/update.html public/update-ui.js public/update.css)
backup=''
stopped=0
touched=0
copy_atomic(){
 local f=$1 dest=$2 ref=$3 staged
 [[ -f $f && ! -L $f && ! -L $dest && -f $ref && ! -L $ref ]]||return 1
 staged=$(mktemp "$(dirname "$dest")/.andhara-rc12.XXXXXXXX")||return 1
 if ! cp -- "$f" "$staged"||! chmod --reference="$ref" "$staged"||! chown --reference="$ref" "$staged"||! mv -T -- "$staged" "$dest";then rm -f -- "$staged";return 1;fi
}
restore(){
 local p
 for p in "${files[@]}";do
  if [[ -f $backup/$p ]];then copy_atomic "$backup/$p" "$app/$p" "$backup/$p"||return 1
  else rm -f -- "$app/$p"||return 1;fi
 done
 rmdir "$app/updater" 2>/dev/null || true
}
cleanup(){
 local rc=$?
 trap - EXIT
 if ((stopped));then
  if ((touched));then
   echo 'Upgrade gagal; memulihkan source panel dari backup.' >&2
   systemctl stop "$service" || true
   restore || { printf 'Rollback belum berhasil. Backup: %s\n' "$backup" >&2;rm -rf "$tmp";exit 1; }
  fi
  systemctl start "$service" || printf 'Panel sebelumnya belum berhasil dimulai. Backup: %s\n' "$backup" >&2
 fi
 rm -rf "$tmp";exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
base64 -d <<'ANDHARA_RC12_PAYLOAD' | tar -xz --no-same-owner -C "$tmp"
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
+Hn8PH4eP4+fx8/j5/Hz+c//A0uBKVkA8AAA
ANDHARA_RC12_PAYLOAD
(cd "$tmp" && sha256sum -c SHA256SUMS)
source_dir(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value) || return 1
 [[ $wd == /* && $wd != / && -d $wd && -f $wd/zak-v53-safety.mjs && -f $wd/server.js && -f $wd/universal-engine.mjs && -f $wd/public/assets/index-BIwpXSQ6.js ]]||return 1
 realpath "$wd"
}
prepare(){
 mkdir -p "$tmp/staged"
 "$nodebin" "$tmp/tools/prepare-lan-rc12.mjs" "$app" "$tmp/staged"
 "$nodebin" "$tmp/tools/prepare-update-rc12.1.mjs" "$app" "$tmp/staged"
 for p in "${files[@]}";do
  if [[ $p == *.js || $p == *.mjs ]];then "$nodebin" --check "$tmp/staged/$p";fi
 done
}
if [[ $mode == validate ]];then
 app=$requested;nodebin=$(command -v node)||die 'Node tidak ditemukan'
 prepare
 echo 'Validasi berhasil. Tidak ada perubahan.'
 exit 0
fi
[[ $EUID == 0 ]]||die 'Jalankan dengan sudo bash.'
exec 9>/run/lock/andharaacs-rc12.lock
flock -n 9||die 'Upgrade RC12 lain sedang berlangsung.'
if [[ -z $service ]];then
 candidates=()
 while read -r unit _;do
  [[ $unit =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||continue
  if source_dir "$unit" >/dev/null 2>&1;then candidates+=("$unit");fi
 done < <(systemctl list-units --type=service --state=running --no-legend --plain)
 ((${#candidates[@]}==1))||die "Tidak ditemukan tepat satu panel aktif. Pilih --service nama.service. Kandidat: ${candidates[*]}"
 service=${candidates[0]}
fi
systemctl is-active --quiet "$service"||die 'Panel tidak aktif.'
app=$(source_dir "$service")||die 'Service bukan panel AndharaACS yang didukung.'
pid=$(systemctl show "$service" -p MainPID --value)
[[ $pid =~ ^[1-9][0-9]*$ ]]||die 'PID panel tidak valid.'
nodebin=$(readlink -f "/proc/$pid/exe")
[[ -x $nodebin && $(basename "$nodebin") == node* ]]||die 'Runtime Node panel tidak dikenali.'
[[ -f $app/.env && ! -L $app/.env ]]||die 'Setup panel belum selesai.'
prepare
for p in "${files[@]}";do
 [[ ! -L $app/$p ]]||die "Symlink tidak diizinkan: $p"
done
# Verify the live local service matches this panel; do not restart/reconfigure its engine.
mapfile -t ports < <(ss -H -ltnp 2>/dev/null | awk -v needle="pid=$pid," 'index($0,needle){a=$4;sub(/^.*:/,"",a);if(a~/^[0-9]+$/)print a}' | sort -u)
panel=''
for port in "${ports[@]}";do
 for host in 127.0.0.1 '[::1]';do
  u="http://$host:$port"
  if curl --noproxy '*' -fsS --max-time 4 "$u/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'Aurora Teal • V5.7 RC' "$tmp/served";then panel=$u;break 2;fi
 done
done
[[ -n $panel ]]||die 'Panel lokal tidak dapat diverifikasi. Tidak ada perubahan.'
account=$(systemctl show "$service" -p User --value)
[[ -n $account && $(id -u "$account") != 0 ]]||die 'Updater hanya mendukung panel systemd non-root.'
[[ $panel =~ ^http://127\.0\.0\.1:([0-9]+)$ ]]||die 'Updater perlu listener IPv4 lokal.'
port=${BASH_REMATCH[1]}
[[ ! -e $app/updater && ! -L $app/updater && ! -e $app/.andhara-update ]]||die 'Updater sudah ada atau direktori konflik.'
echo "Panel: $service ($panel)"
install -d -m 0700 /var/backups/andharaacs-rc12
backup=$(mktemp -d /var/backups/andharaacs-rc12/backup-XXXXXXXX)
echo 'Source panel saja yang diubah; database, lisensi, konfigurasi engine dan ONT tetap utuh.'
stopped=1
systemctl stop "$service"
# Re-check the files under the same installed version, after service stop.
prepare
for p in "${files[@]}";do
 if [[ -e $app/$p ]];then mkdir -p "$backup/$(dirname "$p")";cp -a -- "$app/$p" "$backup/$p";fi
done
touched=1
install -d -m 0700 -o "$account" "$app/updater"
for p in "${files[@]}";do
 ref="$app/server.js";[[ ! -f $app/$p ]]||ref="$app/$p"
 copy_atomic "$tmp/staged/$p" "$app/$p" "$ref"||die "Gagal memperbarui $p"
done
systemctl start "$service"
ready=0
for ((i=0;i<50;i++));do
 if systemctl is-active --quiet "$service" && curl --noproxy '*' -fsS --max-time 4 "$panel/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'function andharaLanLayer3RC12(' "$tmp/served" && grep -qF 'Aurora Teal • V5.7 RC12' "$tmp/served";then
  http=$(curl --noproxy '*' -sS --max-time 4 -o "$tmp/health.json" -w '%{http_code}' "$panel/api/andhara-lan/rc12-health-no-auth" 2>/dev/null||true)
  if [[ $http == 401 || $http == 402 || $http == 403 ]] && curl --noproxy '*' -fsS --max-time 4 "$panel/index.html?verify=$RANDOM" -o "$tmp/index" 2>/dev/null && grep -qF 'v=5.7-rc12.1-update' "$tmp/index";then ready=1;break;fi
 fi
 sleep 1
done
((ready))||die 'Panel hasil upgrade belum sehat; rollback otomatis.'
curl --noproxy '*' -fsS --max-time 5 "$panel/api/andhara-update/health" | "$nodebin" -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const d=JSON.parse(s);if(!d.ok||d.version!=="v5.7.0-rc.12.1")process.exit(1)})' || die 'Endpoint updater belum sehat.' 
# Enable the narrowly scoped restart broker only after the updated panel passes health.
bash "$tmp/updater/bootstrap.sh" "$app" "$service" "$account" "$nodebin" "$port" || die 'Bootstrap updater gagal; source panel dipulihkan.'
stopped=0
echo 'ANDHARAACS V5.7 RC12.1 BERHASIL. Ctrl+F5, buka Pembaruan di kiri bawah.' 
echo "Backup source: $backup"
