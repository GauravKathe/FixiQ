const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const STOP_GRACE_MS = 3000;
const ALLOWED_EXTENSIONS = new Set([".sh", ".py", ".js", ".ts", ".ps1", ".bat"]);

const readFirstLine = (scriptPath) => {
  try {
    const fd = fs.openSync(scriptPath, "r");
    try {
      const buffer = Buffer.allocUnsafe(256);
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, 0);
      const chunk = buffer.slice(0, bytesRead).toString("utf8");
      return chunk.split(/\r?\n/)[0] || "";
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
};

const buildExecutionCommandFromShebang = (scriptPath) => {
  const firstLine = readFirstLine(scriptPath).trim();
  if (!firstLine.startsWith("#!")) return null;

  const shebang = firstLine.slice(2).trim().toLowerCase();

  // Common patterns:
  // - #!/bin/bash
  // - #!/usr/bin/env bash
  // - #!/usr/bin/env python3
  // - #!/usr/bin/env node
  if (shebang.includes("python")) return { cmd: "python3", args: [scriptPath] };
  if (shebang.includes("node")) return { cmd: "node", args: [scriptPath] };
  if (shebang.includes("pwsh") || shebang.includes("powershell")) return { cmd: "pwsh", args: ["-File", scriptPath] };
  if (shebang.includes("bash") || shebang.includes("/sh") || shebang.endsWith("sh")) return { cmd: "bash", args: [scriptPath] };

  return null;
};

const buildPrivilegedCommand = (scriptPath, platform = process.platform) => {
  const ext = path.extname(scriptPath).toLowerCase();
  const scriptDir = path.dirname(scriptPath);
  const fileName = path.basename(scriptPath);

  if (platform === "darwin") {
    // macOS: Use osascript with administrator privileges
    // We wrap the command in bash to ensure proper environment handling
    const innerCommand = `cd '${scriptDir}' && bash './${fileName}'`;
    return {
      cmd: "osascript",
      args: ["-e", `do shell script "${innerCommand.replace(/"/g, '\\"')}" with administrator privileges`],
    };
  } else if (platform === "win32") {
    // Windows: Use PowerShell Start-Process with RunAs verb
    if (ext === ".ps1") {
      return {
        cmd: "powershell.exe",
        args: [
          "-Command",
          `Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '\"${scriptPath}\"'`,
        ],
      };
    } else {
      // For .bat or others, run via cmd elevated
      return {
        cmd: "powershell.exe",
        args: [
          "-Command",
          `Start-Process cmd.exe -Verb RunAs -ArgumentList '/c', 'cd /d \"${scriptDir}\" && \"${fileName}\"'`,
        ],
      };
    }
  } else {
    // Linux: Use pkexec
    // We attempt to run it directly; policykit will handle the prompt
    return {
      cmd: "pkexec",
      args: ["bash", scriptPath],
    };
  }
};

const buildExecutionCommand = (scriptPath, options = {}) => {
  if (options.elevated) {
    return buildPrivilegedCommand(scriptPath);
  }

  const shebangCommand = buildExecutionCommandFromShebang(scriptPath);
  if (shebangCommand) return shebangCommand;

  const ext = path.extname(scriptPath).toLowerCase();

  if (ext === ".sh") return { cmd: "bash", args: [scriptPath] };
  if (ext === ".py") return { cmd: "python3", args: [scriptPath] };
  if (ext === ".js") return { cmd: "node", args: [scriptPath] };
  if (ext === ".ts") return { cmd: "npx", args: ["tsx", scriptPath] };
  if (ext === ".ps1") return { cmd: "pwsh", args: ["-File", scriptPath] };
  if (ext === ".bat") return { cmd: "cmd", args: ["/c", scriptPath] };

  throw new Error(`Unsupported script type: ${ext || "unknown"}`);
};

class ExecutionManager {
  constructor(sendEvent, getAllowedPaths) {
    this.sendEvent = sendEvent;
    this.getAllowedPaths = getAllowedPaths;
    this.running = new Map();
    this.history = new Map();
  }

  emit(payload) {
    this.sendEvent("terminal:event", {
      timestamp: new Date().toISOString(),
      ...payload,
    });
  }

  ensureValidScript(scriptPath) {
    if (!scriptPath || typeof scriptPath !== "string") {
      throw new Error("Invalid script path");
    }

    const absolutePath = path.isAbsolute(scriptPath) ? scriptPath : path.resolve(scriptPath);

    if (!fs.existsSync(absolutePath)) {
      throw new Error("Script not found");
    }

    const extension = path.extname(absolutePath).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      throw new Error(`Blocked: unsupported script extension ${extension || "(none)"}`);
    }

    // Strict path validation
    const allowedPaths = typeof this.getAllowedPaths === "function" ? this.getAllowedPaths() : [];
    const isAllowed = allowedPaths.some((allowedDir) => {
      const relative = path.relative(allowedDir, absolutePath);
      return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
    });

    if (!isAllowed) {
      console.warn("Security Block: script outside allowed directories:", absolutePath);
      throw new Error("Blocked: script is outside the allowed UniFix project directories.");
    }
  }

  armTimeout(runId, timeoutMs) {
    const session = this.running.get(runId);
    if (!session) return;

    clearTimeout(session.timeoutHandle);
    session.timeoutHandle = setTimeout(() => {
      this.emit({
        runId,
        type: "system",
        level: "warn",
        data: `Process timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
      });
      this.stop(runId, "timeout");
    }, timeoutMs);
  }

  start(scriptPath, options = {}) {
    const { timeoutMs = DEFAULT_TIMEOUT_MS, runtimeArgs = [], elevated = false } = options;
    this.ensureValidScript(scriptPath);

    if (elevated) {
      console.log(`[ExecutionManager] Requesting elevated execution for: ${scriptPath}`);
    }

    const baseCommand = buildExecutionCommand(scriptPath, { elevated });
    const cmd = baseCommand.cmd;
    const args = [...baseCommand.args, ...runtimeArgs];

    const runId = `${path.basename(scriptPath)}-${Date.now()}`;
    const env = { ...process.env };
    const extraPaths = [
      "/usr/local/bin",
      "/opt/homebrew/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin"
    ];
    
    // Merge extra paths into existing PATH
    const currentPath = env.PATH || "";
    env.PATH = [...new Set([...extraPaths, ...currentPath.split(path.delimiter)])].join(path.delimiter);

    const child = spawn(cmd, args, {
      cwd: path.dirname(scriptPath),
      env,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const session = {
      runId,
      child,
      scriptPath,
      cmd,
      args,
      timeoutMs,
      runtimeArgs,
      timeoutHandle: null,
      stopReason: null,
      stopTimer: null,
    };

    this.running.set(runId, session);
    this.history.set(runId, {
      scriptPath,
      timeoutMs,
    });

    this.emit({
      runId,
      type: "started",
      level: "info",
      scriptPath,
      command: cmd,
      args,
      data: `Started ${path.basename(scriptPath)} with ${cmd} ${args.join(" ")}`,
    });

    this.armTimeout(runId, timeoutMs);

    child.stdout.on("data", (chunk) => {
      this.armTimeout(runId, timeoutMs);
      this.emit({
        runId,
        type: "stdout",
        level: "info",
        data: chunk.toString(),
      });
    });

    child.stderr.on("data", (chunk) => {
      this.armTimeout(runId, timeoutMs);
      this.emit({
        runId,
        type: "stderr",
        level: "error",
        data: chunk.toString(),
      });
    });

    child.on("error", (error) => {
      this.cleanup(runId);
      this.emit({
        runId,
        type: "error",
        level: "error",
        data: error.message,
      });
    });

    child.on("close", (code, signal) => {
      const current = this.running.get(runId);
      const reason = current?.stopReason || (code === 0 ? "completed" : "failed");
      this.cleanup(runId);
      this.emit({
        runId,
        type: "exit",
        level: code === 0 ? "success" : "error",
        exitCode: code,
        signal: signal || null,
        reason,
        data: `Process ${reason}. Exit code: ${code ?? "null"}${signal ? `, signal: ${signal}` : ""}`,
      });
    });

    return {
      success: true,
      runId,
      scriptPath,
      command: cmd,
      args,
    };
  }

  launchNativeTerminal(scriptPath, options = {}) {
    this.ensureValidScript(scriptPath);

    const { cmd, args } = buildExecutionCommand(scriptPath);
    const fullCommand = `${cmd} ${args.map(a => `"${a}"`).join(" ")}`;
    const scriptDir = path.dirname(scriptPath);

    let terminalCommand = "";
    let terminalArgs = [];

    if (process.platform === "darwin") {
      // macOS: Use AppleScript to open Terminal and run the command
      terminalCommand = "osascript";
      terminalArgs = [
        "-e",
        `tell application "Terminal" to do script "cd '${scriptDir}' && ${fullCommand}"`,
        "-e",
        `tell application "Terminal" to activate`,
      ];
    } else if (process.platform === "win32") {
      // Windows: Use start cmd /k
      terminalCommand = "cmd.exe";
      terminalArgs = ["/c", "start", "cmd.exe", "/k", `cd /d "${scriptDir}" && ${fullCommand}`];
    } else {
      // Linux: Try common terminal emulators
      const terminals = ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"];
      const foundTerminal = terminals.find(term => {
        try {
          const { execSync } = require("child_process");
          execSync(`which ${term}`, { stdio: "ignore" });
          return true;
        } catch {
          return false;
        }
      }) || "xterm";

      terminalCommand = foundTerminal;
      if (foundTerminal === "gnome-terminal") {
        terminalArgs = ["--", "bash", "-c", `cd "${scriptDir}" && ${fullCommand}; exec bash`];
      } else {
        terminalArgs = ["-e", `bash -c "cd '${scriptDir}' && ${fullCommand}; exec bash"`];
      }
    }

    const child = spawn(terminalCommand, terminalArgs, {
      detached: true,
      stdio: "ignore",
    });

    child.unref();

    return {
      success: true,
      platform: process.platform,
      command: terminalCommand,
      args: terminalArgs,
    };
  }

  stop(runId, reason = "stopped") {
    const session = this.running.get(runId);
    if (!session) {
      return { success: false, error: "No running process found for this runId" };
    }

    session.stopReason = reason;
    clearTimeout(session.timeoutHandle);

    if (!session.child.killed) {
      session.child.kill("SIGTERM");
      session.stopTimer = setTimeout(() => {
        if (this.running.has(runId) && !session.child.killed) {
          session.child.kill("SIGKILL");
        }
      }, STOP_GRACE_MS);
    }

    this.emit({
      runId,
      type: "system",
      level: reason === "timeout" ? "warn" : "info",
      data: reason === "timeout" ? "Stopping process after timeout." : "Stopping process.",
    });

    return { success: true };
  }

  restart(runId) {
    const entry = this.running.get(runId) || this.history.get(runId);
    if (!entry?.scriptPath) {
      return { success: false, error: "No script available to restart" };
    }

    if (this.running.has(runId)) {
      this.stop(runId, "restarting");
    }

    return this.start(entry.scriptPath, {
      timeoutMs: entry.timeoutMs || DEFAULT_TIMEOUT_MS,
      runtimeArgs: entry.runtimeArgs || [],
    });
  }

  sendInput(runId, input) {
    const session = this.running.get(runId);
    if (!session) {
      return { success: false, error: "No running process found for this runId" };
    }

    if (typeof input !== "string") {
      return { success: false, error: "Invalid input payload" };
    }

    session.child.stdin.write(input);
    return { success: true };
  }

  cleanup(runId) {
    const session = this.running.get(runId);
    if (!session) return;

    clearTimeout(session.timeoutHandle);
    clearTimeout(session.stopTimer);
    this.running.delete(runId);
  }

  stopAll() {
    for (const runId of this.running.keys()) {
      this.stop(runId, "app-shutdown");
    }
  }
}

module.exports = {
  ExecutionManager,
  buildExecutionCommand,
  ALLOWED_EXTENSIONS,
  DEFAULT_TIMEOUT_MS,
};
