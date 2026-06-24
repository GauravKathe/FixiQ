const UnifiedTemplateSystem = require('../backend/utils/UnifiedTemplateSystem');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const system = new UnifiedTemplateSystem();
system.platform = { isWindows: true, isMacOS: false, isLinux: false };

const languages = [
  { name: 'python', alias: 'python' }
];

async function runTests() {
  console.log("=== Starting AI Lab Script Generation & Execution Tests for Windows ===\n");

  for (const lang of languages) {
    console.log(`\n--- Testing Language: ${lang.alias.toUpperCase()} ---`);
    
    const generatedScriptContent = system.mapAction('INSTALL_TOOL', { name: lang.name });
    const scriptPath = path.join(__dirname, `test_${lang.name}_install.ps1`);
    fs.writeFileSync(scriptPath, generatedScriptContent);
    
    console.log(`[GENERATED SCRIPT] -> ${scriptPath}`);

    console.log(`[EXECUTING SCRIPT] Testing execution engine for ${lang.alias}...`);
    try {
      const output = execSync(`powershell -ExecutionPolicy Bypass -File "${scriptPath}"`, { stdio: 'pipe' });
      console.log(`[SUCCESS] Script executed properly for ${lang.alias}.`);
      console.log(`Output snippet: ${output.toString().substring(0, 500)}...`);
    } catch (err) {
      console.error(`[ERROR] Script execution failed for ${lang.alias}.`);
      console.error(`Status: ${err.status}`);
      console.error(`Output: ${err.stdout ? err.stdout.toString() : err.message}`);
    }
    
    console.log(`--- Finished Testing ${lang.alias.toUpperCase()} ---\n`);
  }
}

runTests().catch(console.error);
