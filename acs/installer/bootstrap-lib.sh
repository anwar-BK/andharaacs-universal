#!/usr/bin/env bash
# Shared installer helpers. Sourcing this file performs no writes.
# All download destinations and install paths are assigned by the trusted bootstrap.
die(){ echo "BATAL: $*" >&2; exit 1; }
say(){ printf '\n[ANDHARAACS] %s\n' "$*"; }
is_ipv4(){
 local ip=$1 a b c d
 [[ $ip =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]] || return 1
 a=${BASH_REMATCH[1]}; b=${BASH_REMATCH[2]}; c=${BASH_REMATCH[3]}; d=${BASH_REMATCH[4]}
 ((a<=255&&b<=255&&c<=255&&d<=255))
}
is_private_ipv4(){
 local ip=$1 a b c d
 is_ipv4 "$ip" || return 1
 IFS=. read -r a b c d <<<"$ip"
 ((a==10||(a==172&&b>=16&&b<=31)||(a==192&&b==168)||(a==100&&b>=64&&b<=127)))
}
# Parse only the global IPv4 addresses shown by iproute2; ignore known virtual networks.
cwmp_candidates(){
 local idx nic family cidr rest addr
 while read -r idx nic family cidr rest; do
  [[ $family == inet && $cidr == */* ]] || continue
  nic=${nic%%@*}
  case "$nic" in docker*|br-????????????|veth*|cni*|flannel*|virbr*|tailscale*|kube*|podman*) continue;; esac
  addr=${cidr%/*}
  if is_private_ipv4 "$addr"; then printf '%s\n' "$addr"; fi
 done | sort -u
}
all_global_addresses(){
 local idx nic family cidr rest
 while read -r idx nic family cidr rest; do
  if [[ $family == inet && $cidr == */* ]]; then printf '%s\n' "${cidr%/*}"; fi
 done | sort -u
}
node_dist_arch(){
 case "$1" in x86_64) printf x64;; aarch64) printf arm64;; *) return 1;; esac
}
# Accept one exact Linux .tar.xz filename for the requested Node 22 release and architecture.
node_manifest_entry(){
 local arch=$1 hash file tail minor patch candidate count=0 entry=''
 [[ $arch == x64 || $arch == arm64 ]] || return 1
 while read -r hash file tail; do
  [[ -z $tail && $hash =~ ^[a-fA-F0-9]{64}$ && $file =~ ^node-v22\.([0-9]+)\.([0-9]+)-linux-(x64|arm64)\.tar\.xz$ ]] || continue
  minor=${BASH_REMATCH[1]}; patch=${BASH_REMATCH[2]}; candidate=${BASH_REMATCH[3]}
  [[ $candidate == "$arch" ]] || continue
  [[ $minor =~ ^(0|[1-9][0-9]*)$ && $patch =~ ^(0|[1-9][0-9]*)$ ]] || continue
  ((minor>=16)) || continue
  count=$((count+1)); entry="$hash $file"
 done
 [[ $count == 1 ]] || return 1
 printf '%s\n' "$entry"
}
node_pair_ok(){
 local node=$1 npm=$2
 [[ -x $node && -f $npm ]] || return 1
 "$node" -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==22||b<16)process.exit(1)' >/dev/null 2>&1 || return 1
 "$node" "$npm" --version >/dev/null 2>&1
}
pkg_present(){
 [[ $(dpkg-query -W -f='${db:Status-Status}' "$1" 2>/dev/null || true) == installed ]]
}
missing_packages(){
 local pkg
 for pkg in "$@"; do pkg_present "$pkg" || printf '%s\n' "$pkg"; done
}
fetch_https(){
 # Use the OS trusted CA store; never disable certificate checks.
 curl -fSs --location --proto '=https' --proto-redir '=https' --tlsv1.2 --retry 2 --connect-timeout 15 --max-time 300 --output "$2" "$1"
}
root_safe_directory(){
 local p=$1 mode
 [[ -d $p && ! -L $p && $(stat -c %u "$p") == 0 ]] || return 1
 mode=$(stat -c %a "$p")
 (( (8#$mode & 022) == 0 ))
}
select_runtime(){
 local runtime=$1 arch=$2 stage entry hash file release node npm
 # Prefer a root-managed compatible system Node; do not upgrade/replace it.
 if command -v node >/dev/null && command -v npm >/dev/null; then
  node=$(realpath "$(command -v node)"); npm=$(realpath "$(command -v npm)")
  if [[ $node == /usr/* && $npm == /usr/* && $(stat -c %u "$node") == 0 && $(stat -c %u "$npm") == 0 ]] && node_pair_ok "$node" "$npm"; then
   say "Node.js sistem kompatibel; digunakan tanpa perubahan."
   return 0
  fi
 fi
 if [[ -e $runtime || -L $runtime ]]; then
  root_safe_directory "$(dirname "$runtime")" && root_safe_directory "$runtime" && [[ -f $runtime/.andhara-node22 ]] && node_pair_ok "$runtime/bin/node" "$runtime/bin/npm" || die "Runtime private sudah ada tetapi tidak valid: $runtime. Tidak ditimpa."
  export PATH="$runtime/bin:$PATH"
  say "Runtime Node.js private digunakan kembali."
  return 0
 fi
 say "Mengunduh Node.js 22.x dari nodejs.org dan memverifikasi SHA-256."
 if [[ ! -e $(dirname "$runtime") && ! -L $(dirname "$runtime") ]]; then install -d -m 0755 "$(dirname "$runtime")"; fi
 root_safe_directory "$(dirname "$runtime")" || die 'Direktori runtime private tidak aman.'
 stage=$(mktemp -d "$(dirname "$runtime")/.node22-XXXXXXXX")
 # Only remove the newly created private staging path; never remove existing installations.
 if ! (
  set -e
  fetch_https 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt' "$stage/SHASUMS256.txt" || exit 1
  entry=$(node_manifest_entry "$arch" < "$stage/SHASUMS256.txt") || exit 1
  read -r hash file <<< "$entry" || exit 1
  release=${file%-linux-$arch.tar.xz}; release=${release#node-}
  # Versioned URL avoids a race if latest-v22.x changes between requests.
  fetch_https "https://nodejs.org/dist/$release/$file" "$stage/$file" || exit 1
  (cd "$stage"; printf '%s  %s\n' "$hash" "$file" | sha256sum -c -) || exit 1
  mkdir "$stage/runtime" || exit 1
  tar -xJf "$stage/$file" -C "$stage/runtime" --strip-components=1 --no-same-owner --no-same-permissions || exit 1
  chmod 0755 "$stage/runtime" || exit 1
  node_pair_ok "$stage/runtime/bin/node" "$stage/runtime/bin/npm" || exit 1
  # Marker records the downloaded artifact rather than any customer data.
  printf '%s %s\n' "$hash" "$file" > "$stage/runtime/.andhara-node22" || exit 1
  chmod 0644 "$stage/runtime/.andhara-node22" || exit 1
  [[ ! -e $runtime && ! -L $runtime ]] || exit 1
  mv -T -n "$stage/runtime" "$runtime" || exit 1
  [[ ! -e "$stage/runtime" ]] || exit 1
 ); then
  rm -rf -- "$stage"
  die 'Download/validasi runtime Node.js gagal. Periksa internet dan ruang disk.'
 fi
 rm -rf -- "$stage"
 export PATH="$runtime/bin:$PATH"
 say "Runtime private siap: $("$runtime/bin/node" -v). Node dari aplikasi lain tidak diubah."
}
