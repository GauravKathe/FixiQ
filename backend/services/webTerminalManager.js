const os = require('os');
const path = require('path');
const pty = require('node-pty');

class WebTerminalManager {
  constructor() {
    this.sessions = new Map();
  }

  createSession({ userId, cwd, cols = 120, rows = 32, env = {} }) {
    const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : 'bash');
    const sessionId = `term_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const finalCwd = cwd || process.env.HOME || os.homedir();
    const ptyProcess = pty.spawn(shell, [], {
      name: 'xterm-color',
      cols,
      rows,
      cwd: finalCwd,
      env: {
        ...process.env,
        ...env,
        TERM: 'xterm-256color',
      },
    });

    const session = {
      id: sessionId,
      userId,
      cwd: finalCwd,
      cols,
      rows,
      shell,
      createdAt: new Date().toISOString(),
      pty: ptyProcess,
      history: [],
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  getSession(id) {
    return this.sessions.get(id) || null;
  }

  listSessions() {
    return [...this.sessions.values()].map((session) => ({
      id: session.id,
      userId: session.userId,
      cwd: session.cwd,
      shell: session.shell,
      createdAt: session.createdAt,
      cols: session.cols,
      rows: session.rows,
    }));
  }

  write(id, input) {
    const session = this.getSession(id);
    if (!session) return false;
    session.pty.write(input);
    return true;
  }

  resize(id, cols, rows) {
    const session = this.getSession(id);
    if (!session) return false;
    session.cols = cols;
    session.rows = rows;
    session.pty.resize(cols, rows);
    return true;
  }

  stop(id) {
    const session = this.getSession(id);
    if (!session) return false;
    try {
      session.pty.kill();
    } finally {
      this.sessions.delete(id);
    }
    return true;
  }
}

module.exports = WebTerminalManager;
