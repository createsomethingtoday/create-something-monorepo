"""Fixed parent-only observer. No CLI query/replay input; no launch authority."""
import errno
import json
import math
import os
import re
import select
import socket
import stat
import struct
import sys
import time


REASONS = frozenset(['unavailable','identity','identity_changed','inherited_descriptor','descriptor','clock','budget','timeout','port','send_failed','incomplete','provenance','flags','truncated','framing','sequence','interrupted','filtered','kernel_error','overrun','route_present','unexpected','io_failed','open_failed','receive_failed','invalid_input','cleanup_failed','complete_empty_both'])


class Refused(Exception):
    pass


def refuse(reason):
    raise Refused(reason)


def _private_identity(read, link, current, expected_uid, expected_gid, descriptors, owned):
    """Pure validation over observations; tests supply synthetic observations only."""
    platform, pid, uids, gids = current
    if platform != 'linux':
        refuse('unavailable')
    if type(pid) is not int or pid <= 0 or type(expected_uid) is not int or not 0 < expected_uid <= 0xffffffff or type(expected_gid) is not int or not 0 < expected_gid <= 0xffffffff:
        refuse('identity')
    def fields(path):
        text = read(path).decode('ascii')
        rows = [line.split(':', 1) for line in text.splitlines() if ':' in line]
        if len({key for key, _ in rows}) != len(rows):
            refuse('identity')
        return {key: value.strip() for key, value in rows}
    own = fields('/proc/self/status')
    init = own if pid == 1 else fields('/proc/1/status')
    def check(row, wanted_pid):
        if row.get('Pid') != str(wanted_pid) or row.get('Uid', '').split() != [str(expected_uid)] * 4 or row.get('Gid', '').split() != [str(expected_gid)] * 4:
            refuse('identity')
        if row.get('Groups') != '' or row.get('NoNewPrivs') != '1':
            refuse('identity')
        if any(not re.fullmatch(r'0{8,16}', row.get(key, '')) for key in ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb']):
            refuse('identity')
    check(own, pid)
    check(init, 1)
    if tuple(uids) != (expected_uid,) * 3 or tuple(gids) != (expected_gid,) * 3:
        refuse('identity')
    namespace = link('/proc/self/ns/net')
    init_namespace = namespace if pid == 1 else link('/proc/1/ns/net')
    host = link('expected_host_namespace')
    if any(not isinstance(value, str) or not re.fullmatch(r'net:\[[0-9]{1,20}\]', value) for value in [namespace, init_namespace, host]) or namespace != init_namespace or namespace == host:
        refuse('identity')
    dev = read('/proc/self/net/dev').decode('ascii').splitlines()
    compact = lambda line: re.sub(r'[ \t]', '', line)
    if len(dev) != 3 or compact(dev[0]) != 'Inter-|Receive|Transmit' or compact(dev[1]) != 'face|bytespacketserrsdropfifoframecompressedmulticast|bytespacketserrsdropfifocollscarriercompressed':
        refuse('identity')
    row = re.fullmatch(r'[ \t]*lo:[ \t]+([0-9 \t]+)', dev[2])
    counters = row.group(1).split() if row else []
    if len(counters) != 16 or any(len(value) > 20 or int(value) > 2**64 - 1 for value in counters):
        refuse('identity')
    for fd, mode, inheritable, domain in descriptors:
        if fd in owned:
            if inheritable:
                refuse('inherited_descriptor')
        elif fd > 2 or (stat.S_ISSOCK(mode) and domain != 1):
            refuse('inherited_descriptor')
    return (pid, expected_uid, expected_gid, namespace, init_namespace, host)


def _request(family, sequence, port, endian):
    return struct.pack(endian + 'IHHIIBBBBBBBBI', 28, 26, 0x301, sequence, port, family, 0, 0, 0, 0, 0, 0, 0, 0)


def _empty(packet, family, sequence, port, endian):
    data, ancillary, flags, sender = packet
    if type(sender) is not tuple or len(sender) != 2 or any(type(value) is not int for value in sender) or sender != (0, 0) or type(ancillary) is not list or ancillary:
        refuse('provenance')
    if type(flags) is not int or flags < 0 or flags & ~(32 | 8):
        refuse('flags')
    if flags:
        refuse('truncated')
    if type(data) is not bytes or not data:
        refuse('incomplete')
    if len(data) > 65536:
        refuse('budget')
    if len(data) < 16:
        refuse('framing')
    size, kind, nlflags, seq, pid = struct.unpack_from(endian + 'IHHII', data)
    if size < 16 or size > len(data) or (size + 3) // 4 * 4 > len(data) or any(data[size:(size + 3) // 4 * 4]):
        refuse('framing')
    if seq != sequence:
        refuse('sequence')
    if pid != port:
        refuse('port')
    if nlflags & 16:
        refuse('interrupted')
    if nlflags & 32:
        refuse('filtered')
    if nlflags != 2:
        refuse('flags')
    if kind == 2:
        refuse('kernel_error')
    if kind == 4:
        refuse('overrun')
    if kind == 24:
        if size < 28 or data[16] != family:
            refuse('framing')
        refuse('route_present')
    if kind != 3:
        refuse('unexpected')
    if size != 20 or len(data) != 20:
        refuse('framing')
    if struct.unpack_from(endian + 'i', data, 16)[0] != 0:
        refuse('kernel_error')


def _observe(io):
    handles = []
    cleanup = True
    reason = 'unavailable'
    ok = False
    phase = 'identity'
    try:
        previous = -1.0
        def now():
            nonlocal previous
            value = io.now()
            if type(value) not in (int, float) or not math.isfinite(value) or value < previous or value < 0:
                refuse('clock')
            previous = value
            return value
        start = now()
        def deadline():
            if now() - start >= 3:
                refuse('timeout')
        identity = io.identity()
        def stable():
            nonlocal phase
            phase = 'identity'
            if io.identity() != identity:
                refuse('identity_changed')
            deadline()
        ports = []
        for family in [2, 10]:
            stable()
            phase = 'open_failed'
            handle = io.open()
            if handle in handles:
                refuse('descriptor')
            handles.append(handle)
            if handle.get_inheritable() or handle.family != socket.AF_NETLINK or handle.proto != socket.NETLINK_ROUTE or handle.type != socket.SOCK_RAW:
                refuse('descriptor')
            handle.bind((0, 0))
            local = handle.getsockname()
            if type(local) is not tuple or len(local) != 2 or type(local[0]) is not int or not 0 < local[0] <= 0xffffffff or type(local[1]) is not int or local[1] != 0 or local[0] in ports:
                refuse('port')
            ports.append(local[0])
            began = now()
            request = _request(family, family, local[0], io.endian)
            phase = 'send_failed'
            if handle.sendto(request, (0, 0)) != len(request):
                refuse('send_failed')
            deadline()
            remaining = min(1 - (now() - began), 3 - (now() - start))
            phase = 'receive_failed'
            if remaining <= 0 or not io.ready(handle, remaining):
                refuse('timeout')
            packet = handle.recvmsg(65536, 0, socket.MSG_DONTWAIT)
            if now() - began >= 1:
                refuse('timeout')
            _empty(packet, family, family, local[0], io.endian)
            if io.ready(handle, 0):
                refuse('unexpected')
            stable()
        ok, reason = True, 'complete_empty_both'
    except Refused as error:
        reason = str(error)
    except OSError as error:
        reason = {errno.EINTR: 'interrupted', errno.ENOBUFS: 'overrun', errno.ETIMEDOUT: 'timeout'}.get(error.errno, phase)
    except Exception:
        reason = 'invalid_input'
    finally:
        for handle in reversed(handles):
            try:
                handle.close()
                if handle.fileno() != -1:
                    cleanup = False
            except Exception:
                cleanup = False
    if ok:
        try:
            deadline()
        except Exception:
            ok, reason = False, 'timeout'
    if ok and not cleanup:
        ok, reason = False, 'cleanup_failed'
    if reason not in REASONS:
        ok, reason = False, 'invalid_input'
    return dict(scope='parent_shadow', ok=ok, reason=reason, cleanupOk=cleanup)


class _LinuxIO:
    endian = '<' if sys.byteorder == 'little' else '>'
    def __init__(self):
        self.owned = []
    @staticmethod
    def now():
        return time.monotonic()
    def identity(self):
        if sys.platform != 'linux':
            refuse('unavailable')
        def read(path):
            with open(path, 'rb', buffering=0) as stream:
                output = bytearray()
                while len(output) <= 65536:
                    chunk = stream.read(min(8192, 65537 - len(output)))
                    if not chunk:
                        return bytes(output)
                    output.extend(chunk)
            refuse('budget')
        def link(path):
            return os.environ.get('LANGFUSE_OFFLINE_HOST_NETNS', '') if path == 'expected_host_namespace' else os.readlink(path)
        current = (sys.platform, os.getpid(), os.getresuid(), os.getresgid())
        uid = int(os.environ.get('LANGFUSE_OFFLINE_HOST_UID', '0'))
        gid = int(os.environ.get('LANGFUSE_OFFLINE_HOST_GID', '0'))
        owned = {value.fileno() for value in self.owned}
        baseline = _private_identity(read, link, current, uid, gid, [], owned)
        descriptors = []
        names = []
        with os.scandir('/proc/self/fd') as directory:
            for entry in directory:
                if len(names) >= 8:
                    refuse('budget')
                names.append(entry.name)
        for text in names:
            fd = int(text)
            try:
                mode = os.fstat(fd).st_mode
                domain = None
                if stat.S_ISSOCK(mode):
                    probe = socket.socket(fileno=fd)  # Wrap existing FD only, never create a socket.
                    try:
                        domain = probe.getsockopt(socket.SOL_SOCKET, 39)  # Linux SO_DOMAIN
                    finally:
                        probe.detach()
                descriptors.append((fd, mode, os.get_inheritable(fd), domain))
            except OSError as error:
                if error.errno != errno.EBADF:
                    raise
        checked = _private_identity(read, link, current, uid, gid, descriptors, owned)
        if checked != baseline:
            refuse('identity_changed')
        return checked
    def open(self):
        # Recheck at the actual allocation boundary, not only in orchestration.
        self.identity()
        handle = socket.socket(socket.AF_NETLINK, socket.SOCK_RAW | socket.SOCK_CLOEXEC, socket.NETLINK_ROUTE)
        try:
            handle.setblocking(False)
            if handle.get_inheritable():
                refuse('descriptor')
        except Exception:
            handle.close()
            raise
        self.owned.append(handle)
        return handle
    @staticmethod
    def ready(handle, timeout):
        readable, writable, exceptional = select.select([handle], [], [handle], timeout)
        if writable or exceptional:
            refuse('io_failed')
        return readable == [handle]


def _main():
    if len(sys.argv) != 1:
        result = dict(scope='parent_shadow', ok=False, reason='invalid_input', cleanupOk=True)
    else:
        result = _observe(_LinuxIO())
    print(json.dumps(result, separators=(',', ':')))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(_main())
