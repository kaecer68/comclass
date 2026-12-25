import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BACKUP_SCRIPT = join(ROOT, 'deploy/self-hosted/scripts/backup.sh');
const RESTORE_SCRIPT = join(ROOT, 'deploy/self-hosted/scripts/restore.sh');
const RESET_DEMO_SCRIPT = join(ROOT, 'deploy/self-hosted/scripts/reset-demo.sh');

function makeFakeDocker(dir) {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const docker = join(bin, 'docker');
  writeFileSync(
    docker,
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${FAKE_DOCKER_LOG:?}"
if [[ "$*" == *"ps -q garage"* ]]; then echo fakegarage; exit 0; fi
if [[ "$*" == *"pg_dump"* ]]; then printf 'FAKE_PG_DUMP\\n'; exit 0; fi
if [[ "$*" == *"pg_restore --list"* ]]; then printf 'TABLE DATA public whiteboard_documents\\nTABLE public hub_resources\\nTABLE public bridge_entitlements\\n'; exit 0; fi
if [[ "$*" == *"SELECT 1 FROM pg_database"* ]]; then echo 1; exit 0; fi
if [[ "$*" == *"has_database_privilege('public'"* ]]; then echo f; exit 0; fi
if [[ "$*" == *"has_database_privilege('comclass_hub_app'"* ]]; then echo t; exit 0; fi
if [[ "$*" == *"has_database_privilege('comclass_bridge_app'"* ]]; then echo t; exit 0; fi
if [[ "$*" == *"cp garage:/var/lib/garage/data"* ]]; then dest="\${@: -1}"; mkdir -p "$dest"; echo data > "$dest/object"; exit 0; fi
if [[ "$*" == *"cp garage:/var/lib/garage/meta"* ]]; then dest="\${@: -1}"; mkdir -p "$dest"; echo meta > "$dest/meta"; exit 0; fi
exit 0
`,
  );
  chmodSync(docker, 0o755);
  return bin;
}

function setupFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'comclass-backup-test-'));
  const backupDir = join(dir, 'backups');
  mkdirSync(backupDir, { recursive: true });
  const envFile = join(dir, '.env.test');
  writeFileSync(
    envFile,
    [
      'POSTGRES_DB=comclass_test',
      'POSTGRES_ADMIN_USER=comclass_admin',
      'HUB_DB_NAME=comclass_hub_test',
      'HUB_APP_DB_USER=comclass_hub_app',
      'BRIDGE_DB_NAME=comclass_bridge_test',
      'BRIDGE_APP_DB_USER=comclass_bridge_app',
      'POSTGRES_ADMIN_PASSWORD=SUPER_SECRET_DO_NOT_PRINT',
      'HUB_APP_DB_PASSWORD=HUB_SECRET_DO_NOT_PRINT',
      'BRIDGE_APP_DB_PASSWORD=BRIDGE_SECRET_DO_NOT_PRINT',
      '',
    ].join('\n'),
  );
  const bin = makeFakeDocker(dir);
  const log = join(dir, 'docker.log');
  return { dir, backupDir, envFile, bin, log };
}

function runScript(script, args, fixture, extraEnv = {}) {
  return spawnSync('bash', [script, ...args], {
    cwd: ROOT,
    env: {
      ...process.env,
      PATH: `${fixture.bin}:${process.env.PATH}`,
      FAKE_DOCKER_LOG: fixture.log,
      ...extraEnv,
    },
    encoding: 'utf8',
  });
}

test('backup.sh 與 restore.sh 語法檢查通過', () => {
  execFileSync('bash', ['-n', BACKUP_SCRIPT]);
  execFileSync('bash', ['-n', RESTORE_SCRIPT]);
});

test('backup.sh 缺 env 檔回傳 2', () => {
  const result = spawnSync('bash', [BACKUP_SCRIPT, '/tmp/does-not-exist-m10c.env'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Env file not found/);
});

test('backup.sh 同時備份雙庫與 Garage、原子 mv、無密鑰輸出並清理舊檔', () => {
  const fixture = setupFixture();
  try {
    const old = new Date('2020-01-01T00:00:00Z');
    for (const name of ['postgres-old.dump', 'hub-postgres-old.dump', 'bridge-postgres-old.dump', 'garage-old.tar.gz']) {
      const path = join(fixture.backupDir, name);
      writeFileSync(path, 'old');
      utimesSync(path, old, old);
    }
    const result = runScript(
      BACKUP_SCRIPT,
      [fixture.envFile, fixture.backupDir],
      fixture,
      { BACKUP_STAMP: '20261218T000000Z', BACKUP_RETENTION_DAYS: '14' },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes('SUPER_SECRET_DO_NOT_PRINT'));
    assert.ok(!result.stderr.includes('HUB_SECRET_DO_NOT_PRINT'));
    assert.ok(!result.stdout.includes('BRIDGE_SECRET_DO_NOT_PRINT'));
    assert.ok(!result.stderr.includes('BRIDGE_SECRET_DO_NOT_PRINT'));
    const stamp = '20261218T000000Z';
    assert.ok(existsSync(join(fixture.backupDir, `postgres-${stamp}.dump`)));
    assert.ok(existsSync(join(fixture.backupDir, `hub-postgres-${stamp}.dump`)));
    assert.ok(existsSync(join(fixture.backupDir, `bridge-postgres-${stamp}.dump`)));
    assert.ok(existsSync(join(fixture.backupDir, `garage-${stamp}.tar.gz`)));
    assert.ok(!existsSync(join(fixture.backupDir, `.postgres-${stamp}.dump.tmp`)));
    assert.ok(!existsSync(join(fixture.backupDir, `.hub-postgres-${stamp}.dump.tmp`)));
    assert.ok(!existsSync(join(fixture.backupDir, `.bridge-postgres-${stamp}.dump.tmp`)));
    assert.ok(!existsSync(join(fixture.backupDir, `.garage-${stamp}.tar.gz.tmp`)));
    assert.ok(!existsSync(join(fixture.backupDir, 'postgres-old.dump')));
    assert.ok(!existsSync(join(fixture.backupDir, 'hub-postgres-old.dump')));
    assert.ok(!existsSync(join(fixture.backupDir, 'bridge-postgres-old.dump')));
    assert.ok(!existsSync(join(fixture.backupDir, 'garage-old.tar.gz')));
    const dockerLog = readFileSync(fixture.log, 'utf8');
    assert.match(dockerLog, /pg_dump -U comclass_admin -d comclass_test -Fc/);
    assert.match(dockerLog, /pg_dump -U comclass_admin -d comclass_hub_test -Fc/);
    assert.match(dockerLog, /pg_dump -U comclass_admin -d comclass_bridge_test -Fc/);
    assert.match(result.stdout, /hub=hub-postgres-20261218T000000Z\.dump/);
    assert.match(result.stdout, /bridge=bridge-postgres-20261218T000000Z\.dump/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('restore.sh 缺參數與缺備份檔會回傳 2 並顯示用法', () => {
  const missing = spawnSync('bash', [RESTORE_SCRIPT], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--hub-dump/);
  const fixture = setupFixture();
  try {
    const missingFile = runScript(
      RESTORE_SCRIPT,
      [fixture.envFile, fixture.backupDir, 'postgres-missing.dump', 'garage-missing.tar.gz'],
      fixture,
    );
    assert.equal(missingFile.status, 2);
    assert.match(missingFile.stderr, /backup artifact not found/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('restore.sh 保留 4 參數向後相容', () => {
  const fixture = setupFixture();
  try {
    writeFileSync(join(fixture.backupDir, 'postgres.dump'), 'dump');
    writeFileSync(join(fixture.backupDir, 'garage.tar.gz'), 'archive');
    const result = runScript(
      RESTORE_SCRIPT,
      [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz'],
      fixture,
    );
    assert.equal(result.status, 0, result.stderr);
    const dockerLog = readFileSync(fixture.log, 'utf8');
    assert.match(dockerLog, /pg_restore -U comclass_admin -d comclass_test --no-owner/);
    assert.doesNotMatch(dockerLog, /comclass_hub_test/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('restore.sh 5 參數與 --hub-dump 都還原 Hub、重授權限並檢查 PUBLIC CONNECT', () => {
  for (const mode of ['five-args', 'flag']) {
    const fixture = setupFixture();
    try {
      writeFileSync(join(fixture.backupDir, 'postgres.dump'), 'dump');
      writeFileSync(join(fixture.backupDir, 'garage.tar.gz'), 'archive');
      writeFileSync(join(fixture.backupDir, 'hub-postgres.dump'), 'hubdump');
      const args =
        mode === 'five-args'
          ? [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz', 'hub-postgres.dump']
          : [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz', '--hub-dump', 'hub-postgres.dump'];
      const result = runScript(RESTORE_SCRIPT, args, fixture);
      assert.equal(result.status, 0, result.stderr);
      const dockerLog = readFileSync(fixture.log, 'utf8');
      assert.match(dockerLog, /dropdb -U comclass_admin --if-exists comclass_hub_test/);
      assert.match(dockerLog, /pg_restore -U comclass_admin -d comclass_hub_test --no-owner/);
      assert.match(dockerLog, /GRANT USAGE ON SCHEMA public TO "comclass_hub_app"/);
      assert.match(dockerLog, /REVOKE CONNECT ON DATABASE "comclass_hub_test" FROM PUBLIC/);
      assert.match(dockerLog, /has_database_privilege\('public', 'comclass_hub_test', 'CONNECT'\)/);
      assert.match(dockerLog, /has_database_privilege\('comclass_hub_app', 'comclass_hub_test', 'CONNECT'\)/);
      assert.match(dockerLog, /--volumes-from fakegarage/);
      assert.ok(readdirSync(fixture.backupDir).includes('hub-postgres.dump'));
    } finally {
      rmSync(fixture.dir, { recursive: true, force: true });
    }
  }
});


test('restore.sh --bridge-dump 還原 bridge DB、重授權限並檢查 PUBLIC CONNECT', () => {
  for (const mode of ['flag', 'equals']) {
    const fixture = setupFixture();
    try {
      writeFileSync(join(fixture.backupDir, 'postgres.dump'), 'dump');
      writeFileSync(join(fixture.backupDir, 'garage.tar.gz'), 'archive');
      writeFileSync(join(fixture.backupDir, 'bridge-postgres.dump'), 'bridgedump');
      const args =
        mode === 'flag'
          ? [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz', '--bridge-dump', 'bridge-postgres.dump']
          : [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz', '--bridge-dump=bridge-postgres.dump'];
      const result = runScript(RESTORE_SCRIPT, args, fixture);
      assert.equal(result.status, 0, result.stderr);
      const dockerLog = readFileSync(fixture.log, 'utf8');
      assert.match(dockerLog, /dropdb -U comclass_admin --if-exists comclass_bridge_test/);
      assert.match(dockerLog, /pg_restore -U comclass_admin -d comclass_bridge_test --no-owner/);
      assert.match(dockerLog, /GRANT USAGE ON SCHEMA public TO "comclass_bridge_app"/);
      assert.match(dockerLog, /REVOKE CONNECT ON DATABASE "comclass_bridge_test" FROM PUBLIC/);
      assert.match(dockerLog, /has_database_privilege\('public', 'comclass_bridge_test', 'CONNECT'\)/);
      assert.match(dockerLog, /has_database_privilege\('comclass_bridge_app', 'comclass_bridge_test', 'CONNECT'\)/);
      assert.doesNotMatch(dockerLog, /dropdb -U comclass_admin --if-exists comclass_hub_test/);
    } finally {
      rmSync(fixture.dir, { recursive: true, force: true });
    }
  }
});

test('restore.sh 缺 bridge 備份檔會回傳 2', () => {
  const fixture = setupFixture();
  try {
    writeFileSync(join(fixture.backupDir, 'postgres.dump'), 'dump');
    writeFileSync(join(fixture.backupDir, 'garage.tar.gz'), 'archive');
    const result = runScript(
      RESTORE_SCRIPT,
      [fixture.envFile, fixture.backupDir, 'postgres.dump', 'garage.tar.gz', '--bridge-dump', 'bridge-missing.dump'],
      fixture,
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr, /backup artifact not found/);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test('reset-demo.sh 依 env 檔的 project 與 POSTGRES_DB 操作，避免影響正式資料', () => {
  execFileSync('bash', ['-n', RESET_DEMO_SCRIPT]);
  const script = readFileSync(RESET_DEMO_SCRIPT, 'utf8');
  assert.match(script, /source "\$ENV_FILE"/);
  assert.match(script, /POSTGRES_DB:-comclass/);
  assert.match(script, /CONFIRM_RESET/);
});
