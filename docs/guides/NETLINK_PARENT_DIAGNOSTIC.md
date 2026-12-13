# Parent-only route diagnostic: fake IO slice

The internal engine in this guide remains a disconnected fake-IO slice. The later fixed [synthetic parent observation](NETLINK_PARENT_OBSERVATION.md) adds an argument-free Linux-only Python binding and proposed synthetic workflow wiring for review; it is not activated or published by local implementation. No normal runtime, child permission or proc acceptance rule changes. The entry accepts no IO, query configuration or replay transcript; supplying an argument refuses. Trusted namespace/identity metadata from the synthetic launcher is mandatory.

Run the disconnected tests explicitly with existing pinned Node 22.23.4:

```sh
node --test scripts/test/netlink-parent-diagnostic.test.mjs scripts/test/netlink-empty-validator.test.mjs
```

The internal `runParentDiagnosticWithIo()` in `scripts/netlink-parent-diagnostic-core.mjs` is a test seam, not a production input API. Only its explicit standalone test imports it. Its strict plain-data/function dependency object contains:

| Function | Test IO contract |
| --- | --- |
| `byteOrder()` | Return explicit `le`/`be`; no platform guess. |
| `identity()` | Return a complete supplied self/PID1 snapshot, including expected UID/GID, all four UID/GID forms, zero groups/capabilities, NNP, PID/proc view and separated matching namespaces. This is not an OS observer. |
| `now()` | Finite nonnegative nondecreasing monotonic milliseconds. |
| `nextSequence()` | Distinct nonzero uint32 sequences. |
| `open(family)` | Only families 2/10, return one newly owned integer handle >=3 and local port ID; no arbitrary endpoint/request. Throws must retain no unreturned resource. |
| `send(handle, bytes)` | Exactly the canonical 28-byte all-table GETROUTE request; short send refuses, no retry. |
| `receive(handle, options)` | Supplied recvmsg-shaped data or fixed error event; options bound bytes/time and carry abort signal. Must honor abort/close and never allocate after cancellation. |
| `peek(handle)` | Synchronous nonblocking queue check: null only when no immediately queued data. It cannot prove nothing arrives later. |
| `close(handle)` | Synchronous close acknowledgement: exactly true. Failure cannot yield success; continue closing other unique handles in reverse acquisition order. |
| `armTimeout(ms, callback)` | Install receive watchdog and return synchronous cancellation; failure must not leak an unreturned timer. |

The engine checks snapshot validity and consistency before/after requests, opens only the two family handles, copies exact requests to send, snapshots bounded response bytes, and delegates all response grammar to the existing codec. EOF or other failed evidence stops immediately; no second request follows a first-family EOF. Expected complete-empty IPv4 prefix alone remains insufficient. A queued response, populated second family, changed identity or namespace, bad port/sequence, malformed packet or absent IO refuses.

Bounds are one receive per family (the strict zero-route grammar only permits DONE), 64KiB per datagram, 1second per family and 3seconds overall according to injected monotonic IO, plus injected receive watchdog. No deadline or timer implementation is provided. The watchdog races a pending asynchronous read and aborts before handle cleanup; it does not make arbitrary synchronous IO preemptible. Actual transport must be nonblocking/deadline-aware, and an independently reviewed trusted-parent/process boundary must enforce wall-clock termination and actual kernel descriptor closure. Fake close acknowledgements and fake clock tests do not prove those OS properties. The engine cannot recover an unreturned leaked handle from a broken `open()` implementation or force closure when a transport lies/fails; it refuses and reports cleanup failure rather than claiming safety.

Results are fixed `{scope:'parent_shadow',ok,reason,cleanupOk}`. Existing finite codec reasons and fixed adapter/identity/request/clock/open/send/receive/timeout/cleanup reasons contain no raw input. Original failure reason survives an additional cleanup failure with `cleanupOk:false`; cleanup failure alone changes an otherwise positive result to refusal. No snapshot, descriptor/port/sequence/namespace, route bytes, counts, extack, tool output or raw exception is returned/logged. A positive fake transcript is a consistency diagnostic, NOT authenticated kernel evidence or permission to run evaluations.

## Future isolated shadow integration, not implemented or authorized here

A separately reviewed parent-owned transport could obtain actual post-drop self/PID1/interface/netns evidence and recvmsg kernel-envelope metadata, using already installed absolute tooling in a previously authorized isolated Linux namespace. Its production binding must be fixed at source, never caller-selectable replay/configuration. Installed tool/kernel identity, native request encoding, both complete all-table dumps, real clocks/errors/cancellation/closure and absence of inherited route sockets require separate evidence. No host route query, route creation, loopback/sysctl change, capability, installer or new runtime is an acceptable shortcut.

Actual diagnostic execution would remain parent-only and shadow-only: original `ipv4_empty/102` or any proc failure still wins, and no evaluator/descendant starts on that failure. It must preserve independent controls/scanner namespaces, runner/tee failure provenance and artifact upload gates. The fixed transport and proposed synthetic-only wiring are documented separately; actual Linux execution still requires separate review and authorization. The internal fake-IO core remains unreferenced by runtime/CI, and its standalone test filename is outside the Langfuse CI glob.

Restricted-child trust is unresolved. A fake/real parent diagnostic, arbitrary pipe/receipt/env flag/nonce or same-PID exec does not self-authenticate a predecessor to standalone restricted Node. Future evidence can establish an explicitly reviewed supervisor-owned inherited-namespace claim: trusted parent gates the ACTUAL final spawn after authoritative proof; actual final child independently verifies namespace/PID1/UID/GID/capabilities/groups/NNP and unchanged native permission canaries; no privileged mutator, namespace switch path or inherited host-network socket exists. That changes ownership of the claim and needs a specific acceptance amendment. It is not independent fresh kernel authentication by the child. If standalone child self-authentication remains mandatory, HOLD cutover rather than add subprocess/addon/worker/network or broad FS grants.

Rollback of the earlier disconnected slice removes its files; rollback of the later proposed synthetic observation restores the original synthetic entry in both roles and removes the fixed binding. Existing proc refusal and launchers need no switch/restoration. Fresh independent review must check fake-IO lifecycle/request/parser/deadline/cleanup/privacy tests and dependency closure first; any transport or CI change is a separate task.
