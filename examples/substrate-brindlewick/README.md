# Brindlewick Games in Substrate Blood

The tower went dark. A boat still sails past it, but Lanternwake’s latest update misses the last beacon. Can the team restore the game before anyone ships the next build?

Brindlewick Games is a fictional studio. In this example CREATE SOMETHING built the game’s simulation kernels, engine, runtime and three agents. Now the team runs them in Substrate Blood. The download contains a small executable replay simulation and scripted agents. It uses sample player feedback and never connects to a game server, model provider or player account.

## Open the studio

Use a Mac with Substrate Blood build 198 or later in `~/Applications` or `/Applications` and system jq at `/usr/bin/jq`. Unzip into a fresh writable folder. Open **Brindlewick.command** and keep its Terminal window open. The first replay and the local rollback run automatically.

1. Open **Inbox** (⇧⌘I). **Watch** reports that build 1.1 lit just two of three beacons in 12 ticks. **Recovery** reproduced the error, restored 1.0 locally and ran the same course again. The journal in `runs/runtime.json` keeps both results.
2. Choose **Manage → Try update 1.2 → Run now**. Leave all four schedules paused. Click **Done** when the check finishes. Reopen **Inbox** for Watch’s confirmation. If needed, choose **Manage → Refresh → Done** after a few seconds.
3. **Studio** reads [sample requests](feedback.json). Two players want to build challenges. One wants to race a replay. Would players come back for a weekly course made by another player? A library of community routes and the runs that beat them could give players a reason to stay. The team decides whether to test that idea and track return visits.

Change a player’s `request` from `challenge` to `replay` and save. After the next scan, refresh the inbox and compare Studio’s counts. Earlier notifications are history. No player is contacted.

Close the demo window to stop the foreground watcher. Use a fresh extraction to repeat the incident. Keep `.brindlewick/` and `runs/` private. The separate [configuration](config/automations.json) requires the full workspace. [Portable profiles](config/bots/README.md) are optional.

## Replay the failure

From this folder in Terminal, a fresh workspace supports this sequence.

```sh
./brindlewick setup    # Seed 1.0 and the failing 1.1 replay
./brindlewick replay   # Inspect the active build
./brindlewick scan     # Watch, recover and review feedback
./brindlewick update   # Explicitly try 1.2 locally
./brindlewick scan     # Deliver the result
./brindlewick inbox    # Unread items
./brindlewick history  # All native job results
```

Run `./verify` for an isolated regression rehearsal. If executable bits were lost during extraction, inspect the files before running `chmod +x Brindlewick.command brindlewick verify`.

## How Harbor Run works

- [Movement and light kernels](engine/kernels.jq) move one grid cell per tick and test the lantern’s radius. [The engine](engine/game.jq) starts at (0,0) and plays `EEEEENEEEEES`. The boat must reach (10,0) with all three beacons lit in 12 ticks.
- At tick 11 the boat reaches (10,1), exactly one cell from the tower at (10,2). Build 1.1 uses a strict distance test. Build 1.2 includes the boundary again.
- [The runtime](engine/runtime.jq) checks the entire journal against fresh simulations. [Recovery](jobs/notice) can switch only the known 1.1 failure to the bundled 1.0 rules. It commits the new local state only when the replay passes. Unknown or changed evidence blocks the write. Nothing generates code or deploys a release.
- [The foreground script](brindlewick) checks the log every second and looks for feedback every five seconds by default. [Watch settings](config/watch.json) control both intervals. Native jobs run by explicit invocation, recorded as manual runs. Identical evidence stays quiet between scans.

Try a route that reaches the tower but misses the finish. This command needs only jq and leaves the studio untouched.

```sh
jq -L engine -n 'include "game"; play((harbor | .moves="EEEEENEEEEEN"); "1.1")'
```
