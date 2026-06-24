const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DANGEROUS_COMMANDS = [
    /\brm\s+-rf\s+\/\b/,
    /\brm\s+-rf\s+\/\*\b/,
    /\bmkfs\b/,
    /\bdd\s+if=.*of=\/dev\//,
    />\s*\/dev\/sd[a-z]\b/,
    /\bcurl\s+.*\|\s*bash\b/,
    /\bwget\s+.*\|\s*bash\b/
];

/**
 * Validates a generated script against a user's system context.
 * @param {string} scriptContent The compiled script string.
 * @param {object} systemContext The user's system context.
 * @returns {object} { valid: boolean, errors: string[] }
 */
const validateScript = (scriptContent, systemContext) => {
    const errors = [];

    // 1. Check for dangerous commands
    for (const regex of DANGEROUS_COMMANDS) {
        if (regex.test(scriptContent)) {
            errors.push(`Script contains potentially destructive command matching pattern: ${regex.toString()}`);
        }
    }

    // 2. Package Manager Consistency
    const packageManagers = systemContext?.packageManagers || [];
    const osPlatform = systemContext?.os || os.platform();

    if (osPlatform === 'darwin' && /\bapt-get\b|\bapt\b/.test(scriptContent)) {
        errors.push("Script uses 'apt' on macOS system. AI hallucinated package manager.");
    }

    if (osPlatform === 'linux' && !packageManagers.includes('brew') && /\bbrew\b/.test(scriptContent)) {
        errors.push("Script uses 'brew' but Homebrew is not installed on this Linux system.");
    }

    // 3. Dry-Run Syntax Validation (bash -n) - ONLY for Unix systems
    if (osPlatform !== 'win32' && osPlatform !== 'windows') {
        try {
            const tmpFile = path.join(os.tmpdir(), `unifix-validate-${Date.now()}.sh`);
            fs.writeFileSync(tmpFile, scriptContent);
            
            try {
                execSync(`bash -n "${tmpFile}"`, { stdio: 'pipe' });
            } catch (execErr) {
                errors.push(`Bash syntax error: ${execErr.stderr ? execErr.stderr.toString().trim() : execErr.message}`);
            } finally {
                if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
            }
        } catch (err) {
            errors.push(`Validation engine internal error during dry-run: ${err.message}`);
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
};

module.exports = {
    validateScript
};
