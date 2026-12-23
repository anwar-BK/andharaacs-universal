#!/usr/bin/env bash
# Native GenieACS on STB, using a separately isolated MongoDB container.
# Sourcing this file has no side effects. Caller has validated all arguments.
STB_ACCOUNT=andharaacs-v57-lab-acs
render_native_unit(){
 local kind=$1 node=$2 engine=$3 bind=$4
 case $kind in cwmp|nbi|fs) ;; *) return 1;; esac
 [[ $node =~ ^/[a-zA-Z0-9_./-]+$ && $engine =~ ^/[a-zA-Z0-9_./-]+$ ]] || return 1
 [[ $bind =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
 local iface=127.0.0.1
 [[ $kind != cwmp ]] || iface=$bind
 cat <<UNIT
[Unit]
Description=AndharaACS RC11 STB GenieACS $kind
After=network-online.target docker.service
Wants=network-online.target
Requires=docker.service
[Service]
Type=simple
User=$STB_ACCOUNT
Group=$STB_ACCOUNT
WorkingDirectory=$engine/runtime
Environment=HOME=$engine/runtime
EnvironmentFile=$engine/genieacs.env
Environment=GENIEACS_${kind^^}_INTERFACE=$iface
Environment=GENIEACS_${kind^^}_WORKER_PROCESSES=1
ExecStart=$node $engine/genieacs/node_modules/.bin/genieacs-$kind
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$engine/runtime
[Install]
WantedBy=multi-user.target
UNIT
}
native_stb_preflight(){
 local kind unit
 ! getent passwd "$STB_ACCOUNT" >/dev/null || return 1
 ! getent group "$STB_ACCOUNT" >/dev/null || return 1
 for kind in cwmp nbi fs; do
  unit="/etc/systemd/system/andharaacs-v57-lab-$kind.service"
  [[ ! -e $unit && ! -L $unit ]] || return 1
  [[ $(systemctl show "andharaacs-v57-lab-$kind.service" -p LoadState --value) == not-found ]] || return 1
 done
}
# Caller owns a NEW engine directory, no existing service/DB, and an install lock.
install_native_stb(){
 local pw kind path exe
 # Keep compose secrets root-only; service user can traverse but not list parent.
 chmod 0711 "$ENGINE"
 useradd --system --user-group --no-create-home --home-dir "$ENGINE/runtime" --shell /usr/sbin/nologin "$STB_ACCOUNT"
 install -d -m 0700 -o "$STB_ACCOUNT" -g "$STB_ACCOUNT" "$ENGINE/runtime" "$ENGINE/runtime/ext" "$ENGINE/genieacs"
 echo 'Memasang GenieACS 1.2.16 native (satu worker per service STB).'
 (cd "$ENGINE/genieacs"; runuser -u "$STB_ACCOUNT" -- env HOME="$ENGINE/runtime" PATH="$(dirname "$NODE"):/usr/bin:/bin" "$NODE" "$NPM" install --prefix "$ENGINE/genieacs" --omit=dev --no-audit --no-fund --save-exact genieacs@1.2.16)
 for kind in cwmp nbi fs; do
  path="$ENGINE/genieacs/node_modules/.bin/genieacs-$kind"
  [[ -f $path ]] || return 1
  exe=$(realpath "$path")
  [[ $exe == "$ENGINE/genieacs/node_modules/genieacs/"* ]] || return 1
 done
 # Keep deployed runtime immutable to the daemon; HOME/ext remain writable.
 chown -R root:"$STB_ACCOUNT" "$ENGINE/genieacs"
 chmod -R u=rwX,g=rX,o= "$ENGINE/genieacs"
 pw=$(sed -n 's/^ACS_MONGO_APP_PASSWORD=//p' "$ENGINE/.env")
 [[ $pw =~ ^[a-f0-9]{64}$ ]] || return 1
 {
  printf 'GENIEACS_MONGODB_CONNECTION_URL=mongodb://andhara:%s@127.0.0.1:27017/genieacs?authSource=genieacs\n' "$pw"
  printf 'NODE_OPTIONS=--max-old-space-size=%s\n' "$ENGINE_HEAP"
  printf 'GENIEACS_EXT_DIR=%s/runtime/ext\n' "$ENGINE"
 } > "$ENGINE/genieacs.env"
 chmod 0600 "$ENGINE/genieacs.env"
 unset pw
 for kind in cwmp nbi fs; do
  path="/etc/systemd/system/andharaacs-v57-lab-$kind.service"
  (set -o noclobber; render_native_unit "$kind" "$NODE" "$ENGINE" "$BIND" > "$path")
  NATIVE_UNITS+=("andharaacs-v57-lab-$kind.service")
  chmod 0644 "$path"
 done
 systemctl daemon-reload
}
