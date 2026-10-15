import fs from 'node:fs/promises';
import path from 'node:path';
import { PolicyError } from './errors.mjs';

function within(candidate, root) {
  const rel = path.relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function protectedPath(candidate, config) {
  return (config.protectedRoots ?? []).some((root) => within(candidate, root));
}

async function nearestExisting(input) {
  let current = path.resolve(input);
  while (true) {
    try { await fs.access(current); return current; }
    catch {
      const parent = path.dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

export async function assertAllowedPath(input, config, { mustExist = false } = {}) {
  if (typeof input !== 'string' || !input.trim()) throw new PolicyError('Path is required.', 'PATH_REQUIRED');
  const absolute = path.resolve(input);
  if (protectedPath(absolute, config)) throw new PolicyError(`Path is reserved for the local agent and cannot be accessed through filesystem tools: ${absolute}`, 'PATH_PROTECTED');
  if (!config.allowedRoots.some((root) => within(absolute, root))) throw new PolicyError(`Path outside ALLOWED_ROOTS: ${absolute}`, 'PATH_OUTSIDE_ROOT');

  try {
    const real = await fs.realpath(absolute);
    if (protectedPath(real, config)) throw new PolicyError(`Resolved path is reserved for the local agent: ${absolute}`, 'PATH_PROTECTED');
    if (!config.allowedRoots.some((root) => within(real, root))) throw new PolicyError(`Symlink escapes ALLOWED_ROOTS: ${absolute}`, 'SYMLINK_ESCAPE');
    return real;
  } catch (error) {
    if (error instanceof PolicyError) throw error;
    if (mustExist) throw new PolicyError(`Path does not exist or is inaccessible: ${absolute}`, 'PATH_NOT_FOUND');
    const parent = await nearestExisting(path.dirname(absolute));
    const realParent = await fs.realpath(parent).catch(() => parent);
    if (protectedPath(realParent, config)) throw new PolicyError(`Parent path is reserved for the local agent: ${absolute}`, 'PATH_PROTECTED');
    if (!config.allowedRoots.some((root) => within(realParent, root))) throw new PolicyError(`Parent path escapes ALLOWED_ROOTS: ${absolute}`, 'SYMLINK_ESCAPE');
    return absolute;
  }
}

export function isPathWithin(candidate, roots) {
  const absolute = path.resolve(candidate);
  return roots.some((root) => within(absolute, root));
}

export function assertNoProtectedDescendants(candidate, config) {
  const absolute = path.resolve(candidate);
  if ((config.protectedRoots ?? []).some(root => within(path.resolve(root), absolute))) {
    throw new PolicyError('Recursive operation would include protected agent state.', 'PATH_PROTECTED');
  }
}
