# Acme in Substrate Blood

Give your agents something to watch. Research spots a repeated order. You decide when to prepare the reply. Operations checks for a draft and brings it back to the Activity inbox.

## Open the example

Use a Mac with Substrate Blood (tested on build 198), a standard /Users home and system jq at /usr/bin/jq. The separate app must be installed in ~/Applications or /Applications. This download contains the workspace and its configuration. No model account or monorepo install is required.

1. Extract the ZIP to a new writable folder and open **Acme.command**. Keep its Terminal window open. The launcher opens a separate Substrate Blood window with just **Research** and **Operations**.
2. Click **Inbox** in the sidebar or press ⇧⌘I. Research has flagged A-17. Compare the two matching rows in [orders.json](orders.json).
3. Choose **Manage → Prepare the reply → Run now**. Leave the schedules paused. Wait for the checked result, then click **Done** and reopen **Inbox**.
4. Read the Operations draft. If it has not appeared, choose **Manage → Refresh → Done** and reopen **Inbox**. **Mark read** clears the unread indicator. Nothing sends the reply.

Close the Acme window to stop its watcher. The workshop writes its own .acme store and runs folder here. Keep both private. To replay from scratch, extract a fresh copy. Never enable schedules or connect accounts for this exercise.

## Change the evidence

With Acme open, change the last ID from A-18 to A-17 and save. The amounts now disagree. Refresh Automations and reopen Inbox. Research flags the conflict. Preparing a reply stops. Earlier notifications remain historical records. Restore A-18 before continuing.

## Take it apart

- [Automation config](config/automations.json) registers three script-only jobs in the example store. The two profiles use Loupe and Nib artwork from the installed app. [Profile archives](config/bots/README.md) are for separate manual review. No profile import is needed.
- [Watch settings](config/watch.json) control the foreground loop. It checks for changed source bytes every second and looks for a matching handoff every five seconds. The native schedule fields stay paused. The app records manual invocations by the watcher.
- [Notice rules](jobs/notice) decide when to interrupt. A clean export produces NO_REPLY. Unchanged findings stay quiet. [Preparation](jobs/prepare) stores input, checked output, reply and receipt in runs/ by input digest.
- [Build the optional Blood checker](native/README.md) before the first run for a second implementation. Default jobs use macOS zsh and jq inside the native runner. These scripted roles do not contact an AI provider.

## For developers

Run `./verify` in Terminal for a disposable rehearsal. `./acme help` lists the CLI. `./acme dismiss` clears just the terminal copy. Use **Mark read** in Substrate Blood to clear its unread flag.

If executable permissions were lost during extraction, inspect the scripts and use `chmod +x Acme.command acme verify`. For a custom installation path set SUBSTRATE_APP to the absolute .app path before launching. This example does not install the app or modify your existing Space.
