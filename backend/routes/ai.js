const express = require('express');
const router = express.Router();
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { GoogleGenerativeAI } = require("@google/generative-ai");
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const Script = require('../models/Script');
const User = require('../models/User');
const { isTestMode, findUserById, sanitizeUser, createScript } = require('../utils/testModeStore');
const { classifyIntent } = require('../utils/intentClassifier');
const { validateExecutionPlan } = require('../utils/commandSafetyEngine');
const { getExecutionContext } = require('../utils/systemContext');
const { sessionManager, executionEngine } = require('../services/aiRuntime');

const { compileJsonToScript } = require('../utils/compiler');
const { validateScript } = require('../utils/validator');

// Unified AI System Imports
const { AI_CONFIG, validateConfig, getPackageManager, getShell } = require('../config/aiConfig');
const AIEngineRouter = require('../utils/AIEngineRouter');
const UnifiedTemplateSystem = require('../utils/UnifiedTemplateSystem');
const RotatingLogger = require('../utils/RotatingLogger');
const { aiLimiter, heavyLimiter } = require('../middleware/rateLimiter');

// Initialize components
const aiRouter = new AIEngineRouter();
const templateSystem = new UnifiedTemplateSystem();
const logger = new RotatingLogger(path.join(__dirname, '..', 'logs'));

// Validate configuration on startup
validateConfig();

const OLLAMA_URL = AI_CONFIG.ollama.url;
const OLLAMA_MODEL = AI_CONFIG.ollama.model;
const OLLAMA_TIMEOUT_MS = AI_CONFIG.ollama.timeout;
const USE_OLLAMA = AI_CONFIG.engine === 'ollama';
const GEMINI_MODEL = AI_CONFIG.gemini.model;

const AI_FORCE_TEMPLATE = process.env.AI_FORCE_TEMPLATE || '';
const AI_FORCE_SHELL_ONLY = process.env.AI_FORCE_SHELL_ONLY === 'true';
const UNIFIX_GENERATION_TARGET = process.env.UNIFIX_GENERATION_TARGET || 'macOS';

const resolveRequestedEngine = (requestedModel) => {
    if (requestedModel === 'ollama' || requestedModel === 'gemini') {
        return requestedModel;
    }
    return AI_CONFIG.engine;
};

const getGeminiClient = () => {
    if (!AI_CONFIG.gemini.apiKey) {
        throw new Error("GEMINI_API_KEY is missing in backend .env");
    }
    return new GoogleGenerativeAI(AI_CONFIG.gemini.apiKey);
};

const normalizePlanSteps = (steps = []) => steps.map((step) => ({
    name: step.name,
    action: step.name,
    payload: step.payload || {}
}));

const KNOWN_INSTALL_TARGETS = [
    { id: 'python', aliases: ['python', 'python3'], formula: 'python', verifyFormula: 'python' },
    { id: 'python@3.11', aliases: ['python 3.11', 'python3.11', 'python version 3.11'], formula: 'python@3.11', verifyFormula: 'python@3.11' },
    { id: 'python@3.12', aliases: ['python 3.12', 'python3.12', 'python version 3.12'], formula: 'python@3.12', verifyFormula: 'python@3.12' },
    { id: 'go', aliases: ['go', 'golang'], formula: 'go', verifyFormula: 'go' },
    { id: 'java', aliases: ['java'], formula: 'openjdk', verifyFormula: 'openjdk' },
    { id: 'openjdk', aliases: ['openjdk'], formula: 'openjdk', verifyFormula: 'openjdk' },
    { id: 'node', aliases: ['node', 'nodejs'], formula: 'node', verifyFormula: 'node' },
    { id: 'node@18', aliases: ['node 18', 'nodejs 18'], formula: 'node@18', verifyFormula: 'node@18' },
    { id: 'deno', aliases: ['deno'], formula: 'deno', verifyFormula: 'deno' },
    { id: 'bun', aliases: ['bun'], formula: 'oven-sh/bun/bun', verifyFormula: 'oven-sh/bun/bun', taps: ['oven-sh/bun'] },
    { id: 'rust', aliases: ['rust', 'rustlang'], formula: 'rust', verifyFormula: 'rust' },
    { id: 'ruby', aliases: ['ruby'], formula: 'ruby', verifyFormula: 'ruby' },
    { id: 'php', aliases: ['php'], formula: 'php', verifyFormula: 'php' },
    { id: 'perl', aliases: ['perl'], formula: 'perl', verifyFormula: 'perl' },
    { id: 'lua', aliases: ['lua'], formula: 'lua', verifyFormula: 'lua' },
    { id: 'r', aliases: ['r language', 'r-lang', 'r'], formula: 'r', verifyFormula: 'r' },
    { id: 'julia', aliases: ['julia'], formula: 'julia', verifyFormula: 'julia' },
    { id: 'zig', aliases: ['zig'], formula: 'zig', verifyFormula: 'zig' },
    { id: 'nim', aliases: ['nim'], formula: 'nim', verifyFormula: 'nim' },
    { id: 'crystal', aliases: ['crystal'], formula: 'crystal', verifyFormula: 'crystal' },
    { id: 'kotlin', aliases: ['kotlin'], formula: 'kotlin', verifyFormula: 'kotlin' },
    { id: 'scala', aliases: ['scala'], formula: 'scala', verifyFormula: 'scala' },
    { id: 'groovy', aliases: ['groovy'], formula: 'groovy', verifyFormula: 'groovy' },
    { id: 'swift', aliases: ['swift'], formula: 'swift', verifyFormula: 'swift' },
    { id: 'dart', aliases: ['dart'], formula: 'dart', verifyFormula: 'dart' },
    { id: 'clojure', aliases: ['clojure'], formula: 'clojure', verifyFormula: 'clojure' },
    { id: 'elixir', aliases: ['elixir'], formula: 'elixir', verifyFormula: 'elixir' },
    { id: 'erlang', aliases: ['erlang'], formula: 'erlang', verifyFormula: 'erlang' },
    { id: 'ocaml', aliases: ['ocaml'], formula: 'ocaml', verifyFormula: 'ocaml' },
    { id: 'ghc', aliases: ['ghc', 'glasgow haskell compiler'], formula: 'ghc', verifyFormula: 'ghc' },
    { id: 'haskell-stack', aliases: ['haskell stack', 'stack'], formula: 'haskell-stack', verifyFormula: 'haskell-stack' },
    { id: 'c++', aliases: ['c+++', 'c++', 'cpp', 'g++'], formula: 'gcc', verifyFormula: 'gcc' },
    { id: 'gcc', aliases: ['gcc'], formula: 'gcc', verifyFormula: 'gcc' },
    { id: 'mysql', aliases: ['mysql'], formula: 'mysql', verifyFormula: 'mysql', serviceFormula: 'mysql' },
    { id: 'mariadb', aliases: ['mariadb'], formula: 'mariadb', verifyFormula: 'mariadb', serviceFormula: 'mariadb' },
    { id: 'mongodb', aliases: ['mongodb', 'mongo db', 'mongo'], formula: 'mongodb-community', verifyFormula: 'mongodb-community', taps: ['mongodb/brew'], serviceFormula: 'mongodb-community' },
    { id: 'postgresql', aliases: ['postgresql', 'postgres', 'psql'], formula: 'postgresql@16', verifyFormula: 'postgresql@16', serviceFormula: 'postgresql@16' },
    { id: 'redis', aliases: ['redis'], formula: 'redis', verifyFormula: 'redis', serviceFormula: 'redis' },
    { id: 'sqlite', aliases: ['sqlite', 'sqlite3'], formula: 'sqlite', verifyFormula: 'sqlite' },
    { id: 'couchdb', aliases: ['couchdb'], formula: 'couchdb', verifyFormula: 'couchdb', serviceFormula: 'couchdb' },
    { id: 'neo4j', aliases: ['neo4j', 'neo4j community'], formula: 'neo4j', verifyFormula: 'neo4j', serviceFormula: 'neo4j' },
];

const escapeDoubleQuotes = (value = '') => String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const buildKnownInstallScript = (target) => {
    const taps = (target.taps || []).map((tap) => `${'  '}$BREW_CMD tap "${tap}"`).join('\n');
    const serviceStart = target.serviceFormula
        ? `if $BREW_CMD services --help >/dev/null 2>&1; then
  echo "Starting ${target.serviceFormula} using brew services..."
  $BREW_CMD services start "${target.serviceFormula}"
  if $BREW_CMD services list | grep -q "^${target.serviceFormula}[[:space:]]"; then
    echo "Service ${target.serviceFormula} is registered with brew services."
  else
    echo "Failed to verify service ${target.serviceFormula}."
    exit 1
  fi
fi`
        : '';

    return `#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated install helpers target macOS + Homebrew only."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
  [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required on macOS."
  echo "Install it from: https://brew.sh/"
  exit 1
fi

BREW_CMD="brew"
if [[ $EUID -eq 0 ]]; then
  REAL_USER="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
  BREW_CMD="sudo -H -u $REAL_USER brew"
fi

echo "Installing ${escapeDoubleQuotes(target.id)} via Homebrew..."
${taps ? `${taps}\n` : ''}  $BREW_CMD install "${target.formula}"

if $BREW_CMD list --versions "${target.verifyFormula}" >/dev/null 2>&1; then
  echo "Verified Homebrew package ${target.verifyFormula} is installed."
else
  echo "Failed to verify Homebrew package ${target.verifyFormula}."
  exit 1
fi

${serviceStart ? `${serviceStart}\n\n` : ''}echo "SUCCESS: ${escapeDoubleQuotes(target.id)} setup completed."`;
};

const matchKnownInstallTarget = (normalizedPrompt = '') => {
    const trimmed = normalizedPrompt.trim();
    if (!/(^|\b)(install|setup)\b/.test(trimmed)) {
        return null;
    }

    const catalog = KNOWN_INSTALL_TARGETS
        .flatMap((target) => target.aliases.map((alias) => ({ target, alias })))
        .sort((a, b) => b.alias.length - a.alias.length);

    for (const entry of catalog) {
        if (trimmed.includes(entry.alias)) {
            return entry.target;
        }
    }

    return null;
};

const SERVICE_CAPABLE_TARGETS = new Set([
    'mysql',
    'mariadb',
    'mongodb',
    'postgresql',
    'redis',
    'couchdb',
    'neo4j',
]);

const escapeSingleQuotes = (value = '') => String(value).replace(/'/g, `'\\''`);

const buildBrewActionScript = ({ intro, formula, verifyFormula, action, successMessage, taps = [], serviceFormula, serviceAction }) => {
    const tapLines = taps.map((tap) => `  $BREW_CMD tap "${tap}"`).join('\n');
    const actionLine =
        action === 'install'
            ? `  $BREW_CMD install "${formula}"`
            : `if ! $BREW_CMD list --formula "${formula}" >/dev/null 2>&1; then
  echo "Formula ${formula} is not installed."
else
  dependents="$($BREW_CMD uses --installed --formula "${formula}" 2>/dev/null || true)"
  if [[ -n "$dependents" && "\${UNIFIX_BREW_FORCE_UNINSTALL:-}" != "1" ]]; then
    echo "Homebrew blocked uninstall for ${formula}, usually because another formula depends on it." >&2
    printf '%s\n' "$dependents" | sed 's/^/DEPENDENT: /' >&2
    echo "ERROR: brew uninstall blocked. Remove dependent packages first, or rerun with UNIFIX_BREW_FORCE_UNINSTALL=1 if you intentionally want to override dependencies." >&2
    exit 1
  fi
  if [[ "\${UNIFIX_BREW_FORCE_UNINSTALL:-}" == "1" ]]; then
    echo "Force-removing ${formula} with --ignore-dependencies..." >&2
    $BREW_CMD uninstall --ignore-dependencies --formula "${formula}"
  else
    $BREW_CMD uninstall --formula "${formula}"
  fi
  echo "Removed Homebrew formula ${formula}."
fi`;
    const verifyBlock =
        action === 'install'
            ? `if $BREW_CMD list --versions "${verifyFormula}" >/dev/null 2>&1; then
  echo "Verified Homebrew package ${verifyFormula} is installed."
else
  echo "Failed to verify Homebrew package ${verifyFormula}."
  exit 1
fi`
            : `if $BREW_CMD list --versions "${verifyFormula}" >/dev/null 2>&1; then
  echo "Failed to uninstall Homebrew package ${verifyFormula}."
  exit 1
else
  echo "Verified Homebrew package ${verifyFormula} is removed."
fi`;
    const serviceBlock = serviceFormula && serviceAction
        ? `if $BREW_CMD services --help >/dev/null 2>&1; then
  echo "${serviceAction === 'start' ? 'Starting' : serviceAction === 'stop' ? 'Stopping' : 'Restarting'} ${serviceFormula} using brew services..."
  $BREW_CMD services ${serviceAction} "${serviceFormula}"
  echo "Verified service command for ${serviceFormula} was issued."
fi`
        : '';

    return `#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated shell helpers target macOS + Homebrew only."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
  [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required on macOS."
  echo "Install it from: https://brew.sh/"
  exit 1
fi

BREW_CMD="brew"
if [[ $EUID -eq 0 ]]; then
  REAL_USER="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
  BREW_CMD="sudo -H -u $REAL_USER brew"
fi

echo "${escapeDoubleQuotes(intro)}"
${tapLines ? `${tapLines}\n` : ''}${actionLine}

${verifyBlock}

${serviceBlock ? `${serviceBlock}\n\n` : ''}echo "SUCCESS: ${escapeDoubleQuotes(successMessage)}"`;
};

const buildStatusScript = ({ tool, command, successLabel }) => `#!/bin/bash
set -euo pipefail

if command -v ${tool} >/dev/null 2>&1; then
  result="$(${command} 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: ${escapeDoubleQuotes(successLabel)}"
else
  echo "ERROR: ${tool} is not installed"
  exit 1
fi`;

const buildServiceStatusScript = ({ serviceFormula }) => `#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: service status helpers target macOS + Homebrew only."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
  [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required on macOS."
  exit 1
fi

if brew services list | grep -q "^${serviceFormula}[[:space:]]"; then
  brew services list | grep "^${serviceFormula}[[:space:]]"
  echo "SUCCESS: Service status retrieved for ${serviceFormula}"
else
  echo "ERROR: Service ${serviceFormula} is not registered with brew services"
  exit 1
fi`;

const buildCreateDirectoryScript = (dirPath) => `#!/bin/bash
set -euo pipefail

mkdir -p "${escapeDoubleQuotes(dirPath)}"
if [[ -d "${escapeDoubleQuotes(dirPath)}" ]]; then
  echo "SUCCESS: Directory created at ${escapeDoubleQuotes(dirPath)}"
else
  echo "ERROR: Failed to create directory ${escapeDoubleQuotes(dirPath)}"
  exit 1
fi`;

const buildCreateFileScript = (filePath, content) => {
    const dirName = path.dirname(filePath);
    return `#!/bin/bash
set -euo pipefail

mkdir -p "${escapeDoubleQuotes(dirName)}"
printf '%s' '${escapeSingleQuotes(content)}' > "${escapeDoubleQuotes(filePath)}"
if [[ -f "${escapeDoubleQuotes(filePath)}" ]]; then
  echo "SUCCESS: File created at ${escapeDoubleQuotes(filePath)}"
else
  echo "ERROR: Failed to create file ${escapeDoubleQuotes(filePath)}"
  exit 1
fi`;
};

const buildCreateVenvScript = (venvPath) => `#!/bin/bash
set -euo pipefail

python3 -m venv "${escapeDoubleQuotes(venvPath)}"
if [[ -d "${escapeDoubleQuotes(path.join(venvPath, 'bin'))}" ]]; then
  echo "SUCCESS: Python virtual environment created at ${escapeDoubleQuotes(venvPath)}"
else
  echo "ERROR: Failed to create Python virtual environment"
  exit 1
fi`;

const buildCreateNodeProjectScript = (projectPath) => `#!/bin/bash
set -euo pipefail

mkdir -p "${escapeDoubleQuotes(projectPath)}"
cd "${escapeDoubleQuotes(projectPath)}"
if [[ ! -f package.json ]]; then
  npm init -y >/dev/null 2>&1
fi
if [[ -f package.json ]]; then
  echo "SUCCESS: Node project created at ${escapeDoubleQuotes(projectPath)}"
else
  echo "ERROR: Failed to create Node project"
  exit 1
fi`;

const buildCreateGoProjectScript = (projectPath) => `#!/bin/bash
set -euo pipefail

mkdir -p "${escapeDoubleQuotes(projectPath)}"
cd "${escapeDoubleQuotes(projectPath)}"
if [[ ! -f go.mod ]]; then
  go mod init "$(basename "$PWD")" >/dev/null 2>&1
fi
mkdir -p cmd internal pkg
if [[ -f go.mod ]]; then
  echo "SUCCESS: Go project created at ${escapeDoubleQuotes(projectPath)}"
else
  echo "ERROR: Failed to create Go project"
  exit 1
fi`;

const buildDeterministicPlan = (prompt = '', systemContext = {}) => {
    const normalizedPrompt = prompt.toLowerCase().trim();
    const workspaceRoot = process.cwd();
    const projectRoot = path.join(workspaceRoot, 'generated-projects');
    const backupRoot = path.join(workspaceRoot, 'backups');
    const preferredHomeDir = systemContext.homeDir || process.env.HOME || '/tmp';

    const fileCreationMatch = normalizedPrompt.match(/^create (?:a )?(?:text )?file(?: called)?\s+([a-z0-9._-]+)\s+with (?:the )?content\s+(.+?)\s+in my home directory$/i)
        || normalizedPrompt.match(/^create (?:a )?(?:text )?file(?: called)?\s+([a-z0-9._-]+)\s+in my home directory\s+with (?:the )?content\s+(.+)$/i);
    if (fileCreationMatch) {
        const [, fileName, rawContent] = fileCreationMatch;
        const cleanedContent = rawContent.trim().replace(/^["']|["']$/g, '');

        return [{
            name: 'WRITE_FILE',
            payload: {
                path: path.join(preferredHomeDir, fileName),
                content: cleanedContent.endsWith('\n') ? cleanedContent : `${cleanedContent}\n`
            }
        }];
    }

    const exactMatches = new Map([
        ['create python virtual environment', [{ name: 'CREATE_PYTHON_ENVIRONMENT', payload: { name: 'venv' } }]],
        ['install pip packages requests and flask', [{ name: 'RUN_COMMAND', payload: { command: 'python3 -m venv .unifix-python-packages-venv && . .unifix-python-packages-venv/bin/activate && pip install requests flask' } }]],
        ['setup django project', [{ name: 'RUN_COMMAND', payload: { command: `mkdir -p "${path.join(projectRoot, 'django-project')}" && cd "${path.join(projectRoot, 'django-project')}" && python3 -m venv .venv && . .venv/bin/activate && pip install django && python -m django startproject mysite .` } }]],
        ['create go module', [{ name: 'CREATE_GO_MODULE', payload: { moduleName: '"$(basename "$PWD")"' } }]],
        ['setup go project', [{ name: 'RUN_COMMAND', payload: { command: `mkdir -p "${path.join(projectRoot, 'go-project')}" && cd "${path.join(projectRoot, 'go-project')}" && if [ ! -f go.mod ]; then go mod init "$(basename "$PWD")"; fi && mkdir -p cmd internal pkg` } }]],
        ['create node project', [{ name: 'CREATE_NODE_PROJECT', payload: {} }]],
        ['install node 18', [{ name: 'RUN_COMMAND', payload: { command: 'brew install node@18' } }]],
        ['install npm packages express and nodemon', [{ name: 'RUN_COMMAND', payload: { command: `mkdir -p "${path.join(projectRoot, 'node-packages-project')}" && cd "${path.join(projectRoot, 'node-packages-project')}" && if [ ! -f package.json ]; then npm init -y; fi && npm install express nodemon` } }]],
        ['setup react app', [{ name: 'RUN_COMMAND', payload: { command: `mkdir -p "${path.join(projectRoot, 'react-app')}" && cd "${path.join(projectRoot, 'react-app')}" && npm create vite@latest . -- --template react --yes` } }]],
        ['install docker', [{ name: 'INSTALL_TOOL', payload: { name: 'docker' } }]],
        ['check system info', [{ name: 'CHECK_SYSTEM_INFO', payload: {} }]],
        ['check disk space', [{ name: 'CHECK_DISK_SPACE', payload: {} }]],
        ['list all installed packages', [{ name: 'LIST_INSTALLED_PACKAGES', payload: {} }]],
        ['update system packages', [{ name: 'UPDATE_PACKAGES', payload: {} }]],
        ['check memory usage', [{ name: 'CHECK_MEMORY_USAGE', payload: {} }]],
        ['setup mongodb', [{ name: 'RUN_COMMAND', payload: { command: 'brew tap mongodb/brew && brew install mongodb-community && brew services start mongodb/brew/mongodb-community' } }]],
        ['check docker version', [{ name: 'CHECK_VERSION', payload: { tool: 'docker' } }]],
        ['check gopath', [{ name: 'RUN_COMMAND', payload: { command: 'if command -v go >/dev/null 2>&1; then go env GOPATH; else echo "ERROR: go is not installed"; fi' } }]],
        ['create backup directory', [{ name: 'CREATE_DIR', payload: { path: backupRoot } }]],
        ['install python', [{ name: 'INSTALL_TOOL', payload: { name: 'python' } }]],
        ['install php', [{ name: 'INSTALL_TOOL', payload: { name: 'php' } }]],
        ['install go', [{ name: 'INSTALL_TOOL', payload: { name: 'go' } }]],
        ['install node', [{ name: 'INSTALL_TOOL', payload: { name: 'node' } }]],
        ['install java', [{ name: 'INSTALL_TOOL', payload: { name: 'java' } }]],
        ['install c++', [{ name: 'INSTALL_TOOL', payload: { name: 'c++' } }]],
        ['install rust', [{ name: 'INSTALL_TOOL', payload: { name: 'rust' } }]],
        ['install terraform', [{ name: 'RUN_COMMAND', payload: { command: 'brew tap hashicorp/tap && brew install hashicorp/tap/terraform' } }]]
    ]);

    return exactMatches.get(normalizedPrompt) || null;
};

const stepsToExecutionPlan = (prompt, intent, steps, systemContext) => ({
    title: `Execution plan for: ${prompt}`,
    description: `Structured execution plan generated for intent ${intent.type}`,
    riskLevel: intent.riskLevel,
    requiresApproval: intent.requiresApproval,
    environment: {
        os: systemContext.os || 'unknown',
        shell: systemContext.shell || getShell(),
        packageManager: systemContext.packageManagers?.[0] || getPackageManager(),
    },
    steps: (steps || []).map((step, index) => {
        const command = step.command || step.payload?.command || templateSystem.mapAction(step.name || step.action, step.payload);
        return {
            id: step.id || `step_${index + 1}`,
            title: step.title || step.description || step.name || `Step ${index + 1}`,
            command,
            expectedOutcome: step.expectedOutcome || step.description || 'Command completes successfully',
            rollbackCommand: step.rollbackCommand || '',
            risk: step.risk || intent.riskLevel || 'medium',
        };
    }),
});

const buildStructuredPlan = async (prompt, systemContext) => {
    const intent = classifyIntent(prompt);

    if (intent.deterministicPreferred) {
        const deterministicSteps = buildDeterministicPlan(prompt, systemContext);
        if (deterministicSteps) {
            return {
                engine: 'deterministic',
                intent,
                plan: stepsToExecutionPlan(prompt, intent, deterministicSteps, systemContext),
            };
        }

        const knownScript = buildKnownScriptFromPrompt(prompt);
        if (knownScript) {
            return {
                engine: 'deterministic-script',
                intent,
                plan: {
                    title: `Deterministic script for: ${prompt}`,
                    description: `Known shell operation for intent ${intent.type}`,
                    riskLevel: intent.riskLevel,
                    requiresApproval: true,
                    environment: {
                        os: systemContext.os || 'unknown',
                        shell: systemContext.shell || getShell(),
                        packageManager: systemContext.packageManagers?.[0] || getPackageManager(),
                    },
                    steps: [{
                        id: 'step_1',
                        title: 'Run deterministic shell script',
                        command: knownScript,
                        expectedOutcome: 'Known task completes successfully',
                        rollbackCommand: '',
                        risk: intent.riskLevel,
                    }],
                },
            };
        }
    }

    const isWindows = systemContext.os === 'win32' || systemContext.os === 'windows';
    const systemPrompt = `You are a strict execution planner. Output ONLY valid JSON using this schema:
{
  "title": "string",
  "description": "string",
  "riskLevel": "low|medium|high",
  "requiresApproval": true,
  "environment": {
    "os": "${systemContext.os || 'unknown'}",
    "shell": "${systemContext.shell || getShell()}",
    "packageManager": "${systemContext.packageManagers?.[0] || getPackageManager()}"
  },
  "steps": [
    {
      "id": "step_1",
      "title": "string",
      "command": "string",
      "expectedOutcome": "string",
      "rollbackCommand": "string",
      "risk": "low|medium|high"
    }
  ]
}

CRITICAL RULE: ${isWindows ? 'The Target Environment is Windows. You MUST generate native PowerShell commands for the "command" and "rollbackCommand" fields. Do NOT use bash or homebrew syntax.' : 'You MUST generate native Bash commands.'}`;

    const result = await aiRouter.generate(`${systemPrompt}\n\nUSER REQUEST: ${prompt}`);
    let jsonText = result.data || result;
    if (typeof jsonText !== 'string') {
        jsonText = JSON.stringify(result.data || result);
    }
    const parsed = JSON.parse(String(jsonText).replace(/```json\n?|```/g, '').trim());
    const plan = {
        title: parsed.title || `Execution plan for: ${prompt}`,
        description: parsed.description || 'AI generated execution plan',
        riskLevel: parsed.riskLevel || intent.riskLevel,
        requiresApproval: parsed.requiresApproval !== false,
        environment: parsed.environment || {
            os: systemContext.os || 'unknown',
            shell: systemContext.shell || getShell(),
            packageManager: systemContext.packageManagers?.[0] || getPackageManager(),
        },
        steps: Array.isArray(parsed.steps) ? parsed.steps : [],
    };

    return {
        engine: result.engine || 'ai',
        intent,
        plan,
    };
};


// =============================================================================
// UniFix AI Lab - Script Generation System
// =============================================================================
// This module provides intelligent script generation with multiple template types:
//
// 1. STANDARDIZED PROFESSIONAL TEMPLATE (ai.js:analyzePromptForStandardization)
//    - Triggered by keywords: professional, enterprise, production, standard, comprehensive
//    - Features: Complete documentation, pre-flight checks, user consent, safety features
//    - Output: Enterprise-grade scripts with full context and error handling
//
// 2. BASIC TEMPLATES (shell, python, javascript)
//    - Default templates for general script generation
//    - Target: macOS only (Apple Silicon & Intel + Homebrew)
//
// 3. KNOWN SCRIPTS (buildKnownScriptFromPrompt)
//    - Pre-built responses for common queries (e.g., Python version check)
//
// USAGE:
// - Include keywords like "professional", "enterprise", "comprehensive" for standardized output
// - Standard templates used for general script requests
// - Fallback to basic templates if AI generation fails
// =============================================================================

const GENERATED_DIR = path.join(__dirname, '..', '..', 'scripts');

const sanitizeName = (rawName) => rawName
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || 'generated-script';

const stripMarkdownFence = (content) => {
    if (!content || !content.startsWith("```")) {
        return content?.trim() || '';
    }
    return content.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "").trim();
};

const detectScriptMetaFromContent = (scriptContent = '') => {
    const lines = scriptContent.split('\n').map((line) => line.trim()).filter(Boolean);
    const firstLine = (lines[0] || '').toLowerCase();
    const normalized = scriptContent.toLowerCase();

    // 1. Shebang check (already in inferScriptMeta, but good to have here too)
    if (firstLine.startsWith('#!')) {
        if (firstLine.includes('python')) return { extension: '.py', language: 'python' };
        if (firstLine.includes('node')) return { extension: '.js', language: 'javascript' };
        if (firstLine.includes('bash') || firstLine.includes('/sh') || firstLine.endsWith('sh')) {
            return { extension: '.sh', language: 'shell' };
        }
    }

    const shellSignals = [
        'fi',
        'done',
        'then',
        'elif ',
        'esac',
        '[[ ',
        '$(uname',
        'local ',
        'read -p',
        'case "$ostype"',
    ];

    const pythonSignals = [
        'import os',
        'import sys',
        'from ',
        'def ',
        'print(',
        'if __name__ == "__main__":',
    ];

    const javascriptSignals = [
        'console.log(',
        'require(',
        'module.exports',
        'export default',
        'import {',
    ];

    if (pythonSignals.some((signal) => normalized.includes(signal))) {
        return { extension: '.py', language: 'python' };
    }

    if (javascriptSignals.some((signal) => normalized.includes(signal))) {
        return { extension: '.js', language: 'javascript' };
    }

    if (shellSignals.some((signal) => normalized.includes(signal))) {
        return { extension: '.sh', language: 'shell' };
    }

    return null;
};

const inferScriptMeta = (prompt = '', scriptContent = '') => {
    const normalizedPrompt = prompt.toLowerCase();

    // Shebang is the most reliable indicator. Prefer it over both content heuristics and prompt heuristics.
    const firstLine = (scriptContent || '').split('\n')[0]?.trim().toLowerCase() || '';
    if (firstLine.startsWith('#!')) {
        if (firstLine.includes('python')) return { extension: '.py', language: 'python' };
        if (firstLine.includes('node')) return { extension: '.js', language: 'javascript' };
        if (firstLine.includes('bash') || firstLine.includes('/sh') || firstLine.endsWith('sh')) {
            return { extension: '.sh', language: 'shell' };
        }
    }

    // Check content first for explicit language indicators
    const inferredFromContent = detectScriptMetaFromContent(scriptContent);
    if (inferredFromContent) {
        return inferredFromContent;
    }

    // Check prompt for language preferences
    if (normalizedPrompt.includes('python') || normalizedPrompt.includes('python script') ||
        normalizedPrompt.includes('write python') || normalizedPrompt.includes('generate python')) {
        return { extension: '.py', language: 'python' };
    }

    if (normalizedPrompt.includes('javascript') || normalizedPrompt.includes('js script') ||
        normalizedPrompt.includes('node.js') || normalizedPrompt.includes('node script') ||
        normalizedPrompt.includes('write javascript')) {
        return { extension: '.js', language: 'javascript' };
    }

    if (normalizedPrompt.includes('bash') || normalizedPrompt.includes('shell script') ||
        normalizedPrompt.includes('sh script') || normalizedPrompt.includes('write bash') ||
        normalizedPrompt.includes('system administration') || normalizedPrompt.includes('automation')) {
        return { extension: '.sh', language: 'shell' };
    }

    // Default to shell for system operations
    return { extension: '.sh', language: 'shell' };
};

// Script Templates for Consistent Generation
const SCRIPT_TEMPLATES = {
    shell: {
        header: `#!/bin/bash
# Generated by UniFix AI Lab
# macOS only — Apple Silicon & Intel (Homebrew)
set -euo pipefail

UNAME=$(uname -s)
if [[ "$UNAME" != "Darwin" ]]; then
    echo "[!] This UniFix-generated script supports macOS only." >&2
    exit 1
fi

HB_PREFIX="/usr/local"
if [[ "$(uname -m)" == "arm64" ]]; then
    HB_PREFIX="/opt/homebrew"
fi

# =============================================================================
# UNIFIX UNIVERSAL DEVOPS ENGINE (v2.0)
# =============================================================================

# Standardized Logging
unifix_log() {
    local type="\${1:-INFO}"
    local msg="\${2:-}"
    case "$type" in
        "SUCCESS") echo -e "\\033[0;32m[✓] SUCCESS: $msg\\033[0m" ;;
        "ERROR")   echo -e "\\033[0;31m[!] ERROR: $msg\\033[0m" >&2 ;;
        "WARN")    echo -e "\\033[0;33m[!] WARN: $msg\\033[0m" ;;
        *)         echo -e "[*] INFO: $msg" ;;
    esac
}

# Robust Tool Detection
unifix_has() {
    command -v "$1" >/dev/null 2>&1
}

# Universal Version Capture (Handles stderr automatically)
unifix_ver() {
    local cmd="$1"
    local arg="\${2:---version}"
    if unifix_has "$cmd"; then
        "$cmd" "$arg" 2>&1 | head -n 1
    else
        echo "not installed"
    fi
}

unifix_error() {
    unifix_log "ERROR" "$1"
    exit "\${2:-1}"
}

unifix_detect_pm() {
    command -v brew >/dev/null 2>&1 && echo "brew" || echo "none"
}

ensure_sudo() {
    if [[ $EUID -eq 0 ]]; then return 0; fi
    sudo -v
}

run_cmd() {
    local cmd="\${1:-}"
    if [[ "$cmd" == "brew" && $EUID -eq 0 ]]; then
        local real_user="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
        unifix_log "INFO" "Homebrew detected: Running as $real_user..."
        sudo -u "$real_user" "$@"
    elif [[ $EUID -ne 0 && "$cmd" != "brew" ]]; then
        ensure_sudo
        sudo "$@"
    else
        "$@"
    fi
}

unifix_install() {
    local pkg="$1"
    local pm=$(unifix_detect_pm)
    unifix_log "INFO" "Installing $pkg..."
    case "$pm" in
        brew) run_cmd brew install "$pkg" ;;
        *) unifix_error "Homebrew is required on macOS (install from https://brew.sh)." ;;
    esac
}

unifix_remove() {
    local pkg="$1"
    local pm=$(unifix_detect_pm)
    unifix_log "INFO" "Removing $pkg..."
    case "$pm" in
        brew) run_cmd brew uninstall "$pkg" ;;
        *) unifix_error "Homebrew is required on macOS (install from https://brew.sh)." ;;
    esac
}

# Homebrew (generic): uninstall one *formula* by name; if dependents block, list them.
# Optional escape hatch: UNIFIX_BREW_FORCE_UNINSTALL=1 (same semantics as brew --ignore-dependencies).
unifix_brew_uninstall_formula() {
    local f="$1"
    if [[ -z "$f" ]]; then unifix_error "unifix_brew_uninstall_formula: pass the exact brew formula name"; fi
    if ! command -v brew >/dev/null 2>&1; then
        unifix_log "WARN" "Skipping brew uninstall ($f): brew not found."
        return 0
    fi
    if ! brew list --formula "$f" &>/dev/null; then
        unifix_log "INFO" "Formula not installed: $f"
        return 0
    fi
    unifix_log "INFO" "brew uninstall --formula $f"
    if brew uninstall --formula "$f" 2>/dev/null; then
        unifix_log "SUCCESS" "Removed $f"
        return 0
    fi
    unifix_log "WARN" "brew uninstall $f failed (often: other formulae depend on it)."
    brew uses --installed --formula "$f" 2>/dev/null | sed 's/^/  depends: /' >&2 || true
    if [[ "\${UNIFIX_BREW_FORCE_UNINSTALL:-}" == "1" ]]; then
        unifix_log "WARN" "UNIFIX_BREW_FORCE_UNINSTALL=1: brew uninstall --ignore-dependencies --formula $f"
        brew uninstall --ignore-dependencies --formula "$f" || unifix_error "Force uninstall of $f failed."
        return 0
    fi
    unifix_error "brew uninstall blocked. Remove dependents above, change the script, or rerun with UNIFIX_BREW_FORCE_UNINSTALL=1"
}

unifix_service() {
    local action="\${1}"
    local svc="\${2}"
    
    # Auto-swap order if user passed (svc, action)
    if [[ "$svc" =~ ^(start|stop|restart|status|enable|disable)$ ]]; then
        local tmp="$action"; action="$svc"; svc="$tmp"
    fi

    if ! brew services list | grep -q "$svc"; then
        if unifix_has "$svc"; then
            unifix_log "WARN" "$svc is a binary tool, not a service. Skipping service command."
            return 0
        fi
    fi

    [[ "$action" == "enable" || "$action" == "disable" ]] && action="start"
    if [[ "$action" == "start" ]] && brew services list | grep -q "$svc.*started"; then
        echo "[*] Service $svc already running. Restarting to apply new configuration..." >&2
        action="restart"
    fi
    run_cmd brew services "$action" "$svc"
}

unifix_config_path() {
    local svc="\${1}"
    local base_etc="/etc"
    [[ -d "/opt/homebrew/etc" ]] && base_etc="/opt/homebrew/etc"
    [[ -d "/usr/local/etc" ]] && base_etc="/usr/local/etc"
    echo "\${base_etc}/\${svc}"
}

unifix_write_config() {
    local path="\${1}"
    local content="\${2:-}"
    if [[ -z "$content" ]]; then
        if [[ ! -t 0 ]]; then content=$(cat); fi
    fi
    unifix_log "INFO" "Writing configuration to $path..."
    run_cmd mkdir -p "$(dirname "$path")"
    printf "%b\n" "$content" | run_cmd tee "$path" > /dev/null
}

# Resilience Aliases
unfix_install() { unifix_install "$@"; }
unfix_remove() { unifix_remove "$@"; }
unfix_brew_uninstall_formula() { unifix_brew_uninstall_formula "$@"; }
unfix_service() { unifix_service "$@"; }
unfix_config_path() { unifix_config_path "$@"; }
unfix_write_config() { unifix_write_config "$@"; }
apt-get() { unifix_error "UniFix targets macOS + Homebrew only; use brew formulae (unifix_install), not apt-get."; }
systemctl() { unifix_error "macOS uses launchd; use unifix_service with brew services (not systemd)."; }

# =============================================================================
# MAIN LOGIC
# =============================================================================
`,
        footer: `
echo "✓ Script completed successfully"
`
    },

    // Standardized Professional Template (UniFix AI Lab Standard)
    standard: {
        header: `#!/bin/bash
# =============================================================================
# UniFix AI Lab - [SCRIPT_NAME]
# Generated: [DATE]
# Version: [VERSION]
# Author: UniFix AI Lab
# =============================================================================
#
# SCRIPT NAME: [SCRIPT_NAME]
# DESCRIPTION: [BRIEF_DESCRIPTION]
#
# PURPOSE:
# [DETAILED_PURPOSE]
#
# TARGET SYSTEM:
# - macOS (Apple Silicon or Intel) with Homebrew
#
# REQUIREMENTS:
# - [REQUIREMENT1]: [DESCRIPTION]
# - [REQUIREMENT2]: [DESCRIPTION]
#
# PERMISSIONS REQUIRED:
# - [PERMISSION1]: [WHEN_AND_WHY]
# - [PERMISSION2]: [WHEN_AND_WHY]
#
# EXECUTION FLOW:
# 1. [STEP1]: [DESCRIPTION]
# 2. [STEP2]: [DESCRIPTION]
# 3. [STEP3]: [DESCRIPTION]
#
# EXPECTED OUTPUT:
# [DESCRIBE_SUCCESSFUL_EXECUTION]
#
# EXIT CODES:
# 0 = [SUCCESS_CONDITION]
# 1 = [GENERAL_FAILURE]
# 2 = [SPECIFIC_ERROR_CONDITION]
#
# SAFETY FEATURES:
# - [SAFETY_FEATURE1]: [DESCRIPTION]
# - [SAFETY_FEATURE2]: [DESCRIPTION]
#
# TROUBLESHOOTING:
# [COMMON_ISSUES_AND_SOLUTIONS]
#
# =============================================================================

set -euo pipefail

# =============================================================================
# UNIFIX UNIVERSAL DEVOPS ENGINE (v2.0)
# =============================================================================

# macOS only (Apple Silicon & Intel) + Homebrew paths
UNAME=$(uname -s)
if [[ "$UNAME" != "Darwin" ]]; then
    echo "[!] This UniFix-generated script supports macOS only." >&2
    exit 1
fi

HB_PREFIX="/usr/local"
if [[ "$(uname -m)" == "arm64" ]]; then
    HB_PREFIX="/opt/homebrew"
fi

# Standardized Logging
unifix_log() {
    local type="\${1:-INFO}"
    local msg="\${2:-}"
    case "$type" in
        "SUCCESS") echo -e "\\033[0;32m[✓] SUCCESS: $msg\\033[0m" ;;
        "ERROR")   echo -e "\\033[0;31m[!] ERROR: $msg\\033[0m" >&2 ;;
        "WARN")    echo -e "\\033[0;33m[!] WARN: $msg\\033[0m" ;;
        *)         echo -e "[*] INFO: $msg" ;;
    esac
}

# Robust Tool Detection
unifix_has() {
    command -v "$1" >/dev/null 2>&1
}

# Universal Version Capture
unifix_ver() {
    local cmd="$1"
    local arg="\${2:---version}"
    if unifix_has "$cmd"; then
        "$cmd" "$arg" 2>&1 | head -n 1
    else
        echo "not installed"
    fi
}

unifix_error() {
    unifix_log "ERROR" "$1"
    exit "\${2:-1}"
}

unifix_detect_pm() {
    command -v brew >/dev/null 2>&1 && echo "brew" || echo "none"
}

ensure_sudo() {
    if [[ $EUID -eq 0 ]]; then return 0; fi
    sudo -v
}

run_cmd() {
    local cmd="\${1:-}"
    if [[ "$cmd" == "brew" && $EUID -eq 0 ]]; then
        local real_user="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
        unifix_log "INFO" "Homebrew detected: Running as $real_user..."
        sudo -u "$real_user" "$@"
    elif [[ $EUID -ne 0 && "$cmd" != "brew" ]]; then
        ensure_sudo
        sudo "$@"
    else
        "$@"
    fi
}

unifix_install() {
    local pkg="$1"
    local pm=$(unifix_detect_pm)
    unifix_log "INFO" "Installing $pkg..."
    case "$pm" in
        brew) run_cmd brew install "$pkg" ;;
        *) unifix_error "Homebrew is required on macOS (install from https://brew.sh)." ;;
    esac
}

unifix_remove() {
    local pkg="$1"
    local pm=$(unifix_detect_pm)
    unifix_log "INFO" "Removing $pkg..."
    case "$pm" in
        brew) run_cmd brew uninstall "$pkg" ;;
        *) unifix_error "Homebrew is required on macOS (install from https://brew.sh)." ;;
    esac
}

# Homebrew (generic): uninstall one *formula* by name; if dependents block, list them.
# Optional escape hatch: UNIFIX_BREW_FORCE_UNINSTALL=1 (same semantics as brew --ignore-dependencies).
unifix_brew_uninstall_formula() {
    local f="$1"
    if [[ -z "$f" ]]; then unifix_error "unifix_brew_uninstall_formula: pass the exact brew formula name"; fi
    if ! command -v brew >/dev/null 2>&1; then
        unifix_log "WARN" "Skipping brew uninstall ($f): brew not found."
        return 0
    fi
    if ! brew list --formula "$f" &>/dev/null; then
        unifix_log "INFO" "Formula not installed: $f"
        return 0
    fi
    unifix_log "INFO" "brew uninstall --formula $f"
    if brew uninstall --formula "$f" 2>/dev/null; then
        unifix_log "SUCCESS" "Removed $f"
        return 0
    fi
    unifix_log "WARN" "brew uninstall $f failed (often: other formulae depend on it)."
    brew uses --installed --formula "$f" 2>/dev/null | sed 's/^/  depends: /' >&2 || true
    if [[ "\${UNIFIX_BREW_FORCE_UNINSTALL:-}" == "1" ]]; then
        unifix_log "WARN" "UNIFIX_BREW_FORCE_UNINSTALL=1: brew uninstall --ignore-dependencies --formula $f"
        brew uninstall --ignore-dependencies --formula "$f" || unifix_error "Force uninstall of $f failed."
        return 0
    fi
    unifix_error "brew uninstall blocked. Remove dependents above, change the script, or rerun with UNIFIX_BREW_FORCE_UNINSTALL=1"
}

unifix_service() {
    local action="\${1}"
    local svc="\${2}"
    
    # Auto-swap order
    if [[ "$svc" =~ ^(start|stop|restart|status|enable|disable)$ ]]; then
        local tmp="$action"; action="$svc"; svc="$tmp"
    fi

    if ! brew services list | grep -q "$svc"; then
        if unifix_has "$svc"; then
            unifix_log "WARN" "$svc is a binary tool, not a service. Skipping service command."
            return 0
        fi
    fi

    [[ "$action" == "enable" || "$action" == "disable" ]] && action="start"
    if [[ "$action" == "start" ]] && brew services list | grep -q "$svc.*started"; then
        action="restart"
    fi
    run_cmd brew services "$action" "$svc"
}

unifix_config_path() {
    local svc="\${1}"
    local base_etc="/etc"
    [[ -d "/opt/homebrew/etc" ]] && base_etc="/opt/homebrew/etc"
    [[ -d "/usr/local/etc" ]] && base_etc="/usr/local/etc"
    echo "\${base_etc}/\${svc}"
}

unifix_write_config() {
    local path="\${1}"
    local content="\${2:-}"
    if [[ -z "$content" ]]; then
        if [[ ! -t 0 ]]; then content=$(cat); fi
    fi
    unifix_log "INFO" "Writing configuration to $path..."
    run_cmd mkdir -p "$(dirname "$path")"
    printf "%b\n" "$content" | run_cmd tee "$path" > /dev/null
}

# Legacy Redirects (Safety)
success() { unifix_log "SUCCESS" "$*"; }
error() { unifix_log "ERROR" "$*"; }
info() { unifix_log "INFO" "$*"; }
warning() { unifix_log "WARN" "$*"; }

# Resilience Aliases (brew)
unfix_brew_uninstall_formula() { unifix_brew_uninstall_formula "$@"; }

# =============================================================================
# CONFIGURATION
# =============================================================================

SCRIPT_NAME="[SCRIPT_NAME]"
SCRIPT_VERSION="[VERSION]"
LOG_FILE="/tmp/\${SCRIPT_NAME}.log"

# =============================================================================
# MAIN LOGIC
# =============================================================================

# =============================================================================
# PRE-FLIGHT CHECKS
# =============================================================================

check_prerequisites() {
    info "🔍 Performing pre-flight checks..."

    if [[ "$(uname -s)" != "Darwin" ]]; then
        error "This UniFix script targets macOS only."
        exit 1
    fi

    if ! command -v brew >/dev/null 2>&1; then
        error "Homebrew is required: https://brew.sh/"
        exit 1
    fi
    success "macOS + Homebrew OK"

    success "Pre-flight checks completed"
}

# =============================================================================
# USER INFORMATION AND CONSENT
# =============================================================================

show_disclaimer() {
    echo
    warning "SCRIPT INFORMATION:"
    echo "  Name: \$SCRIPT_NAME v\$SCRIPT_VERSION"
    echo "  Purpose: [BRIEF_PURPOSE]"
    echo
    warning "THIS SCRIPT WILL:"
    echo "  - [LIST_MAJOR_ACTIONS]"
    echo "  - [LIST_MAJOR_ACTIONS]"
    echo
    warning "PERMISSIONS REQUIRED:"
    echo "  - [LIST_PERMISSIONS_NEEDED]"
    echo
    warning "SYSTEM REQUIREMENTS:"
    echo "  - [LIST_SYSTEM_REQUIREMENTS]"
    echo

    read -p "Do you want to continue? (y/N): " -n 1 -r
    echo
    if [[ ! \$REPLY =~ ^[Yy]\$ ]]; then
        info "Operation cancelled by user"
        exit 2
    fi
}

# =============================================================================
# MAIN SCRIPT LOGIC
# =============================================================================

# [INSERT YOUR SCRIPT LOGIC HERE]

# =============================================================================
# MAIN EXECUTION
# =============================================================================

main() {
    echo "================================================================================="
    echo "🚀 UniFix AI Lab - \$SCRIPT_NAME v\$SCRIPT_VERSION"
    echo "================================================================================="
    info "Starting \$SCRIPT_NAME v\$SCRIPT_VERSION"

    check_prerequisites
    show_disclaimer

    # [MAIN SCRIPT EXECUTION HERE]

    success "Script completed successfully!"
    echo
    info "NEXT STEPS:"
    echo "  - [POST_EXECUTION_INSTRUCTIONS]"
    echo "  - [POST_EXECUTION_INSTRUCTIONS]"
    echo
    info "For troubleshooting, check: \$LOG_FILE"
}

# =============================================================================
# ERROR HANDLING
# =============================================================================

trap 'error "Script interrupted by user"; exit 130' INT
trap 'error "Script terminated due to error"; exit 1' ERR

# =============================================================================
# SCRIPT ENTRY POINT
# =============================================================================

main "$@"`,
        footer: ``
    },

    python: {
        header: `#!/usr/bin/env python3
# Generated by UniFix AI Lab
# macOS-only Python script (Apple Silicon & Intel)
import sys
import platform
import subprocess
import os
import shlex

def get_real_user():
    user = os.environ.get("SUDO_USER")
    if not user:
        try:
            import pwd
            stat_info = os.stat("/dev/console")
            user = pwd.getpwuid(stat_info.st_uid).pw_name
        except:
            user = os.environ.get("USER", "root")
    return user

def run_cmd(cmd, shell=False, check=True):
    """Native UniFix Command Runner"""
    try:
        if isinstance(cmd, list):
            if cmd[0] == "brew" and hasattr(os, "geteuid") and os.geteuid() == 0:
                real_user = get_real_user()
                cmd = ["sudo", "-H", "-u", real_user] + cmd
            return subprocess.run(cmd, capture_output=True, text=True, check=check).stdout.strip()
            
        if shell and isinstance(cmd, str) and cmd.strip().startswith("brew ") and hasattr(os, "geteuid") and os.geteuid() == 0:
            real_user = get_real_user()
            cmd = f"sudo -H -u {real_user} " + cmd
            
        return subprocess.run(cmd, shell=shell, capture_output=True, text=True, check=check).stdout.strip()
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        return None

def unifix_require_macos():
    if platform.system().lower() != "darwin":
        print("This UniFix-generated script targets macOS only.", file=sys.stderr)
        sys.exit(1)

def unifix_detect_os():
    unifix_require_macos()
    return "macos"

def unifix_install(package):
    """Install helper — defaults to pip3 on macOS; use brew in generated logic when you mean a formula."""
    unifix_require_macos()
    print(f"[*] Installing {package}...")
    run_cmd(["pip3", "install", package])

def unifix_service(action, service_name):
    """launchd services via Homebrew"""
    unifix_require_macos()
    run_cmd(["brew", "services", action, service_name])

def unifix_write_config(path, content):
    """Standardized Configuration Writer"""
    print(f"[*] Writing config to {path}...")
    dir_path = os.path.dirname(path)
    run_cmd(["sudo", "mkdir", "-p", dir_path])
    # Use tee to write as root
    process = subprocess.Popen(["sudo", "tee", path], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL)
    process.communicate(input=content.encode())

# Aliases for AI Typo-Resilience
unfix_install = unifix_install
unfix_service = unifix_service
unfix_write_config = unifix_write_config
unfix_detect_os = unifix_detect_os

def main():
    os_type = unifix_detect_os()
    print(f"🚀 Running on: {os_type}")
`,
        footer: `
if __name__ == "__main__":
    main()
`
    },

    javascript: {
        header: `#!/usr/bin/env node
// Generated by UniFix AI Lab
// macOS-only Node.js script
const { execSync, spawn } = require('child_process');
const os = require('os');
const path = require('path');

function runCommand(cmd, options = {}) {
    try {
        let finalCmd = cmd;
        if (typeof cmd === 'string' && cmd.trim().startsWith('brew ') && process.getuid && process.getuid() === 0) {
            const realUser = process.env.SUDO_USER || execSync("stat -f '%Su' /dev/console", {encoding: 'utf8'}).trim() || process.env.USER;
            finalCmd = \`sudo -H -u \${realUser} \${cmd}\`;
        }
        const result = execSync(finalCmd, {
            encoding: 'utf8',
            stdio: 'pipe',
            ...options
        });
        return result.trim();
    } catch (error) {
        console.error('Command failed: ' + error.message);
        return null;
    }
}

function requireMacOS() {
    if (os.platform() !== 'darwin') {
        console.error('This UniFix-generated script targets macOS only.');
        process.exit(1);
    }
}

function detectOS() {
    requireMacOS();
    return 'macos';
}

function main() {
    const osType = detectOS();
    console.log('🚀 Running on: ' + osType);

    // Script logic starts here
`,
        footer: `
}

main();
`
    }
};

// Validation functions
function validateShellScript(content) {
    const lines = content.split('\n');
    const hasShebang = lines[0].startsWith('#!/bin/bash') || lines[0].startsWith('#!/usr/bin/env bash');
    const hasOsDetection = content.includes('uname -s') || content.includes('UNAME=');
    const hasErrorHandling = content.includes('set -e') || content.includes('set -eu');

    return {
        valid: hasShebang && hasOsDetection,
        warnings: [
            !hasErrorHandling && "Consider adding 'set -e' for better error handling",
            !content.includes('echo') && "Consider adding progress messages"
        ].filter(Boolean)
    };
}

function validatePythonScript(content) {
    const hasShebang = content.includes('#!/usr/bin/env python3');
    const hasMainFunction = content.includes('def main():');
    const hasIfMain = content.includes('if __name__ == "__main__":');
    const hasDetectOs = /def\s+unifix_detect_os\s*\(/.test(content);
    const hasBareShellLines = content
        .split('\n')
        .some((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return false;
            if (trimmed.startsWith('run_cmd(')) return false;
            return /^(brew|apt-get|apt|yum|dnf|winget|choco|wsl|curl|sudo)\b/.test(trimmed);
        });

    return {
        valid: hasShebang && hasMainFunction && hasIfMain && hasDetectOs && !hasBareShellLines,
        warnings: [
            !content.includes('try:') && "Consider adding error handling",
            !content.includes('import sys') && "Consider importing sys for better OS detection",
            !hasDetectOs && "Missing unifix_detect_os() helper",
            hasBareShellLines && "Contains bare shell commands; wrap them with run_cmd(...)"
        ].filter(Boolean)
    };
}

function validateJavaScriptScript(content) {
    const hasShebang = content.includes('#!/usr/bin/env node');
    const hasMainFunction = content.includes('function main()') || content.includes('const main =');
    const hasMainCall = content.includes('main();');

    return {
        valid: hasShebang && hasMainFunction && hasMainCall,
        warnings: [
            !content.includes('try {') && "Consider adding error handling",
            !content.includes('console.error') && "Consider adding error logging"
        ].filter(Boolean)
    };
}

async function callOllama(systemPrompt, userPrompt) {
    try {
        const fullPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
        const response = await axios.post(
            `${OLLAMA_URL}/api/generate`,
            { model: OLLAMA_MODEL, prompt: fullPrompt, stream: false },
            { timeout: OLLAMA_TIMEOUT_MS }
        );
        return response.data.response.trim();
    } catch (err) {
        console.error("Ollama Error:", err);
        throw new Error("Ollama generation failed. Is the service running?");
    }
}

const buildKnownScriptFromPrompt = (prompt = '') => {
    const normalizedPrompt = prompt.toLowerCase();
    const knownInstallTarget = matchKnownInstallTarget(normalizedPrompt);

    if (knownInstallTarget && knownInstallTarget.id !== 'mongodb') {
        return buildKnownInstallScript(knownInstallTarget);
    }

    const installCatalogMatch = KNOWN_INSTALL_TARGETS
        .flatMap((target) => target.aliases.map((alias) => ({ target, alias })))
        .sort((a, b) => b.alias.length - a.alias.length)
        .find((entry) => normalizedPrompt.includes(entry.alias));

    if (installCatalogMatch) {
        const { target } = installCatalogMatch;

        if (/(^|\b)(uninstall|remove)\b/.test(normalizedPrompt)) {
            return buildBrewActionScript({
                intro: `Removing ${target.id} via Homebrew...`,
                formula: target.formula,
                verifyFormula: target.verifyFormula,
                action: 'uninstall',
                successMessage: `${target.id} removal completed.`,
                taps: target.taps || [],
            });
        }

        if (/(^|\b)(start|stop|restart)\b/.test(normalizedPrompt) && target.serviceFormula) {
            const action = normalizedPrompt.includes('restart')
                ? 'restart'
                : normalizedPrompt.includes('stop')
                    ? 'stop'
                    : 'start';
            return buildBrewActionScript({
                intro: `${action.charAt(0).toUpperCase() + action.slice(1)}ing ${target.id} via Homebrew services...`,
                formula: target.formula,
                verifyFormula: target.verifyFormula,
                action: 'install',
                successMessage: `${target.id} ${action} command completed.`,
                taps: target.taps || [],
                serviceFormula: target.serviceFormula,
                serviceAction: action,
            });
        }

        if (/(^|\b)(status|check status)\b/.test(normalizedPrompt) && target.serviceFormula) {
            return buildServiceStatusScript({ serviceFormula: target.serviceFormula });
        }

        if (/(version|check .*version|what is .*version)/.test(normalizedPrompt)) {
            const commandMap = {
                python: 'python3 --version',
                'python@3.11': 'python3 --version',
                'python@3.12': 'python3 --version',
                go: 'go version',
                openjdk: 'java -version',
                java: 'java -version',
                node: 'node --version',
                'node@18': 'node --version',
                mysql: 'mysql --version',
                mariadb: 'mariadb --version',
                redis: 'redis-server --version',
                sqlite: 'sqlite3 --version',
                php: 'php --version',
                ruby: 'ruby --version',
                rust: 'rustc --version',
            };
            const toolMap = {
                python: 'python3',
                'python@3.11': 'python3',
                'python@3.12': 'python3',
                go: 'go',
                openjdk: 'java',
                java: 'java',
                node: 'node',
                'node@18': 'node',
                mysql: 'mysql',
                mariadb: 'mariadb',
                redis: 'redis-server',
                sqlite: 'sqlite3',
                php: 'php',
                ruby: 'ruby',
                rust: 'rustc',
            };
            return buildStatusScript({
                tool: toolMap[target.id] || target.formula,
                command: commandMap[target.id] || `${toolMap[target.id] || target.formula} --version`,
                successLabel: `Version retrieved for ${target.id}`,
            });
        }
    }

    const createDirectoryMatch = normalizedPrompt.match(/^create (?:a )?(?:directory|folder)(?: called)? ([a-z0-9._/-]+)(?: in my home directory)?$/i);
    if (createDirectoryMatch) {
        const targetPath = path.isAbsolute(createDirectoryMatch[1]) ? createDirectoryMatch[1] : `$HOME/${createDirectoryMatch[1]}`;
        return buildCreateDirectoryScript(targetPath);
    }

    const createFileMatch = normalizedPrompt.match(/^create (?:a )?(?:text )?file(?: called)? ([a-z0-9._-]+) with content (.+?)(?: in my home directory)?$/i);
    if (createFileMatch) {
        const [, fileName, rawContent] = createFileMatch;
        const targetPath = `$HOME/${fileName}`;
        return buildCreateFileScript(targetPath, rawContent.replace(/^["']|["']$/g, ''));
    }

    const createVenvMatch = normalizedPrompt.match(/^create (?:a )?(?:python )?(?:virtual environment|venv)(?: called| named)? ([a-z0-9._-]+)$/i);
    if (createVenvMatch) {
        return buildCreateVenvScript(`$HOME/${createVenvMatch[1]}`);
    }

    const createNodeProjectMatch = normalizedPrompt.match(/^create (?:a )?(?:node|nodejs) project(?: called| named)? ([a-z0-9._-]+)$/i);
    if (createNodeProjectMatch) {
        return buildCreateNodeProjectScript(`$HOME/${createNodeProjectMatch[1]}`);
    }

    const createGoProjectMatch = normalizedPrompt.match(/^create (?:a )?go project(?: called| named)? ([a-z0-9._-]+)$/i);
    if (createGoProjectMatch) {
        return buildCreateGoProjectScript(`$HOME/${createGoProjectMatch[1]}`);
    }

    const wantsPythonInstall =
        normalizedPrompt.includes('install python') ||
        normalizedPrompt.includes('install python3') ||
        normalizedPrompt.includes('setup python') ||
        normalizedPrompt.includes('install python version') ||
        normalizedPrompt.includes('install python 3.');

    const pythonVersionMatch = normalizedPrompt.match(/python\s*(?:version\s*)?([0-9]+(?:\.[0-9]+){1,2})/i);
    const requestedPythonVersion = pythonVersionMatch?.[1] || (normalizedPrompt.includes('3.11') ? '3.11' : '');

    const wantsMongoInstall =
        normalizedPrompt.includes('install mongodb') ||
        normalizedPrompt.includes('setup mongodb') ||
        normalizedPrompt.includes('install mongo db') ||
        normalizedPrompt.includes('setup mongo db') ||
        normalizedPrompt.includes('mongodb install') ||
        normalizedPrompt.includes('mongo db install') ||
        normalizedPrompt.includes('start mongodb') ||
        normalizedPrompt.includes('start mongo db');

    const wantsPythonVersion =
        normalizedPrompt.includes('python version') ||
        normalizedPrompt.includes('version of python') ||
        normalizedPrompt.includes('current version of python') ||
        normalizedPrompt.includes('python installed on my machine');

    if (wantsPythonInstall && requestedPythonVersion) {
        return buildKnownInstallScript({
            id: `python@${requestedPythonVersion}`,
            formula: `python@${requestedPythonVersion}`,
            verifyFormula: `python@${requestedPythonVersion}`,
        });
    }

    if (wantsMongoInstall) {
        return `#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated MongoDB install targets macOS + Homebrew only."
  exit 1
fi

  if ! command -v brew >/dev/null 2>&1; then
    [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
    [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
  fi

  if ! command -v brew >/dev/null 2>&1; then
    echo "Homebrew is required on macOS."
    echo "Install it from: https://brew.sh/"
    exit 1
  fi

  BREW_CMD="brew"
  if [[ $EUID -eq 0 ]]; then
    REAL_USER="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
    BREW_CMD="sudo -H -u $REAL_USER brew"
  fi

  echo "Tapping MongoDB Homebrew repo..."
  $BREW_CMD tap mongodb/brew

  # Pick the newest available community formula
  formula=""
  for f in mongodb-community@8.0 mongodb-community@7.0 mongodb-community@6.0 mongodb-community; do
    if $BREW_CMD info "$f" >/dev/null 2>&1; then
      formula="$f"
      break
    fi
  done

  if [[ -z "$formula" ]]; then
    echo "Could not find a MongoDB Community formula via Homebrew."
    echo "Try: brew search mongodb-community"
    exit 1
  fi

  echo "Installing $formula..."
  $BREW_CMD install "$formula"

  if $BREW_CMD list --versions "$formula" >/dev/null 2>&1; then
    echo "Verified Homebrew package $formula is installed."
  else
    echo "Failed to verify Homebrew package $formula."
    exit 1
  fi

  if command -v brew >/dev/null 2>&1 && $BREW_CMD services --help >/dev/null 2>&1; then
    echo "Starting MongoDB with brew services..."
    $BREW_CMD services start "$formula" || true
  fi

  echo "SUCCESS: MongoDB install complete."
  echo "Verify with one of:"
  echo "  - mongosh --eval 'db.runCommand({ ping: 1 })'"
  echo "  - ps aux | grep -i mongod"
  exit 0`;
    }

    if (!wantsPythonVersion) {
        return null;
    }

    return `#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: this helper targets macOS only."
  exit 1
fi

os_name="$(uname -s)"
python_version=""
python_command=""

if command -v python3 >/dev/null 2>&1; then
  python_command="python3"
  python_version="$($python_command --version 2>&1)"
elif command -v python >/dev/null 2>&1; then
  python_version="$($python_command --version 2>&1)"
else
  python_version="Python is not installed"
fi

echo "Running on $os_name, Python version: $python_version"`;
};

async function generateScriptContent(prompt) {
    const knownScript = buildKnownScriptFromPrompt(prompt);
    if (knownScript) {
        return knownScript;
    }

    // Check if this should use the standardized professional template
    // NOTE: When AI_FORCE_TEMPLATE=standard is enabled, always use the standardized template.
    const standardizationAnalysis = analyzePromptForStandardization(prompt);
    const forceStandard = AI_FORCE_TEMPLATE === 'standard';
    if (forceStandard) {
        standardizationAnalysis.shouldUseStandard = true;
    }
    if (standardizationAnalysis.shouldUseStandard) {
        console.log("Using standardized professional template for prompt:", prompt);
        const metadata = standardizationAnalysis.metadata;

        const scriptLogicPrompt = `Task (do this specifically — do not hand-wave or use placeholders): ${prompt}

You are writing the real body of a production script. Invent steps, checks, and messages that match THIS task only.
- No generic "script logic would go here", no filler echoes unrelated to the request.
- Use the template helpers when they help (success, error, info, warning, run_cmd, etc.); otherwise use clear bash that fits the task.
- macOS + Homebrew only; never run brew as root/sudo.
- Output ONLY executable script lines — no markdown, no shebang, no prose.

CANONICAL INSTALLATION EXAMPLE:
If task is "Install Go", output exactly:
unifix_log "INFO" "Initializing Go installation..."
unifix_install go
unifix_log "SUCCESS" "Go is now $(go version)"

TECHNICAL HELPER REFERENCE (Use EXACTLY as shown):
- unifix_has "tool": Returns 0 if tool exists.
- unifix_ver "tool": Returns version string (e.g., unifix_ver "go").
- unifix_log "TYPE" "message": Types are SUCCESS, ERROR, WARN, INFO.
- unifix_install "formula": Installs a brew formula (e.g., unifix_install go).
- run_cmd <command>: Runs a command with proper sudo handling.
- unifix_brew_uninstall_formula "formula": Safe formula removal.

SPECIFIC GUIDELINES PER TECH STACK:
- REACT/VITE: Use Vite 5 + npm. Follow the "createRoot" syntax reference.
- NODE/EXPRESS (Backend): Use "npm init -y" and "npm install express cors dotenv".
- FULL-STACK (MERN): Use subfolders "client" and "server".
- GO: For simple installation, ONLY use "unifix_install go". For projects, use "go mod init".
- PYTHON: Use "unifix_install python" then create a "venv" in the project folder.

Final command must always be a success message.`;

        let scriptLogic = "";
        try {
            if (USE_OLLAMA) {
                scriptLogic = await callOllama("You write unique shell logic per request. Output only raw script lines—no boilerplate.", scriptLogicPrompt);
            } else {
                const genAI = getGeminiClient();
                const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });
                const result = await model.generateContent(scriptLogicPrompt);
                scriptLogic = result.response.text().trim();
            }

            scriptLogic = stripMarkdownFence(scriptLogic);

        } catch (error) {
            console.error("AI logic generation failed:", error);
            scriptLogic = `
# AI generation failed, using basic template
info "Starting ${metadata.scriptName} operations..."

# Add your script logic here
echo "Script logic would go here"

success "Basic operations completed"`;
        }

        // Generate the complete standardized script
        let standardizedScript = generateStandardizedScript(
            metadata.scriptName,
            metadata.description,
            metadata.purpose,
            metadata.targetSystems,
            metadata.requirements,
            metadata.permissions,
            metadata.executionFlow,
            metadata.expectedOutput,
            metadata.exitCodes,
            metadata.safetyFeatures,
            metadata.troubleshooting
        );

        // Insert the generated script logic
        standardizedScript = standardizedScript.replace(
            '# [INSERT YOUR SCRIPT LOGIC HERE]',
            scriptLogic
        );

        // The logic is now defined above, main() will just call functions if defined, 
        // or we can just leave it as is if it's raw logic.
        // To avoid duplication, we'll clear the second placeholder.
        standardizedScript = standardizedScript.replace(
            '    # [MAIN SCRIPT EXECUTION HERE]',
            '    # Main logic executed above'
        );

        return standardizedScript;
    }

    // Use traditional template generation for non-standardized scripts
    const normalizedPrompt = prompt.toLowerCase();
    const isInstallation = normalizedPrompt.includes('install') ||
        normalizedPrompt.includes('setup') ||
        normalizedPrompt.includes('configure') ||
        normalizedPrompt.includes('bootstrap');

    // Determine script type from prompt
    let scriptType = 'shell'; // default

    // When AI_FORCE_SHELL_ONLY=true or it's an installation request, ignore prompt language requests and always generate bash.
    if (!AI_FORCE_SHELL_ONLY && !isInstallation) {
        if (normalizedPrompt.includes('python') || normalizedPrompt.includes('write python') || normalizedPrompt.includes('python script')) {
            scriptType = 'python';
        } else if (normalizedPrompt.includes('javascript') || normalizedPrompt.includes('node.js') || normalizedPrompt.includes('node script') || normalizedPrompt.includes('js script')) {
            scriptType = 'javascript';
        }
    }

    const forceBasic = AI_FORCE_TEMPLATE === 'basic';
    if (forceBasic) {
        scriptType = 'shell';
    }

    const template = SCRIPT_TEMPLATES[scriptType];

    const systemPrompt = `You are a senior engineer. Implement the USER REQUEST below as ${scriptType} **business logic only** (the project will wrap your code in its own header/footer).

[Deployment target — required]: **${UNIFIX_GENERATION_TARGET} only** (Apple Silicon and Intel). Generated logic must assume the machine is macOS with **Homebrew** available. Do **not** emit apt/yum/dnf, systemd, WSL, or generic "Linux vs Darwin" branches.

[How to work — stay creative and request-driven]
- Read the user request and produce a **specific** solution: your own step order, checks, variables, and messages. Do **not** emit generic filler, placeholder comments, or copy-paste scaffolding unrelated to the task.
- Prefer clarity: use the bundled helpers when they fit (unifix_has, unifix_ver, unifix_log, unifix_install, unifix_remove, unifix_brew_uninstall_formula for tricky brew formula removals, unifix_service for real services, unifix_config_path / unifix_write_config when editing configs). Plain shell is fine when it is simpler for **this** task.
- macOS + Homebrew: never run brew as root/sudo.
- Web servers in examples: prefer listening on port 8081 unless the user specifies another port.

[Hard output rules]
1. Output **only** the core logic (no shebang, no markdown fences, no explanation outside code).
2. Do not use unifix_service for things that are not daemons/services.
3. For ${scriptType === 'shell' ? 'bash' : scriptType}: valid syntax; fail fast where it makes sense for the described task.
`;

    let scriptContent = "";

    try {
        if (USE_OLLAMA) {
            scriptContent = await callOllama(systemPrompt, `Authoritative task — implement this specifically (not a generic example):\n${prompt}`);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });
            const result = await model.generateContent(`${systemPrompt}\n\nAuthoritative task — implement this specifically (not a generic example):\n${prompt}`);
            scriptContent = result.response.text().trim();
        }

        scriptContent = stripMarkdownFence(scriptContent);
        
        // MANUALLY WRAP THE LOGIC WITH OUR ROBUST TEMPLATE
        scriptContent = `${template.header}\n\n${scriptContent}\n\n${template.footer}`;

        // Validate and fix the generated script
        scriptContent = validateAndFixScript(scriptType, scriptContent, prompt);

    } catch (error) {
        console.error("AI Generation failed, using fallback:", error);
        scriptContent = generateFallbackScript(scriptType, prompt);
    }

    // Final guardrail: if shell-only mode is enabled, ensure output is actually shell.
    if (AI_FORCE_SHELL_ONLY) {
        const inferred = detectScriptMetaFromContent(scriptContent);
        if (inferred?.language !== 'shell') {
            scriptContent = generateFallbackScript('shell', prompt);
        }
    }

    return scriptContent;
}

function validateAndFixScript(scriptType, content, originalPrompt) {
    let validation;
    let fixedContent = content;

    switch (scriptType) {
        case 'shell':
            validation = validateShellScript(content);
            if (!validation.valid) {
                fixedContent = fixShellScript(content, originalPrompt);
            }
            break;
        case 'python':
            validation = validatePythonScript(content);
            if (!validation.valid) {
                fixedContent = fixPythonScript(content, originalPrompt);
            }
            break;
        case 'javascript':
            validation = validateJavaScriptScript(content);
            if (!validation.valid) {
                fixedContent = fixJavaScriptScript(content, originalPrompt);
            }
            break;
    }

    // Log validation results
    if (validation && validation.warnings.length > 0) {
        console.log(`Script validation warnings for ${scriptType}:`, validation.warnings);
    }

    return fixedContent;
}

function fixShellScript(content, prompt) {
    const template = SCRIPT_TEMPLATES.shell;
    let fixed = content;

    // Ensure shebang
    if (!fixed.startsWith('#!/bin/bash')) {
        fixed = '#!/bin/bash\n' + fixed;
    }

    // Ensure OS detection
    if (!fixed.includes('UNAME=') && !fixed.includes('uname -s')) {
        const osDetection = '\n# OS Detection\nUNAME=$(uname -s)\necho "Running on: $UNAME"\n';
        const shebangEnd = fixed.indexOf('\n') + 1;
        fixed = fixed.slice(0, shebangEnd) + osDetection + fixed.slice(shebangEnd);
    }

    // Ensure error handling
    if (!fixed.includes('set -e')) {
        const errorHandling = '\nset -euo pipefail\n';
        const shebangEnd = fixed.indexOf('\n') + 1;
        fixed = fixed.slice(0, shebangEnd) + errorHandling + fixed.slice(shebangEnd);
    }

    // NEW: Post-processing fixes (Hallucination Interceptor)
    fixed = fixed.replace(/\$Port\b/g, '8081');
    fixed = fixed.replace(/\$PORT\b/g, '8081');
    fixed = fixed.replace(/\[nginx\]/g, '# Nginx Configuration');
    fixed = fixed.replace(/unifix_exec\s+/g, 'run_cmd ');
    fixed = fixed.replace(/unifix_log_error\s+/g, 'unifix_log ERROR ');
    fixed = fixed.replace(/unifix_log_info\s+/g, 'unifix_log INFO ');
    fixed = fixed.replace(/unifix_log_success\s+/g, 'unifix_log SUCCESS ');

    fixed = fixShellScriptQuoting(fixed);
    fixed = fixHomebrewPaths(fixed);
    fixed = fixShellScriptPath(fixed);
    fixed = fixHomebrewRootExecution(fixed);
    fixed = cleanAILabPreamble(fixed);

    return fixed;
}

function transpileLinuxToMac(content) {
  // UniFix generation targets macOS only; keep script text unchanged here.
  return content;
}

function fixShellScriptPath(content) {
    // Prevent AI from overwriting the entire PATH without appending the existing $PATH
    return content.replace(/export PATH="([^"]+)"/g, (match, pathValue) => {
        if (!pathValue.includes('$PATH') && !pathValue.includes('${PATH}')) {
            return `export PATH="${pathValue}:$PATH"`;
        }
        return match;
    });
}

function fixHomebrewRootExecution(content) {
    // Ensure that bare brew commands don't crash when the script runs as root
    if (!content.includes('brew() {') && /\bbrew\s+/.test(content)) {
        const brewWrapper = `
# Safe Brew Execution Wrapper
brew() {
  # Auto-fallback for PATH if run in restricted env
  if ! command -v brew >/dev/null 2>&1; then
    [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
    [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
  fi

  if [ "$EUID" -eq 0 ]; then
    local real_user="\${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
    sudo -H -u "$real_user" command brew "$@"
  else
    command brew "$@"
  fi
}
`;
        const lines = content.split('\n');
        // Insert right after set -e or shebang
        const insertIdx = lines.findIndex(l => l.includes('set -euo') || l.includes('set -e')) + 1 || 2;
        lines.splice(insertIdx, 0, brewWrapper);
        return lines.join('\n');
    }
    return content;
}

function cleanAILabPreamble(content) {
  // Strip out common AI hallucinated requirement lists at the end or start
  let result = content;
  const badPatterns = [
    /CRITICAL REQUIREMENTS:[\s\S]*$/m,
    /STRUCTURE GUIDE:[\s\S]*$/m,
    /\[STRUCTURE GUIDE\][\s\S]*$/m,
    /ENGINEERING CONSTRAINTS:[\s\S]*$/m
  ];
  
  badPatterns.forEach(pattern => {
    result = result.replace(pattern, '');
  });
  
  return result.trim() + '\n';
}

function fixShellScriptQuoting(content) {
    // Regex to find run_cmd "some command with args" and remove the quotes
    // Matches run_cmd "..." where group 1 is the content inside quotes
    return content.replace(/run_cmd\s+"([^"]+)"/g, (match, cmd) => {
        // If it contains && or |, we might need to keep it or wrap it in bash -c
        // But for most installations, we just want it unquoted
        if (cmd.includes('&&') || cmd.includes('|')) {
            return `run_cmd bash -c "${cmd}"`;
        }
        return `run_cmd ${cmd}`;
    });
}

function fixHomebrewPaths(content) {
  // Replace hardcoded /usr/local paths with a dynamic prefix check
  if (content.includes('/usr/local/')) {
    const prefixDetection = `
# Homebrew Prefix Detection
HB_PREFIX="/usr/local"
if [[ "$(uname -m)" == "arm64" ]]; then
    HB_PREFIX="/opt/homebrew"
fi
`;
    const lines = content.split('\n');
    const insertIdx = lines.findIndex(l => l.includes('UNAME=')) + 1 || 8;
    lines.splice(insertIdx, 0, prefixDetection);
    
    let result = lines.join('\n');
    result = result.replace(/\/usr\/local\//g, '${HB_PREFIX}/');
    return result;
  }
  return content;
}

function fixPythonScript(content, prompt) {
    const template = SCRIPT_TEMPLATES.python;
    let fixed = (content || '').trim();

    // Remove any existing shebang to avoid duplicates
    fixed = fixed.replace(/^#!.*\n/, '');

    const hasMain = fixed.includes('def main():');
    const hasIfMain = fixed.includes('if __name__ == "__main__":');
    const hasDetectOs = /def\s+detect_os\s*\(/.test(fixed);
    const hasPlatformImport = /(^|\n)\s*import\s+platform(\s|$)/.test(fixed);
    const hasShlexImport = /(^|\n)\s*import\s+shlex(\s|$)/.test(fixed);
    const detectOsBlock = `
def detect_os():
    """Detect operating system"""
    system = platform.system().lower()
    if system == "darwin":
        return "macos"
    if system == "linux":
        return "linux"
    if system == "windows":
        return "windows"
    return "unknown"
`.trim();

    const wrapBareShellLines = (source) => {
        const starters = /^(brew|apt-get|apt|yum|dnf|winget|choco|wsl|curl|sudo)\b/;
        return source
            .split('\n')
            .map((line) => {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) return line;
                if (trimmed.startsWith('run_command(')) return line;
                if (!starters.test(trimmed)) return line;

                const indent = line.match(/^\s*/)?.[0] || '';
                const payload = JSON.stringify(trimmed);
                return `${indent}run_command(${payload}, shell=True, check=False)`;
            })
            .join('\n');
    };

    if (hasMain) {
        // Ensure our preferred shebang exists
        if (!fixed.startsWith('#!/usr/bin/env python3')) {
            fixed = `#!/usr/bin/env python3\n${fixed}`;
        }
        if (!hasPlatformImport) {
            // Add platform import near the top (after shebang if present)
            const shebangLineEnd = fixed.startsWith('#!') ? fixed.indexOf('\n') + 1 : 0;
            fixed = `${fixed.slice(0, shebangLineEnd)}import platform\n${fixed.slice(shebangLineEnd)}`;
        }
        if (!hasShlexImport) {
            const shebangLineEnd = fixed.startsWith('#!') ? fixed.indexOf('\n') + 1 : 0;
            fixed = `${fixed.slice(0, shebangLineEnd)}import shlex\n${fixed.slice(shebangLineEnd)}`;
        }
        if (!hasDetectOs) {
            // Insert detect_os() before main()
            const mainIndex = fixed.indexOf('\ndef main():');
            if (mainIndex !== -1) {
                fixed = `${fixed.slice(0, mainIndex)}\n\n${detectOsBlock}\n${fixed.slice(mainIndex)}`;
            } else {
                fixed = `${fixed}\n\n${detectOsBlock}\n`;
            }
        }
        fixed = wrapBareShellLines(fixed);
        if (!hasIfMain) {
            fixed = `${fixed}\n\nif __name__ == "__main__":\n    main()\n`;
        }
        return fixed;
    }

    // Wrap arbitrary content safely inside the template's main()
    const indentedLogic = fixed
        .split('\n')
        .map((line) => (line.trim().length === 0 ? '' : `    ${line}`))
        .join('\n');

    return `${template.header}${indentedLogic}\n${template.footer}`.trim() + '\n';
}

function fixJavaScriptScript(content, prompt) {
    const template = SCRIPT_TEMPLATES.javascript;
    let fixed = (content || '').trim();

    // Remove any existing shebang to avoid duplicates
    fixed = fixed.replace(/^#!.*\n/, '');

    const hasMain = fixed.includes('function main()') || fixed.includes('const main =');
    const hasMainCall = fixed.includes('main();');

    if (hasMain) {
        if (!fixed.startsWith('#!/usr/bin/env node')) {
            fixed = `#!/usr/bin/env node\n${fixed}`;
        }
        if (!hasMainCall) {
            fixed = `${fixed}\n\nmain();\n`;
        }
        return fixed;
    }

    // Wrap arbitrary content safely inside the template's main()
    const indentedLogic = fixed
        .split('\n')
        .map((line) => (line.trim().length === 0 ? '' : `    ${line}`))
        .join('\n');

    return `${template.header}${indentedLogic}\n${template.footer}`.trim() + '\n';
}

function generateFallbackScript(scriptType, prompt) {
    const template = SCRIPT_TEMPLATES[scriptType];
    const safePrompt = (prompt || '').replace(/\s+/g, ' ').trim();

    if (scriptType === 'python') {
        const fallbackLogic = `
    # Fallback script generated for: ${safePrompt}
    print("This is a basic python script template (macOS only)")
    print("Please refine this script based on your specific requirements")
    print("Running on macOS")
    # Add macOS-specific logic here
    print("Script execution completed")
`;
        return `${template.header}${fallbackLogic}\n${template.footer}`.trim() + '\n';
    }

    if (scriptType === 'javascript') {
        const fallbackLogic = `
    // Fallback script generated for: ${safePrompt}
    console.log("This is a basic javascript script template (macOS only)");
    console.log("Please refine this script based on your specific requirements");
    console.log("Running on macOS");
    // Add macOS-specific logic here
    console.log("Script execution completed");
`;
        return `${template.header}${fallbackLogic}\n${template.footer}`.trim() + '\n';
    }

    // Default shell fallback
    const fallbackLogic = `
# Fallback script generated for: ${safePrompt}
echo "This is a basic ${scriptType} script template (macOS only)"
echo "Please refine this script based on your specific requirements"

if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "UniFix: this fallback targets macOS only."
    exit 1
fi
echo "Running on macOS"
# Add macOS-specific logic here

echo "Script execution completed"
`;

    return `${template.header}${fallbackLogic}\n${template.footer}`.trim() + '\n';
}

// Standardized Template Processing Functions
const generateStandardizedScript = (scriptName, description, purpose, targetSystems, requirements, permissions, executionFlow, expectedOutput, exitCodes, safetyFeatures, troubleshooting) => {
    const template = SCRIPT_TEMPLATES.standard;
    let script = template.header;

    // Replace placeholders with actual content
    script = script.replace(/\[SCRIPT_NAME\]/g, scriptName);
    script = script.replace(/\[DATE\]/g, new Date().toISOString().split('T')[0]);
    script = script.replace(/\[VERSION\]/g, '1.0.0');
    script = script.replace(/\[BRIEF_DESCRIPTION\]/g, description);
    script = script.replace(/\[DETAILED_PURPOSE\]/g, purpose);

    const commentBullets = (items, mapper) =>
        items.map((item) => `# - ${mapper(item)}`).join('\n');

    // Format target systems (macOS-only product)
    let systems = (targetSystems && targetSystems.length)
        ? targetSystems.filter((s) => /mac/i.test(s.name))
        : [{ name: 'macOS', description: 'Apple Silicon or Intel with Homebrew' }];
    if (!systems.length) {
        systems = [{ name: 'macOS', description: 'Apple Silicon or Intel with Homebrew' }];
    }
    const targetSystemsText = commentBullets(systems, (sys) => `${sys.name}: ${sys.description}`);
    script = script.replace(
        /# TARGET SYSTEM:\n# - macOS \(Apple Silicon or Intel\) with Homebrew/,
        `# TARGET SYSTEM:\n${targetSystemsText}`
    );

    // Format requirements
    const requirementsText = commentBullets(requirements, (req) => `${req.name}: ${req.description}`);
    script = script.replace(
        /# - \[REQUIREMENT1\]: \[DESCRIPTION\]\n# - \[REQUIREMENT2\]: \[DESCRIPTION\]/,
        requirementsText
    );

    // Format permissions
    const permissionsText = commentBullets(permissions, (perm) => `${perm.name}: ${perm.description}`);
    script = script.replace(
        /# - \[PERMISSION1\]: \[WHEN_AND_WHY\]\n# - \[PERMISSION2\]: \[WHEN_AND_WHY\]/,
        permissionsText
    );

    // Format execution flow
    const executionFlowText = executionFlow
        .map((step, index) => `# ${index + 1}. ${step.name}: ${step.description}`)
        .join('\n');
    script = script.replace(
        /# 1\. \[STEP1\]: \[DESCRIPTION\]\n# 2\. \[STEP2\]: \[DESCRIPTION\]\n# 3\. \[STEP3\]: \[DESCRIPTION\]/,
        executionFlowText
    );

    script = script.replace(/\[DESCRIBE_SUCCESSFUL_EXECUTION\]/, expectedOutput);

    // Format exit codes
    const exitCodesText = exitCodes.map((code) => `# ${code.code} = ${code.description}`).join('\n');
    script = script.replace(
        /# 0 = \[SUCCESS_CONDITION\]\n# 1 = \[GENERAL_FAILURE\]\n# 2 = \[SPECIFIC_ERROR_CONDITION\]/,
        exitCodesText
    );

    // Format safety features
    const safetyFeaturesText = commentBullets(safetyFeatures, (feature) => `${feature.name}: ${feature.description}`);
    script = script.replace(
        /# - \[SAFETY_FEATURE1\]: \[DESCRIPTION\]\n# - \[SAFETY_FEATURE2\]: \[DESCRIPTION\]/,
        safetyFeaturesText
    );

    script = script.replace(/\[COMMON_ISSUES_AND_SOLUTIONS\]/, troubleshooting);

    // Replace remaining in-script placeholders used by the standardized boilerplate
    script = script.replace(/\[BRIEF_PURPOSE\]/g, description);

    const majorActions = executionFlow
        .map((step) => step.name)
        .filter((name) => !['System validation', 'User confirmation', 'Verification'].includes(name));

    const action1 = majorActions[0] || `Perform ${scriptName} operations`;
    const action2 = majorActions[1] || 'Verify results and report status';
    script = script.replace(/\[LIST_MAJOR_ACTIONS\]/, action1);
    script = script.replace(/\[LIST_MAJOR_ACTIONS\]/, action2);

    const permissionSummary = (permissions || []).map((p) => p.name).filter(Boolean).slice(0, 3).join(', ') || 'Basic execution';
    script = script.replace(/\[LIST_PERMISSIONS_NEEDED\]/g, permissionSummary);

    const requirementSummary = (requirements || []).map((r) => r.name).filter(Boolean).slice(0, 3).join(', ') || 'Standard system requirements';
    script = script.replace(/\[LIST_SYSTEM_REQUIREMENTS\]/g, requirementSummary);

    const post1 = 'Review the log file for details';
    const post2 = 'Re-run the script safely if needed';
    script = script.replace(/\[POST_EXECUTION_INSTRUCTIONS\]/, post1);
    script = script.replace(/\[POST_EXECUTION_INSTRUCTIONS\]/, post2);

    return script + template.footer;
};

const analyzePromptForStandardization = (prompt) => {
    const normalizedPrompt = prompt.toLowerCase();

    // Check if this should use the standardized template
    const standardizationTriggers = [
        'professional', 'enterprise', 'production', 'standard', 'comprehensive',
        'detailed', 'complete', 'full-featured', 'robust', 'reliable',
        'advanced',
    ];

    const shouldUseStandard = standardizationTriggers.some(trigger =>
        normalizedPrompt.includes(trigger)
    );

    // Extract script metadata from prompt
    const scriptName = extractScriptNameFromPrompt(prompt);
    const description = extractDescriptionFromPrompt(prompt);
    const purpose = extractPurposeFromPrompt(prompt);

    return {
        shouldUseStandard,
        metadata: {
            scriptName,
            description,
            purpose,
            targetSystems: extractTargetSystemsFromPrompt(prompt),
            requirements: extractRequirementsFromPrompt(prompt),
            permissions: extractPermissionsFromPrompt(prompt),
            executionFlow: extractExecutionFlowFromPrompt(prompt),
            expectedOutput: extractExpectedOutputFromPrompt(prompt),
            exitCodes: extractExitCodesFromPrompt(prompt),
            safetyFeatures: extractSafetyFeaturesFromPrompt(prompt),
            troubleshooting: extractTroubleshootingFromPrompt(prompt)
        }
    };
};

// Helper functions to extract metadata from prompts
const extractScriptNameFromPrompt = (prompt) => {
    // Try to extract a meaningful script name from the prompt
    const words = prompt.toLowerCase().split(' ');
    const commonActions = ['install', 'setup', 'configure', 'deploy', 'create', 'build', 'run'];

    for (const action of commonActions) {
        const index = words.indexOf(action);
        if (index !== -1 && index < words.length - 1) {
            return `${action}-${words[index + 1]}`.replace(/[^a-z0-9-_]/g, '-');
        }
    }

    return 'generated-script';
};

const extractDescriptionFromPrompt = (prompt) => {
    // Extract first sentence or meaningful description
    const sentences = prompt.split(/[.!?]+/).filter(s => s.trim().length > 10);
    return sentences[0]?.trim() || 'Automated script generation';
};

const extractPurposeFromPrompt = (prompt) => {
    return `This script automates the process described in the user request: "${prompt}"`;
};

const extractTargetSystemsFromPrompt = (_prompt) => [
    { name: 'macOS', description: 'Apple Silicon or Intel with Homebrew' },
];

const extractRequirementsFromPrompt = (prompt) => {
    const requirements = [
        { name: 'Internet connection', description: 'Required for package downloads and updates' }
    ];

    const normalized = prompt.toLowerCase();

    if (normalized.includes('install') || normalized.includes('package')) {
        requirements.push({ name: 'Homebrew', description: 'https://brew.sh/ for macOS packages' });
    }

    if (normalized.includes('sudo') || normalized.includes('admin') || normalized.includes('root')) {
        requirements.push({ name: 'Administrative privileges', description: 'sudo access for system operations' });
    }

    return requirements;
};

const extractPermissionsFromPrompt = (prompt) => {
    const permissions = [];
    const normalized = prompt.toLowerCase();

    if (normalized.includes('install') || normalized.includes('package')) {
        permissions.push({ name: 'Package installation', description: 'Installing system packages and dependencies' });
    }

    if (normalized.includes('file') || normalized.includes('directory') || normalized.includes('create')) {
        permissions.push({ name: 'File system access', description: 'Creating and modifying files and directories' });
    }

    if (normalized.includes('service') || normalized.includes('systemctl') || normalized.includes('brew services')) {
        permissions.push({ name: 'Service management', description: 'Starting and stopping system services' });
    }

    return permissions.length > 0 ? permissions : [{ name: 'Basic execution', description: 'Standard script execution permissions' }];
};

const extractExecutionFlowFromPrompt = (prompt) => {
    // Generate a basic execution flow based on the prompt type
    const normalized = prompt.toLowerCase();
    const flow = [];

    flow.push({ name: 'System validation', description: 'Check OS compatibility and prerequisites' });
    flow.push({ name: 'User confirmation', description: 'Display information and get user consent' });

    if (normalized.includes('install')) {
        flow.push({ name: 'Package installation', description: 'Install required packages and dependencies' });
    }

    if (normalized.includes('configure') || normalized.includes('setup')) {
        flow.push({ name: 'Configuration', description: 'Configure the installed components' });
    }

    if (normalized.includes('service') || normalized.includes('start')) {
        flow.push({ name: 'Service management', description: 'Start and verify services' });
    }

    flow.push({ name: 'Verification', description: 'Verify successful completion' });

    return flow;
};

const extractExpectedOutputFromPrompt = (prompt) => {
    return 'Script provides emoji-enhanced progress indicators and completes with success confirmation including connection details and next steps.';
};

const extractExitCodesFromPrompt = (prompt) => {
    return [
        { code: '0', description: 'Script completed successfully' },
        { code: '1', description: 'General failure or prerequisites not met' },
        { code: '2', description: 'User cancelled operation' }
    ];
};

const extractSafetyFeaturesFromPrompt = (prompt) => {
    return [
        { name: 'Pre-flight validation', description: 'Validates all requirements before proceeding' },
        { name: 'User consent', description: 'Requires explicit confirmation before major operations' },
        { name: 'Error handling', description: 'Comprehensive error trapping and recovery' },
        { name: 'Idempotent design', description: 'Safe to run multiple times' }
    ];
};

const extractTroubleshootingFromPrompt = (prompt) => {
    const normalized = prompt.toLowerCase();
    let troubleshooting = '';

    if (normalized.includes('install') || normalized.includes('package')) {
        troubleshooting += '# - "Package manager not found": Install appropriate package manager for your OS\n';
    }

    if (normalized.includes('permission') || normalized.includes('sudo')) {
        troubleshooting += '# - "Permission denied": Run with sudo or check user privileges\n';
    }

    if (normalized.includes('service')) {
        troubleshooting += '# - "Service failed to start": Check system logs and service status\n';
    }

    troubleshooting += '# - "Network errors": Verify internet connection and firewall settings\n';
    troubleshooting += '# - "Unsupported OS": Script supports macOS, Ubuntu, Debian, RHEL, CentOS, Fedora';

    return troubleshooting;
};

router.post("/generate", async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: "No prompt provided" });

        const scriptContent = await generateScriptContent(prompt);
        const meta = AI_FORCE_SHELL_ONLY ? { extension: '.sh', language: 'shell' } : inferScriptMeta(prompt, scriptContent);
        const baseName = sanitizeName(prompt.split('\n')[0]);

        res.json({
            script: scriptContent,
            fileName: `${baseName}${meta.extension}`,
            extension: meta.extension,
            language: meta.language,
        });
    } catch (err) {
        console.error("AI Generation Error:", err);
        res.status(500).json({ error: err.message || "Failed to generate script" });
    }
});

router.post("/generate-file", async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: "No prompt provided" });

        const scriptContent = await generateScriptContent(prompt);
        const meta = AI_FORCE_SHELL_ONLY ? { extension: '.sh', language: 'shell' } : inferScriptMeta(prompt, scriptContent);
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const baseName = sanitizeName(prompt.split('\n')[0]);
        const fileName = `${baseName}-${timestamp}${meta.extension}`;

        if (!fs.existsSync(GENERATED_DIR)) {
            fs.mkdirSync(GENERATED_DIR, { recursive: true });
        }

        const filePath = path.join(GENERATED_DIR, fileName);
        fs.writeFileSync(filePath, scriptContent, { mode: 0o755 });

        const scriptDoc = await Script.create({
            name: fileName,
            prompt,
            content: scriptContent,
            language: meta.language,
            extension: meta.extension,
            storagePath: filePath,
            source: 'ai',
            description: 'Generated by AI prompt',
        });

        res.json({
            success: true,
            script: scriptContent,
            fileName,
            extension: meta.extension,
            language: meta.language,
            filePath,
            id: scriptDoc._id,
        });
    } catch (err) {
        console.error("AI Generate File Error:", err);
        res.status(500).json({ error: err.message || "Failed to generate file" });
    }
});

router.post("/review", async (req, res) => {
    try {
        const { scriptContent } = req.body;
        if (!scriptContent) return res.status(400).json({ error: "No script content provided" });

        const systemPrompt = `You are a Senior DevOps Security Engineer and Bash Scripting Expert.
Please review the following bash script provided by the user. 
Provide your response strictly in Markdown format. Analyze it for:
1. **Security Vulnerabilities**: Injection flaws, hardcoded secrets, unsafe expansions, missing quotes.
2. **Best Practices & Optimizations**: POSIX compliance, structural flow, unnecessary logic.
3. **Summary**: A bulleted list of suggested fixes.
If the script is perfect, praise the author.`;

        let feedback = "";
        if (USE_OLLAMA) {
            feedback = await callOllama(systemPrompt, `### Script to Review:\n\`\`\`bash\n${scriptContent}\n\`\`\``);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

            const result = await model.generateContent(`${systemPrompt}\n\n### Script to Review:\n\`\`\`bash\n${scriptContent}\n\`\`\``);
            feedback = result.response.text().trim();
        }

        res.json({ feedback });
    } catch (err) {
        console.error("AI Review Error:", err);
        res.status(500).json({ error: err.message || "Failed to review script" });
    }
});

router.post("/analyze-dependencies", async (req, res) => {
    try {
        const { packageJsonContent } = req.body;
        if (!packageJsonContent) return res.status(400).json({ error: "No package.json content provided" });

        const systemPrompt = `You are a Senior JavaScript/Node.js Security and Dependency Auditor.
The user will provide the raw JSON string of a \`package.json\` file.
Please respond strictly in Markdown. Analyze the dependencies and devDependencies to identify:
1. **Deprecated/Abandoned Packages**: e.g., request, moment.
2. **Major Outdated Versions**: Known structural breaks or severely outdated packages.
3. **Security Vulnerabilities (CVEs)**: If any known massive vulnerabilities exist for listed versions.
4. **Resolution Commands**: Output the exact \`npm install <package>@latest\` or \`npm uninstall\` commands needed to fix the issues.
Make the layout highly readable and structured.`;

        let feedback = "";
        if (USE_OLLAMA) {
            feedback = await callOllama(systemPrompt, `### package.json Content:\n\`\`\`json\n${packageJsonContent}\n\`\`\``);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

            const result = await model.generateContent(`${systemPrompt}\n\n### package.json Content:\n\`\`\`json\n${packageJsonContent}\n\`\`\``);
            feedback = result.response.text().trim();
        }

        res.json({ feedback });
    } catch (err) {
        console.error("AI Dependency Analysis Error:", err);
        res.status(500).json({ error: err.message || "Failed to analyze dependencies" });
    }
});

router.post("/enhance-script", async (req, res) => {
    try {
        const { scriptContent } = req.body;
        if (!scriptContent) return res.status(400).json({ error: "No script content provided" });

        const systemPrompt = `You are a Senior DevOps Security Engineer. Rewrite the following bash script for **macOS only** (Apple Silicon and Intel with Homebrew): optimized, safe, and clear.
Output ONLY the raw executable script code, no markdown wrappers, no backticks, and absolutely no explanation or text outside the script logic.
Do not add Linux, Windows/WSL, apt, yum, dnf, or systemd paths — this product targets macOS + Homebrew only.
Ensure the script has an extremely clean structure and clear comments.`;
        const hardRules = `
Hard rules:
- On macOS: NEVER run Homebrew (brew) via sudo/root (Homebrew blocks root).`;

        let finalScript = "";
        if (USE_OLLAMA) {
            finalScript = await callOllama(`${systemPrompt}\n${hardRules}`.trim(), `### Original Script:\n${scriptContent}`);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

            const result = await model.generateContent(`${systemPrompt}\n${hardRules}\n\n### Original Script:\n${scriptContent}`);
            finalScript = result.response.text().trim();
        }

        // Safety catch to remove markdown blocks
        if (finalScript.startsWith("```")) {
            finalScript = finalScript.replace(/^```(bash|sh)?\n?/, "").replace(/\n?```$/, "");
        }

        res.json({ script: finalScript.trim() });
    } catch (err) {
        console.error("AI Enhance Error:", err);
        res.status(500).json({ error: err.message || "Failed to enhance script" });
    }
});

router.post("/debug", async (req, res) => {
    try {
        const { stderr } = req.body;
        if (!stderr) return res.status(400).json({ error: "No error log provided" });

        const systemPrompt = `You are an expert DevOps engineer focused on **macOS** (shell, Homebrew, launchd).
The user tried to run a bash script, but it crashed and threw the following terminal standard error (\`stderr\`).
Please analyze the error log and provide a clean, markdown-formatted structured explanation detailing:
1. **The Root Cause**: Why did the script fail?
2. **The Solution**: How can they fix the script or system environment to make it work? Please provide exact code or terminal commands to resolve it.`;

        let feedback = "";
        if (USE_OLLAMA) {
            feedback = await callOllama(systemPrompt, `### Terminal Error Log:\n\`\`\`text\n${stderr}\n\`\`\``);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

            const result = await model.generateContent(`${systemPrompt}\n\n### Terminal Error Log:\n\`\`\`text\n${stderr}\n\`\`\``);
            feedback = result.response.text().trim();
        }

        res.json({ feedback });
    } catch (err) {
        console.error("AI Debug Error:", err);
        res.status(500).json({ error: err.message || "Failed to analyze error" });
    }
});

router.post("/chat", async (req, res) => {
    try {
        const { messages, model: requestedModel } = req.body;
        if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: "Invalid strictly formatted messages array" });

        const systemInstruction = "You are an integrated DevOps and system administrator assistant inside UniFix. Provide incredibly concise, directly helpful terminal/scripting answers formatted in nice markdown. Keep answers short and to the point.";
        const selectedEngine = resolveRequestedEngine(requestedModel);

        let reply = "";

        if (selectedEngine === 'ollama') {
            const prompt = messages.map(msg => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.content}`).join("\n");
            reply = await callOllama(systemInstruction, prompt);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

            // Convert frontend messages format to Google Gemini chat history format
            const formattedHistory = messages.map(msg => ({
                role: msg.role === "user" ? "user" : "model",
                parts: [{ text: msg.content }]
            }));

            const lastMessage = formattedHistory.pop(); // The current user message

            const chat = model.startChat({
                history: formattedHistory,
                systemInstruction
            });

            const result = await chat.sendMessage(lastMessage.parts[0].text);
            reply = result.response.text().trim();
        }

        res.json({ reply });
    } catch (err) {
        console.error("AI Chat Error:", err);
        res.status(500).json({ error: err.message || "Failed to process chat" });
    }
});

// =============================================================================
// UniFix V4 Deterministic AI Execution Engine Routes
// =============================================================================

const { admin } = require('../config/firebase');

const authMiddleware = async (req, res, next) => {
    try {
        const token = req.headers.authorization?.split(' ')[1] || req.query?.token;
        if (!token) return res.status(401).json({ error: 'No token provided' });

        if (isTestMode()) {
            // Test mode fallback
            let secret = process.env.JWT_SECRET || 'unifix_dev_only_secret';
            try {
                const decoded = require('jsonwebtoken').verify(token, secret);
                const user = findUserById(decoded.id);
                if (!user) return res.status(401).json({ error: 'User not found' });
                req.user = sanitizeUser(user);
                return next();
            } catch (e) {
                // Ignore JWT error and fallback to Firebase in test mode if JWT fails
            }
        }

        const decodedToken = await admin.auth().verifyIdToken(token);
        
        req.user = {
            id: decodedToken.uid,
            firebaseUid: decodedToken.uid,
            email: decodedToken.email,
            name: decodedToken.name || decodedToken.email.split('@')[0],
            role: 'user',
            systemContext: {} // Not stored in DB anymore
        };

        next();
    } catch (err) {
        console.error('Firebase token verification error:', err.message);
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
};

const persistExecutionArtifact = async ({ prompt, plan, systemContext, source = 'execution_plan' }) => {
    const compiledScript = compileJsonToScript({
        title: plan.title,
        steps: (plan.steps || []).map((step) => ({
            command: step.command,
            description: step.title,
        })),
    }, systemContext);

    const validation = validateScript(compiledScript, systemContext);
    if (!validation.valid) {
        throw new Error(`Validation Engine failed: ${validation.errors.join('; ')}`);
    }

    const sanitizedPlanName = (prompt.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 30)) || 'ai-generated';
    const sanitizedName = `auto-${sanitizedPlanName}-${Date.now().toString().slice(-4)}`;
    const scriptFilename = `${sanitizedName}.sh`;
    const scriptPath = path.join(GENERATED_DIR, scriptFilename);

    if (!fs.existsSync(GENERATED_DIR)) {
        fs.mkdirSync(GENERATED_DIR, { recursive: true });
    }
    fs.writeFileSync(scriptPath, compiledScript, { mode: 0o755 });

    const scriptDoc = createScript({
        name: sanitizedName,
        description: plan.description || `Execution plan for: ${prompt}`,
        prompt,
        content: compiledScript,
        language: 'shell',
        extension: '.sh',
        storagePath: scriptPath,
        source,
    });

    return {
        script: compiledScript,
        savedArtifact: scriptFilename,
        scriptId: scriptDoc._id,
        scriptPath,
    };
};

router.post("/plan-execution", aiLimiter, authMiddleware, async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: "No prompt provided" });

        const systemContext = getExecutionContext(req.user);
        const planned = await buildStructuredPlan(prompt, systemContext);
        const preview = executionEngine.preview(planned.plan, systemContext);
        const safety = validateExecutionPlan(planned.plan, systemContext);

        if (!safety.valid) {
            return res.status(400).json({
                success: false,
                intent: planned.intent,
                preview,
                safety,
                error: 'Plan rejected by safety engine',
            });
        }

        const artifact = await persistExecutionArtifact({
            prompt,
            plan: planned.plan,
            systemContext,
            source: `execution_plan_${planned.engine}`,
        });

        const session = sessionManager.createSession({
            prompt,
            intent: planned.intent,
            plan: planned.plan,
            preview,
            requiresApproval: planned.plan.requiresApproval !== false,
            status: 'awaiting_approval',
            artifact,
            systemContext,
        });

        res.json({
            success: true,
            sessionId: session.id,
            intent: planned.intent,
            preview,
            plan: planned.plan,
            safety,
            artifact,
            engine: planned.engine,
        });
    } catch (err) {
        logger.error('Plan execution error', { error: err.message });
        res.status(500).json({ error: err.message || "Failed to plan execution" });
    }
});

router.post("/approve-execution", heavyLimiter, authMiddleware, async (req, res) => {
    try {
        const { sessionId, approved, cwd, elevated = false, forceBrewUninstall = false } = req.body;
        const session = sessionManager.getSession(sessionId);
        if (!session) return res.status(404).json({ error: 'Session not found' });
        if (!approved) {
            sessionManager.updateSession(sessionId, { status: 'rejected' });
            return res.json({ success: false, status: 'rejected' });
        }

        const wasRecoveryApproval = session.status === 'awaiting_recovery_approval';
        sessionManager.updateSession(sessionId, {
            status: 'running',
            approvedAt: new Date().toISOString(),
            elevatedRequested: Boolean(elevated),
            forceBrewUninstall: Boolean(forceBrewUninstall || session.forceBrewUninstall),
        });
        const executionPlan = session.recoveryPlan && wasRecoveryApproval
            ? session.recoveryPlan
            : session.plan;

        executionEngine.executePlan({
            sessionId,
            plan: executionPlan,
            cwd,
            elevated: Boolean(elevated),
            environment: {
                ...process.env,
                UNIFIX_SESSION_ID: sessionId,
                UNIFIX_ELEVATED_REQUESTED: elevated ? '1' : '0',
                UNIFIX_BREW_FORCE_UNINSTALL: (forceBrewUninstall || session.forceBrewUninstall) ? '1' : '0',
            },
        }).then((result) => {
            sessionManager.updateSession(sessionId, {
                latestResult: result,
                status: result.success ? 'completed' : result.cancelled ? 'cancelled' : sessionManager.getSession(sessionId)?.status || 'failed',
            });
        }).catch((error) => {
            sessionManager.updateSession(sessionId, {
                status: 'failed',
                latestResult: { success: false, error: error.message },
            });
        });

        res.json({
            success: true,
            status: 'running',
            session: sessionManager.getSession(sessionId),
        });
    } catch (err) {
        logger.error('Approve execution error', { error: err.message });
        res.status(500).json({ error: err.message || 'Failed to execute approved plan' });
    }
});

router.post("/recover-execution", heavyLimiter, authMiddleware, async (req, res) => {
    try {
        const { sessionId } = req.body;
        const session = sessionManager.getSession(sessionId);
        if (!session || !session.lastFailure) {
            return res.status(404).json({ error: 'No failed session found' });
        }

        const recoveryPlan = await executionEngine.suggestRecovery({
            failedStep: session.lastFailure.step,
            stderr: session.lastFailure.result.stderr,
        });
        const safety = validateExecutionPlan(recoveryPlan, session.systemContext || {});
        sessionManager.updateSession(sessionId, { recoveryPlan, recoverySafety: safety, status: 'awaiting_recovery_approval' });

        res.json({
            success: true,
            sessionId,
            recoveryPlan,
            safety,
        });
    } catch (err) {
        logger.error('Recover execution error', { error: err.message });
        res.status(500).json({ error: err.message || 'Failed to create recovery plan' });
    }
});

router.get("/sessions/:sessionId", authMiddleware, async (req, res) => {
    const session = sessionManager.getSession(req.params.sessionId);
    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }
    res.json({ success: true, session });
});

router.get("/sessions", authMiddleware, async (_req, res) => {
    res.json({
        success: true,
        sessions: sessionManager.listSessions(),
    });
});

router.get("/sessions/:sessionId/stream", authMiddleware, async (req, res) => {
    const sessionId = req.params.sessionId;
    const session = sessionManager.getSession(sessionId);
    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    const send = (payload) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    send({ type: 'session_snapshot', session });

    const unsubscribe = sessionManager.subscribe(sessionId, (payload) => {
        send(payload);
    });

    const keepAlive = setInterval(() => {
        res.write(': keep-alive\n\n');
    }, 15000);

    req.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
        res.end();
    });
});

router.post("/cancel-execution", heavyLimiter, authMiddleware, async (req, res) => {
    const { sessionId } = req.body;
    const session = sessionManager.getSession(sessionId);
    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }

    sessionManager.updateSession(sessionId, { status: 'cancelled', cancelledAt: new Date().toISOString() });
    const cancelled = sessionManager.cancelSession(sessionId);
    sessionManager.appendLog(sessionId, {
        type: 'log',
        level: cancelled ? 'warn' : 'error',
        data: cancelled ? 'Execution cancelled by user.' : 'No active process found to cancel.',
    });

    res.json({ success: cancelled, session: sessionManager.getSession(sessionId) });
});

router.post("/retry-execution", heavyLimiter, authMiddleware, async (req, res) => {
    const { sessionId, mode = 'plan', forceBrewUninstall = false } = req.body;
    const session = sessionManager.getSession(sessionId);
    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }

    const planToRetry = mode === 'recovery' && session.recoveryPlan ? session.recoveryPlan : session.plan;
    sessionManager.updateSession(sessionId, {
        status: 'awaiting_approval',
        executionLog: [],
        lastFailure: null,
        latestResult: null,
        retryMode: mode,
        retryCount: (session.retryCount || 0) + 1,
        forceBrewUninstall: Boolean(forceBrewUninstall),
    });
    sessionManager.appendLog(sessionId, {
        type: 'log',
        level: 'info',
        data: `Retry prepared using ${mode} plan.`,
    });

    res.json({
        success: true,
        session: sessionManager.getSession(sessionId),
        preview: executionEngine.preview(planToRetry, session.systemContext || {}),
        plan: planToRetry,
    });
});

router.post("/generate-plan", aiLimiter, authMiddleware, async (req, res) => {
    try {
        const { prompt, systemContext: bodyContext } = req.body;
        if (!prompt) return res.status(400).json({ error: "No prompt provided" });

        const systemContext = bodyContext || req.user.systemContext || {};
        logger.info('Starting JSON plan generation', { prompt, systemContext });

        const isWindows = systemContext.os === 'win32' || systemContext.os === 'windows';
        const systemPrompt = `You are a strict, secure DevOps AI Assistant.
You MUST output ONLY a valid JSON object. No markdown wrappers, no raw text, just JSON.
Your JSON must follow this exact schema:
{
  "title": "A short title describing the script",
  "steps": [
    { "command": "${isWindows ? "Write-Output 'Hello World'" : "echo 'Hello World'"}", "description": "Greeting" }
  ]
}

CRITICAL RULES:
1. Target Environment: OS: ${systemContext.os || 'unknown'}, Arch: ${systemContext.arch || systemContext.cpuArchitecture || 'unknown'}, HomeDir: ${systemContext.homeDir || 'unknown'}
2. Package Managers: ${(systemContext.packageManagers || []).join(', ')}
3. Shell Requirements: ${isWindows ? 'You MUST generate native Windows PowerShell commands. Do NOT use bash or homebrew syntax.' : 'You MUST generate native Bash commands.'}
4. Do NOT use paths outside of the actual Home Directory.
5. Do NOT output any destructive commands (rm -rf /, dd, etc).
6. Generate idempotent commands where possible.
7. Only use the detected package managers for installations.`;

        let result = await aiRouter.generate(systemPrompt + '\n\nUSER REQUEST: ' + prompt);
        
        let jsonPlan;
        try {
            let jsonText = result.data || result;
            if (typeof jsonText !== 'string') {
                if (result.steps) {
                    jsonPlan = { 
                        title: result.data?.title || "Generated Plan", 
                        steps: result.steps.map(s => ({ 
                            command: s.command || s.payload?.command || templateSystem.mapAction(s.name, s.payload), 
                            description: s.description || s.name 
                        })) 
                    };
                } else {
                    jsonText = JSON.stringify(result.data);
                }
            }
            if (!jsonPlan) {
                jsonText = jsonText.replace(/```json\n?|```/g, '').trim();
                jsonPlan = JSON.parse(jsonText);
            }
        } catch (parseErr) {
            logger.error("Failed to parse JSON, triggering fallback");
            // Emergency fallback
            const fallbackSteps = buildDeterministicPlan(prompt, systemContext);
            if (!fallbackSteps) throw new Error("AI output was not valid JSON and no emergency fallback matched.");
            
            jsonPlan = {
                title: "Emergency Fallback Script",
                steps: fallbackSteps.map(step => ({
                    command: templateSystem.mapAction(step.name, step.payload),
                    description: step.name
                }))
            };
        }

        let compiledScript = compileJsonToScript(jsonPlan, systemContext);
        
        const validation = validateScript(compiledScript, systemContext);
        if (!validation.valid) {
            throw new Error(`Validation Engine failed: ${validation.errors.join('; ')}`);
        }

        const sanitizedPlanName = (prompt.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 30)) || 'ai-generated';
        const sanitizedName = `auto-${sanitizedPlanName}-${Date.now().toString().slice(-4)}`;
        const scriptFilename = `${sanitizedName}.sh`;
        const scriptPath = path.join(GENERATED_DIR, scriptFilename);

        if (!fs.existsSync(GENERATED_DIR)) {
            fs.mkdirSync(GENERATED_DIR, { recursive: true });
        }
        fs.writeFileSync(scriptPath, compiledScript, { mode: 0o755 });

        const scriptDoc = createScript({
            name: sanitizedName,
            description: `AI generated JSON plan for: ${prompt}`,
            prompt: prompt,
            content: compiledScript,
            language: 'shell',
            extension: '.sh',
            storagePath: scriptPath,
            source: 'ai_json_compiler'
        });

        logger.info('Script saved successfully', { filename: scriptFilename });

        res.json({
            success: true,
            plan: jsonPlan.steps || [],
            script: compiledScript,
            savedArtifact: scriptFilename,
            id: scriptDoc._id,
            engine: result.engine || 'fallback'
        });
    } catch (err) {
        logger.error('Generate plan error', { error: err.message });
        res.status(500).json({ error: err.message || "Failed to generate plan" });
    }
});

router.post("/execute-step", heavyLimiter, async (req, res) => {
    try {
        const { step, cwd } = req.body;
        if (!step) return res.status(400).json({ error: "No step provided" });

        logger.info('Executing step', { step: step.name, cwd });

        // Map step to commands using unified template system
        const commands = templateSystem.mapAction(step.name, step.payload);
        
        // Execute commands (simplified execution)
        const { spawn } = require('child_process');
        
        const result = await new Promise((resolve, reject) => {
            const shell = getShell();
            const args = shell.includes('powershell') ? ['-Command', commands] : ['-c', commands];
            const child = spawn(shell, args, {
                cwd: cwd || process.cwd(),
                stdio: 'pipe',
                shell: false
            });

            let stdout = '';
            let stderr = '';

            child.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            child.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            child.on('close', (code) => {
                resolve({
                    success: code === 0,
                    exitCode: code,
                    stdout: stdout.trim(),
                    stderr: stderr.trim(),
                    command: commands
                });
            });

            child.on('error', (error) => {
                reject(error);
            });

            // Timeout after 30 seconds
            setTimeout(() => {
                child.kill();
                reject(new Error('Command execution timeout'));
            }, 30000);
        });

        logger.info('Step execution completed', { success: result.success, exitCode: result.exitCode });

        res.json({
            success: result.success,
            result: result
        });

    } catch (err) {
        logger.error('Execute step error', { error: err.message, step: req.body.step });
        res.status(500).json({ error: err.message || "Failed to execute step" });
    }
});

/**
 * Corrects a failing step using AI feedback (Self-Healing).
 * Limits retries to 2 attempts per step.
 */
router.post("/self-heal", async (req, res) => {
    try {
        const { step, error, model: requestedModel } = req.body;
        if (!step) return res.status(400).json({ error: "No step provided" });

        const currentRetry = (step.retryCount || 0) + 1;
        if (currentRetry > 2) {
            return res.status(400).json({ 
                success: false, 
                error: "Max retries (2) reached for this step. Manual intervention required.",
                exhausted: true
            });
        }

        const systemPrompt = `You are the Self-Healing module for UniFix (V4).
A step in the execution plan failed. Provide ONLY a corrected replacement step in JSON format.

FAILED STEP:
${JSON.stringify(step, null, 2)}

ERROR:
${error}

Correction Protocol:
1. Return ONLY the JSON for the corrected step.
2. Ensure the payload is valid for the action type.
3. If it failed due to a missing directory, add a CREATE_DIR step before.
4. Update the retryCount to ${currentRetry}.

Output ONLY JSON.`;

        let rawResponse = "";
        const selectedEngine = resolveRequestedEngine(requestedModel);

        if (selectedEngine === 'ollama') {
            rawResponse = await callOllama("Return only valid JSON for the corrected replacement step.", systemPrompt);
        } else {
            const genAI = getGeminiClient();
            const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });
            const result = await model.generateContent(systemPrompt);
            rawResponse = result.response.text().trim();
        }

        const jsonText = rawResponse.replace(/```json\n?|```/g, '').trim();
        const correctedStep = JSON.parse(jsonText);
        correctedStep.retryCount = currentRetry; // Ensure backend enforces this

        res.json({ success: true, correctedStep });
    } catch (err) {
        console.error("V4 Self-Healing Error:", err);
        res.status(500).json({ error: "Failed to heal step" });
    }
});

module.exports = router;
