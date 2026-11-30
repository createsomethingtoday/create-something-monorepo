import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';

import type { WorkspaceDefinition } from './registry.js';

export function loadLocalCheckout(raw: string | undefined): WorkspaceDefinition | null {
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('invalid_local_checkout'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_local_checkout');
  const item = value as Record<string, unknown>;
  if (Object.keys(item).sort().join(',') !== 'editableRoots,id,label,root' ||
    typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.id) ||
    typeof item.label !== 'string' || !item.label.trim() || item.label.length > 100 ||
    typeof item.root !== 'string' || !isAbsolute(item.root) || item.root === '/' ||
    !Array.isArray(item.editableRoots) || item.editableRoots.length === 0 ||
    !item.editableRoots.every((part) => typeof part === 'string' && part !== '.' &&
      part.length > 0 && !isAbsolute(part) &&
      !part.split(/[\\/]/).some((segment) => segment === '..' || segment.toLowerCase() === '.git'))) {
    throw new Error('invalid_local_checkout');
  }
  const root = resolve(item.root);
  if (!existsSync(root) || !existsSync(join(root, '.git')) ||
    realpathSync(root) !== root || !statSync(root).isDirectory() ||
    lstatSync(root).isSymbolicLink() ||
    (!statSync(join(root, '.git')).isDirectory() && !statSync(join(root, '.git')).isFile())) {
    throw new Error('invalid_local_checkout');
  }
  const canonicalRoots: string[] = [];
  for (const part of item.editableRoots as string[]) {
    const path = resolve(root, part);
    if (!statSync(path).isDirectory()) throw new Error('invalid_local_checkout');
    // Each editable root must be a strict descendant of the checkout (a symlink must not lead
    // back to the checkout itself, out of it, or into Git metadata).
    const actual = realpathSync(path);
    // No symlink alias: the session baseline and the integrity check compare paths lexically.
    if (actual !== path || !actual.startsWith(root + sep) ||
      actual.slice(root.length).split(sep).some((segment) => segment.toLowerCase() === '.git')) {
      throw new Error('invalid_local_checkout');
    }
    canonicalRoots.push(actual);
  }
  // Editable roots must be disjoint: the session baseline copies each root once.
  if (canonicalRoots.some((a, i) => canonicalRoots.some((b, j) => i !== j && (a === b || a.startsWith(b + sep))))) {
    throw new Error('invalid_local_checkout');
  }
  return {
    id: item.id, label: item.label, sourceRoot: root,
    editableRoots: item.editableRoots as string[], preview: { kind: 'none' }
  };
}
