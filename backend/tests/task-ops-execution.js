const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const aiRoutes = require('../routes/ai');

function findRouteHandler(router, method, routePath) {
  const httpMethod = method.toLowerCase();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    if (layer.route.path !== routePath) continue;
    if (!layer.route.methods || !layer.route.methods[httpMethod]) continue;
    const routeLayer = layer.route.stack.find((s) => typeof s.handle === 'function');
    if (routeLayer) return routeLayer.handle;
  }
  return null;
}

async function invokeGenerate(body) {
  const handler = findRouteHandler(aiRoutes, 'post', '/generate');
  assert(handler, 'Expected POST /generate route handler');

  let statusCode = 200;
  return new Promise((resolve, reject) => {
    const req = { body };
    const res = {
      status(code) {
        statusCode = code;
        return res;
      },
      json(payload) {
        resolve({ statusCode, payload });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

function safeName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

function writeExecutable(filePath, content) {
  fs.writeFileSync(filePath, content, { mode: 0o755 });
}

function setupMockToolchain(baseDir) {
  const binDir = path.join(baseDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });

  writeExecutable(path.join(binDir, 'brew'), `#!/bin/bash
set -euo pipefail
LOG_FILE="\${MOCK_BREW_LOG:?}"
INSTALL_DIR="\${MOCK_INSTALL_DIR:?}"
SERVICE_DIR="\${MOCK_SERVICE_DIR:?}"
mkdir -p "$INSTALL_DIR" "$SERVICE_DIR"
echo "$*" >> "$LOG_FILE"
cmd="\${1:-}"
shift || true
case "$cmd" in
  install)
    formula="\${1:-}"
    mkdir -p "$(dirname "$INSTALL_DIR/$formula")"
    touch "$INSTALL_DIR/$formula"
    exit 0
    ;;
  uninstall)
    formula="\${1:-}"
    rm -f "$INSTALL_DIR/$formula"
    exit 0
    ;;
  list)
    if [[ "\${1:-}" == "--versions" ]]; then
      formula="\${2:-}"
      [[ -f "$INSTALL_DIR/$formula" ]] && echo "$formula 1.0.0" && exit 0
      exit 1
    fi
    exit 0
    ;;
  services)
    subcmd="\${1:-}"
    case "$subcmd" in
      --help)
        exit 0
        ;;
      start|restart)
        formula="\${2:-}"
        touch "$SERVICE_DIR/$formula"
        exit 0
        ;;
      stop)
        formula="\${2:-}"
        rm -f "$SERVICE_DIR/$formula"
        exit 0
        ;;
      list)
        for file in "$SERVICE_DIR"/*; do
          [[ -e "$file" ]] || continue
          name="$(basename "$file")"
          echo "$name started mock-user plist"
        done
        exit 0
        ;;
    esac
    ;;
esac
exit 0
`);

  writeExecutable(path.join(binDir, 'sudo'), `#!/bin/bash
set -euo pipefail
args=()
skip_next=0
for arg in "$@"; do
  if [[ "$skip_next" == "1" ]]; then
    skip_next=0
    continue
  fi
  case "$arg" in
    -H) continue ;;
    -u) skip_next=1; continue ;;
    *) args+=("$arg") ;;
  esac
done
exec "\${args[@]}"
`);

  writeExecutable(path.join(binDir, 'python3'), `#!/bin/bash
set -euo pipefail
if [[ "\${1:-}" == "-m" && "\${2:-}" == "venv" ]]; then
  target="\${3:-}"
  mkdir -p "$target/bin"
  touch "$target/bin/activate"
  exit 0
fi
echo "Python 3.12.0"
`);

  writeExecutable(path.join(binDir, 'npm'), `#!/bin/bash
set -euo pipefail
if [[ "\${1:-}" == "init" && "\${2:-}" == "-y" ]]; then
  printf '%s\n' '{"name":"mock-project"}' > package.json
  exit 0
fi
echo "9.0.0"
`);

  writeExecutable(path.join(binDir, 'go'), `#!/bin/bash
set -euo pipefail
if [[ "\${1:-}" == "mod" && "\${2:-}" == "init" ]]; then
  module="\${3:-example}"
  printf 'module %s\n' "$module" > go.mod
  exit 0
fi
echo "go version go1.22 mock"
`);

  writeExecutable(path.join(binDir, 'node'), `#!/bin/bash
echo "v20.0.0"
`);
  writeExecutable(path.join(binDir, 'java'), `#!/bin/bash
echo "openjdk version \\"21\\"" >&2
`);
  writeExecutable(path.join(binDir, 'mysql'), `#!/bin/bash
echo "mysql mock"
`);
  writeExecutable(path.join(binDir, 'redis-server'), `#!/bin/bash
echo "redis mock"
`);
  writeExecutable(path.join(binDir, 'ruby'), `#!/bin/bash
echo "ruby 3.3.0"
`);
  writeExecutable(path.join(binDir, 'rustc'), `#!/bin/bash
echo "rustc 1.80.0"
`);
  writeExecutable(path.join(binDir, 'php'), `#!/bin/bash
echo "PHP 8.4.0"
`);
  writeExecutable(path.join(binDir, 'sqlite3'), `#!/bin/bash
echo "3.45.0"
`);

  return binDir;
}

function runScript(scriptPath, baseDir, homeDir) {
  return spawnSync('bash', [scriptPath], {
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: homeDir,
      PATH: `${path.join(baseDir, 'bin')}:${process.env.PATH}`,
      MOCK_BREW_LOG: path.join(baseDir, 'brew.log'),
      MOCK_INSTALL_DIR: path.join(baseDir, 'installed'),
      MOCK_SERVICE_DIR: path.join(baseDir, 'services'),
    },
  });
}

function readLines(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
}

const CASES = [
  { prompt: 'uninstall python', type: 'brew-uninstall', formula: 'python' },
  { prompt: 'remove go', type: 'brew-uninstall', formula: 'go' },
  { prompt: 'uninstall mysql', type: 'brew-uninstall', formula: 'mysql' },
  { prompt: 'uninstall redis', type: 'brew-uninstall', formula: 'redis' },
  { prompt: 'check python version', type: 'status', expect: 'Python 3.12.0' },
  { prompt: 'what is node version', type: 'status', expect: 'v20.0.0' },
  { prompt: 'check java version', type: 'status', expect: 'openjdk version' },
  { prompt: 'check mysql version', type: 'status', expect: 'mysql mock' },
  { prompt: 'check redis version', type: 'status', expect: 'redis mock' },
  { prompt: 'start mysql', type: 'service-start', formula: 'mysql' },
  { prompt: 'stop mysql', type: 'service-stop', formula: 'mysql' },
  { prompt: 'restart redis', type: 'service-start', formula: 'redis' },
  { prompt: 'status redis', type: 'service-status', formula: 'redis' },
  { prompt: 'start mongodb', type: 'service-start', formula: 'mongodb-community' },
  { prompt: 'status mongodb', type: 'service-status', formula: 'mongodb-community' },
  { prompt: 'create directory demo-folder in my home directory', type: 'create-dir', rel: 'demo-folder' },
  { prompt: 'create folder logs in my home directory', type: 'create-dir', rel: 'logs' },
  { prompt: 'create file hello.txt with content world in my home directory', type: 'create-file', rel: 'hello.txt', content: 'world' },
  { prompt: 'create text file notes.md with content test-note in my home directory', type: 'create-file', rel: 'notes.md', content: 'test-note' },
  { prompt: 'create python virtual environment named envtest', type: 'create-venv', rel: 'envtest' },
  { prompt: 'create venv demoenv', type: 'create-venv', rel: 'demoenv' },
  { prompt: 'create node project named mynodeapp', type: 'create-node-project', rel: 'mynodeapp' },
  { prompt: 'create go project called mygoservice', type: 'create-go-project', rel: 'mygoservice' },
];

async function main() {
  console.log(`Running task operations execution matrix for ${CASES.length} prompts...`);
  const outDir = path.join(__dirname, '..', 'generated-projects', 'scripts', 'task-ops-matrix');
  fs.mkdirSync(outDir, { recursive: true });

  for (const testCase of CASES) {
    const { statusCode, payload } = await invokeGenerate({ prompt: testCase.prompt });
    assert.strictEqual(statusCode, 200, `Expected 200 for "${testCase.prompt}"`);
    assert(payload && typeof payload.script === 'string', `Expected script for "${testCase.prompt}"`);

    const scriptPath = path.join(outDir, `${safeName(testCase.prompt)}.sh`);
    writeExecutable(scriptPath, payload.script);

    const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unifix-task-ops-'));
    const homeDir = path.join(sandboxDir, 'home');
    fs.mkdirSync(homeDir, { recursive: true });
    setupMockToolchain(sandboxDir);

    if (testCase.type === 'brew-uninstall') {
      fs.mkdirSync(path.join(sandboxDir, 'installed'), { recursive: true });
      fs.writeFileSync(path.join(sandboxDir, 'installed', testCase.formula), '');
    }
    if (testCase.type === 'service-stop' || testCase.type === 'service-status') {
      fs.mkdirSync(path.join(sandboxDir, 'services'), { recursive: true });
      fs.writeFileSync(path.join(sandboxDir, 'services', testCase.formula), '');
    }

    const result = runScript(scriptPath, sandboxDir, homeDir);
    const combined = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.status !== 0) {
      throw new Error(`Execution failed for "${testCase.prompt}": ${combined}`);
    }

    const brewLog = readLines(path.join(sandboxDir, 'brew.log'));

    if (testCase.type === 'brew-uninstall') {
      assert(brewLog.some((line) => line.includes(`uninstall ${testCase.formula}`)), `Expected uninstall for ${testCase.formula}`);
      assert(!fs.existsSync(path.join(sandboxDir, 'installed', testCase.formula)), `Expected ${testCase.formula} removed`);
    }

    if (testCase.type === 'status') {
      assert(combined.includes(testCase.expect), `Expected status output "${testCase.expect}"`);
    }

    if (testCase.type === 'service-start') {
      assert(brewLog.some((line) => line.includes(`services start ${testCase.formula}`) || line.includes(`services restart ${testCase.formula}`)), `Expected service start/restart for ${testCase.formula}`);
      assert(fs.existsSync(path.join(sandboxDir, 'services', testCase.formula)), `Expected service marker for ${testCase.formula}`);
    }

    if (testCase.type === 'service-stop') {
      assert(brewLog.some((line) => line.includes(`services stop ${testCase.formula}`)), `Expected service stop for ${testCase.formula}`);
      assert(!fs.existsSync(path.join(sandboxDir, 'services', testCase.formula)), `Expected removed service marker for ${testCase.formula}`);
    }

    if (testCase.type === 'service-status') {
      assert(combined.includes(`SUCCESS: Service status retrieved for ${testCase.formula}`), `Expected service status success for ${testCase.formula}`);
    }

    if (testCase.type === 'create-dir') {
      assert(fs.existsSync(path.join(homeDir, testCase.rel)), `Expected created directory ${testCase.rel}`);
    }

    if (testCase.type === 'create-file') {
      const target = path.join(homeDir, testCase.rel);
      assert(fs.existsSync(target), `Expected created file ${testCase.rel}`);
      assert.strictEqual(fs.readFileSync(target, 'utf8'), testCase.content, `Expected content for ${testCase.rel}`);
    }

    if (testCase.type === 'create-venv') {
      assert(fs.existsSync(path.join(homeDir, testCase.rel, 'bin', 'activate')), `Expected virtualenv for ${testCase.rel}`);
    }

    if (testCase.type === 'create-node-project') {
      assert(fs.existsSync(path.join(homeDir, testCase.rel, 'package.json')), `Expected package.json for ${testCase.rel}`);
    }

    if (testCase.type === 'create-go-project') {
      assert(fs.existsSync(path.join(homeDir, testCase.rel, 'go.mod')), `Expected go.mod for ${testCase.rel}`);
      assert(fs.existsSync(path.join(homeDir, testCase.rel, 'cmd')), `Expected cmd dir for ${testCase.rel}`);
    }

    assert(combined.includes('SUCCESS:'), `Expected success output for "${testCase.prompt}"`);
  }

  console.log(`Task operations execution matrix passed for ${CASES.length} prompts.`);
  console.log(`Generated scripts saved to: ${outDir}`);
}

main().catch((err) => {
  console.error('Task operations execution matrix failed:', err);
  process.exit(1);
});
