#!/usr/bin/env bash
# Detect candidate profiles from physical RAM, CPU features, and active swap.
# Thresholds allow for kernel/device memory reservation on nominal 1/2 GB systems.
full_hardware(){
 local profile=$1 arch=$2 flags=$3 ram=$4 swap=$5
 [[ $ram =~ ^[0-9]+$ && $swap =~ ^[0-9]+$ ]] || { echo 'Data RAM/swap tidak valid.'; return 1; }
 [[ $arch == x64 || $arch == arm64 ]] || { echo 'Arsitektur tidak didukung.'; return 1; }
 local modern=0
 if [[ $arch == x64 && " $flags " == *" avx "* ]]; then modern=1
 elif [[ $arch == arm64 && " $flags " == *" atomics "* && " $flags " == *" asimdhp "* ]]; then modern=1; fi
 case $profile in
  auto) if [[ $arch == arm64 ]] && ((ram<1700000 || !modern)); then profile=stb; else profile=standard; fi;;
  standard|stb) ;;
  *) echo 'Profil tidak valid.'; return 1;;
 esac
 if [[ $profile == stb ]]; then
  [[ $arch == arm64 ]] || { echo 'Profil STB khusus ARM64; gunakan Standard untuk x86_64.'; return 1; }
  ((ram>=700000)) || { echo 'STB memerlukan RAM fisik nominal minimal 1 GB.'; return 1; }
  # 1 GB RAM is a deployment target, not a throughput guarantee. Swap guards
  # installation and transient bursts; never create swap on flash by surprise.
  if ((ram<1700000 && swap<512000)); then echo 'STB 1 GB membutuhkan swap aktif minimal 512 MiB (disarankan 1–2 GB di SSD/HDD). Installer tidak membuat swap pada flash secara otomatis.'; return 1; fi
  if ((modern)); then printf '%s\n' 'stb modern 0.256 128 128'
  else printf '%s\n' 'stb legacy 0.256 128 128'; fi
 else
  ((ram>=1700000)) || { echo 'Full Standard memerlukan RAM fisik nominal minimal 2 GB.'; return 1; }
  ((modern)) || { echo 'Full Standard membutuhkan CPU AVX (x86) atau ARMv8.2-A (ARM); ARM lama gunakan profil STB Legacy LAB.'; return 1; }
  if ((ram<3500000)); then printf '%s\n' 'standard modern 0.256 192 192'
  else printf '%s\n' 'standard modern 0.5 256 512'; fi
 fi
}

# Parse host inventory once; cap at finite cgroup v2 limit when visible.
read_full_hardware(){
 local profile=$1 flags ram swap arch limit
 case "$(uname -m)" in x86_64) arch=x64;; aarch64) arch=arm64;; *) echo 'Arsitektur tidak didukung.'; return 1;; esac
 flags=$(awk -F: '/^[[:space:]]*(flags|Features)[[:space:]]*:/{print $2;exit}' /proc/cpuinfo)
 ram=$(awk '/^MemTotal:/{print $2;exit}' /proc/meminfo)
 swap=$(awk '/^SwapTotal:/{print $2;exit}' /proc/meminfo)
 if [[ -r /sys/fs/cgroup/memory.max ]]; then
  read -r limit < /sys/fs/cgroup/memory.max
  if [[ $limit =~ ^[0-9]{1,18}$ ]] && ((limit/1024<ram)); then ram=$((limit/1024)); fi
 fi
 full_hardware "$profile" "$arch" "$flags" "$ram" "$swap"
}
docker_local_safe(){
 local endpoint version major
 if [[ -n ${DOCKER_CONTEXT:-} && -n ${DOCKER_HOST:-} ]]; then return 1; fi
 if [[ -n ${DOCKER_HOST:-} ]]; then endpoint=$DOCKER_HOST
 else endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}') || return 1; fi
 [[ $endpoint == unix:///var/run/docker.sock || $endpoint == unix:///run/docker.sock ]] || return 1
 version=$(docker version --format '{{.Server.Version}}') || return 1
 [[ $version =~ ^([0-9]{1,3})\. ]] || return 1
 major=${BASH_REMATCH[1]}
 ((major>=28))
}
# For Armbian, use the distribution base's official Docker apt repository.
docker_os_base(){
 local id=$1 suite=$3
 case $id in
  debian|ubuntu) printf '%s\n' "$id";;
  armbian)
   case $suite in
    bullseye|bookworm|trixie) printf '%s\n' debian;;
    jammy|noble|questing|resolute) printf '%s\n' ubuntu;;
    *) return 1;;
   esac;;
  *) return 1;;
 esac
}
