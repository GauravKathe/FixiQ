const path = require('path');

const BLOCKED_PATTERNS = [
  { pattern: /\brm\s+-rf\s+\/(\s|$)/, reason: 'Destructive root deletion' },
  { pattern: /\bmkfs\b/, reason: 'Filesystem formatting is blocked' },
  { pattern: /\bdd\s+if=/, reason: 'Raw disk writes are blocked' },
  { pattern: /\bcurl\b[^\n|]*\|\s*(bash|sh)\b/, reason: 'Piped remote shell execution is blocked' },
  { pattern: /\bwget\b[^\n|]*\|\s*(bash|sh)\b/, reason: 'Piped remote shell execution is blocked' },
  { pattern: /\bchmod\s+-R\s+777\b/, reason: 'Recursive chmod 777 is blocked' },
  { pattern: /\bshutdown\b|\breboot\b/, reason: 'System power operations are blocked' },
  { pattern: /\bsudo\b.*\bsudo\b/, reason: 'Nested privilege escalation is blocked' },
  { pattern: /\brm\b\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)?\*/, reason: 'Wildcard deletions are blocked' },
];

function extractCommands(scriptContent = '') {
  return String(scriptContent)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('echo '));
}

function detectPathTraversal(command = '') {
  return command.includes('../') || command.includes('..\\');
}

function detectUnsafeSudo(command = '') {
  return /\bsudo\b/.test(command) && !/\bsudo -H -u\b/.test(command);
}

function validateExecutionPlan(plan = {}, systemContext = {}) {
  const errors = [];
  const warnings = [];
  const packageManagers = systemContext.packageManagers || [];
  const steps = Array.isArray(plan.steps) ? plan.steps : [];

  for (const step of steps) {
    const command = String(step.command || '');

    for (const blocked of BLOCKED_PATTERNS) {
      if (blocked.pattern.test(command)) {
        errors.push(`${step.id || step.title || 'step'}: ${blocked.reason}`);
      }
    }

    if (detectPathTraversal(command)) {
      errors.push(`${step.id || step.title || 'step'}: path traversal detected`);
    }

    if (detectUnsafeSudo(command)) {
      warnings.push(`${step.id || step.title || 'step'}: sudo usage requires elevated review`);
    }

    if (systemContext.os === 'darwin' && /\bapt(-get)?\b/.test(command)) {
      errors.push(`${step.id || step.title || 'step'}: apt detected for macOS target`);
    }

    if (systemContext.os === 'linux' && packageManagers.length > 0 && !packageManagers.includes('brew') && /\bbrew\b/.test(command)) {
      warnings.push(`${step.id || step.title || 'step'}: brew detected for linux target`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function summarizeAffectedPaths(plan = {}) {
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  const paths = new Set();
  const regex = /(?:mkdir -p|tee|cd|touch|cat >|printf '%s' .* >)\s+"?([^"\s]+)"?/g;

  for (const step of steps) {
    const command = String(step.command || '');
    for (const match of command.matchAll(regex)) {
      const value = match[1];
      if (value && !value.startsWith('-')) {
        paths.add(path.normalize(value));
      }
    }
  }

  return [...paths];
}

module.exports = {
  extractCommands,
  validateExecutionPlan,
  summarizeAffectedPaths,
};
