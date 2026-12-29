#!/bin/bash
# Install repo-owned Codex skills without disturbing unrelated global skills.
# Use symlinks so repo updates stay live and we avoid duplicating files.

set -euo pipefail

MODE=install
if [[ $# -gt 0 ]]; then
    if [[ $# -eq 1 && "$1" == "--check" ]]; then
        MODE=check
    else
        echo "Usage: $0 [--check]" >&2
        exit 2
    fi
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOTFILES_DIR="$(dirname "$SCRIPT_DIR")"
SOURCE_DIR="$DOTFILES_DIR/codex/skills"
TARGET_ROOT="${CODEX_HOME:-$HOME/.codex}"
TARGET_DIR="$TARGET_ROOT/skills"

# Node is already required by the pnpm entrypoint. Its exclusive symlink syscall
# never follows an existing destination directory (unlike portable `ln -s`).
node - "$SOURCE_DIR" "$TARGET_DIR" "$MODE" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [sourceDir, targetDir, mode] = process.argv.slice(2);

function isCorrectLink(target, source) {
    try {
        return fs.lstatSync(target).isSymbolicLink() &&
            fs.realpathSync(target) === fs.realpathSync(source);
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

function exists(target) {
    try {
        fs.lstatSync(target); // Includes dangling links.
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

console.log(mode === 'check' ? 'Checking Codex skills...' : 'Installing Codex skills...');
const skills = fs.readdirSync(sourceDir).filter((name) =>
    !name.startsWith('.') && fs.statSync(path.join(sourceDir, name)).isDirectory()
).sort().map((name) => ({ name, source: path.join(sourceDir, name), target: path.join(targetDir, name) }));

if (mode === 'check') {
    let drift = false;
    for (const { name, source, target } of skills) {
        let status;
        if (!exists(target)) status = 'missing';
        else if (isCorrectLink(target, source)) status = 'linked';
        else if (fs.lstatSync(target).isSymbolicLink()) {
            try {
                fs.realpathSync(target);
                status = 'conflict';
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                status = 'dangling';
            }
        } else status = 'conflict';
        console.log(`  ${status} ${name} → ${target} (requested source: ${source})`);
        if (status !== 'linked') drift = true;
    }
    process.exit(drift ? 1 : 0);
}

// Check the complete source set before creating any skill links. Preserve every
// collision, including alternate and dangling symlinks, for operator resolution.
const conflicts = skills.filter(({ source, target }) => exists(target) && !isCorrectLink(target, source));
if (conflicts.length) {
    for (const { target, source } of conflicts) {
        const current = fs.lstatSync(target).isSymbolicLink() ? ' → ' + fs.readlinkSync(target) : '';
        console.error(`  Preserved ${target}${current} (requested source: ${source})`);
    }
    process.exit(1);
}

if (!skills.length) {
    console.log(`  No repo-owned Codex skills found in ${sourceDir}`);
    process.exit(0);
}
fs.mkdirSync(targetDir, { recursive: true });
for (const { name, source, target } of skills) {
    if (!isCorrectLink(target, source)) {
        try {
            fs.symlinkSync(source, target);
        } catch (error) {
            // A concurrent installer may already have created the correct link.
            // Any other concurrent entry remains untouched; never unlink it.
            if (error.code !== 'EEXIST' || !isCorrectLink(target, source)) throw error;
        }
    }
    console.log(`  Linked ${name} → ${target}`);
}
console.log(`  Linked ${skills.length} repo-owned Codex skill(s)`);
NODE
