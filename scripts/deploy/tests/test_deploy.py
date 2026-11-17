import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest


PROJECT = Path(__file__).resolve().parents[3]
BASH = os.environ.get('DEPLOY_TEST_BASH') or shutil.which('bash')
SHA = 'a' * 40


def shell_path(path):
    path = Path(path).resolve()
    if os.name == 'nt':
        return '/' + path.drive[0].lower() + path.as_posix()[2:]
    return str(path)


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='holathere-deploy-test-')
        self.root = Path(self.temporary.name).resolve()
        # All test filesystem moves and cleanup stay inside this owned fixture.
        self.assertEqual(self.root.parent, Path(tempfile.gettempdir()).resolve())
        self.addCleanup(self.temporary.cleanup)
        self.app_root = self.root / 'owned-app'
        (self.app_root / 'app/apps/server').mkdir(parents=True)
        (self.app_root / 'app/apps/client').mkdir(parents=True)
        (self.app_root / 'app/REVISION').write_text('old-release')
        (self.app_root / 'app/.env').write_text('SESSION_SECRET=synthetic-test-value\n')
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.trace = self.root / 'trace'
        bash_environment = self.root / 'bash-env'
        bash_environment.write_text('export PATH="$TEST_BIN:$PATH"\n')
        self.env = dict(os.environ, TEST_ROOT=shell_path(self.app_root), TEST_TRACE=shell_path(self.trace), FAIL_STAGE='', TEST_BIN=shell_path(self.bin), BASH_ENV=shell_path(bash_environment))
        self.mock('sudo', '''
          while (($#)); do
            case "$1" in -n|-H) shift;; -u) shift 2;; *) break;; esac
          done
          exec "$@"
        ''')
        self.mock('install', '''
          args=()
          directories=false
          while (($#)); do
            case "$1" in -o|-g|-m) shift 2;; -d) directories=true; shift;; *) args+=("$1"); shift;; esac
          done
          if "$directories"; then mkdir -p -- "${args[@]}"; else cp -- "${args[@]}"; fi
        ''')
        self.mock('flock', 'exit 0')
        self.mock('sleep', 'exit 0')
        self.mock('systemctl', '''
          echo "systemctl $*" >> "$TEST_TRACE"
          case "$1" in
            show) case "$*" in *property=User*) echo holathere;; *) echo "$TEST_ROOT/app/apps/server";; esac;;
            restart) [[ "$FAIL_STAGE" != restart ]] || exit 9;;
          esac
        ''')
        self.mock('pg_dump', 'echo database-backup; echo backup >> "$TEST_TRACE"')
        self.mock('curl', '''
          if [[ "$FAIL_STAGE" == health && "$(cat "$TEST_ROOT/app/REVISION")" == aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa ]]; then
            printf 503
          elif [[ "$*" == *4000* ]]; then printf 401; else printf 200; fi
        ''')
        self.mock('npm', '''
          echo "npm $*" >> "$TEST_TRACE"
          case "$*" in
            'run build --workspace=client')
              [[ "$FAIL_STAGE" != build ]] || exit 7
              mkdir -p apps/client/.next; echo synthetic-build > apps/client/.next/BUILD_ID;;
            'run migrate') [[ "$FAIL_STAGE" != migrate ]] || exit 8;;
          esac
        ''')
        self.archive = self.root / f'holathere-{SHA}.tar.gz'
        files = {
            'package-lock.json': b'{}', 'package.json': b'{}',
            'apps/server/src/index.ts': b'// synthetic source',
            'apps/client/package.json': b'{}',
            'scripts/deploy/build-client.sh': (PROJECT / 'scripts/deploy/build-client.sh').read_bytes(),
        }
        self.make_archive(files)
        source = (PROJECT / 'scripts/deploy/lightsail.sh').read_text()
        source = source.replace('/tmp/holathere-', shell_path(self.root) + '/holathere-')
        source = source.replace('/opt/holathere', shell_path(self.app_root))
        self.assertNotIn('/opt/holathere', source)
        self.assertIn('readonly deploy_root=' + shell_path(self.app_root) + '\n', source)
        self.script = self.root / 'deploy.sh'
        self.script.write_text(source)

    def mock(self, name, body):
        path = self.bin / name
        path.write_text('#!/usr/bin/env bash\nset -euo pipefail\n' + body + '\n')
        path.chmod(0o755)

    def make_archive(self, files):
        with tarfile.open(self.archive, 'w:gz') as archive:
            for name, data in files.items():
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                archive.addfile(entry, io.BytesIO(data))

    def deploy(self, stage='', sha=SHA, digest=None):
        self.env['FAIL_STAGE'] = stage
        digest = digest or hashlib.sha256(self.archive.read_bytes()).hexdigest()
        return subprocess.run([BASH, shell_path(self.script), sha, shell_path(self.archive), digest], env=self.env, capture_output=True, text=True, timeout=30)

    def events(self):
        return self.trace.read_text() if self.trace.exists() else ''

    def test_success_preserves_environment_backs_up_before_migration_and_switches(self):
        result = self.deploy()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.app_root / 'app/REVISION').read_text().strip(), SHA)
        self.assertEqual((self.app_root / 'app/.env').read_text(), 'SESSION_SECRET=synthetic-test-value\n')
        self.assertEqual(len(list(self.app_root.glob('previous-ci-*'))), 1)
        self.assertEqual(len(list(self.app_root.glob('backups/*.dump'))), 1)
        self.assertLess(self.events().index('backup'), self.events().index('npm run migrate'))
        self.assertLess(self.events().index('npm run build'), self.events().index('systemctl stop'))

    def test_failed_build_keeps_running_release_and_skips_migration(self):
        result = self.deploy('build')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.app_root / 'app/REVISION').read_text(), 'old-release')
        self.assertNotIn('npm run migrate', self.events())
        self.assertNotIn('systemctl stop', self.events())

    def test_failed_migration_keeps_running_release_and_backup(self):
        result = self.deploy('migrate')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.app_root / 'app/REVISION').read_text(), 'old-release')
        self.assertEqual(len(list(self.app_root.glob('backups/*.dump'))), 1)
        self.assertNotIn('systemctl stop', self.events())

    def test_failed_health_restores_previous_code_and_restarts_services(self):
        result = self.deploy('health')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.app_root / 'app/REVISION').read_text(), 'old-release')
        self.assertEqual(len(list(self.app_root.glob('failed-ci-*'))), 1)
        self.assertEqual(self.events().count('systemctl restart'), 2)

    def test_invalid_sha_and_checksum_make_no_server_changes(self):
        self.assertNotEqual(self.deploy(sha='invalid').returncode, 0)
        self.assertNotEqual(self.deploy(digest='0' * 64).returncode, 0)
        self.assertEqual(self.events(), '')

    def test_bundled_environment_is_refused_before_installation(self):
        self.make_archive({'.env': b'forbidden synthetic environment'})
        result = self.deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.app_root / 'releases').exists())

    def test_build_helper_does_not_retry_a_compiler_error(self):
        self.mock('npm', 'echo build >> "$TEST_TRACE"; echo "Compiler error"; exit 7')
        result = subprocess.run([BASH, shell_path(PROJECT / 'scripts/deploy/build-client.sh')], env=self.env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 7)
        self.assertEqual(self.events().count('build'), 1)

    def test_build_helper_retries_the_explicit_framework_reminder_once(self):
        self.mock('npm', '''
          if [[ ! -f "$TEST_TRACE" ]]; then
            echo first > "$TEST_TRACE"
            echo 'Error [SecurityFatalError]: reminder. Retry the same command'
            exit 1
          fi
          echo second >> "$TEST_TRACE"
        ''')
        result = subprocess.run([BASH, shell_path(PROJECT / 'scripts/deploy/build-client.sh')], env=self.env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.events().splitlines(), ['first', 'second'])

    def test_failed_build_retry_still_fails(self):
        self.mock('npm', '''
          echo attempt >> "$TEST_TRACE"
          echo 'Error [SecurityFatalError]: reminder. Retry the same command'
          exit 1
        ''')
        result = subprocess.run([BASH, shell_path(PROJECT / 'scripts/deploy/build-client.sh')], env=self.env, capture_output=True, text=True, timeout=10)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.events().count('attempt'), 2)


if __name__ == '__main__':
    unittest.main()
