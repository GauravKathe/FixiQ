const express = require("express");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const router = express.Router();

// Standardized GENERATED_DIR pointing to root scripts folder
const GENERATED_DIR = path.join(__dirname, "../../scripts");

// Get all scripts or filter by category
router.get("/", async (req, res) => {
  try {
    const { category } = req.query;
    let fsScripts = [];
    if (fs.existsSync(GENERATED_DIR)) {
      fsScripts = fs.readdirSync(GENERATED_DIR)
        .filter((file) => /\.(sh|py|js|ts|ps1|bat)$/i.test(file))
        .map((file) => {
          const filePath = path.join(GENERATED_DIR, file);
          const stat = fs.statSync(filePath);
          return {
            id: file,
            name: file,
            language: file?.endsWith(".py") ? "python" : file?.endsWith(".js") ? "javascript" : "shell",
            extension: path.extname(file),
            createdAt: stat.birthtime,
            updatedAt: stat.mtime,
            storagePath: filePath,
            source: "filesystem",
            content: "",
          };
        });
    }

    const scriptMap = new Map();
    fsScripts.forEach(s => scriptMap.set(s.name, s));

    const combinedScripts = Array.from(scriptMap.values()).sort((a, b) => 
      new Date(b.createdAt) - new Date(a.createdAt)
    );

    res.json(combinedScripts);
  } catch (error) {
    console.error("Script list error:", error);
    res.status(500).json({ error: "Failed to fetch scripts" });
  }
});

// Execute a script by ID
router.post("/execute/:id", async (req, res) => {
  try {
    const { id } = req.params;
    let scriptPath = "";
    let language = "shell";

    // Logic for filesystem fallback if id is a filename
    scriptPath = path.join(GENERATED_DIR, id);
    if (id.endsWith(".py")) language = "python";
    else if (id.endsWith(".js")) language = "javascript";

    // SELF-HEALING PATH RESOLUTION (V4)
    if (scriptPath && !fs.existsSync(scriptPath)) {
      const filename = path.basename(scriptPath);
      const repairPath = path.join(GENERATED_DIR, filename);
      if (fs.existsSync(repairPath)) {
        console.log(`[V4 EXECUTOR] Self-healing path: ${scriptPath} -> ${repairPath}`);
        scriptPath = repairPath;
      }
    }

    if (!scriptPath || !fs.existsSync(scriptPath)) {
      return res.status(404).json({ 
        error: "Script file not found", 
        path: scriptPath,
        msg: "The file was moved or deleted. Please try generating a new plan."
      });
    }

    // Ensure it's executable
    if (language === "shell") {
      fs.chmodSync(scriptPath, "755");
    }

    let command = "";
    let args = [];

    switch (language) {
      case "python":
        command = "python3";
        args = [scriptPath];
        break;
      case "javascript":
        command = "node";
        args = [scriptPath];
        break;
      default:
        command = "bash";
        args = [scriptPath];
    }

    console.log(`Executing: ${command} ${args.join(" ")}`);

    // Enhance environment with common paths (including Homebrew for M1/M2/M3)
    const env = { 
      ...process.env, 
      PATH: `/opt/homebrew/bin:${process.env.PATH}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`
    };

    // Use projects folder as default CWD for isolation
    const PROJECT_WORK_DIR = path.join(__dirname, "../../projects");
    if (!fs.existsSync(PROJECT_WORK_DIR)) fs.mkdirSync(PROJECT_WORK_DIR, { recursive: true });

    const scriptProcess = spawn(command, args, { 
      env,
      cwd: PROJECT_WORK_DIR 
    });
    let output = "";
    let errorOutput = "";

    scriptProcess.stdout.on("data", (data) => {
        output += data.toString();
        // For automated testing, we might want to kill if it hangs on a prompt
        if (output.includes("(y/N)") || output.includes("[y/N]") || output.includes("Do you want to continue?")) {
            scriptProcess.stdin.write("y\n");
        }
    });

    scriptProcess.stderr.on("data", (data) => {
        errorOutput += data.toString();
    });

    // Timeout execution after 5 minutes for safety (Hardened for DevOps V4 tasks)
    const timeout = setTimeout(() => {
        scriptProcess.kill();
    }, 300000);

    scriptProcess.on("close", (code) => {
      clearTimeout(timeout);
      res.json({
        success: code === 0,
        code,
        output,
        error: errorOutput,
      });
    });
  } catch (err) {
    console.error("Execution error:", err);
    res.status(500).json({ error: err.message || "Execution failed" });
  }
});

// Serve the cleanop.sh script as a downloadable file
router.get("/download/cleanop", (req, res) => {
  const scriptPath = path.join(__dirname, "../shell_scripts/cleanop.sh");
  res.download(scriptPath, "cleanop.sh", (err) => {
    if (err) {
      console.error("Error downloading cleanop script:", err);
      if (!res.headersSent) {
        const statusCode = err.statusCode || (err.code === "ENOENT" ? 404 : 500);
        res.status(statusCode).send(statusCode === 404 ? "Requested script was not found." : "Failed to download the script.");
      }
    }
  });
});

router.get("/download/:fileName", (req, res) => {
  const safeName = path.basename(req.params.fileName);
  const filePath = path.join(GENERATED_DIR, safeName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "File not found" });
  }

  return res.download(filePath, safeName);
});

// Delete all scripts
router.delete("/", async (req, res) => {
  try {

    // 2. Clear filesystem
    if (fs.existsSync(GENERATED_DIR)) {
      const files = fs.readdirSync(GENERATED_DIR);
      for (const file of files) {
        if (file === ".gitkeep" || file === "README.md") continue;
        const filePath = path.join(GENERATED_DIR, file);
        try {
          fs.rmSync(filePath, { recursive: true, force: true });
        } catch (rmError) {
          console.warn(`Failed to remove ${filePath}:`, rmError.message);
        }
      }
    }

    res.json({ success: true, message: "All scripts deleted successfully" });
  } catch (error) {
    console.error("Bulk delete error:", error);
    res.status(500).json({ error: "Failed to delete all scripts" });
  }
});

module.exports = router;
