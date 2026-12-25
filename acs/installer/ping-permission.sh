#!/usr/bin/env bash
# Optional ICMP datagram permission for a dedicated, non-root panel account.
# No CAP_NET_RAW, no setuid, no changes to the service's privileges. Sourcing is inert.
PING_RANGE_CHANGED=0
PING_SYSCTL_CONFIG=/etc/sysctl.d/99-andharaacs-ping-group.conf
PING_RANGE_OLD=''
PING_RANGE_NEW=''
PING_SYSCTL_BODY=''
ping_range_plan(){
 local lo=$1 hi=$2 gid=$3
 [[ $lo =~ ^(0|[1-9][0-9]*)$ && $hi =~ ^(0|[1-9][0-9]*)$ && $gid =~ ^(0|[1-9][0-9]*)$ ]]||return 1
 ((lo<=4294967294 && hi<=4294967294 && gid<=4294967294))||return 1
 if ((lo>hi));then printf '%s %s\n' "$gid" "$gid"
 elif ((gid>=lo && gid<=hi));then printf '%s %s\n' "$lo" "$hi"
 elif ((gid==lo-1));then printf '%s %s\n' "$gid" "$hi"
 elif ((gid==hi+1));then printf '%s %s\n' "$lo" "$gid"
 else return 1
 fi
}
ping_read_range(){ sysctl -n net.ipv4.ping_group_range | awk '{print $1" "$2}'; }
ping_socket_for_account(){
 local uid=$1 gid=$2
 setpriv "--reuid=$uid" "--regid=$gid" --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all -- python3 -c '
import socket,sys
try:
 with socket.socket(socket.AF_INET,socket.SOCK_DGRAM,socket.IPPROTO_ICMP): pass
except PermissionError: sys.exit(77)
except OSError: sys.exit(78)
'
}
ping_restore_install_permission(){
 ((PING_RANGE_CHANGED))||return 0
 local current
 current=$(ping_read_range)||return 1
 [[ $current == "$PING_RANGE_NEW" ]]||return 1
 if [[ -e $PING_SYSCTL_CONFIG || -L $PING_SYSCTL_CONFIG ]];then
  [[ -f $PING_SYSCTL_CONFIG && ! -L $PING_SYSCTL_CONFIG && $(cat "$PING_SYSCTL_CONFIG") == "$PING_SYSCTL_BODY" ]]||return 1
  rm -f -- "$PING_SYSCTL_CONFIG"||return 1
 fi
 sysctl -w "net.ipv4.ping_group_range=$PING_RANGE_OLD" >/dev/null||return 1
 PING_RANGE_CHANGED=0
}
ping_provision_install_permission(){
 local account=$1 uid gid rc old lo hi new
 uid=$(id -u "$account")||return 1;gid=$(id -g "$account")||return 1
 [[ $uid =~ ^[1-9][0-9]*$ && $gid =~ ^[1-9][0-9]*$ ]]||return 1
 # Only open a socket; never send to a device during a new installation.
 if ping_socket_for_account "$uid" "$gid";then
  printf 'ICMP: akun panel GID %s sudah diizinkan.\n' "$gid";return 0
 else rc=$?;fi
 ((rc==77))||return 1
 old=$(ping_read_range)||return 1
 read -r lo hi <<< "$old"
 if ! new=$(ping_range_plan "$lo" "$hi" "$gid");then
  # An unmapped kernel GID in a container may appear as 65534 65534.
  # Do not revoke another group that actually has working ICMP access.
  [[ $lo == 65534 && $hi == 65534 ]]||return 1
  if ping_socket_for_account "$uid" 65534;then return 1;else rc=$?;fi
  ((rc==77))||return 1
  new="$gid $gid"
 fi
 [[ $new != "$old" && ! -e $PING_SYSCTL_CONFIG && ! -L $PING_SYSCTL_CONFIG ]]||return 1
 PING_RANGE_OLD=$old;PING_RANGE_NEW=$new
 PING_SYSCTL_BODY=$(printf '# ANDHARAACS TR-069: izin ICMP datagram akun panel\nnet.ipv4.ping_group_range = %s\n' "$new")
 sysctl -w "net.ipv4.ping_group_range=$new" >/dev/null||return 1
 PING_RANGE_CHANGED=1
 if ! ping_socket_for_account "$uid" "$gid";then ping_restore_install_permission||true;return 1;fi
 if ! (set -o noclobber;umask 022;printf '%s\n' "$PING_SYSCTL_BODY" > "$PING_SYSCTL_CONFIG");then ping_restore_install_permission||true;return 1;fi
 printf 'ICMP: izin datagram GID panel %s terverifikasi; disimpan di %s.\n' "$gid" "$PING_SYSCTL_CONFIG"
}
