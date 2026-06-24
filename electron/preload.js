const { contextBridge, ipcRenderer } = require("electron");

const listScriptsInternal = async () => {
  const result = await ipcRenderer.invoke("scripts:list");
  if (!result?.success) {
    throw new Error(result?.error || "Failed to list scripts");
  }
  return result.files || [];
};

const readScriptInternal = async (scriptNameOrPath) => {
  const result = await ipcRenderer.invoke("scripts:read", scriptNameOrPath);
  if (!result?.success) {
    throw new Error(result?.error || "Failed to read script");
  }
  return result;
};

const listRepoInternal = async () => {
  const result = await ipcRenderer.invoke("repo:list");
  if (!result?.success) {
    throw new Error(result?.error || "Failed to load repository");
  }
  return result;
};

contextBridge.exposeInMainWorld("electronAPI", {
  runScript: (scriptPath, options = {}) => {
    if (typeof scriptPath !== "string") {
      throw new Error("Invalid script path");
    }
    return ipcRenderer.invoke("scripts:run", scriptPath, options);
  },
  stopScript: (runId) => {
    return ipcRenderer.invoke("scripts:stop", runId);
  },
  saveScript: (scriptName, scriptContent, options = {}) => {
    return ipcRenderer.invoke("save-script", scriptName, scriptContent, options);
  },
  writeScript: (scriptPath, scriptContent) => {
    return ipcRenderer.invoke("scripts:write", scriptPath, scriptContent);
  },
  createScript: (scriptName, scriptContent = "", options = {}) => {
    return ipcRenderer.invoke("scripts:create", scriptName, scriptContent, options);
  },
  renameScript: (scriptPathOrName, newName) => {
    return ipcRenderer.invoke("scripts:rename", scriptPathOrName, newName);
  },
  deleteScript: (scriptPathOrName) => {
    return ipcRenderer.invoke("scripts:delete", scriptPathOrName);
  },
  duplicateScript: (scriptPathOrName) => {
    return ipcRenderer.invoke("scripts:duplicate", scriptPathOrName);
  },
  validateScript: (scriptPathOrName) => {
    return ipcRenderer.invoke("scripts:validate", scriptPathOrName);
  },
  listScripts: async () => {
    const files = await listScriptsInternal();
    return files.map((file) => file.name);
  },
  listScriptsWithMeta: async () => {
    return listScriptsInternal();
  },
  readScript: async (scriptNameOrPath) => {
    const result = await readScriptInternal(scriptNameOrPath);
    return result.content || "";
  },
  readScriptWithMeta: async (scriptNameOrPath) => {
    return readScriptInternal(scriptNameOrPath);
  },
  listRepo: async () => {
    return listRepoInternal();
  },
  readRepoFile: async (relativeOrAbsolutePath) => {
    const result = await ipcRenderer.invoke("repo:read-file", relativeOrAbsolutePath);
    if (!result?.success) {
      throw new Error(result?.error || "Failed to read repo file");
    }
    return result;
  },
  pickAuditManifest: async () => {
    const result = await ipcRenderer.invoke("audit:pick-manifest");
    if (!result?.success) {
      if (result?.canceled) {
        return result;
      }
      throw new Error(result?.error || "Failed to open manifest");
    }
    return result;
  },
  getWorkspace: () => ipcRenderer.invoke("workspace:get"),
  selectWorkspace: () => ipcRenderer.invoke("workspace:select"),
  startTerminalSession: (scriptPath, options = {}) => ipcRenderer.invoke("terminal:start", scriptPath, options),
  stopTerminalSession: (runId) => ipcRenderer.invoke("terminal:stop", runId),
  restartTerminalSession: (runId) => ipcRenderer.invoke("terminal:restart", runId),
  sendTerminalInput: (runId, input) => ipcRenderer.invoke("terminal:input", runId, input),
  onTerminalEvent: (listener) => {
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on("terminal:event", wrapped);
    return () => {
      ipcRenderer.removeListener("terminal:event", wrapped);
    };
  },
  onRepoEvent: (listener) => {
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on("repo:event", wrapped);
    return () => {
      ipcRenderer.removeListener("repo:event", wrapped);
    };
  },
  exportScript: (scriptPathOrName, scriptContent) => ipcRenderer.invoke("scripts:export", scriptPathOrName, scriptContent),
  openNativeTerminal: (scriptPathOrName) => ipcRenderer.invoke("terminal:open-native", scriptPathOrName),
  getSystemContext: () => ipcRenderer.invoke("system:context"),
});
