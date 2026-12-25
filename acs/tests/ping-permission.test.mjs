import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const lib=fileURLToPath(new URL('../installer/ping-permission.sh',import.meta.url));
function shell(code,args=[]){return spawnSync('bash',['-c','set -Eeuo pipefail; source "$1"; shift; '+code,'test',lib,...args],{encoding:'utf8'});}
test('ICMP group range planner adds only dedicated GID, preserves existing access, rejects broad expansion',()=>{
 for(const [lo,hi,gid,want] of [['1','0','995','995 995'],['0','2147483647','995','0 2147483647'],['996','1000','995','995 1000'],['990','994','995','990 995']]){
  const r=shell('ping_range_plan "$1" "$2" "$3"',[lo,hi,gid]);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),want);
 }
 for(const args of [['1','100','995'],['1000','1100','995'],['1','0','-1'],['x','0','1'],['01','0','1']])assert.notEqual(shell('ping_range_plan "$1" "$2" "$3"',args).status,0);
});
test('fresh installer provisions scoped ICMP only if necessary; rollback restores original range',()=>{
 const r=shell(`
 tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
 PING_SYSCTL_CONFIG="$tmp/ping.conf"
 printf '1 0\\n' > "$tmp/range"
 id(){ if [[ $1 == -u ]];then echo 995;else echo 995;fi; }
 sysctl(){ if [[ $1 == -n ]];then cat "$tmp/range";else printf '%s\\n' "\${2#*=}" > "$tmp/range";fi; }
 ping_socket_for_account(){ [[ $(cat "$tmp/range") == '995 995' || $(cat "$tmp/range") == '0 2147483647' ]]||return 77; }
 ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '995 995' && -f $PING_SYSCTL_CONFIG && $PING_RANGE_CHANGED == 1 ]]
 ping_restore_install_permission
 [[ $(cat "$tmp/range") == '1 0' && ! -e $PING_SYSCTL_CONFIG && $PING_RANGE_CHANGED == 0 ]]
 printf '0 2147483647\\n' > "$tmp/range"
 ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '0 2147483647' && ! -e $PING_SYSCTL_CONFIG && $PING_RANGE_CHANGED == 0 ]]
 printf '1 100\\n' > "$tmp/range"
 ! ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '1 100' && ! -e $PING_SYSCTL_CONFIG ]]
 `);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
});
test('failed new socket test restores runtime range and does not persist a file',()=>{
 const r=shell(`
 tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
 PING_SYSCTL_CONFIG="$tmp/ping.conf";printf '1 0\\n' > "$tmp/range"
 id(){ echo 995; }
 sysctl(){ if [[ $1 == -n ]];then cat "$tmp/range";else printf '%s\\n' "\${2#*=}" > "$tmp/range";fi; }
 ping_socket_for_account(){ return 77; }
 ! ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '1 0' && ! -e $PING_SYSCTL_CONFIG && $PING_RANGE_CHANGED == 0 ]]
 `);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
});
test('fresh installer accepts explicit TR-069 CIDR in dry plan without system changes',()=>{
 const root=fileURLToPath(new URL('../../install.sh',import.meta.url));
 const args=['--mode','panel-only','--ping-cidrs','192.168.100.0/24','--plan'];
 const r=spawnSync('bash',[root,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/ping-scope=192\.168\.100\.0\/24/);assert.match(r.stdout,/Tidak ada perubahan/);
 for(const bad of ['192.168.100.11/24','0.0.0.0/0','127.0.0.0/8','192.168.1.0/24,','not a subnet'])assert.notEqual(spawnSync('bash',[root,'--mode','panel-only','--ping-cidrs',bad,'--plan']).status,0);
});

test('LXC unmapped overflow group is repaired automatically but a real allowed 65534 group is preserved',()=>{
 const r=shell(`
 tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
 PING_SYSCTL_CONFIG="$tmp/ping.conf";printf '65534 65534\\n' > "$tmp/range"
 id(){ echo 998; }
 sysctl(){ if [[ $1 == -n ]];then cat "$tmp/range";else printf '%s\\n' "\${2#*=}" > "$tmp/range";fi; }
 can65534=0
 ping_socket_for_account(){ if [[ $2 == 65534 && $can65534 == 1 ]];then return 0;fi;[[ $2 == 998 && $(cat "$tmp/range") == '998 998' ]]||return 77; }
 ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '998 998' && -f $PING_SYSCTL_CONFIG ]]
 ping_restore_install_permission
 [[ $(cat "$tmp/range") == '65534 65534' && ! -e $PING_SYSCTL_CONFIG ]]
 can65534=1
 ! ping_provision_install_permission panel
 [[ $(cat "$tmp/range") == '65534 65534' && ! -e $PING_SYSCTL_CONFIG ]]
 `);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
});
