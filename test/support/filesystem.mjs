import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

/**
 * Assert a file was created with restrictive permission bits.
 *
 * Windows does not report POSIX mode bits from stat(): Node returns 0o666 for
 * regular files there regardless of the actual ACL. Upstream fixed this the
 * same way: on win32 only assert the file exists with some mode bits.
 */
export async function assertRestrictiveMode(path, expectedMode) {
  const actualMode = (await stat(path)).mode & 0o777;
  if (process.platform === 'win32') {
    assert.ok(actualMode > 0, `expected ${path} to exist with filesystem mode bits`);
    return;
  }
  assert.equal(actualMode, expectedMode);
}

/** Normalize Windows backslashes so POSIX-style path patterns match on every platform. */
export function toPosixPath(path) {
  return path.replaceAll('\\', '/');
}

/** Escape a filesystem path for safe use inside a RegExp (backslash-heavy on Windows). */
export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** assert.match against a path, normalizing separators first. */
export function assertPathMatches(path, pattern) {
  assert.match(toPosixPath(path), pattern);
}

/** Assert a staged path resolves inside root (Windows separator aware). */
export function assertPathInside(root, path) {
  const relativePath = relative(resolve(root), resolve(path));
  assert.equal(
    relativePath !== ''
      && relativePath !== '..'
      && !relativePath.startsWith('..\\')
      && !relativePath.startsWith('../')
      && !isAbsolute(relativePath),
    true,
    'staged path stays in the Session cwd',
  );
}

function isLinkPrivilegeError(error) {
  return ['EACCES', 'EPERM', 'ENOSYS', 'UNKNOWN'].includes(error?.code);
}

/**
 * Link a directory, degrading symlink -> junction -> real copy on Windows hosts
 * without symlink privileges. Returns the strategy used ('symlink'|'junction'|'copy').
 */
export async function linkDirectory(target, link) {
  const { symlink, cp } = await import('node:fs/promises');
  try {
    await symlink(target, link, 'dir');
    return 'symlink';
  } catch (error) {
    if (!isLinkPrivilegeError(error)) throw error;
  }
  try {
    await symlink(target, link, 'junction');
    return 'junction';
  } catch (error) {
    if (!isLinkPrivilegeError(error)) throw error;
  }
  await cp(target, link, { recursive: true });
  return 'copy';
}

/** Create a directory/file link, skipping the test when the host denies symlink privileges. */
export async function symlinkOrSkip(t, target, path, type) {
  try {
    const { symlink } = await import('node:fs/promises');
    await symlink(target, path, type);
    return true;
  } catch (error) {
    if (isLinkPrivilegeError(error)) {
      t.skip(`symlink privileges are unavailable on this host: ${error.code}`);
      return false;
    }
    throw error;
  }
}
