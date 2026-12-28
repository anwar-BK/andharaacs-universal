#!/bin/bash
# Called as root only by the trusted installer. No actions on license/engine service.
set -Eeuo pipefail
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
app=$1;service=$2;account=$3;nodebin=$4;port=$5
[[ $EUID == 0 && $app =~ ^/[a-zA-Z0-9_./-]+$ && $service =~ ^[a-zA-Z0-9_-]+\.service$ && $account =~ ^[a-zA-Z0-9_-]+$ && $nodebin =~ ^/[a-zA-Z0-9_./-]+$ && $port =~ ^[0-9]{1,5}$ ]] || exit 1
[[ $(id -u "$account") != 0 && $(realpath "$app") == "$app" && $(realpath "$nodebin") == "$nodebin" ]]||exit 1
# Trust only an administrator-installed Node/npm and all ancestor directories.
trusted(){ local p=$1;while [[ $p != / ]];do [[ $(stat -Lc %u "$p") == 0 && $((8#$(stat -Lc %a "$p") & 022)) == 0 ]]||return 1;p=$(dirname "$p");done; }
trusted "$nodebin" || { echo 'Runtime Node bukan milik root atau dapat ditulis user';exit 1;}
sigstore="$(dirname "$(dirname "$nodebin")")/lib/node_modules/npm/node_modules/sigstore"
if [[ ! -d $sigstore ]];then
 npmcmd=$(command -v npm);npmcmd=$(realpath "$npmcmd")
 sigstore="$(dirname "$(dirname "$npmcmd")")/node_modules/sigstore"
fi
sigstore=$(realpath "$sigstore")
trusted "$sigstore" || exit 1
"$nodebin" -e 'const s=require(process.argv[1]);if(typeof s.verify!=="function")process.exit(1)' "$sigstore"
id=${service%.service}
base=/usr/local/lib/andharaacs-update/$id
state="$app/.andhara-update"
[[ ! -e $base && ! -L $base && ! -e $state && ! -L $state ]]||{ echo 'Update Manager sudah ada; bootstrap tidak menimpa';exit 1;}
unit=andharaacs-update-$id
[[ ! -e /etc/systemd/system/$unit.service && ! -e /etc/systemd/system/$unit.path ]]||exit 1
created=0
cleanup(){ local rc=$?; trap - EXIT; if ((rc && created));then
 systemctl disable --now "$unit.path" >/dev/null 2>&1 || true
 rm -f -- "/etc/systemd/system/$unit.path" "/etc/systemd/system/$unit.service"
 systemctl daemon-reload || true
 rm -f -- "$base/config.sh" "$base/worker.mjs" "$base/protocol.mjs" "$base/supervisor.sh"
 rmdir "$base" 2>/dev/null || true
 runuser -u "$account" -- rm -f "$state/enabled" || true
 runuser -u "$account" -- rmdir "$state" || true
 fi;exit "$rc"; }
trap cleanup EXIT
created=1
install -d -m 0755 -o root -g root /usr/local/lib/andharaacs-update "$base"
for f in protocol.mjs worker.mjs supervisor.sh;do install -m 0644 -o root -g root "$src/$f" "$base/$f";done
chmod 0755 "$base/supervisor.sh"
printf 'app=%q\nservice=%q\naccount=%q\nnodebin=%q\nport=%q\nsigstore=%q\n' "$app" "$service" "$account" "$nodebin" "$port" "$sigstore" > "$base/config.sh"
chmod 0644 "$base/config.sh"
install -d -m 0700 -o "$account" "$state"
cat > "/etc/systemd/system/$unit.service" <<UNIT
[Unit]
Description=AndharaACS signed panel update ($id)
StartLimitIntervalSec=600
StartLimitBurst=3
[Service]
Type=oneshot
ExecStart=$base/supervisor.sh
TimeoutStartSec=900
TimeoutStopSec=180
UMask=0077
UNIT
cat > "/etc/systemd/system/$unit.path" <<UNIT
[Unit]
Description=AndharaACS update requests ($id)
[Path]
PathExists=$state/request.json
Unit=$unit.service
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now "$unit.path"
runuser -u "$account" -- touch "$state/enabled"
echo 'Update Manager siap.'
