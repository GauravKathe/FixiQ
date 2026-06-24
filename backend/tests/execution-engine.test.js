const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SessionManager = require('../services/sessionManager');
const ExecutionEngine = require('../services/executionEngine');

async function main() {
  const sessionManager = new SessionManager();
  const engine = new ExecutionEngine({ sessionManager });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unifix-execution-engine-'));
  const outputFile = path.join(tmpDir, 'hello.txt');

  const plan = {
    title: 'Create file',
    description: 'Create a hello file',
    riskLevel: 'low',
    requiresApproval: true,
    steps: [
      {
        id: 'step_1',
        title: 'Write file',
        command: `mkdir -p "${tmpDir}" && printf '%s' 'world' > "${outputFile}"`,
        expectedOutcome: 'File created',
        rollbackCommand: `rm -f "${outputFile}"`,
        risk: 'low',
      },
    ],
  };

  const preview = engine.preview(plan, { os: 'darwin', packageManagers: ['brew'] });
  assert.strictEqual(preview.safety.valid, true, 'Expected preview safety pass');

  const session = sessionManager.createSession({ plan, status: 'awaiting_approval' });
  const result = await engine.executePlan({ sessionId: session.id, plan, cwd: tmpDir });

  assert.strictEqual(result.success, true, 'Expected execution success');
  assert(fs.existsSync(outputFile), 'Expected output file to exist');
  assert.strictEqual(fs.readFileSync(outputFile, 'utf8'), 'world', 'Expected output file contents');
  assert.strictEqual(sessionManager.getSession(session.id).status, 'completed', 'Expected session completed');

  console.log('Execution engine test passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
