const SessionManager = require('./sessionManager');
const ExecutionEngine = require('./executionEngine');

const sessionManager = new SessionManager();
const executionEngine = new ExecutionEngine({ sessionManager });

module.exports = {
  sessionManager,
  executionEngine,
};
