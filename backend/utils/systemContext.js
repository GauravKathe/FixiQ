const os = require('os');

const KNOWN_PACKAGE_MANAGERS = ['brew', 'apt', 'apt-get', 'yum', 'dnf', 'npm', 'pnpm', 'yarn', 'pip', 'pip3', 'cargo', 'gem', 'composer', 'choco', 'winget', 'scoop'];

function stringOrEmpty(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeList(values = [], allowlist = null) {
  if (!Array.isArray(values)) return [];
  const normalized = values
    .map((value) => stringOrEmpty(value).toLowerCase())
    .filter(Boolean);

  if (!allowlist) {
    return [...new Set(normalized)];
  }

  return [...new Set(normalized.filter((value) => allowlist.includes(value)))];
}

function sanitizeRuntimeMap(runtimes = {}) {
  if (!runtimes || typeof runtimes !== 'object') return {};
  const keys = ['python', 'node', 'java', 'docker', 'go', 'ruby', 'php'];
  const result = {};
  for (const key of keys) {
    const value = stringOrEmpty(runtimes[key]);
    if (value) result[key] = value;
  }
  return result;
}

function sanitizeSystemContext(systemContext = {}) {
  const safe = systemContext && typeof systemContext === 'object' ? systemContext : {};

  return {
    os: stringOrEmpty(safe.os).toLowerCase() || os.platform(),
    distro: stringOrEmpty(safe.distro),
    arch: stringOrEmpty(safe.arch || safe.cpuArchitecture).toLowerCase() || os.arch(),
    shell: stringOrEmpty(safe.shell),
    terminal: stringOrEmpty(safe.terminal),
    homeDir: stringOrEmpty(safe.homeDir),
    hostname: stringOrEmpty(safe.hostname),
    platform: stringOrEmpty(safe.platform),
    packageManagers: normalizeList(safe.packageManagers, KNOWN_PACKAGE_MANAGERS),
    installedTools: normalizeList(safe.installedTools),
    installedRuntimes: normalizeList(safe.installedRuntimes),
    runtimes: sanitizeRuntimeMap(safe.runtimes),
    userAgent: stringOrEmpty(safe.userAgent),
  };
}

function getExecutionContext(user = {}) {
  const sanitized = sanitizeSystemContext(user.systemContext || {});
  return {
    ...sanitized,
    shell: sanitized.shell || process.env.SHELL || '/bin/bash',
    homeDir: sanitized.homeDir || os.homedir() || process.env.HOME || '/tmp',
    hostname: sanitized.hostname || os.hostname(),
  };
}

module.exports = {
  sanitizeSystemContext,
  getExecutionContext,
};
