#!/usr/bin/env bash
# ANDHARAACS INTERNAL DETAIL R4.1: upgrade installed R4 only; no license/engine changes.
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
files=(zak-v53-safety.mjs public/index.html public/assets/index-BIwpXSQ6.js andhara-r4-engine.mjs andhara-r4-lan-layer3.mjs server.js update-manager.mjs update-version.json updater/protocol.mjs public/update-link.js public/update.html public/update-ui.js public/update.css)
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
O7z2APAAAA==
ANDHARA_RC12_PAYLOAD
(cd "$tmp" && sha256sum -c SHA256SUMS)
source_dir(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value) || return 1
 [[ $wd == /* && $wd != / && -d $wd && -f $wd/zak-v53-safety.mjs && -f $wd/server.js && -f $wd/andhara-detail-management.mjs && -f $wd/zak-v542-monitor.mjs && -f $wd/public/assets/index-BIwpXSQ6.js ]]||return 1
 realpath "$wd"
}
prepare(){
 mkdir -p "$tmp/staged"
 "$nodebin" "$tmp/prepare-r4.mjs" "$app" "$tmp/staged"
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
flock -n 9||die 'Upgrade panel lain sedang berlangsung.'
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
  if curl --noproxy '*' -fsS --max-time 4 "$u/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'Aurora Teal • Detail R4' "$tmp/served";then panel=$u;break 2;fi
 done
done
[[ -n $panel ]]||die 'Panel lokal tidak dapat diverifikasi. Tidak ada perubahan.'
account=$(systemctl show "$service" -p User --value)
[[ -n $account && $(id -u "$account") != 0 ]]||die 'Updater hanya mendukung panel systemd non-root.'
[[ $panel =~ ^http://127\.0\.0\.1:([0-9]+)$ ]]||die 'Updater perlu listener IPv4 lokal.'
port=${BASH_REMATCH[1]}
[[ ! -e $app/updater && ! -L $app/updater && ! -e $app/.andhara-update ]]||die 'Updater sudah ada atau direktori konflik.'
runuser -u "$account" -- test -w "$app" || die 'Direktori panel tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -w "$app/public" || die 'Direktori public tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -w "$app/public/assets" || die 'Direktori assets tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -r "$app/package-lock.json" || die 'Lockfile tidak dapat dibaca oleh akun service.'
echo "Panel: $service ($panel)"
install -d -m 0700 /var/backups/andharaacs-detail-r4.1
backup=$(mktemp -d /var/backups/andharaacs-detail-r4.1/backup-XXXXXXXX)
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
 if systemctl is-active --quiet "$service" && curl --noproxy '*' -fsS --max-time 4 "$panel/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'function andharaLanLayer3RC12(' "$tmp/served" && grep -qF 'Aurora Teal • Detail R4.1' "$tmp/served";then
  http=$(curl --noproxy '*' -sS --max-time 4 -o "$tmp/health.json" -w '%{http_code}' "$panel/api/andhara-lan/rc12-health-no-auth" 2>/dev/null||true)
  if [[ $http == 401 || $http == 402 || $http == 403 ]] && curl --noproxy '*' -fsS --max-time 4 "$panel/index.html?verify=$RANDOM" -o "$tmp/index" 2>/dev/null && grep -qF 'v=detail-r4.1-update' "$tmp/index";then ready=1;break;fi
 fi
 sleep 1
done
((ready))||die 'Panel hasil upgrade belum sehat; rollback otomatis.'
curl --noproxy '*' -fsS --max-time 5 "$panel/api/andhara-update/health" | "$nodebin" -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const d=JSON.parse(s);if(!d.ok||d.version!=="detail-r4.1.0")process.exit(1)})' || die 'Endpoint updater belum sehat.' 
# Enable the narrowly scoped restart broker only after the updated panel passes health.
bash "$tmp/updater/bootstrap.sh" "$app" "$service" "$account" "$nodebin" "$port" || die 'Bootstrap updater gagal; source panel dipulihkan.'
stopped=0
echo 'ANDHARAACS DETAIL R4.1 BERHASIL. Ctrl+F5, buka Pembaruan di kiri bawah.' 
echo "Backup source: $backup"
