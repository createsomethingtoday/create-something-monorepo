# Substrate Blood profiles

Research checks the source rows. Operations asks a person to review the reply. Each archive contains a role, one skill and manifest metadata. Neither requests a connection, a tool or a schedule.

From this directory, preview a package with your installed Substrate Blood executable. Change the application path if needed.

```sh
app="$HOME/Applications/Substrate Blood.app/Contents/MacOS/SubstrateBlood"
"$app" --preview-bot "$PWD/acme-research.tar.gz"
"$app" --preview-bot "$PWD/acme-operations.tar.gz"
```

The preview leaves both profiles inactive. Import and permission review are manual and optional. Importing a role alone cannot watch files. The workshop runs two separate script-only automations in its own store.

The unpacked source is alongside each archive. To change a profile, edit the definitions in `build.py`, run `python3 build.py` to regenerate both source folders and archives, then preview again. Python is needed only for this maintenance step.
