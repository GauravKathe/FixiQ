const fs = require("fs");
const path = require("path");

const TEXT_FILE_EXTENSIONS = new Set([
  ".sh", ".py", ".js", ".ts", ".tsx", ".jsx", ".json", ".md", ".txt",
  ".yml", ".yaml", ".env", ".toml", ".xml", ".html", ".css", ".scss",
  ".sql", ".cfg", ".ini", ".log",
]);

const sortEntries = (entries) => {
  return entries.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === "folder" ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
};

const isTextFile = (filePath) => {
  return TEXT_FILE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
};

const safeRelativePath = (rootDir, targetPath) => {
  const relativePath = path.relative(rootDir, targetPath);
  return relativePath === "" ? "." : relativePath.split(path.sep).join("/");
};

const buildEntry = (absolutePath, rootDir) => {
  const stat = fs.statSync(absolutePath);
  const relativePath = safeRelativePath(rootDir, absolutePath);

  if (stat.isDirectory()) {
    const children = sortEntries(
      fs.readdirSync(absolutePath, { withFileTypes: true }).map((dirent) => {
        return buildEntry(path.join(absolutePath, dirent.name), rootDir);
      })
    );

    return {
      id: relativePath,
      name: path.basename(absolutePath),
      path: relativePath,
      absolutePath,
      type: "folder",
      createdAt: stat.birthtime,
      updatedAt: stat.mtime,
      children,
    };
  }

  return {
    id: relativePath,
    name: path.basename(absolutePath),
    path: relativePath,
    absolutePath,
    type: "file",
    extension: path.extname(absolutePath),
    size: stat.size,
    createdAt: stat.birthtime,
    updatedAt: stat.mtime,
    isText: isTextFile(absolutePath),
  };
};

const listWorkspaceTree = (workspaceDir) => {
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
  }

  const children = sortEntries(
    fs.readdirSync(workspaceDir, { withFileTypes: true }).map((dirent) => {
      return buildEntry(path.join(workspaceDir, dirent.name), workspaceDir);
    })
  );

  return {
    id: ".",
    name: path.basename(workspaceDir),
    path: ".",
    absolutePath: workspaceDir,
    type: "folder",
    children,
  };
};

const resolveWorkspacePath = (workspaceDir, relativeOrAbsolutePath) => {
  if (!relativeOrAbsolutePath || relativeOrAbsolutePath === ".") {
    return workspaceDir;
  }

  const candidate = path.isAbsolute(relativeOrAbsolutePath)
    ? relativeOrAbsolutePath
    : path.join(workspaceDir, relativeOrAbsolutePath);

  const normalizedWorkspace = path.resolve(workspaceDir);
  const normalizedCandidate = path.resolve(candidate);

  if (!normalizedCandidate.startsWith(normalizedWorkspace)) {
    throw new Error("Blocked: path is outside the workspace");
  }

  return normalizedCandidate;
};

const readWorkspaceFile = (workspaceDir, relativeOrAbsolutePath) => {
  const absolutePath = resolveWorkspacePath(workspaceDir, relativeOrAbsolutePath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error("File not found");
  }

  const stat = fs.statSync(absolutePath);
  if (stat.isDirectory()) {
    throw new Error("Cannot preview a folder");
  }

  const content = fs.readFileSync(absolutePath, "utf-8");
  return {
    content,
    meta: buildEntry(absolutePath, workspaceDir),
  };
};

module.exports = {
  listWorkspaceTree,
  readWorkspaceFile,
  resolveWorkspacePath,
};
