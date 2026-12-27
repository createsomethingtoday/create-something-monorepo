# Opt-in host relay (CRE-2884)

For an installed daemon, register the host and offer an Observer pairing URI:

```sh
substrate-tunnel-daemon --serve-relay --host-id host_my_mac --roster-dir /path/to/roster --pair-stdin < /secure/path/identity-jwt.txt
```

The input file contains one current CREATE SOMETHING Identity access-token line
for the `substrate-blood` audience. Obtain it through the existing Identity flow;
never put it in arguments. Standard output includes the short-lived pairing URI,
expiry and registered device ID; treat the URI as a pairing secret and scan it
only on the intended device. Pairing changes the remote registry only when this
command is explicitly invoked with `--pair-stdin`.

Reconnect using the returned device ID and the same macOS user / Keychain:

```sh
substrate-tunnel-daemon --serve-relay --host-id host_my_mac --roster-dir /path/to/roster --device-id dev_host_my_mac
```

Keys persist in the SDK's Apple Keychain service under `host:<host-id>`; lease
epochs persist there too. No Identity token is needed for a registered host's
WebSocket challenge-response. The command uses the SDK production relay base,
`wss://relay.createsomething.space/v1/hosts/<host-id>/ws?role=host`, and the SDK
`POST /v1/pairing/qr/start` control-plane call when pairing.

The roster directory must contain `.cs-fleet/library.json` and a nonempty matching
`.cs-fleet/library.sha256`. This verifies the roster checksum, not its publisher.
Saved archives and workspace state are loaded by the existing snapshot loader;
they are a startup snapshot, with loader-derived timestamps and status fields,
not live agent telemetry. Restart to refresh them.

Relay peers are always restricted to Observer and CREATE SOMETHING, even if an
older registration grants Operator or Webflow access. The SDK supplies encrypted
RPC reads. Live send, stop, approval decisions and handoff return capability
errors because the SDK snapshot dispatcher has no real execution backend. There
are no sample hosts or fabricated chat replies in relay mode. Local socket mode
now requires a roster too; its existing operator dispatcher remains unchanged.

The process sends heartbeats and exits with failure on disconnection. It does not
install a service, auto-reconnect, deploy the Worker, configure the domain, or
recover a Keychain lease epoch that is behind the server. Running concurrent
daemons for one host can supersede each other; keep one owner per host. Actual
runtime, pairing and Keychain checks require a separately authorized invocation
against an available relay. No builds or live registration were performed here.
