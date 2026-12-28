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
