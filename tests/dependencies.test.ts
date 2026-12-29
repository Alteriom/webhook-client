/**
 * Every runtime dependency of a published package is installed into every
 * consumer's tree, used or not. `zod ^3.24.1` was declared here but never
 * imported, and every 3.x is affected by GHSA-mrhx-c7xc-m3w5 with no patched
 * 3.x release, so each consumer inherited a high-severity alert for nothing.
 *
 * 1. Every `dependencies` entry is imported by src/.
 * 2. No runtime package below its security floor is locked here, so CI and
 *    the published build run against patched copies.
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

const imported = new Set(
  sourceFiles(path.join(root, 'src')).flatMap((file) =>
    [...fs.readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)['"]([^'".][^'"]*)['"]/g)]
      .map((m) => m[1])
      .filter((spec) => !spec.startsWith('node:'))
      .map((spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])),
  ),
);

function below(version: string, floor: string): boolean {
  const [a, b] = [version, floor].map((v) => v.split('-')[0].split('.').map(Number));
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

// follow-redirects (via axios): GHSA credential-header leaks across redirects, fixed in 1.16.2.
// axios: GHSA-6746-99mh-37fc (high, prototype-polluted unsubscribe crashes the
// process, fixed in 1.21.0) and a medium fixed in 1.22.0; the newer floor covers both.
const FLOORS = [
  { name: 'follow-redirects', floor: '1.16.2' },
  { name: 'axios', floor: '1.22.0' },
];

describe('runtime dependencies', () => {
  it.each(Object.keys(pkg.dependencies ?? {}))('%s is imported by src/', (name) => {
    expect(imported.has(name)).toBe(true);
  });

  it.each(FLOORS)('no $name below $floor is locked', ({ name, floor }) => {
    const vulnerable = Object.entries<{ version?: string }>(lock.packages ?? {})
      .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
      .filter(([, value]) => below(value.version ?? '0.0.0', floor))
      .map(([key, value]) => `${key}@${value.version}`);
    expect(vulnerable).toEqual([]);
  });
});
