class SessionManager {
  constructor() {
    this.sessions = new Map();
    this.processes = new Map();
    this.subscribers = new Map();
    this.observers = new Set();
  }

  createSession(payload = {}) {
    const id = `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const session = {
      id,
      status: 'planned',
      createdAt: new Date().toISOString(),
      executionLog: [],
      retries: [],
      ...payload,
    };
    this.sessions.set(id, session);
    this.publish(id, { type: 'session_created', session });
    return session;
  }

  getSession(id) {
    return this.sessions.get(id) || null;
  }

  updateSession(id, patch = {}) {
    const current = this.getSession(id);
    if (!current) return null;
    const next = { ...current, ...patch };
    this.sessions.set(id, next);
    this.publish(id, { type: 'session_updated', session: next });
    return next;
  }

  appendLog(id, event) {
    const current = this.getSession(id);
    if (!current) return null;
    const entry = {
      timestamp: new Date().toISOString(),
      ...event,
    };
    current.executionLog.push(entry);
    this.sessions.set(id, current);
    this.publish(id, { type: 'session_log', event: entry, session: current });
    return current;
  }

  listSessions() {
    return [...this.sessions.values()];
  }

  attachProcess(id, child) {
    if (!child) return;
    this.processes.set(id, child);
  }

  getProcess(id) {
    return this.processes.get(id) || null;
  }

  clearProcess(id) {
    this.processes.delete(id);
  }

  cancelSession(id) {
    const child = this.getProcess(id);
    if (!child) return false;
    try {
      child.kill('SIGTERM');
      return true;
    } catch (_error) {
      return false;
    }
  }

  subscribe(id, callback) {
    const set = this.subscribers.get(id) || new Set();
    set.add(callback);
    this.subscribers.set(id, set);
    return () => {
      const current = this.subscribers.get(id);
      if (!current) return;
      current.delete(callback);
      if (current.size === 0) {
        this.subscribers.delete(id);
      }
    };
  }

  publish(id, payload) {
    const set = this.subscribers.get(id);
    if (!set) return;
    for (const callback of set) {
      try {
        callback(payload);
      } catch (_error) {
        // Ignore subscriber callback failures
      }
    }
    for (const observer of this.observers) {
      try {
        observer(id, payload);
      } catch (_error) {
        // Ignore observer failures
      }
    }
  }

  observe(callback) {
    this.observers.add(callback);
    return () => {
      this.observers.delete(callback);
    };
  }
}

module.exports = SessionManager;
