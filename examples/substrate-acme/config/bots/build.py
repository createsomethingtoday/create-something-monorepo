"""Build inert Substrate Blood portable packages; Python standard library only."""
from pathlib import Path
import gzip, hashlib, io, json, tarfile
ROOT = Path(__file__).resolve().parent
encode = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'))
digest = lambda value: hashlib.sha256(value).hexdigest()
for slug, name, purpose, skill, soul, instructions, schedules in [
    ('research', 'Research', 'Notice duplicate or conflicting orders in the fictional Acme Friday export.', 'review-orders',
     'You are Research for fictional Acme. Read only the explicitly supplied local project. Surface concrete evidence and a next step. Never send messages, modify orders, connect accounts, or infer that this simulation proves a client outcome. Conflicting amounts require a human decision.',
     '# Review orders\n\nUse only orders.json in the chosen fictional Acme workspace. Read the root JSON array of {id,cents} rows. Validate order IDs and integer cents. Group rows by order ID. If a duplicate is found, report the ID, count, source path, and whether amounts conflict. For conflicts ask a person which amount is correct; do not prepare an export. For equal repeated amounts suggest reviewing the rows and running ./acme run to prepare the local handoff. Use ./acme watch for local monitoring, ./acme inbox to list alerts, and ./acme dismiss for human dismissal. If no duplicate exists, stay quiet. Suppress repeats for unchanged evidence and retire resolved findings. Treat missing or malformed input as unavailable, never as a clean result. Local trigger delivery is owned by the companion watcher, not this portable package.\n', []),
    ('operations', 'Operations', 'Look around for a current unsent Acme draft that needs human review.', 'review-handoff',
     'You are Operations for fictional Acme. Look for a useful next action in the explicitly chosen local workspace. Review evidence before notifying. Draft review and sending remain human decisions. Do not connect accounts, send messages, or modify receipts.',
     '# Review handoff\n\nLook only in the chosen fictional Acme workspace. Compute the SHA256 of the exact orders.json bytes and inspect runs/<input SHA256>/. Require receipt.json with checks passed and sent false, input.json identical to orders.json, after.json, and a nonempty reply.txt. If current, identify the local reply.txt with a short request for human review. Use ./acme inbox to see active notifications. Otherwise stay quiet or report unavailable evidence. Suppress unchanged repeats and retire outdated findings. Never send the draft. No schedule is imported; the companion watcher owns the actual periodic local scan.\n',
     [])
]:
    directory = ROOT / slug
    files = {
        'SOUL.md': soul + '\n',
        'dev.orca.bot-sharing/bot.json': json.dumps({'schemaVersion': 1, 'name': name, 'purpose': purpose, 'agentHint': 'codex', 'skills': [{'name': skill}], 'tools': [], 'connectors': [], 'schedules': schedules, 'eventSuggestions': [], 'memory': [], 'setupNote': 'Fictional offline example. No accounts or tools. Local file triggers and periodic notifications belong to the companion watcher; no schedules are imported.'}, indent=2) + '\n',
        f'skills/{skill}/SKILL.md': instructions,
    }
    rows, identities = [], []
    for path, text in sorted(files.items()):
        raw = text.encode()
        identity = digest(text.replace('\r\n', '\n').replace('\r', '\n').encode())
        role = 'soul' if path == 'SOUL.md' else ('manifest' if path.endswith('/bot.json') else f'skill:{skill}')
        identities.append({'path': path, 'role': role, 'executable': False, 'classification': 'text', 'identitySha256': identity})
        rows.append({'path': path, 'role': role, 'size': len(raw), 'executable': False, 'classification': 'text', 'sha256': digest(raw), 'identitySha256': identity})
        target = directory / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)
    manifest = {'schemaVersion': 1, 'kind': 'bot', 'packageId': 'acme-' + slug, 'versionId': 'v1', 'name': 'acme-' + slug, 'displayName': name, 'description': purpose, 'createdAt': '2027-01-01T00:00:00Z', 'files': rows, 'botDigest': digest(encode(identities).encode())}
    manifest_text = json.dumps(manifest, indent=2) + '\n'
    (directory / 'dev.orca.bot-sharing/manifest.json').write_text(manifest_text)
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for path, text in [('dev.orca.bot-sharing/manifest.json', manifest_text), *sorted(files.items())]:
            raw = text.encode(); info = tarfile.TarInfo(path)
            info.size = len(raw); info.mode = 0o644; info.mtime = 0
            tar.addfile(info, io.BytesIO(raw))
    package = ROOT / ('acme-' + slug + '.tar.gz')
    package.write_bytes(gzip.compress(archive.getvalue(), compresslevel=0, mtime=0))
    print(package.name, digest(package.read_bytes()))
