#!/usr/bin/env python3
"""Two separate native endpoints, synthetic data, loopback only; no relay or credentials."""
import base64
import json
import pathlib
import queue
import subprocess
import threading
import time

ROOT = pathlib.Path(__file__).resolve().parent
BINARY = ROOT / '.build/substrate-blood-p2p'

class Sidecar:
    def __init__(self):
        self.process = subprocess.Popen([str(BINARY)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.events = queue.Queue()
        self.history = []
        def read():
            for line in self.process.stdout:
                self.events.put(json.loads(line))
        threading.Thread(target=read, daemon=True).start()
    def send(self, op, **args):
        self.process.stdin.write((json.dumps(dict(op=op, **args))+'\n').encode())
        self.process.stdin.flush()
    def wait(self, event, timeout=10):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            try:
                item = self.events.get(timeout=min(.1, max(.001, end-time.monotonic())))
            except queue.Empty:
                if self.process.poll() is not None:
                    raise AssertionError(f'sidecar exited {self.process.returncode}: {self.process.stderr.read().decode()}')
                continue
            self.history.append(item)
            if item['event'] == event:
                return item
            if item['event'] == 'error':
                raise AssertionError(item)
        raise AssertionError(f'timed out waiting for {event}: {[x.get("event") for x in self.history]}')
    def close(self):
        if self.process.poll() is None:
            self.process.stdin.close()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        assert self.process.returncode == 0, self.process.stderr.read().decode()


def pair(wrong_pin=False):
    a, b = Sidecar(), Sidecar()
    try:
        a.send('identity', seedHex='01'*32)
        b.send('identity', seedHex='02'*32)
        ka, kb = a.wait('identity')['peerKey'], b.wait('identity')['peerKey']
        a.send('init', seedHex='01'*32, peerKey=('03'*32 if wrong_pin else kb), initiator=True)
        b.send('init', seedHex='02'*32, peerKey=ka, initiator=False)
        a.wait('ready'); b.wait('ready')
        a.send('offer')
        offer = a.wait('offer')['sdp']
        assert '127.0.0.1' in offer
        b.send('accept', sdp=offer)
        answer = b.wait('answer')['sdp']
        a.send('answer', sdp=answer)
        if wrong_pin:
            # Native identity pinning must fail closed. No connection or app payload is accepted.
            end = time.monotonic() + 3
            seen = []
            while time.monotonic() < end:
                try:
                    ev = a.events.get(timeout=.1)
                    seen.append(ev)
                    assert ev['event'] not in ('connected', 'receive'), ev
                    if ev['event'] == 'closed':
                        assert ev['reason'] == 7, ev  # IdentityMismatch
                        return {'wrongPin': 'rejected', 'reason': ev['reason']}
                except queue.Empty:
                    pass
            raise AssertionError(f'wrong pin did not produce close: {seen}')
        assert a.wait('connected')['peerKey'] == kb
        assert b.wait('connected')['peerKey'] == ka
        count = 0
        # Binary, empty, and a large fragmented frame in both directions.
        for sender, receiver in [(a, b), (b, a)]:
            for data in [b'\x00synthetic\xff\x00', b'', bytes(range(256))*200]:
                sender.send('send', data=base64.b64encode(data).decode(), id=count)
                assert sender.wait('sent')['id'] == count
                assert base64.b64decode(receiver.wait('receive')['data'], validate=True) == data
                count += 1
        a.send('send', data='invalid!')
        assert a.wait('error')['message'].startswith('invalid base64')
        a.send('send', data=base64.b64encode(b'x'*65498).decode())
        assert '65497' in a.wait('error')['message']
        a.send('close'); b.send('close')
        a.wait('closed'); b.wait('closed')
        return {'frames': count, 'bidirectional': True, 'largeFrameBytes': 51200, 'invalidBase64': 'rejected', 'oversize': 'rejected', 'gracefulClose': True}
    finally:
        a.close(); b.close()


def policy_checks():
    ep = Sidecar()
    try:
        ep.send('init', seedHex='01'*32, peerKey='02'*32, initiator=True,
                allowPrivateLan=True, bindIp='127.0.0.1', allowRemoteIp='8.8.8.8')
        assert 'RFC1918' in ep.wait('error')['message']
        ep.send('init', seedHex='01'*32, peerKey='02'*32, initiator=True, bindIp='10.1.2.3')
        assert 'allowPrivateLan' in ep.wait('error')['message']
        ep.send('init', seedHex='01'*32, peerKey='02'*32, initiator=True,
                allowPrivateLan=True, bindIp='010.0.0.1', allowRemoteIp='10.0.0.2')
        assert 'canonical' in ep.wait('error')['message']
        return {'publicTarget': 'rejected', 'implicitLan': 'rejected', 'ambiguousIp': 'rejected'}
    finally:
        ep.close()

def destination_guard():
    a, b = Sidecar(), Sidecar()
    try:
        a.send('identity', seedHex='01'*32); b.send('identity', seedHex='02'*32)
        ka, kb = a.wait('identity')['peerKey'], b.wait('identity')['peerKey']
        a.send('init', seedHex='01'*32, peerKey=kb, initiator=True)
        b.send('init', seedHex='02'*32, peerKey=ka, initiator=False)
        a.wait('ready'); b.wait('ready')
        a.send('offer')
        sdp = a.wait('offer')['sdp'].replace('127.0.0.1', '127.0.0.2')
        b.send('accept', sdp=sdp)
        assert 'exact remote IP' in b.wait('error')['message']
        assert not any(x['event'] in ('connected', 'receive') for x in b.history)
        return 'SDP target outside configured IP refused'
    finally:
        a.close(); b.close()

if __name__ == '__main__':
    print(json.dumps({'transport': pair(), 'pinning': pair(True), 'policy': policy_checks(), 'destinationGuard': destination_guard()}, sort_keys=True))
