"""Deterministic fake IO only: no real socket or route query."""
import importlib.util
import pathlib
import socket
import struct
import unittest
from unittest.mock import patch
spec = importlib.util.spec_from_file_location('observer', pathlib.Path(__file__).parents[1] / 'netlink-parent-observer.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


# Linux fixture constants on hosts without AF_NETLINK; never a production fallback.
NETLINK_FAMILY = getattr(socket, 'AF_NETLINK', 16)
NETLINK_PROTOCOL = getattr(socket, 'NETLINK_ROUTE', 0)


class Handle:
    family, proto, type = NETLINK_FAMILY, NETLINK_PROTOCOL, socket.SOCK_RAW
    def __init__(self, io, index):
        self.io, self.index, self.closed = io, index, False
    def get_inheritable(self): return False
    def bind(self, address): self.io.calls.append(('bind', address))
    def getsockname(self): return (701 + self.index, 0)
    def sendto(self, data, address):
        self.io.sent.append(data)
        self.io.calls.append(('send', address))
        return len(data)
    def recvmsg(self, size, ancillary, flags):
        self.io.calls.append(('recv', size, ancillary, flags))
        return (struct.pack(self.io.endian + 'IHHIIi', 20, 3, 2, 2 if self.index == 0 else 10, 701 + self.index, 0), [], 0, (0, 0))
    def close(self): self.io.closed.append(self.index); self.closed = True
    def fileno(self): return -1 if self.closed else self.index + 3


class IO:
    endian = '<'
    def __init__(self): self.calls, self.sent, self.closed, self.handles, self.tick = [], [], [], [], 0
    def identity(self): self.calls.append(('identity',)); return ('synthetic-private',)
    def now(self): return self.tick
    def open(self):
        value = Handle(self, len(self.handles)); self.handles.append(value); return value
    def ready(self, handle, timeout): return timeout > 0


class Tests(unittest.TestCase):
    def setUp(self):
        self.poison = patch.object(socket, 'socket', side_effect=AssertionError('REAL_SOCKET_FORBIDDEN'))
        self.poison.start()
        self.addCleanup(self.poison.stop)
        for name, value in [('AF_NETLINK', NETLINK_FAMILY), ('NETLINK_ROUTE', NETLINK_PROTOCOL)]:
            constant = patch.object(socket, name, value, create=True)
            constant.start()
            self.addCleanup(constant.stop)
    def observe(self, io):
        result = m._observe(io)
        self.assertNotIn('SYNTHETIC_PRIVATE_', str(result))
        self.assertLess(len(str(result)), 200)
        self.assertEqual(set(result), {'scope', 'ok', 'reason', 'cleanupOk'})
        self.assertTrue(all(h.closed for h in io.handles))
        return result
    def test_pair(self):
        for endian in ['<', '>']:
            io = IO(); io.endian = endian
            result = self.observe(io)
            self.assertTrue(result['ok']); self.assertEqual(io.closed, [1, 0])
            for i, family in enumerate([2, 10]):
                self.assertEqual(io.sent[i], struct.pack(endian + 'IHHIIBBBBBBBBI', 28, 26, 0x301, family, 701+i, family, 0, 0, 0, 0, 0, 0, 0, 0))
    def test_mutations(self):
        for offset in [0, 4, 6, 8, 12, 16]:
            io = IO(); original = Handle.recvmsg
            def bad(handle, *args):
                data, ancillary, flags, sender = original(handle, *args)
                data = bytearray(data); data[offset] ^= 0x80
                return bytes(data), ancillary, flags, sender
            with patch.object(Handle, 'recvmsg', bad): self.assertFalse(self.observe(io)['ok'])
    def test_sender_flags_eof_route(self):
        original = Handle.recvmsg
        for case in ['sender', 'truncated', 'ancillary', 'EOF', 'route', 'filtered', 'interrupted', 'ack', 'tail']:
            io = IO()
            def bad(handle, *args):
                data, ancillary, flags, sender = original(handle, *args)
                if case == 'sender': sender = (99, 0)
                if case == 'truncated': flags = 32
                if case == 'ancillary': ancillary = [(1, 1, b'SYNTHETIC_PRIVATE_CANARY')]
                if case == 'EOF': data = b''
                if case == 'route': data = struct.pack('<IHHII', 28, 24, 2, 2, 701) + bytes([2,0,0,0,254,0,0,1,0,0,0,0])
                if case in ['filtered','interrupted']: data = data[:6] + struct.pack('<H',34 if case == 'filtered' else 18) + data[8:]
                if case == 'ack': data = data[:4] + struct.pack('<H',2) + data[6:]
                if case == 'tail': data += b'X'
                return data, ancillary, flags, sender
            with patch.object(Handle, 'recvmsg', bad):
                result = self.observe(io); self.assertFalse(result['ok']); self.assertEqual(len(io.sent), 1)
    def test_errors(self):
        for method in ['identity', 'open', 'ready', 'now']:
            io = IO(); setattr(io, method, lambda *args: (_ for _ in ()).throw(RuntimeError('SYNTHETIC_PRIVATE_CANARY')))
            self.assertFalse(self.observe(io)['ok'])
    def test_deadline_queue_cleanup(self):
        io = IO(); io.ready = lambda *args: False
        self.assertEqual(self.observe(io)['reason'], 'timeout')
        io = IO(); io.ready = lambda *args: True
        self.assertEqual(self.observe(io)['reason'], 'unexpected')
        io = IO(); original = Handle.close
        def bad(handle): original(handle); raise RuntimeError('SYNTHETIC_PRIVATE_CANARY')
        with patch.object(Handle, 'close', bad):
            result = self.observe(io); self.assertFalse(result['ok']); self.assertFalse(result['cleanupOk'])
    def test_closed_main_no_replay(self):
        with patch.object(m.sys, 'argv', ['observer','replay']), patch('builtins.print'):
            self.assertEqual(m._main(),1)
    def test_real_transport_never_constructed_by_guard_failure(self):
        with patch.object(m._LinuxIO, 'identity', side_effect=m.Refused('identity')):
            self.assertEqual(m._observe(m._LinuxIO())['reason'],'identity')




class IdentityTests(unittest.TestCase):
    def fixture(self):
        def status(pid):
            return ('Pid:\t%d\nUid:\t1001\t1001\t1001\t1001\nGid:\t1001\t1001\t1001\t1001\nGroups:\t\nNoNewPrivs:\t1\n' % pid + ''.join(key+':\t0000000000000000\n' for key in ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'])).encode()
        reads = {'/proc/self/status': status(2), '/proc/1/status': status(1), '/proc/self/net/dev': b'Inter-| Receive | Transmit\nface |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n lo: '+b' '.join([b'0']*16)+b'\n'}
        links = {'/proc/self/ns/net':'net:[202]','/proc/1/ns/net':'net:[202]','expected_host_namespace':'net:[101]'}
        return reads, links
    def check(self, reads, links, descriptors=(), owned=()):
        return m._private_identity(reads.__getitem__, links.__getitem__, ('linux',2,(1001,)*3,(1001,)*3),1001,1001,descriptors,set(owned))
    def test_valid_and_counterexamples(self):
        reads, links = self.fixture(); self.assertTrue(self.check(reads,links))
        for key, old, new in [('/proc/self/status',b'1001\t1001\t1001\t1001',b'0\t1001\t1001\t1001'),('/proc/1/status',b'1001\t1001\t1001\t1001',b'0\t1001\t1001\t1001'),('/proc/self/status',b'Groups:\t\n',b'Groups:\t27\n'),('/proc/self/status',b'NoNewPrivs:\t1',b'NoNewPrivs:\t0'),('/proc/self/status',b'CapBnd:\t0000000000000000',b'CapBnd:\t0000000000000001'),('/proc/self/net/dev',b' lo:',b' eth0:')]:
            changed = dict(reads); changed[key]=changed[key].replace(old,new)
            with self.assertRaises(m.Refused): self.check(changed,links)
        for key,value in [('/proc/self/ns/net','net:[101]'),('/proc/1/ns/net','net:[999]')]:
            changed=dict(links);changed[key]=value
            with self.assertRaises(m.Refused):self.check(reads,changed)
    def test_inherited_descriptors(self):
        reads,links=self.fixture()
        self.check(reads,links,[(1,0o140000,True,1)])  # Trusted stdio AF_UNIX pipe only.
        for descriptors in [[(1,0o140000,True,2)],[(1,0o140000,True,16)],[(3,0o010000,False,None)],[(3,0o140000,True,16)]]:
            with self.assertRaises(m.Refused):self.check(reads,links,descriptors, [3] if descriptors[0][2] else [])
    def test_real_open_has_guard_before_factory(self):
        with patch.object(m._LinuxIO,'identity',side_effect=m.Refused('identity')),patch.object(socket,'socket',side_effect=AssertionError('SOCKET_FORBIDDEN')):
            with self.assertRaises(m.Refused):m._LinuxIO().open()


class LifecycleTests(Tests):
    def test_identity_change(self):
        io=IO(); count=[0]
        def identity(): count[0]+=1;return ('A' if count[0]<3 else 'B',)
        io.identity=identity
        self.assertEqual(self.observe(io)['reason'],'identity_changed')
    def test_deadline_and_errno(self):
        import errno
        original=Handle.recvmsg
        for number,reason in [(errno.EINTR,'interrupted'),(errno.ENOBUFS,'overrun'),(errno.ETIMEDOUT,'timeout')]:
            with patch.object(Handle,'recvmsg',side_effect=OSError(number,'SYNTHETIC_PRIVATE_CANARY')):self.assertEqual(self.observe(IO())['reason'],reason)
        io=IO()
        def late(handle,*args):
            packet=original(handle,*args);io.tick+=1;return packet
        with patch.object(Handle,'recvmsg',late):self.assertEqual(self.observe(io)['reason'],'timeout')
    def test_short_send_and_unknown_refusal_privacy(self):
        with patch.object(Handle,'sendto',return_value=0):self.assertEqual(self.observe(IO())['reason'],'send_failed')
        io=IO();io.identity=lambda:(_ for _ in ()).throw(m.Refused('SYNTHETIC_PRIVATE_CANARY'))
        self.assertEqual(self.observe(io)['reason'],'invalid_input')
    def test_second_open_and_cleanup_delay(self):
        io=IO();original=io.open
        def fail():
            if io.handles:raise OSError('SYNTHETIC_PRIVATE_CANARY')
            return original()
        io.open=fail;self.assertFalse(self.observe(io)['ok']);self.assertEqual(io.closed,[0])
        original=Handle.close;io=IO()
        def delayed(handle):original(handle);io.tick+=4
        with patch.object(Handle,'close',delayed):self.assertEqual(self.observe(io)['reason'],'timeout')




class FixedTransportTests(unittest.TestCase):
    def test_allocation_cloexec_and_partial_failure_cleanup(self):
        io=m._LinuxIO(); trace=[]
        class Native:
            family, proto, type = NETLINK_FAMILY, NETLINK_PROTOCOL, socket.SOCK_RAW
            def setblocking(self,value):trace.append(('blocking',value))
            def get_inheritable(self):return False
            def close(self):trace.append(('close',))
        def construct(*args):trace.append(('factory',args));return Native()
        with patch.object(io,'identity',side_effect=lambda:trace.append(('guard',))),patch.object(socket,'socket',side_effect=construct),patch.object(socket,'AF_NETLINK',16,create=True),patch.object(socket,'NETLINK_ROUTE',0,create=True),patch.object(socket,'SOCK_CLOEXEC',0x80000,create=True):
            io.open()
        self.assertEqual(trace[0],('guard',));self.assertEqual(trace[1][0],'factory');self.assertEqual(trace[1][1],(16,socket.SOCK_RAW|0x80000,0));self.assertIn(('blocking',False),trace)
        io=m._LinuxIO(); native=Native()
        with patch.object(io,'identity',return_value=()),patch.object(socket,'socket',return_value=native),patch.object(socket,'AF_NETLINK',16,create=True),patch.object(socket,'NETLINK_ROUTE',0,create=True),patch.object(socket,'SOCK_CLOEXEC',0x80000,create=True),patch.object(native,'setblocking',side_effect=OSError('SYNTHETIC_PRIVATE_')):
            with self.assertRaises(OSError):io.open()
        self.assertEqual(io.owned,[]);self.assertIn(('close',),trace)
    def test_parser_unknown_metadata_and_budget(self):
        valid=(struct.pack('<IHHIIi',20,3,2,2,701,0),[],0,(0,0))
        for packet in [(valid[0],None,0,(0,0)),(valid[0],[],0,(False,0)),(b'X'*65537,[],0,(0,0)),(valid[0],[],0,(0,0,0))]:
            with self.assertRaises(m.Refused):m._empty(packet,2,2,701,'<')
    def test_select_is_bounded_and_nonblocking_probe(self):
        handle=object()
        with patch.object(select_module:=m.select,'select',return_value=([handle],[],[])) as select:
            self.assertTrue(m._LinuxIO.ready(handle,0.25));select.assert_called_once_with([handle],[],[handle],0.25)



class SocketTypeTests(unittest.TestCase):
    def setUp(self):
        Tests.setUp(self)  # Poison real factory and supply Linux fixture constants.

    def test_raw_shape_positive(self):
        for endian in ['<', '>']:
            io = IO()
            io.endian = endian
            result = m._observe(io)
            self.assertEqual(Handle.type, socket.SOCK_RAW)
            self.assertTrue(result['ok'])
            self.assertTrue(result['cleanupOk'])
            self.assertEqual(len(io.sent), 2)
            self.assertEqual(io.closed, [1, 0])
            self.assertTrue(all(handle.closed for handle in io.handles))

    def test_invalid_socket_types_stop_before_bind_send(self):
        # Python exposes the base type, not the creation-time CLOEXEC mask.
        for kind in [socket.SOCK_STREAM, socket.SOCK_DGRAM, -1, None, socket.SOCK_RAW | 0x80000]:
            with patch.object(Handle, 'type', kind):
                io = IO()
                result = m._observe(io)
            self.assertEqual(result, dict(scope='parent_shadow', ok=False, reason='descriptor', cleanupOk=True))
            self.assertEqual(io.sent, [])
            self.assertFalse(any(call[0] == 'bind' for call in io.calls))
            self.assertEqual(io.closed, [0])
            self.assertTrue(all(handle.closed for handle in io.handles))

    def test_second_invalid_type_cleanup(self):
        for kind in [socket.SOCK_STREAM, socket.SOCK_DGRAM]:
            io = IO()
            original = io.open
            def invalid_second():
                handle = original()
                if handle.index == 1:
                    handle.type = kind
                return handle
            io.open = invalid_second
            result = m._observe(io)
            self.assertFalse(result['ok'])
            self.assertEqual(result['reason'], 'descriptor')
            self.assertEqual(len(io.sent), 1)  # No send on the invalid second handle.
            self.assertEqual(sum(call[0] == 'bind' for call in io.calls), 1)
            self.assertEqual(io.closed, [1, 0])
            self.assertTrue(all(handle.closed for handle in io.handles))

    def test_related_descriptor_shape_refusals(self):
        for attribute, value in [('family', socket.AF_INET), ('proto', 99)]:
            with patch.object(Handle, attribute, value):
                io = IO()
                result = m._observe(io)
            self.assertEqual(result['reason'], 'descriptor')
            self.assertEqual(io.sent, [])
            self.assertEqual(io.closed, [0])
        with patch.object(Handle, 'get_inheritable', return_value=True):
            io = IO()
            result = m._observe(io)
        self.assertEqual(result['reason'], 'descriptor')
        self.assertEqual(io.sent, [])
        self.assertEqual(io.closed, [0])

    def test_invalid_type_close_failure_is_visible(self):
        original = Handle.close
        def close_then_fail(handle):
            original(handle)
            raise RuntimeError('SYNTHETIC_PRIVATE_CANARY')
        with patch.object(Handle, 'type', socket.SOCK_STREAM), patch.object(Handle, 'close', close_then_fail):
            io = IO()
            result = m._observe(io)
        self.assertEqual(result, dict(scope='parent_shadow', ok=False, reason='descriptor', cleanupOk=False))
        self.assertEqual(io.sent, [])
        self.assertEqual(io.closed, [0])
        self.assertNotIn('SYNTHETIC_PRIVATE_', str(result))


if __name__ == '__main__': unittest.main()
