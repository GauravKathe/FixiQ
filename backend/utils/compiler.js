/**
 * Compiles a JSON AI output into a structured shell script.
 * @param {object} jsonPlan The parsed JSON from the AI.
 * @param {object} systemContext The user's system context.
 * @returns {string} The compiled shell script.
 */
const compileJsonToScript = (jsonPlan, systemContext) => {
    const isWindows = systemContext.os === 'win32' || systemContext.os === 'windows';
    let script = '';
    
    if (isWindows) {
        script += `$ErrorActionPreference = 'Stop'\n\n`;
    } else {
        script += `#!/bin/bash\n`;
        script += `set -euo pipefail\n\n`;
    }

    script += `# Title: ${jsonPlan.title || 'Generated Script'}\n`;
    script += `# Compiled dynamically for target OS: ${systemContext.os || 'unknown'}\n`;
    script += `# Package Managers available: ${(systemContext.packageManagers || []).join(', ')}\n\n`;

    if (jsonPlan.steps && Array.isArray(jsonPlan.steps)) {
        jsonPlan.steps.forEach((step, index) => {
            const description = step.description || step.title || step.name || `Step ${index + 1}`;
            const command = step.command || step.payload?.command || '';
            if (!command) return;
            script += `# --- Step ${index + 1}: ${description} ---\n`;
            if (isWindows) {
                script += `Write-Output "==> Executing: ${description}"\n`;
            } else {
                script += `echo "==> Executing: ${description}"\n`;
            }
            script += `${command}\n\n`;
        });
    }

    if (isWindows) {
        script += `Write-Output "==> Script completed successfully"\n`;
    } else {
        script += `echo "==> Script completed successfully"\n`;
    }
    return script;
};

module.exports = {
    compileJsonToScript
};
