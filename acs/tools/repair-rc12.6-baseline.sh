#!/bin/bash
# One-time migration of the recognized legacy RC11/RC12.1 manager to
# the canonical RC12.6 source. Does not install RC12.7 or bypass signature checks.
set -Eeuo pipefail
PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
mode=${1:---check}
[[ $# -le 1 && ( $mode == --check || $mode == --apply ) ]] || { echo 'Gunakan --check atau --apply'; exit 1; }
die(){ echo "BATAL: $*" >&2; exit 1; }
hash(){ sha256sum -- "$1" | awk '{print $1}'; }
base='76f6b96e136a8e756a42b6a39f793770c4bf5eb1c861774a5644eeb49366b4bd'
legacy='677bb732a03eb4ffd3053e6d3a13a289bb0956aec12078f4baea2c7980cc1436'
profile='01b4445ba640c4d9a53fe51441cedb9113c7512ab062647ee886c6c5a9b10f70'
version='9571ce97cc65cbc91eeac45441b8cf00d4afc8eb50bfde15eaa6a289e0dd9e4e'
filename='andhara-detail-management.mjs'
[[ $EUID == 0 ]] || die 'Jalankan dengan sudo bash.'
candidates=()
while read -r unit _;do
 [[ $unit =~ ^[a-zA-Z0-9_-]+\.service$ ]] || continue
 wd=$(systemctl show "$unit" -p WorkingDirectory --value)
 [[ $wd == /* && $wd != / && -d $wd && -f $wd/server.js && -f $wd/$filename && -f $wd/device-profile.mjs && -f $wd/update-version.json && -f $wd/.andhara-update/enabled ]] || continue
 [[ $(hash "$wd/update-version.json") == "$version" ]] || continue
 candidates+=("$unit")
done < <(systemctl list-units --type=service --state=running --no-legend --plain)
(("${#candidates[@]}"==1)) || die "Tidak ditemukan tepat satu panel RC12.6 aktif. Kandidat: ${candidates[*]}"
service=${candidates[0]}
app=$(systemctl show "$service" -p WorkingDirectory --value)
account=$(systemctl show "$service" -p User --value)
[[ $app == /* && $(realpath "$app") == "$app" && $account =~ ^[a-zA-Z0-9_-]+$ && $(id -u "$account") != 0 ]] || die 'WorkingDirectory/user tidak didukung.'
source_file="$app/$filename"
regular(){ [[ -f $1 && ! -L $1 && $(stat -c %h "$1") == 1 && $(realpath "$1") == "$1" ]]; }
check_files(){
 for f in "$source_file" "$app/device-profile.mjs" "$app/update-version.json";do regular "$f" || die "Source bukan file reguler: $(basename "$f")";done
 [[ $(hash "$app/update-version.json") == "$version" && $(hash "$app/device-profile.mjs") == "$profile" ]] || die 'Versi atau profil perangkat berbeda; perlu audit manual.'
 current=$(hash "$source_file")
 [[ $current == "$legacy" || $current == "$base" ]] || die "Hash manager tidak dikenali: $current. Tidak ada source diubah."
}
echo "Panel: $service"
check_files
echo "Hash manager: $current"
if [[ $current == "$base" ]];then echo 'Source sudah sesuai RC12.6. Coba pembaruan dari dashboard.';exit 0;fi
echo 'Varian lama dikenali. Dapat diselaraskan ke GitHub RC12.6.'
[[ $mode == --apply ]] || exit 0
broker="andharaacs-update-${service%.service}"
path_unit="$broker.path"
broker_unit="$broker.service"
cfg="/usr/local/lib/andharaacs-update/${service%.service}/config.sh"
regular "$cfg" && [[ $(stat -c %u "$cfg") == 0 && $((8#$(stat -c %a "$cfg") & 022)) == 0 ]] || die 'Konfigurasi updater tidak terpercaya.'
port=$(sed -nE 's/^port=([0-9]{1,5})$/\1/p' "$cfg")
[[ $port =~ ^[0-9]{1,5}$ && $port -gt 0 && $port -le 65535 ]] || die 'Port kesehatan panel tidak dikenali.'
systemctl is-active --quiet "$path_unit" || die 'Updater path tidak aktif.'
idle(){
 [[ $(systemctl show "$broker_unit" -p ActiveState --value) == inactive || $(systemctl show "$broker_unit" -p ActiveState --value) == failed ]] || die 'Updater masih berjalan. Tunggu selesai.'
 [[ ! -e $app/.andhara-update/request.json && ! -e $app/.andhara-update/transaction.json ]] || die 'Ada permintaan/transaksi update tertunda. Tidak ada source diubah.'
}
idle
health(){ curl --noproxy '*' -fsS --connect-timeout 2 --max-time 4 "http://127.0.0.1:$port/api/andhara-update/health" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true.*"version"[[:space:]]*:[[:space:]]*"v5\.7\.0-rc\.12\.6"'; }
health || die 'Panel belum sehat sebelum perbaikan.'
exec 9>"/run/lock/$broker-repair.lock"
flock -n 9 || die 'Perbaikan lain berjalan.'
stage=$(mktemp -d)
backup=''
path_stopped=0
panel_stopped=0
replaced=0
# File write runs as the existing panel user, never with root privileges.
replace_source(){
 runuser -u "$account" -- /bin/bash -c '
  set -Eeuo pipefail; umask 077
  dest=$1; tmp=$(mktemp -- "$(dirname "$dest")/.manager-repair.XXXXXX")
  trap '\''rm -f -- "$tmp"'\'' EXIT
  cat > "$tmp"
  chmod 0600 "$tmp"
  mv -fT -- "$tmp" "$dest"
 ' _ "$source_file" < "$1"
}
cleanup(){
 rc=$?;trap - EXIT
 if ((rc!=0 && replaced));then
  systemctl stop "$service" || true
  if [[ -n $backup && $(hash "$backup/original.mjs") == "$legacy" ]];then
   if replace_source "$backup/original.mjs";then echo "Source lama dipulihkan dari $backup";else echo "Rollback gagal. Backup: $backup" >&2;fi
  fi
 fi
 if ((panel_stopped));then systemctl start "$service" || true;fi
 if ((path_stopped));then systemctl start "$path_unit" || true;fi
 rm -rf -- "$stage"
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
curl --proto '=https' --tlsv1.2 -fsSL --retry 2 --connect-timeout 10 --max-time 45 \
 'https://raw.githubusercontent.com/anwar-BK/andharaacs-universal/3ce153bdac6178ae0093545c487856889d0b0f52/acs/andhara-detail-management.mjs' -o "$stage/canonical.mjs"
[[ $(hash "$stage/canonical.mjs") == "$base" ]] || die 'Hash unduhan GitHub tidak cocok.'
pid=$(systemctl show "$service" -p MainPID --value)
[[ $pid =~ ^[1-9][0-9]*$ ]] || die 'PID panel tidak ditemukan.'
nodebin=$(readlink -f "/proc/$pid/exe")
[[ $(basename "$nodebin") == node* && $(stat -c %u "$nodebin") == 0 ]] || die 'Runtime Node tidak dikenal.'
"$nodebin" --check "$stage/canonical.mjs"
idle
path_stopped=1
systemctl stop "$path_unit"
idle
panel_stopped=1
systemctl stop "$service"
idle
check_files
[[ $current == "$legacy" ]] || die 'File berubah sejak pemeriksaan awal.'
mkdir -p /var/backups
backup=$(mktemp -d /var/backups/andharaacs-rc12.6.XXXXXX)
cp -- "$source_file" "$backup/original.mjs"
[[ $(hash "$backup/original.mjs") == "$legacy" ]] || die 'Backup tidak cocok.'
replaced=1
replace_source "$stage/canonical.mjs"
[[ $(hash "$source_file") == "$base" ]] || die 'Hash source hasil perbaikan tidak cocok.'
systemctl start "$service"
ok=0
for ((i=0;i<40;i++));do if systemctl is-active --quiet "$service" && health;then ok=1;break;fi;sleep 1;done
((ok)) || die 'Panel belum sehat; rollback.'
systemctl start "$path_unit"
path_stopped=0
panel_stopped=0
replaced=0
echo "BERHASIL. Backup: $backup"
echo 'Buka Pembaruan pada dashboard, lalu pasang RC12.7. Database, versi panel, dan konfigurasi ONT tidak diubah.'
