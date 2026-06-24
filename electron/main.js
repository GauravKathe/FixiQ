const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn, execSync } = require("child_process");

ipcMain.handle("system:context", async () => {
  const context = {
    os: os.platform(),
    arch: os.arch(),
    homeDir: os.homedir(),
    shell: process.env.SHELL || "/bin/bash",
    terminal: process.env.TERM_PROGRAM || process.env.TERM || "unknown",
    wslDetected: false,
    packageManagers: [],
    installedRuntimes: [],
    dockerAvailable: false,
    distro: os.release()
  };

  try {
    if (context.os === "linux" && fs.existsSync("/proc/version")) {
      const version = fs.readFileSync("/proc/version", "utf8").toLowerCase();
      context.wslDetected = version.includes("microsoft");
    }

    const checkCmd = (cmd) => {
      try {
        execSync(`which ${cmd}`, { stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    };

    if (checkCmd("brew")) context.packageManagers.push("brew");
    if (checkCmd("apt-get")) context.packageManagers.push("apt");
    if (checkCmd("yum")) context.packageManagers.push("yum");
    if (checkCmd("npm")) context.packageManagers.push("npm");

    if (checkCmd("node")) context.installedRuntimes.push("node");
    if (checkCmd("python3") || checkCmd("python")) context.installedRuntimes.push("python");
    if (checkCmd("go")) context.installedRuntimes.push("go");

    if (checkCmd("docker")) {
      try {
        execSync("docker info", { stdio: "ignore" });
        context.dockerAvailable = true;
      } catch {
        context.dockerAvailable = false;
      }
    }
  } catch (err) {
    console.error("System context gathering error:", err);
  }

  return context;
});
const { ExecutionManager, buildExecutionCommand, ALLOWED_EXTENSIONS } = require("./executionManager");
const { listWorkspaceTree, readWorkspaceFile } = require("./fileSystemService");

let mainWindow = null;
const runningProcesses = new Map();
const repoWatchers = new Map();
let repoWatchNotifyTimer = null;
const SETTINGS_FILE = "workspace-settings.json";
const isDev = () => !app.isPackaged;
const getFrontendDistDir = () => path.join(app.getAppPath(), "frontend", "dist");
const getBundledScriptsDir = () => (
  app.isPackaged
    ? path.join(process.resourcesPath, "scripts")
    : path.join(app.getAppPath(), "backend", "shell_scripts")
);
const getUserScriptsDir = () => path.join(app.getPath("userData"), "unifix-projects");
const getSettingsPath = () => path.join(app.getPath("userData"), SETTINGS_FILE);

const readSettings = () => {
  try {
    const settingsPath = getSettingsPath();
    if (!fs.existsSync(settingsPath)) {
      return {};
    }
    return JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
  } catch (error) {
    console.error("Failed to read Electron settings:", error);
    return {};
  }
};

const getWorkspaceDir = () => {
  const settings = readSettings();
  const configuredDir = settings.workspaceDir;
  if (configuredDir && fs.existsSync(configuredDir)) {
    return configuredDir;
  }
  return app.getPath("userData");
};

const getScriptsRootDir = () => {
  const workspaceDir = getWorkspaceDir();
  if (path.basename(workspaceDir) === "scripts") {
    return workspaceDir;
  }
  return path.join(workspaceDir, "scripts");
};

const executionManager = new ExecutionManager(
  (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  },
  () => [getScriptsRootDir(), getUserScriptsDir(), getBundledScriptsDir()]
);

const ensureDir = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

const emitRepoEvent = (payload = {}) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("repo:event", {
      type: "repo:changed",
      workspaceDir: getWorkspaceDir(),
      scriptsDir: getScriptsRootDir(),
      ...payload,
    });
  }
};

const scheduleRepoRefresh = (payload = {}) => {
  clearTimeout(repoWatchNotifyTimer);
  repoWatchNotifyTimer = setTimeout(() => {
    emitRepoEvent(payload);
  }, 150);
};

const clearRepoWatchers = () => {
  for (const watcher of repoWatchers.values()) {
    try {
      watcher.close();
    } catch (_error) {
      // Ignore watcher shutdown failures
    }
  }
  repoWatchers.clear();
};

const watchDirectoryTree = (dirPath) => {
  if (!fs.existsSync(dirPath)) return;
  if (repoWatchers.has(dirPath)) return;

  try {
    const watcher = fs.watch(dirPath, { persistent: false }, (_eventType, fileName) => {
      scheduleRepoRefresh({
        reason: "fs-watch",
        fileName: fileName ? String(fileName) : "",
      });

      const nextTarget = fileName ? path.join(dirPath, String(fileName)) : "";
      if (nextTarget && fs.existsSync(nextTarget)) {
        try {
          if (fs.statSync(nextTarget).isDirectory()) {
            watchDirectoryTree(nextTarget);
          }
        } catch (_error) {
          // Ignore transient stat failures while files are being moved.
        }
      }
    });

    repoWatchers.set(dirPath, watcher);

    fs.readdirSync(dirPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .forEach((entry) => {
        watchDirectoryTree(path.join(dirPath, entry.name));
      });
  } catch (error) {
    console.error(`Failed to watch directory ${dirPath}:`, error);
  }
};

const refreshRepoWatchers = () => {
  clearRepoWatchers();
  const scriptsDir = getScriptsRootDir();
  ensureDir(scriptsDir);
  watchDirectoryTree(scriptsDir);
};

const writeSettings = (settings) => {
  const settingsPath = getSettingsPath();
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
};

const sanitizeName = (rawName = "script") => {
  const safe = rawName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_");
  return safe || "script";
};

const detectExtensionFromContent = (scriptContent = "") => {
  const normalized = scriptContent.toLowerCase();
  const firstLine = scriptContent.split("\n")[0].trim().toLowerCase();

  // 1. Prioritize Shebang (most reliable)
  if (firstLine.startsWith("#!")) {
    if (firstLine.includes("python")) return ".py";
    if (firstLine.includes("node")) return ".js";
    if (firstLine.includes("bash") || firstLine.includes("sh") || firstLine.endsWith("sh")) return ".sh";
  }

  const shellSignals = [
    "fi",
    "done",
    "then",
    "elif ",
    "esac",
    "[[ ",
    "$(uname",
    "local ",
    "read -p",
    "case \"$ostype\"",
  ];

  const pythonSignals = [
    "import os",
    "import sys",
    "from ",
    "def ",
    "print(",
    "if __name__ == \"__main__\":",
  ];

  const javascriptSignals = [
    "console.log(",
    "require(",
    "module.exports",
    "export default",
    "import {",
  ];

  // 2. Check signals if no shebang is present or it's generic
  if (pythonSignals.some((signal) => normalized.includes(signal))) return ".py";
  if (javascriptSignals.some((signal) => normalized.includes(signal))) return ".js";
  if (shellSignals.some((signal) => normalized.includes(signal))) return ".sh";
  
  return "";
};

const inferExtension = (scriptName = "", scriptContent = "") => {
  const lowerName = scriptName.toLowerCase();
  const contentExtension = detectExtensionFromContent(scriptContent);
  if (contentExtension) {
    return contentExtension;
  }

  if (/\.(sh|py|js|ts|ps1|bat)$/.test(lowerName)) {
    return path.extname(lowerName);
  }

  const firstLine = scriptContent.split("\n")[0].toLowerCase();
  if (firstLine.includes("python")) return ".py";
  if (firstLine.includes("node")) return ".js";
  if (firstLine.includes("powershell")) return ".ps1";
  if (firstLine.includes("bash") || firstLine.includes("sh")) return ".sh";
  return ".sh";
};

const withExtension = (name, ext) => (name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`);

const stripAllowedExtensions = (rawName = "") => {
  let base = rawName;
  while (true) {
    const ext = path.extname(base).toLowerCase();
    if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
      return base;
    }
    base = path.basename(base, ext);
  }
};

const resolveRendererEntry = () => {
  if (process.env.ELECTRON_START_URL) {
    return { type: "url", target: process.env.ELECTRON_START_URL };
  }
  if (isDev()) {
    return { type: "url", target: "http://localhost:5173" };
  }
  return { type: "file", target: path.join(getFrontendDistDir(), "index.html") };
};

const isAllowedScript = (fileName) => ALLOWED_EXTENSIONS.has(path.extname(fileName).toLowerCase());

const resolveScriptPath = (scriptName) => {
  const safeName = path.basename(scriptName);
  const candidates = [
    path.join(getScriptsRootDir(), safeName),
    path.join(getUserScriptsDir(), safeName),
    path.join(getBundledScriptsDir(), safeName),
  ];

  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
};

const mapScriptMetadata = (filePath) => {
  const stat = fs.statSync(filePath);
  const fileName = path.basename(filePath);
  return {
    name: fileName,
    path: filePath,
    extension: path.extname(fileName),
    type: path.extname(fileName).replace(".", "") || "text",
    size: stat.size,
    createdAt: stat.birthtime,
    updatedAt: stat.mtime,
  };
};

const ensureAllowedScriptPath = (filePath) => {
  if (!isAllowedScript(filePath)) {
    throw new Error("Blocked: unsupported script extension");
  }
};

const createUniquePath = (dirPath, requestedName) => {
  const extension = path.extname(requestedName);
  const baseName = path.basename(requestedName, extension) || "script";
  let candidate = path.join(dirPath, requestedName);
  let counter = 1;

  while (fs.existsSync(candidate)) {
    candidate = path.join(dirPath, `${baseName}-copy-${counter}${extension}`);
    counter += 1;
  }

  return candidate;
};

const validateScriptFile = async (scriptPath) => {
  const extension = path.extname(scriptPath).toLowerCase();

  const validationCommand = (() => {
    if (extension === ".sh") return { cmd: "bash", args: ["-n", scriptPath] };
    if (extension === ".py") return { cmd: "python3", args: ["-m", "py_compile", scriptPath] };
    if (extension === ".js") return { cmd: "node", args: ["--check", scriptPath] };
    if (extension === ".ts") return { cmd: "npx", args: ["tsc", "--noEmit", scriptPath] };
    return null;
  })();

  if (!validationCommand) {
    return { success: true, supported: false, message: "Validation is not supported for this file type." };
  }

  return await new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = spawn(validationCommand.cmd, validationCommand.args, {
      cwd: path.dirname(scriptPath),
      env: process.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      resolve({
        success: false,
        supported: true,
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
      });
    });

    child.on("close", (code) => {
      resolve({
        success: code === 0,
        supported: true,
        stdout,
        stderr,
      });
    });
  });
};

const listWorkspaceScripts = () => {
  const directories = [getScriptsRootDir(), getBundledScriptsDir()];
  const unique = new Map();

  directories.forEach((dirPath) => {
    if (!fs.existsSync(dirPath)) return;
    fs.readdirSync(dirPath)
      .filter((name) => isAllowedScript(name))
      .forEach((name) => {
        const fullPath = path.join(dirPath, name);
        if (!unique.has(name)) {
          unique.set(name, mapScriptMetadata(fullPath));
        }
      });
  });

  return Array.from(unique.values()).sort((a, b) => b.updatedAt - a.updatedAt);
};

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    titleBarStyle: "hiddenInset",
    backgroundColor: "#0d1117",
  });

  const rendererEntry = resolveRendererEntry();
  if (rendererEntry.type === "url") {
    mainWindow.loadURL(rendererEntry.target).catch((error) => {
      dialog.showErrorBox("UniFix Electron Startup Error", `Failed to load ${rendererEntry.target}\n\n${error.message}`);
    });
    return;
  }

  if (!fs.existsSync(rendererEntry.target)) {
    dialog.showErrorBox(
      "UniFix Electron Startup Error",
      `Built frontend not found at:\n${rendererEntry.target}\n\nRun "npm run frontend-build" before opening the packaged app.`
    );
    return;
  }

  mainWindow.loadFile(rendererEntry.target).catch((error) => {
    dialog.showErrorBox("UniFix Electron Startup Error", `Failed to load built frontend\n\n${error.message}`);
  });
}

ipcMain.handle("workspace:get", async () => {
  const workspaceDir = getWorkspaceDir();
  const scriptsDir = getScriptsRootDir();
  ensureDir(workspaceDir);
  ensureDir(scriptsDir);
  return { workspaceDir, scriptsDir };
});

ipcMain.handle("workspace:select", async () => {
  const selection = await dialog.showOpenDialog(mainWindow, {
    title: "Select UniFix workspace folder",
    properties: ["openDirectory", "createDirectory"],
  });

  if (selection.canceled || !selection.filePaths[0]) {
    return { success: false, canceled: true };
  }

  const workspaceDir = selection.filePaths[0];
  const scriptsDir = path.join(workspaceDir, "scripts");
  ensureDir(workspaceDir);
  ensureDir(scriptsDir);
  writeSettings({ ...readSettings(), workspaceDir });
  refreshRepoWatchers();
  emitRepoEvent({ reason: "workspace-selected" });
  return { success: true, workspaceDir, scriptsDir };
});

ipcMain.handle("audit:pick-manifest", async () => {
  try {
    const workspaceDir = getWorkspaceDir();
    ensureDir(workspaceDir);

    const selection = await dialog.showOpenDialog(mainWindow || undefined, {
      title: "Open dependency manifest",
      defaultPath: workspaceDir,
      properties: ["openFile"],
      filters: [
        { name: "Dependency Files", extensions: ["json", "lock", "yaml", "yml"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (selection.canceled || !selection.filePaths[0]) {
      return { success: false, canceled: true };
    }

    const filePath = selection.filePaths[0];
    return {
      success: true,
      filePath,
      fileName: path.basename(filePath),
      content: fs.readFileSync(filePath, "utf-8"),
    };
  } catch (error) {
    console.error("Audit pick manifest error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("repo:list", async () => {
  try {
    const workspaceDir = getScriptsRootDir();
    ensureDir(workspaceDir);
    return {
      success: true,
      workspaceDir,
      tree: listWorkspaceTree(workspaceDir),
    };
  } catch (error) {
    console.error("Repo list error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("repo:read-file", async (_event, relativeOrAbsolutePath) => {
  try {
    const workspaceDir = getScriptsRootDir();
    return {
      success: true,
      ...readWorkspaceFile(workspaceDir, relativeOrAbsolutePath),
    };
  } catch (error) {
    console.error("Repo read file error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("save-script", async (_event, scriptName, scriptContent, options = {}) => {
  try {
    const ext = inferExtension(scriptName, scriptContent);
    const baseName = sanitizeName(stripAllowedExtensions(scriptName || "generated-script"));
    const finalName = withExtension(baseName, ext);
    const defaultDir = options.preferWorkspace ? getScriptsRootDir() : getUserScriptsDir();
    ensureDir(defaultDir);

    let targetPath = "";

    if (!options.skipDialog) {
      const saveDialog = await dialog.showSaveDialog(mainWindow || undefined, {
        title: "Save generated script",
        defaultPath: path.join(defaultDir, finalName),
        buttonLabel: "Save Script",
        showsTagField: false,
        properties: ["showOverwriteConfirmation", "createDirectory"],
        filters: [
          { name: "Scripts", extensions: ["sh", "py", "js", "ts", "ps1", "bat"] },
        ],
      });

      if (!saveDialog.canceled && saveDialog.filePath) {
        targetPath = saveDialog.filePath;
      } else if (options.fallbackToWorkspace !== false) {
        targetPath = path.join(defaultDir, finalName);
      } else {
        return { success: false, canceled: true };
      }
    } else {
      targetPath = path.join(defaultDir, finalName);
    }

    fs.writeFileSync(targetPath, scriptContent, { mode: 0o755 });
    const meta = mapScriptMetadata(targetPath);
    console.log("Saved script:", targetPath);
    emitRepoEvent({ reason: "script-saved", path: targetPath });
    return {
      success: true,
      path: targetPath,
      meta,
      usedDialog: !options.skipDialog,
    };
  } catch (error) {
    console.error("Save script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:list", async () => {
  try {
    return { success: true, files: listWorkspaceScripts() };
  } catch (error) {
    console.error("List scripts error:", error);
    return { success: false, error: error.message, files: [] };
  }
});

ipcMain.handle("scripts:read", async (_event, scriptNameOrPath) => {
  try {
    const scriptPath = path.isAbsolute(scriptNameOrPath)
      ? scriptNameOrPath
      : resolveScriptPath(scriptNameOrPath);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("File not found");
    }

    return {
      success: true,
      content: fs.readFileSync(scriptPath, "utf-8"),
      meta: mapScriptMetadata(scriptPath),
    };
  } catch (error) {
    console.error("Read script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:write", async (_event, scriptPathOrName, scriptContent) => {
  try {
    if (typeof scriptContent !== "string") {
      throw new Error("Invalid script content");
    }

    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    if (!isAllowedScript(scriptPath)) {
      throw new Error("Blocked: unsupported script extension");
    }

    ensureDir(path.dirname(scriptPath));
    fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });
    emitRepoEvent({ reason: "script-written", path: scriptPath });
    return { success: true, path: scriptPath, meta: mapScriptMetadata(scriptPath) };
  } catch (error) {
    console.error("Write script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:create", async (_event, scriptName, scriptContent = "", options = {}) => {
  try {
    const ext = inferExtension(scriptName, scriptContent);
    const baseName = sanitizeName(stripAllowedExtensions(scriptName || "new-script"));
    const finalName = withExtension(baseName, ext);
    const targetDir = options.preferWorkspace ? getScriptsRootDir() : getUserScriptsDir();
    ensureDir(targetDir);

    let targetPath = path.join(targetDir, finalName);
    if (fs.existsSync(targetPath)) {
      if (options.overwrite) {
        // keep targetPath as-is
      } else {
        targetPath = createUniquePath(targetDir, finalName);
      }
    }

    ensureAllowedScriptPath(targetPath);
    fs.writeFileSync(targetPath, scriptContent, { mode: 0o755 });
    emitRepoEvent({ reason: "script-created", path: targetPath });
    return { success: true, path: targetPath, meta: mapScriptMetadata(targetPath) };
  } catch (error) {
    console.error("Create script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:rename", async (_event, scriptPathOrName, newName) => {
  try {
    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("Script not found");
    }

    const nextName = withExtension(
      sanitizeName(newName || path.basename(scriptPath)),
      path.extname(newName || "") || path.extname(scriptPath)
    );
    const nextPath = path.join(path.dirname(scriptPath), nextName);
    ensureAllowedScriptPath(nextPath);

    if (fs.existsSync(nextPath) && nextPath !== scriptPath) {
      throw new Error("A file with this name already exists");
    }

    fs.renameSync(scriptPath, nextPath);
    emitRepoEvent({ reason: "script-renamed", path: nextPath, previousPath: scriptPath });
    return { success: true, path: nextPath, meta: mapScriptMetadata(nextPath) };
  } catch (error) {
    console.error("Rename script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:delete", async (_event, scriptPathOrName) => {
  try {
    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("Script not found");
    }

    ensureAllowedScriptPath(scriptPath);
    fs.unlinkSync(scriptPath);
    emitRepoEvent({ reason: "script-deleted", path: scriptPath });
    return { success: true, path: scriptPath };
  } catch (error) {
    console.error("Delete script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:duplicate", async (_event, scriptPathOrName) => {
  try {
    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("Script not found");
    }

    ensureAllowedScriptPath(scriptPath);
    const targetPath = createUniquePath(path.dirname(scriptPath), path.basename(scriptPath));
    fs.copyFileSync(scriptPath, targetPath);
    emitRepoEvent({ reason: "script-duplicated", path: targetPath, sourcePath: scriptPath });
    return { success: true, path: targetPath, meta: mapScriptMetadata(targetPath) };
  } catch (error) {
    console.error("Duplicate script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("scripts:validate", async (_event, scriptPathOrName) => {
  try {
    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("Script not found");
    }

    ensureAllowedScriptPath(scriptPath);
    const result = await validateScriptFile(scriptPath);
    return {
      ...result,
      path: scriptPath,
    };
  } catch (error) {
    console.error("Validate script error:", error);
    return { success: false, supported: true, error: error.message, stderr: error.message, stdout: "" };
  }
});

ipcMain.handle("scripts:run", async (_event, scriptNameOrPath, options = {}) => {
  try {
    const { elevated = false } = options;
    const scriptPath = path.isAbsolute(scriptNameOrPath)
      ? scriptNameOrPath
      : resolveScriptPath(scriptNameOrPath);

    if (!fs.existsSync(scriptPath)) {
      throw new Error("Script not found");
    }

    if (!isAllowedScript(scriptPath)) {
      throw new Error("Blocked: unsupported script extension");
    }

    const { cmd, args } = buildExecutionCommand(scriptPath, { elevated });
    return await new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      const runId = `${path.basename(scriptPath)}-${Date.now()}`;

      console.log(`Running script [${runId}]:`, cmd, args.join(" "));
      const child = spawn(cmd, args, {
        cwd: path.dirname(scriptPath),
        shell: false,
        env: process.env,
      });

      runningProcesses.set(runId, child);

      child.stdout.on("data", (chunk) => {
        const text = chunk.toString();
        stdout += text;
      });

      child.stderr.on("data", (chunk) => {
        const text = chunk.toString();
        stderr += text;
      });

      child.on("error", (error) => {
        runningProcesses.delete(runId);
        resolve({
          success: false,
          runId,
          exitCode: -1,
          stdout,
          stderr: `${stderr}\n${error.message}`.trim(),
        });
      });

      child.on("close", (code) => {
        runningProcesses.delete(runId);
        resolve({
          success: code === 0,
          runId,
          exitCode: code,
          stdout,
          stderr,
          path: scriptPath,
        });
      });
    });
  } catch (error) {
    console.error("Run script error:", error);
    return { success: false, exitCode: -1, stdout: "", stderr: error.message };
  }
});

ipcMain.handle("scripts:stop", async (_event, runId) => {
  const child = runningProcesses.get(runId);
  if (!child) {
    return { success: false, error: "No running process found for this runId" };
  }
  child.kill("SIGTERM");
  runningProcesses.delete(runId);
  return { success: true };
});

ipcMain.handle("terminal:start", async (_event, scriptNameOrPath, options = {}) => {
  try {
    const scriptPath = path.isAbsolute(scriptNameOrPath)
      ? scriptNameOrPath
      : resolveScriptPath(scriptNameOrPath);

    return executionManager.start(scriptPath, options);
  } catch (error) {
    console.error("Terminal start error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("terminal:stop", async (_event, runId) => {
  return executionManager.stop(runId);
});

ipcMain.handle("terminal:restart", async (_event, runId) => {
  try {
    return executionManager.restart(runId);
  } catch (error) {
    console.error("Terminal restart error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("terminal:input", async (_event, runId, input) => {
  return executionManager.sendInput(runId, input);
});

ipcMain.handle("scripts:export", async (_event, scriptPathOrName, scriptContent) => {
  try {
    const scriptPath = path.isAbsolute(scriptPathOrName)
      ? scriptPathOrName
      : resolveScriptPath(scriptPathOrName);

    const defaultPath = fs.existsSync(scriptPath) ? scriptPath : path.join(app.getPath("desktop"), path.basename(scriptPath));

    const selection = await dialog.showSaveDialog(mainWindow, {
      title: "Export Script",
      defaultPath,
      buttonLabel: "Export",
      filters: [
        { name: "Scripts", extensions: ["sh", "py", "js", "ts", "ps1", "bat"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (selection.canceled || !selection.filePath) {
      return { success: false, canceled: true };
    }

    const content = scriptContent || (fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, "utf-8") : "");
    fs.writeFileSync(selection.filePath, content, { mode: 0o755 });

    return { success: true, path: selection.filePath };
  } catch (error) {
    console.error("Export script error:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("terminal:open-native", async (_event, scriptNameOrPath) => {
  try {
    const scriptPath = path.isAbsolute(scriptNameOrPath)
      ? scriptNameOrPath
      : resolveScriptPath(scriptNameOrPath);

    return executionManager.launchNativeTerminal(scriptPath);
  } catch (error) {
    console.error("Native terminal error:", error);
    return { success: false, error: error.message };
  }
});

app.whenReady().then(() => {
  ensureDir(getUserScriptsDir());
  ensureDir(getWorkspaceDir());
  ensureDir(getScriptsRootDir());
  refreshRepoWatchers();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  clearRepoWatchers();
  if (process.platform !== "darwin") {
    executionManager.stopAll();
    app.quit();
  }
});
