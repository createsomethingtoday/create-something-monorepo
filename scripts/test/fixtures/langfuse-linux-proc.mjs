// Synthetic values only; field layouts follow Linux v6.8 fib_trie.c/net-procfs.c/ip6_fib.c.
export const ipv4Header = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT';
export const devices = 'Inter-|   Receive                                                |  Transmit\n' +
  ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n' +
  '    lo:       0       0    0    0    0     0          0         0        0       0    0    0    0     0       0          0\n';
const zero = '0'.repeat(32);
export const nullRoute = `${zero} 00 ${zero} 00 ${zero} ffffffff 00000001 00000000 00200200       lo\n`;
const status = pid => `Pid:\t${pid}\nUid:\t1001\t1001\t1001\t1001\nGid:\t1001\t1001\t1001\t1001\nGroups:\t\nNoNewPrivs:\t1\n` + ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'].map(key=>key+':\t0000000000000000').join('\n');
export const fixture = () => ({ pid:2,uid:1001,euid:1001,gid:1001,egid:1001,status:status(2),initStatus:status(1),namespace:'net:[202]',initNamespace:'net:[202]',devices,routes:ipv4Header.padEnd(127)+'\n',ipv6Routes:nullRoute+nullRoute });
export const options = {hostNamespace:'net:[101]',expectedUid:1001,requireHostSeparation:true};
