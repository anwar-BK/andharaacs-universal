#!/bin/bash
# Root broker: exclusively fixed systemctl operations. All app/state IO and verification use the app UID.
set -Eeuo pipefail
cd /
PATH=/usr/sbin:/usr/bin:/sbin:/bin
base=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source "$base/config.sh"
worker(){ /usr/sbin/runuser -u "$account" -- /usr/bin/env -i HOME="$app/.andhara-update" PATH=/usr/bin:/bin "$nodebin" "$base/worker.mjs" "$1" "$app" "$port" "$sigstore"; }
stopped=0
cleanup(){
 local rc=$?
 trap - EXIT
 if ((stopped));then
  systemctl stop "$service" || true
  if ! worker rollback;then echo "Rollback gagal, periksa backup source di $app/.andhara-update" >&2;exit 1;fi
  systemctl start "$service" || true
 fi
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
# Worker never runs from a user-writable path as root.
worker prepare
stopped=1
systemctl stop "$service"
worker apply
systemctl start "$service"
for ((i=0;i<50;i++));do
 if systemctl is-active --quiet "$service" && worker health;then worker finish;stopped=0;exit 0;fi
 sleep 1
done
exit 1
