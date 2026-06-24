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

const CASES = [
  { prompt: 'install python', formula: 'python' },
  { prompt: 'install python 3.11', formula: 'python@3.11' },
  { prompt: 'install python 3.12 on macOS', formula: 'python@3.12' },
  { prompt: 'setup python3 for development', formula: 'python' },
  { prompt: 'install go', formula: 'go' },
  { prompt: 'setup golang on my mac', formula: 'go' },
  { prompt: 'install java', formula: 'openjdk' },
  { prompt: 'install openjdk', formula: 'openjdk' },
  { prompt: 'setup node', formula: 'node' },
  { prompt: 'install nodejs', formula: 'node' },
  { prompt: 'install node 18', formula: 'node@18' },
  { prompt: 'install deno', formula: 'deno' },
  { prompt: 'setup bun runtime', formula: 'oven-sh/bun/bun', taps: ['oven-sh/bun'] },
  { prompt: 'install rust', formula: 'rust' },
  { prompt: 'install ruby', formula: 'ruby' },
  { prompt: 'install php', formula: 'php' },
  { prompt: 'install perl', formula: 'perl' },
  { prompt: 'install lua', formula: 'lua' },
  { prompt: 'install r', formula: 'r' },
  { prompt: 'install julia', formula: 'julia' },
  { prompt: 'install zig', formula: 'zig' },
  { prompt: 'install nim', formula: 'nim' },
  { prompt: 'install crystal', formula: 'crystal' },
  { prompt: 'install kotlin', formula: 'kotlin' },
  { prompt: 'install scala', formula: 'scala' },
  { prompt: 'install groovy', formula: 'groovy' },
  { prompt: 'install swift', formula: 'swift' },
  { prompt: 'install dart', formula: 'dart' },
  { prompt: 'install clojure', formula: 'clojure' },
  { prompt: 'install elixir', formula: 'elixir' },
  { prompt: 'install erlang', formula: 'erlang' },
  { prompt: 'install ocaml', formula: 'ocaml' },
  { prompt: 'install ghc', formula: 'ghc' },
  { prompt: 'install haskell stack', formula: 'haskell-stack' },
  { prompt: 'install c+++ compiler', formula: 'gcc' },
  { prompt: 'install c++ toolchain', formula: 'gcc' },
  { prompt: 'install gcc', formula: 'gcc' },
  { prompt: 'install mysql', formula: 'mysql', serviceFormula: 'mysql' },
  { prompt: 'setup mysql database on macos', formula: 'mysql', serviceFormula: 'mysql' },
  { prompt: 'install mariadb', formula: 'mariadb', serviceFormula: 'mariadb' },
  { prompt: 'install mongodb', formula: 'mongodb-community@8.0', taps: ['mongodb/brew'], serviceFormula: 'mongodb-community@8.0' },
  { prompt: 'setup mongo db', formula: 'mongodb-community@8.0', taps: ['mongodb/brew'], serviceFormula: 'mongodb-community@8.0' },
  { prompt: 'install postgresql', formula: 'postgresql@16', serviceFormula: 'postgresql@16' },
  { prompt: 'install postgres', formula: 'postgresql@16', serviceFormula: 'postgresql@16' },
  { prompt: 'install redis', formula: 'redis', serviceFormula: 'redis' },
  { prompt: 'install sqlite', formula: 'sqlite' },
  { prompt: 'install sqlite3', formula: 'sqlite' },
  { prompt: 'install couchdb', formula: 'couchdb', serviceFormula: 'couchdb' },
  { prompt: 'install neo4j', formula: 'neo4j', serviceFormula: 'neo4j' },
  { prompt: 'setup neo4j community', formula: 'neo4j', serviceFormula: 'neo4j' },
  { prompt: 'install python language', formula: 'python' },
  { prompt: 'setup java on macbook', formula: 'openjdk' },
  { prompt: 'install golang compiler', formula: 'go' },
  { prompt: 'install node runtime on macos', formula: 'node' },
  { prompt: 'install redis database', formula: 'redis', serviceFormula: 'redis' },
  { prompt: 'install mysql server', formula: 'mysql', serviceFormula: 'mysql' },
];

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
  tap)
    exit 0
    ;;
  install)
    formula="\${1:-}"
    mkdir -p "$(dirname "$INSTALL_DIR/$formula")"
    touch "$INSTALL_DIR/$formula"
    exit 0
    ;;
  list)
    if [[ "\${1:-}" == "--versions" ]]; then
      formula="\${2:-}"
      if [[ -f "$INSTALL_DIR/$formula" ]]; then
        echo "$formula 1.0.0"
        exit 0
      fi
      exit 1
    fi
    exit 0
    ;;
  services)
    subcmd="\${1:-}"
    case "$subcmd" in
      --help)
        echo "mock brew services help"
        exit 0
        ;;
      start)
        formula="\${2:-}"
        touch "$SERVICE_DIR/$formula"
        exit 0
        ;;
      list)
        for file in "$SERVICE_DIR"/*; do
          [[ -e "$file" ]] || continue
          name="$(basename "$file")"
          echo "$name started mock-user ~/Library/LaunchAgents/homebrew.mxcl.$name.plist"
        done
        exit 0
        ;;
    esac
    ;;
  info)
    formula="\${1:-}"
    echo "mock info for $formula"
    exit 0
    ;;
  link|search|update)
    exit 0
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
    -H)
      continue
      ;;
    -u)
      skip_next=1
      continue
      ;;
    *)
      args+=("$arg")
      ;;
  esac
done
exec "\${args[@]}"
`);

  return binDir;
}

function runGeneratedScript(scriptPath, baseDir) {
  const result = spawnSync('bash', [scriptPath], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${path.join(baseDir, 'bin')}:${process.env.PATH}`,
      MOCK_BREW_LOG: path.join(baseDir, 'brew.log'),
      MOCK_INSTALL_DIR: path.join(baseDir, 'installed'),
      MOCK_SERVICE_DIR: path.join(baseDir, 'services'),
    },
  });

  return result;
}

function readLines(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
}

async function main() {
  console.log(`Running install execution matrix for ${CASES.length} prompts...`);

  const outDir = path.join(__dirname, '..', 'generated-projects', 'scripts', 'install-matrix');
  fs.mkdirSync(outDir, { recursive: true });

  for (const testCase of CASES) {
    const { statusCode, payload } = await invokeGenerate({ prompt: testCase.prompt });

    assert.strictEqual(statusCode, 200, `Expected 200 for "${testCase.prompt}"`);
    assert(payload && typeof payload.script === 'string', `Expected script for "${testCase.prompt}"`);
    assert(payload.fileName && payload.fileName.endsWith('.sh'), `Expected shell output for "${testCase.prompt}"`);

    const scriptPath = path.join(outDir, `${safeName(testCase.prompt)}.sh`);
    writeExecutable(scriptPath, payload.script);
    assert(fs.existsSync(scriptPath), `Expected generated file for "${testCase.prompt}"`);

    const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unifix-install-matrix-'));
    setupMockToolchain(sandboxDir);

    const result = runGeneratedScript(scriptPath, sandboxDir);
    const combinedOutput = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.status !== 0) {
      throw new Error(`Execution failed for "${testCase.prompt}": ${combinedOutput}`);
    }

    const brewLogLines = readLines(path.join(sandboxDir, 'brew.log'));
    assert(
      brewLogLines.some((line) => line.includes(`install ${testCase.formula}`)),
      `Expected brew install for ${testCase.formula} in "${testCase.prompt}"`
    );
    assert(
      brewLogLines.some((line) => line.includes(`list --versions ${testCase.formula}`)),
      `Expected brew verification for ${testCase.formula} in "${testCase.prompt}"`
    );
    assert(
      fs.existsSync(path.join(sandboxDir, 'installed', testCase.formula)),
      `Expected installed marker for ${testCase.formula} in "${testCase.prompt}"`
    );

    for (const tap of testCase.taps || []) {
      assert(
        brewLogLines.some((line) => line.includes(`tap ${tap}`)),
        `Expected brew tap ${tap} in "${testCase.prompt}"`
      );
    }

    if (testCase.serviceFormula) {
      assert(
        brewLogLines.some((line) => line.includes(`services start ${testCase.serviceFormula}`)),
        `Expected brew services start ${testCase.serviceFormula} in "${testCase.prompt}"`
      );
      assert(
        fs.existsSync(path.join(sandboxDir, 'services', testCase.serviceFormula)),
        `Expected service marker for ${testCase.serviceFormula} in "${testCase.prompt}"`
      );
    }

    assert(
      combinedOutput.includes('SUCCESS:'),
      `Expected success output for "${testCase.prompt}"`
    );
  }

  console.log(`Install execution matrix passed for ${CASES.length} prompts.`);
  console.log(`Generated scripts saved to: ${outDir}`);
}

main().catch((err) => {
  console.error('Install execution matrix failed:', err);
  process.exit(1);
});
