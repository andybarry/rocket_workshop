#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const defaultRoot = path.resolve(path.dirname(scriptPath), '..');
const remoteHost = 'abarry@ai.stageoneeducation.com';
const remoteDirectory = '/home/abarry/feedback-deploy';

export function parseArguments(args, env = process.env) {
  const options = { check: false, prepareOnly: false, help: false, sshKey: env.FEEDBACK_SSH_KEY || null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--check') options.check = true;
    else if (arg === '--prepare-only') options.prepareOnly = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--ssh-key') {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('--ssh-key requires a file path.');
      options.sshKey = args[++i];
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (options.check && options.prepareOnly) throw new Error('Choose either --check or --prepare-only.');
  return options;
}

function run(command, args, cwd, { capture = false, shell = false } = {}) {
  const result = spawnSync(command, args, {
    cwd, shell, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', windowsHide: true,
  });
  if (result.error) throw new Error(`${path.basename(command)} could not start: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = capture ? (result.stderr || result.stdout || '').trim() : '';
    throw new Error(`${path.basename(command)} failed (${result.status ?? result.signal}).${detail ? ` ${detail}` : ''}`);
  }
  return (result.stdout || '').trim();
}

function runNpm(args, root, capture = false) {
  // Prefer the npm CLI beside Node, avoiding cmd.exe argument interpretation.
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(npmCli)) return run(process.execPath, [npmCli, ...args], root, { capture });
  // All npm arguments below are fixed by this script; no user text enters a shell.
  return run(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, root, {
    capture, shell: process.platform === 'win32',
  });
}

export function cleanSourceRevision(root) {
  const gitRoot = run('git', ['rev-parse', '--show-toplevel'], root, { capture: true });
  const relativeRoot = path.relative(gitRoot, root).split(path.sep).join('/') || '.';
  const changes = run('git', ['status', '--porcelain=v1', '--untracked-files=all', '--', relativeRoot], gitRoot, { capture: true });
  if (changes) throw new Error(`Commit or remove pending feedback source changes before preparing a release:\n${changes}`);
  const revision = run('git', ['rev-parse', 'HEAD'], gitRoot, { capture: true });
  if (!/^[a-f0-9]{40,64}$/.test(revision)) throw new Error('Could not determine the source revision.');
  // Ignore rules must never allow unversioned backend source into a release.
  const sourceFiles = ['package.json', 'package-lock.json', 'server.js', 'scripts/deploy-release.py'];
  for (const name of fs.readdirSync(path.join(root, 'database'))) {
    if (/\.(?:js|sql)$/.test(name)) sourceFiles.push(`database/${name}`);
  }
  run('git', ['ls-files', '--error-unmatch', '--', ...sourceFiles], root, { capture: true });
  return revision;
}

function assertRegularFile(root, relative) {
  const absolute = path.join(root, relative);
  const info = fs.lstatSync(absolute);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Release source must be a regular file: ${relative}`);
}

function assertSourceInputs(root) {
  for (const relative of ['server.js', 'database/db.js', 'database/schema.sql', 'package.json', 'package-lock.json', 'scripts/deploy-release.py']) {
    assertRegularFile(root, relative);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const dependency of ['better-sqlite3', 'express', 'cors']) {
    if (!manifest.dependencies?.[dependency]) throw new Error(`Runtime dependency ${dependency} must be in dependencies, not devDependencies.`);
  }
  if (!manifest.scripts?.build) throw new Error('package.json must define a local build command.');
}

export function collectReleaseFiles(root) {
  const files = ['package.json', 'package-lock.json', 'server.js'];
  for (const relative of files) assertRegularFile(root, relative);
  for (const directory of ['database', 'dist']) {
    const info = fs.lstatSync(path.join(root, directory));
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Release directory must not be a symlink: ${directory}`);
  }
  // Only code/schema go in the database directory. Never copy its data/backups.
  for (const entry of fs.readdirSync(path.join(root, 'database'), { withFileTypes: true })) {
    if (/\.(?:js|sql)$/.test(entry.name)) {
      const relative = `database/${entry.name}`;
      if (!['database/db.js', 'database/schema.sql'].includes(relative)) {
        throw new Error(`Database source requires a coordinated deployment/migration review: ${relative}`);
      }
      assertRegularFile(root, relative);
      files.push(relative);
    }
  }
  const walkDist = relative => {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const next = `${relative}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Release cannot contain symlinks: ${next}`);
      if (entry.name.startsWith('.') || /\.(?:db|sqlite|sqlite3)(?:-|$)/i.test(entry.name) ||
          ['ecosystem.config.cjs', 'feedback.service'].includes(entry.name)) {
        throw new Error(`Unexpected runtime data in frontend build: ${next}`);
      }
      if (entry.isDirectory()) walkDist(next);
      else if (entry.isFile()) files.push(next);
      else throw new Error(`Unsupported release file: ${next}`);
    }
  };
  walkDist('dist');
  for (const required of ['database/db.js', 'database/schema.sql', 'dist/index.html']) {
    if (!files.includes(required)) throw new Error(`Release is missing ${required}.`);
  }
  return files.sort();
}

export function packageRelease(root, revision) {
  const releaseId = `${new Date().toISOString().replace(/[-:.]/g, '')}-${revision.slice(0, 12)}`;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stageone-feedback-release-'));
  const staging = path.join(tempRoot, 'package');
  fs.mkdirSync(staging);
  const files = collectReleaseFiles(root);
  for (const relative of files) {
    const target = path.join(staging, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, relative), target);
  }
  const archive = path.join(tempRoot, `${releaseId}.tar.gz`);
  run('tar', ['-czf', archive, '-C', staging, '.'], root);
  const sha256 = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  const provenance = { releaseId, sourceRevision: revision, archiveSha256: sha256, files };
  fs.writeFileSync(path.join(tempRoot, 'provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
  // Retain the archive and provenance for review; remove only our temporary copy.
  if (path.dirname(staging) !== tempRoot || !path.basename(tempRoot).startsWith('stageone-feedback-release-')) {
    throw new Error('Unexpected temporary staging path.');
  }
  fs.rmSync(staging, { recursive: true });
  return { releaseId, archive, sha256, tempRoot };
}

export function main(args = process.argv.slice(2), root = defaultRoot) {
  const options = parseArguments(args);
  if (options.help) {
    console.log(`Usage: deploy-feedback [--check | --prepare-only] [--ssh-key PATH]

Default: npm ci/build locally, upload an immutable release, then run the
remote deployment engine with memory enforcement, health checks and rollback.
--check        Validate local tools/source and print the plan; no writes or SSH.
--prepare-only Build/package locally; no SSH or production changes.
--ssh-key PATH Select an existing SSH key (or set FEEDBACK_SSH_KEY).

Commit feedback source changes first. SSH uses ${remoteHost} with strict host
key verification. Archives never contain databases, secrets or runtime configs.
The remote engine fails closed if safe deployment prerequisites are unavailable.`);
    return;
  }
  assertSourceInputs(root);
  const revision = cleanSourceRevision(root);
  runNpm(['--version'], root, true);
  run('tar', ['--version'], root, { capture: true });
  const sshOptions = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=15'];
  if (options.sshKey) {
    const key = path.resolve(options.sshKey);
    if (!fs.lstatSync(key).isFile()) throw new Error('The selected SSH key must be an existing regular file.');
    sshOptions.push('-i', key);
  }
  if (!options.prepareOnly) run('ssh', ['-V'], root, { capture: true });
  console.log(`Source revision: ${revision}\nTarget: ${remoteHost}:${remoteDirectory}`);
  if (options.check) {
    console.log('Local checks passed. No files built/uploaded and no remote commands run. Remote health, database, service manager and memory-cap prerequisites are checked by the deployment engine before activation.');
    return;
  }
  console.log('Installing locked dependencies and building locally...');
  runNpm(['ci'], root);
  runNpm(['run', 'build'], root);
  if (cleanSourceRevision(root) !== revision) throw new Error('Source revision changed during the build. Refusing to package.');
  const release = packageRelease(root, revision);
  const engineSnapshot = path.join(release.tempRoot, 'deploy-release.py');
  fs.copyFileSync(path.join(root, 'scripts', 'deploy-release.py'), engineSnapshot);
  if (cleanSourceRevision(root) !== revision) throw new Error('Source changed while packaging. Refusing to upload.');
  console.log(`Prepared: ${release.archive}\nSHA-256: ${release.sha256}\nProvenance: ${path.join(release.tempRoot, 'provenance.json')}`);
  if (options.prepareOnly) return;

  const remoteEngine = `${remoteDirectory}/deploy-release-${release.releaseId}.py`;
  const remoteArchive = `${remoteDirectory}/${release.releaseId}.tar.gz`;
  // Generated remote paths contain no shell metacharacters or user-supplied text.
  // Reject a redirected state directory before install could chmod its target.
  run('ssh', [...sshOptions, remoteHost, `test ! -L ${remoteDirectory} && install -d -m 700 -- ${remoteDirectory}`], root);
  run('scp', [...sshOptions, engineSnapshot, `${remoteHost}:${remoteEngine}`], root);
  run('ssh', [...sshOptions, remoteHost, `python3 ${remoteEngine} --check`], root);
  run('scp', [...sshOptions, release.archive, `${remoteHost}:${remoteArchive}`], root);
  run('ssh', [...sshOptions, remoteHost, `python3 ${remoteEngine} --archive ${remoteArchive} --sha256 ${release.sha256} --release-id ${release.releaseId}`], root);
  console.log('Feedback release activated and remote health checks passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try { main(); } catch (error) { console.error(`Feedback deployment stopped: ${error.message}`); process.exitCode = 1; }
}
