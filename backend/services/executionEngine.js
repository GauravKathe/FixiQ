const { spawn } = require('child_process');
const { validateExecutionPlan, summarizeAffectedPaths } = require('../utils/commandSafetyEngine');
const { getShell } = require('../config/aiConfig');

class ExecutionEngine {
  constructor({ sessionManager, onEvent } = {}) {
    this.sessionManager = sessionManager;
    this.onEvent = onEvent || (() => {});
  }

  preview(plan, systemContext = {}) {
    const safety = validateExecutionPlan(plan, systemContext);
    return {
      title: plan.title,
      description: plan.description,
      riskLevel: plan.riskLevel || 'medium',
      requiresApproval: plan.requiresApproval !== false,
      affectedPaths: summarizeAffectedPaths(plan),
      steps: plan.steps || [],
      safety,
    };
  }

  async executePlan({ sessionId, plan, cwd, elevated = false, environment = process.env }) {
    const steps = Array.isArray(plan.steps) ? plan.steps : [];
    const results = [];

    for (const step of steps) {
      const session = this.sessionManager?.getSession(sessionId);
      if (session?.status === 'cancelled') {
        return { success: false, steps: results, cancelled: true, error: 'Execution cancelled by user' };
      }

      this._emit(sessionId, { type: 'step_started', stepId: step.id, title: step.title });
      const result = await this._runCommand(step.command, cwd, {
        ...environment,
        UNIFIX_ELEVATED_REQUESTED: elevated ? '1' : environment.UNIFIX_ELEVATED_REQUESTED || '0',
      });
      results.push({ ...step, result });

      this._emit(sessionId, {
        type: 'step_finished',
        stepId: step.id,
        success: result.success,
        stdout: result.stdout,
        stderr: result.stderr,
      });

      if (!result.success) {
        const status = result.cancelled ? 'cancelled' : 'failed';
        this.sessionManager?.updateSession(sessionId, { status, lastFailure: { step, result } });
        return { success: false, steps: results, failedStep: step, error: result.stderr || result.stdout };
      }
    }

    this.sessionManager?.updateSession(sessionId, { status: 'completed' });
    return { success: true, steps: results };
  }

  async suggestRecovery({ failedStep, stderr }) {
    const retryCommand = failedStep.rollbackCommand || '';
    return {
      title: `Recovery for ${failedStep.title || failedStep.id}`,
      description: 'Auto-generated recovery plan from execution failure',
      riskLevel: 'medium',
      requiresApproval: true,
      steps: retryCommand
        ? [{
            id: `${failedStep.id || 'step'}_rollback`,
            title: 'Rollback previous change',
            command: retryCommand,
            expectedOutcome: 'Rollback executed',
            rollbackCommand: '',
            risk: 'medium',
          }]
        : [],
      stderr,
    };
  }

  _emit(sessionId, event) {
    this.sessionManager?.appendLog(sessionId, event);
    this.onEvent({ sessionId, ...event });
  }

  _runCommand(command, cwd, environment) {
    return new Promise((resolve) => {
      const shell = getShell();
      const args = shell.includes('powershell') ? ['-Command', command] : ['-c', command];
      const child = spawn(shell, args, {
        cwd: cwd || process.cwd(),
        env: environment,
        stdio: 'pipe',
      });
      const sessionId = environment.UNIFIX_SESSION_ID;
      if (sessionId) {
        this.sessionManager?.attachProcess(sessionId, child);
      }

      let stdout = '';
      let stderr = '';
      let wasKilled = false;

      child.stdout.on('data', (data) => {
        const chunk = data.toString();
        stdout += chunk;
        if (sessionId) {
          this._emit(sessionId, { type: 'stdout', level: 'info', data: chunk });
        }
      });

      child.stderr.on('data', (data) => {
        const chunk = data.toString();
        stderr += chunk;
        if (sessionId) {
          this._emit(sessionId, { type: 'stderr', level: 'error', data: chunk });
        }
      });

      child.on('exit', (_code, signal) => {
        if (signal) {
          wasKilled = true;
        }
      });

      child.on('close', (code) => {
        if (sessionId) {
          this.sessionManager?.clearProcess(sessionId);
        }
        resolve({
          success: code === 0 && !wasKilled,
          exitCode: code,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          cancelled: wasKilled,
        });
      });

      child.on('error', (error) => {
        if (sessionId) {
          this.sessionManager?.clearProcess(sessionId);
        }
        resolve({
          success: false,
          exitCode: 1,
          stdout: stdout.trim(),
          stderr: error.message,
        });
      });
    });
  }
}

module.exports = ExecutionEngine;
