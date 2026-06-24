const assert = require('assert');
const SessionManager = require('../services/sessionManager');
const ExecutionEngine = require('../services/executionEngine');

async function main() {
  const sessionManager = new SessionManager();
  const engine = new ExecutionEngine({ sessionManager });

  const failingPlan = {
    title: 'Failing plan',
    description: 'Plan that fails intentionally',
    riskLevel: 'medium',
    requiresApproval: true,
    steps: [
      {
        id: 'step_1',
        title: 'Failing command',
        command: 'exit 1',
        expectedOutcome: 'Should fail',
        rollbackCommand: 'echo rollback',
        risk: 'medium',
      },
    ],
  };

  const session = sessionManager.createSession({ plan: failingPlan, status: 'running' });
  const result = await engine.executePlan({ sessionId: session.id, plan: failingPlan, cwd: process.cwd() });

  assert.strictEqual(result.success, false, 'Expected failing execution');
  const recoveryPlan = await engine.suggestRecovery({
    failedStep: result.failedStep,
    stderr: result.error,
  });

  assert(Array.isArray(recoveryPlan.steps), 'Expected recovery steps array');
  assert.strictEqual(recoveryPlan.steps[0].command, 'echo rollback', 'Expected rollback command in recovery plan');

  console.log('Recovery loop test passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
