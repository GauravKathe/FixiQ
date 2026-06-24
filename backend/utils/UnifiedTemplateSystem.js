/**
 * Unified Template System
 * Single source of truth for all AI-generated commands and scripts
 */

const { AI_CONFIG, getPackageManager, getShell } = require('../config/aiConfig');
const path = require('path');
const os = require('os');

class UnifiedTemplateSystem {
  constructor() {
    this.packageManager = getPackageManager();
    this.shell = getShell();
    this.platform = AI_CONFIG.platform;
    // Dedicated projects folder for all generated content
    this.projectsBaseDir = path.join(process.cwd(), 'unifix-projects');
    // Paths that typically require sudo
    this.systemPaths = ['/usr/', '/opt/', '/var/', '/etc/', '/bin/', '/sbin/'];
    this.systemTools = ['docker', 'kubectl', 'terraform', 'ansible', 'systemctl', 'apt', 'yum', 'brew'];
  }

  // Check if a path requires sudo
  _requiresSudo(targetPath) {
    if (!targetPath) return false;
    return this.systemPaths.some(sysPath => targetPath.startsWith(sysPath));
  }

  // Check if a tool installation requires sudo
  _toolRequiresSudo(toolName) {
    if (!toolName) return false;
    const tool = toolName.toLowerCase();
    return this.systemTools.some(sysTool => tool.includes(sysTool));
  }

  // Get sudo prefix based on platform
  _getSudoPrefix() {
    if (this.platform.isWindows) {
      return ''; // Windows uses different elevation mechanism
    }
    return 'sudo ';
  }

  _escapeSingleQuotes(value = '') {
    return String(value).replace(/'/g, `'\\''`);
  }

  _wrapEval(command, successMessage = 'SUCCESS: Command completed') {
    if (this.platform.isWindows) {
      return [
        command,
        `if (-not $?) {`,
        `  Write-Error "ERROR: Command failed"`,
        `  exit 1`,
        `}`,
        `Write-Host "${successMessage.replace(/"/g, '\\"')}"`
      ].join('\n');
    }

    const escaped = this._escapeSingleQuotes(command);
    return [
      `if eval '${escaped}'; then`,
      `  echo "${successMessage.replace(/"/g, '\\"')}"`,
      `else`,
      `  status=$?`,
      `  echo "ERROR: Command failed" >&2`,
      `  exit $status`,
      `fi`
    ].join('\n');
  }

  // Map AI actions to platform-specific commands
  mapAction(action, payload) {
    console.log('[TEMPLATE] Mapping action:', action, 'payload:', payload);
    
    try {
      if (typeof action === 'string' && /^CHECK_[A-Z0-9_]+_VERSION$/.test(action)) {
        const derivedTool = action.replace(/^CHECK_/, '').replace(/_VERSION$/, '').toLowerCase();
        return this._checkVersion({ ...(payload || {}), tool: payload?.tool || derivedTool });
      }

      const templates = {
        INSTALL_TOOL: () => this._installTool(payload),
        REMOVE_TOOL: () => this._removeTool(payload),
        CHECK_VERSION: () => this._checkVersion(payload),
        CHECK_SYSTEM_INFO: () => this._checkSystemInfo(payload),
        CHECK_DISK_SPACE: () => this._checkDiskSpace(payload),
        CHECK_MEMORY_USAGE: () => this._checkMemoryUsage(payload),
        CREATE_DIR: () => this._createDir(payload),
        CREATE_PYTHON_ENVIRONMENT: () => this._createPythonEnvironment(payload),
        CREATE_GO_MODULE: () => this._createGoModule(payload),
        CREATE_NODE_PROJECT: () => this._createNodeProject(payload),
        CREATE_REACT_APP: () => this._createReactApp(payload),
        LIST_INSTALLED_PACKAGES: () => this._listInstalledPackages(payload),
        UPDATE_PACKAGES: () => this._updatePackages(payload),
        WRITE_FILE: () => this._writeFile(payload),
        RUN_COMMAND: () => this._runCommand(payload),
        SUDO_RUN: () => this._sudoRun(payload),
        SETUP_PROJECT: () => this._setupProject(payload),
        CHANGE_DIR: () => this._changeDir(payload),
        VERIFY: () => this._verify(payload),
        LOG: () => this._log(payload)
      };

      const templateFunc = templates[action];
      if (!templateFunc) {
        throw new Error(`Unsupported action: ${action}`);
      }

      const result = templateFunc();
      console.log('[TEMPLATE] Template result length:', result.length);
      return result;
    } catch (error) {
      console.error('[TEMPLATE] Error in mapAction:', error.message);
      console.error('[TEMPLATE] Action:', action, 'Payload:', payload);
      throw error;
    }
  }

  _installTool(payload) {
    const { version, sudo: useSudo } = payload || {};
    const name = payload?.name || payload?.tool;
    const requiresSudo = useSudo || this._toolRequiresSudo(name);
    const commands = [];

    if (!name) {
      return 'echo "ERROR: No tool specified for installation"';
    }
    
    commands.push(`# Installing ${name}${requiresSudo ? ' (requires sudo)' : ''}`);

    if (this.platform.isWindows) {
      commands.push(`# Installing ${name} via Chocolatey`);
      commands.push(`if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {`);
      commands.push(`  $env:Path += ";C:\\ProgramData\\chocolatey\\bin"`);
      commands.push(`}`);
      commands.push(`if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {`);
      commands.push(`  Write-Host "Chocolatey is missing! Attempting to install Chocolatey..."`);
      commands.push(`  Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))`);
      commands.push(`  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User") + ";C:\\ProgramData\\chocolatey\\bin"`);
      commands.push(`  if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {`);
      commands.push(`    Write-Error "Failed to install Chocolatey. You MUST run UniFix as an Administrator on Windows to install system tools!"`);
      commands.push(`    exit 1`);
      commands.push(`  }`);
      commands.push(`}`);
      
      const chocoMap = { 'go': 'golang', 'node': 'nodejs', 'java': 'openjdk', 'c++': 'mingw' };
      const chocoName = chocoMap[name.toLowerCase()] || name;
      const installCommand = version ? `choco install ${chocoName} --version=${version} -y` : `choco install ${chocoName} -y`;
      commands.push(this._wrapEval(installCommand, `SUCCESS: ${name} installed`));
    } else if (this.platform.isMacOS) {
      commands.push(`# Installing ${name} via Homebrew`);
      const formulaName = version ? `${name}@${version}` : name;
      const installCommand =
        name === 'docker'
          ? 'brew install --cask docker'
          : name === 'terraform'
            ? 'brew tap hashicorp/tap && brew install hashicorp/tap/terraform'
            : `brew install ${formulaName}`;
      commands.push('if ! command -v brew >/dev/null 2>&1; then');
      commands.push('  echo "ERROR: brew is not installed or not on PATH" >&2');
      commands.push('  exit 1');
      commands.push('fi');
      commands.push(this._wrapEval(installCommand, `SUCCESS: ${name} installed`));
    } else if (this.platform.isLinux) {
      commands.push(`# Installing ${name} via apt`);
      const installCommand = version ? `sudo apt update && sudo apt install ${name}=${version} -y` : `sudo apt update && sudo apt install ${name} -y`;
      commands.push(this._wrapEval(installCommand, `SUCCESS: ${name} installed`));
    }

    return commands.join('\n');
  }

  _removeTool(payload) {
    const name = payload?.name || payload?.tool;
    if (!name) {
      return 'echo "ERROR: No tool specified for removal"';
    }

    const commands = [`# Removing ${name}`];
    if (this.platform.isWindows) {
      commands.push(`choco uninstall ${name} -y`);
    } else if (this.platform.isMacOS) {
      commands.push('if ! command -v brew >/dev/null 2>&1; then');
      commands.push('  echo "ERROR: brew is not installed or not on PATH" >&2');
      commands.push('  exit 1');
      commands.push('fi');
      commands.push(`if ! brew list --formula "${name}" >/dev/null 2>&1; then`);
      commands.push(`  echo "INFO: ${name} is not installed via Homebrew"`);
      commands.push('  exit 0');
      commands.push('fi');
      commands.push(`echo "Removing ${name} via Homebrew..."`);
      commands.push(`dependents="$(brew uses --installed --formula "${name}" 2>/dev/null || true)"`);
      commands.push('if [[ -n "$dependents" && "${UNIFIX_BREW_FORCE_UNINSTALL:-}" != "1" ]]; then');
      commands.push('  echo "WARN: Homebrew blocked the uninstall, usually because another formula depends on it." >&2');
      commands.push(`  printf '%s\\n' "$dependents" | sed 's/^/DEPENDENT: /' >&2`);
      commands.push(`  echo "ERROR: brew uninstall blocked. Remove dependent packages first, or rerun with UNIFIX_BREW_FORCE_UNINSTALL=1 if you intentionally want to override dependencies." >&2`);
      commands.push('  exit 1');
      commands.push('fi');
      commands.push('if [[ "${UNIFIX_BREW_FORCE_UNINSTALL:-}" == "1" ]]; then');
      commands.push(`  echo "WARN: Force-removing ${name} with --ignore-dependencies" >&2`);
      commands.push(`  brew uninstall --ignore-dependencies --formula "${name}"`);
      commands.push('else');
      commands.push(`  brew uninstall --formula "${name}"`);
      commands.push('fi');
      commands.push(`echo "SUCCESS: ${name} removed"`);
    } else {
      commands.push(`sudo apt remove ${name} -y`);
    }
    commands.push(`echo "SUCCESS: Removal flow completed for ${name}"`);
    return commands.join('\n');
  }

  _sudoRun(payload) {
    const { command } = payload || {};
    if (!command) {
      return `echo "ERROR: No command specified for sudo run"`;
    }
    
    const commands = [];
    commands.push(`# Running with sudo: ${command}`);
    commands.push(`${this._getSudoPrefix()}${command}`);
    
    return commands.join('\n');
  }

  _createDir(payload) {
    const { path: dirPath } = payload || {};
    
    if (!dirPath) {
      return `echo "ERROR: No path specified for directory creation"`;
    }
    
    // Replace hardcoded username paths with actual user home directory
    let finalPath = dirPath;
    if (dirPath.includes('/Users/username')) {
      finalPath = dirPath.replace('/Users/username', require('os').homedir());
    } else if (dirPath.includes('/home/user')) {
      finalPath = dirPath.replace('/home/user', require('os').homedir());
    }
    
    // For user project directories, redirect to dedicated projects folder
    if (finalPath.includes('test_directory') || 
        finalPath.includes('project') || 
        finalPath.includes('backup') ||
        (!this._requiresSudo(finalPath) && !finalPath.startsWith('/tmp'))) {
      // Extract directory name and create it in projects folder
      const dirName = path.basename(finalPath);
      finalPath = path.join(this.projectsBaseDir, dirName);
    }
    
    // On macOS with Homebrew, avoid sudo for user directories
    // On Linux, use sudo for system directories only
    const isUserDir = finalPath.startsWith('~/') || finalPath.startsWith('/home/') || finalPath.includes(require('os').homedir()) || finalPath.includes(this.projectsBaseDir);
    const isSystemDir = this._requiresSudo(finalPath);
    const requiresSudo = this.platform.isLinux && isSystemDir && !isUserDir;
    
    const commands = [];

    commands.push(`# Creating directory: ${finalPath}${requiresSudo ? ' (requires sudo)' : ''}`);
    
    if (this.platform.isWindows) {
      commands.push(`if not exist "${finalPath}" mkdir "${finalPath}"`);
    } else {
      const sudoPrefix = requiresSudo ? 'sudo ' : '';
      commands.push(`${sudoPrefix}mkdir -p "${finalPath}"`);
    }

    commands.push(`echo "SUCCESS: Directory ${finalPath} created"`);

    return commands.join('\n');
  }

  _checkVersion(payload) {
    const { tool } = payload || {};
    
    if (!tool) {
      return `echo "ERROR: No tool specified for version check"`;
    }
    
    const commands = [];

    commands.push(`# Checking version of ${tool}`);

    const toolConfig = {
      node: { checks: ['node'], command: 'node --version' },
      npm: { checks: ['npm'], command: 'npm --version' },
      python: { checks: ['python3', 'python'], command: 'python3 --version' },
      python3: { checks: ['python3'], command: 'python3 --version' },
      pip: { checks: ['pip3', 'pip'], command: 'pip3 --version' },
      pip3: { checks: ['pip3'], command: 'pip3 --version' },
      go: { checks: ['go'], command: 'go version' },
      git: { checks: ['git'], command: 'git --version' },
      docker: { checks: ['docker'], command: 'docker --version' },
      java: { checks: ['java'], command: 'java -version' },
      mvn: { checks: ['mvn'], command: 'mvn --version' },
      awscli: { checks: ['aws', 'awscli'], command: 'aws --version' },
      mysql: { checks: ['mysql'], command: 'mysql --version' },
      redis: { checks: ['redis-server', 'redis-cli', 'redis'], command: 'redis-server --version' },
      terraform: { checks: ['terraform'], command: 'terraform --version' },
      gcloud: { checks: ['gcloud'], command: 'gcloud --version' }
    };

    const config = toolConfig[tool] || { checks: [tool], command: `${tool} --version` };
    const condition = config.checks.map((candidate) => `command -v ${candidate} >/dev/null 2>&1`).join(' || ');

    commands.push(`if ${condition}; then`);
    commands.push(`  echo "Version: $(${config.command} 2>&1 || echo "Unknown")"`);
    commands.push('else');
    commands.push(`  echo "ERROR: ${tool} is not installed"`);
    commands.push('fi');

    return commands.join('\n');
  }

  _checkSystemInfo() {
    if (this.platform.isWindows) {
      return ['# Checking system info', 'systeminfo'].join('\n');
    }

    if (this.platform.isMacOS) {
      return [
        '# Checking system info',
        'echo "System: $(uname -a)"',
        'echo "macOS: $(sw_vers -productVersion 2>/dev/null || echo Unknown)"',
        'echo "CPU: $(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo Unknown)"'
      ].join('\n');
    }

    return [
      '# Checking system info',
      'uname -a',
      'lsb_release -a 2>/dev/null || cat /etc/os-release'
    ].join('\n');
  }

  _checkDiskSpace() {
    return this._runCommand({
      command: this.platform.isWindows ? 'wmic logicaldisk get size,freespace,caption' : 'df -h'
    });
  }

  _checkMemoryUsage() {
    if (this.platform.isWindows) {
      return this._runCommand({ command: 'wmic OS get FreePhysicalMemory,TotalVisibleMemorySize /Value' });
    }

    if (this.platform.isMacOS) {
      return this._runCommand({ command: 'vm_stat && sysctl hw.memsize' });
    }

    return this._runCommand({ command: 'free -h' });
  }

  _createPythonEnvironment(payload) {
    const envName = payload?.name || payload?.path || 'venv';
    const finalPath = path.join(this.projectsBaseDir, envName);
    return this._runCommand({
      command: `python3 -m venv "${finalPath}"`
    });
  }

  _createGoModule(payload) {
    const moduleName = payload?.moduleName || payload?.name || '$(basename "$PWD")';
    const projectDir = path.join(this.projectsBaseDir, 'go-project');
    const commands = [
      `mkdir -p "${projectDir}"`,
      `cd "${projectDir}"`,
      `if [ -f go.mod ]; then echo "go.mod already exists"; else go mod init ${moduleName}; fi`
    ];
    return commands.join('\n');
  }

  _createNodeProject() {
    const projectDir = path.join(this.projectsBaseDir, 'node-project');
    const commands = [
      `mkdir -p "${projectDir}"`,
      `cd "${projectDir}"`,
      `if [ ! -f package.json ]; then npm init -y; else echo "package.json already exists"; fi`
    ];
    return commands.join('\n');
  }

  _createReactApp(payload) {
    const { name = 'react-app', path: projectPath } = payload || {};
    const finalPath = projectPath ? path.join(this.projectsBaseDir, path.basename(projectPath)) : path.join(this.projectsBaseDir, name);
    
    const commands = [];
    commands.push(`# Creating React app: ${name}`);

    if (this.platform.isWindows) {
      commands.push(`powershell -Command "if (Test-Path '${finalPath}') { Write-Host 'Directory already exists' } else { mkdir '${finalPath}' }"`);
      commands.push(`cd "${finalPath}" && npm create vite@latest . -- --template react --yes`);
    } else {
      commands.push(`mkdir -p "${finalPath}"`);
      commands.push(`cd "${finalPath}" && npm create vite@latest . -- --template react --yes`);
    }
    
    commands.push(`echo "SUCCESS: React app ${name} created at ${finalPath}"`);
    return commands.join('\n');
  }

  _listInstalledPackages() {
    if (this.platform.isWindows) {
      return this._runCommand({ command: 'choco list --local-only' });
    }

    if (this.platform.isMacOS) {
      return this._runCommand({ command: 'brew list' });
    }

    return this._runCommand({ command: 'apt list --installed' });
  }

  _updatePackages() {
    if (this.platform.isWindows) {
      return this._runCommand({ command: 'choco upgrade all -y' });
    }

    if (this.platform.isMacOS) {
      return this._runCommand({ command: 'brew update && brew upgrade' });
    }

    return this._runCommand({ command: 'sudo apt update && sudo apt upgrade -y' });
  }

  _runCommand(payload) {
    const { command } = payload || {};
    if (!command) {
      return 'echo "ERROR: No command specified"';
    }

    return [
      `# Running command`,
      this._wrapEval(command)
    ].join('\n');
  }

  _setupProject(payload) {
    const type = (payload?.type || '').toLowerCase();

    if (type === 'react') {
      return this._runCommand({ command: 'npm create vite@latest . -- --template react' });
    }

    if (type === 'go') {
      return this._runCommand({ command: 'go mod init "$(basename "$PWD")" && mkdir -p cmd internal pkg' });
    }

    if (type === 'django') {
      return this._runCommand({ command: 'python3 -m pip install django && django-admin startproject mysite .' });
    }

    return this._runCommand({ command: payload?.command || 'pwd' });
  }

  _changeDir(payload) {
    const dirPath = payload?.path;
    if (!dirPath) {
      return 'echo "ERROR: No path specified for directory change"';
    }

    return this._runCommand({ command: `cd "${dirPath}" && pwd` });
  }

  _verify(payload) {
    const command = payload?.command || payload?.check;
    if (!command) {
      return 'echo "ERROR: No verification command specified"';
    }

    return this._runCommand({ command });
  }

  _log(payload) {
    const message = payload?.message || 'Log step executed';
    return `echo "${message.replace(/"/g, '\\"')}"`;
  }

  _writeFile(payload) {
    const { path: filePath, content } = payload || {};

    if (!filePath) {
      return 'echo "ERROR: No path specified for file write"';
    }

    if (typeof content !== 'string') {
      return 'echo "ERROR: No file content specified for file write"';
    }

    const dirPath = filePath && filePath.includes('/') ? filePath.split('/').slice(0, -1).join('/') : '.';
    const requiresSudo = this.platform.isLinux && this._requiresSudo(filePath);
    const sudoPrefix = requiresSudo ? 'sudo ' : '';
    const escapedContent = content.replace(/'/g, `'\\''`);
    const commands = [];

    commands.push(`# Writing file: ${filePath}${requiresSudo ? ' (requires sudo)' : ''}`);

    if (this.platform.isWindows) {
      commands.push(`powershell -Command "$dir = Split-Path -Parent '${filePath}'; if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }; @'\n${content}\n'@ | Set-Content -Path '${filePath}'"`);
    } else {
      commands.push(`${sudoPrefix}mkdir -p "${dirPath || '.'}"`);
      commands.push(`printf '%s' '${escapedContent}' | ${sudoPrefix}tee "${filePath}" >/dev/null`);
    }

    commands.push(`echo "SUCCESS: File ${filePath} written"`);
    return commands.join('\n');
  }

  // Generate complete script with platform-specific shebang and helpers
  generateScript(steps) {
    const lines = [];

    // Add platform-specific shebang
    if (this.platform.isWindows) {
      lines.push('@echo off');
      lines.push('REM Generated by UniFix AI');
    } else {
      lines.push('#!/bin/bash');
      lines.push('# Generated by UniFix AI');
      lines.push('set -euo pipefail');
    }

    // Add helper functions
    lines.push(this._getHelperFunctions());

    // Add steps
    steps.forEach((step, index) => {
      lines.push(`\n# Step ${index + 1}: ${step.name}`);
      lines.push(this.mapAction(step.name, step.payload));
    });

    return lines.join('\n');
  }

  _getHelperFunctions() {
    if (this.platform.isWindows) {
      return `
REM Helper functions for Windows
:log
echo [%~1] %~2
goto :eof

:error
echo [ERROR] %~1
exit /b 1
`;
    } else {
      return `
# Helper functions for Unix systems
export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:$HOME/.local/bin:$HOME/bin:$PATH"

if [ -d "$HOME/.volta/bin" ]; then
  export PATH="$HOME/.volta/bin:$PATH"
fi

if [ -d "$HOME/.nvm/versions/node" ]; then
  latest_node_bin="$(find "$HOME/.nvm/versions/node" -maxdepth 3 -type d -name bin 2>/dev/null | sort | tail -n 1)"
  if [ -n "$latest_node_bin" ]; then
    export PATH="$latest_node_bin:$PATH"
  fi
fi

log() {
  echo "[$1] $2"
}

error() {
  echo "[ERROR] $1" >&2
  exit 1
}

success() {
  echo "[SUCCESS] $1"
}
`;
    }
  }
}

module.exports = UnifiedTemplateSystem;
