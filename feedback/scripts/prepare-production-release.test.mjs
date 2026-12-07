import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanSourceRevision, collectReleaseFiles, packageRelease, parseArguments } from './prepare-production-release.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feedback-release-test-'));
  t.after(() => {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('feedback-release-test-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const [file, text] of Object.entries({
    'package.json': '{}', 'package-lock.json': '{}', 'server.js': '// server',
    'database/db.js': '// database code', 'database/schema.sql': '-- schema',
    'database/feedback.db': 'private database', 'database/feedback.db-wal': 'private WAL',
    'database/backups/feedback.db': 'private backup',
    'dist/index.html': '<script src="/assets/app.js"></script>', 'dist/assets/app.js': '// bundle',
    '.env': 'private env', 'ecosystem.config.cjs': '// runtime config',
    'feedback.service': '# runtime service', 'scripts/deploy-release.py': '# engine',
  })) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return root;
}

test('release allowlist excludes live data, backups and runtime configuration', t => {
  assert.deepEqual(collectReleaseFiles(fixture(t)), [
    'database/db.js', 'database/schema.sql', 'dist/assets/app.js', 'dist/index.html',
    'package-lock.json', 'package.json', 'server.js',
  ]);
});

test('frontend build cannot smuggle environment files or database copies', t => {
  const root = fixture(t);
  for (const name of ['.env.production', 'feedback.db', 'feedback.sqlite-wal', 'ecosystem.config.cjs', 'feedback.service']) {
    const file = path.join(root, 'dist', name);
    fs.writeFileSync(file, 'private');
    assert.throws(() => collectReleaseFiles(root), /Unexpected runtime data/);
    fs.unlinkSync(file);
  }
});

test('new database modules require matching remote migration support', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'database', 'migration.sql'), '-- new migration');
  assert.throws(() => collectReleaseFiles(root), /coordinated deployment\/migration review/);
});

test('symlinked frontend directories are rejected', t => {
  const root = fixture(t);
  const link = path.join(root, 'dist', 'leak');
  try { fs.symlinkSync(path.join(root, 'database'), link, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (error.code === 'EPERM') return t.skip('OS disallows symlink creation'); throw error; }
  assert.throws(() => collectReleaseFiles(root), /cannot contain symlinks/);
  fs.unlinkSync(link);
});

test('a missing database schema prevents packaging', t => {
  const root = fixture(t);
  fs.unlinkSync(path.join(root, 'database', 'schema.sql'));
  assert.throws(() => collectReleaseFiles(root), /missing database\/schema.sql/);
});

test('archive contains only the allowlist and records its exact hash', t => {
  const root = fixture(t);
  const release = packageRelease(root, 'a'.repeat(40));
  t.after(() => {
    assert.equal(path.dirname(release.tempRoot), os.tmpdir());
    assert.ok(path.basename(release.tempRoot).startsWith('stageone-feedback-release-'));
    fs.rmSync(release.tempRoot, { recursive: true, force: true });
  });
  const members = execFileSync('tar', ['-tzf', release.archive], { encoding: 'utf8' })
    .trim().split(/\r?\n/).filter(name => !name.endsWith('/')).map(name => name.replace(/^\.\//, '')).sort();
  assert.deepEqual(members, collectReleaseFiles(root));
  assert.equal(release.sha256, createHash('sha256').update(fs.readFileSync(release.archive)).digest('hex'));
  const provenance = JSON.parse(fs.readFileSync(path.join(release.tempRoot, 'provenance.json'), 'utf8'));
  assert.equal(provenance.sourceRevision, 'a'.repeat(40));
  assert.equal(provenance.archiveSha256, release.sha256);
  assert.ok(!fs.existsSync(path.join(release.tempRoot, 'package')));
});

test('source provenance rejects dirty and ignored untracked backend files', t => {
  const root = fixture(t);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '--quiet');
  git('-c', 'core.autocrlf=false', 'add', '.');
  git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Fixture');
  assert.match(cleanSourceRevision(root), /^[a-f0-9]{40,64}$/);
  fs.appendFileSync(path.join(root, 'server.js'), '\n// uncommitted');
  assert.throws(() => cleanSourceRevision(root), /pending feedback source changes/);
  git('checkout', '--', 'server.js');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), '\ndatabase/hidden.js\n');
  fs.writeFileSync(path.join(root, 'database', 'hidden.js'), '// ignored source');
  assert.throws(() => cleanSourceRevision(root), /did not match any file/);
});

test('mode and key arguments fail closed on ambiguity', () => {
  assert.equal(parseArguments(['--check'], {}).check, true);
  assert.equal(parseArguments(['--prepare-only'], {}).prepareOnly, true);
  assert.equal(parseArguments(['--ssh-key', 'path with spaces/key'], {}).sshKey, 'path with spaces/key');
  assert.equal(parseArguments([], { FEEDBACK_SSH_KEY: 'env-key' }).sshKey, 'env-key');
  assert.throws(() => parseArguments(['--check', '--prepare-only'], {}), /Choose either/);
  assert.throws(() => parseArguments(['--ssh-key'], {}), /requires a file path/);
  assert.throws(() => parseArguments(['--skip-safety'], {}), /Unknown option/);
});
