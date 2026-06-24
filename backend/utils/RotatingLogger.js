/**
 * Rotating Logger System
 * Prevents log file bloat and manages disk space
 */

const fs = require('fs');
const path = require('path');

class RotatingLogger {
  constructor(logDir, options = {}) {
    this.logDir = logDir;
    this.maxFileSize = options.maxFileSize || 10 * 1024 * 1024; // 10MB
    this.maxFiles = options.maxFiles || 5;
    this.currentLogFile = path.join(logDir, 'ai.log');
    
    // Ensure log directory exists
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
  }

  log(level, message, metadata = {}) {
    const timestamp = new Date().toISOString();
    const logEntry = {
      timestamp,
      level,
      message,
      ...metadata
    };

    const logLine = JSON.stringify(logEntry) + '\n';
    
    // Check if rotation is needed
    this._rotateIfNeeded();
    
    // Write log entry
    fs.appendFileSync(this.currentLogFile, logLine);
  }

  info(message, metadata) {
    this.log('INFO', message, metadata);
  }

  warn(message, metadata) {
    this.log('WARN', message, metadata);
  }

  error(message, metadata) {
    this.log('ERROR', message, metadata);
  }

  debug(message, metadata) {
    this.log('DEBUG', message, metadata);
  }

  _rotateIfNeeded() {
    try {
      if (!fs.existsSync(this.currentLogFile)) {
        return;
      }

      const stats = fs.statSync(this.currentLogFile);
      
      if (stats.size >= this.maxFileSize) {
        // Rotate files
        for (let i = this.maxFiles - 1; i > 0; i--) {
          const oldFile = path.join(this.logDir, `ai.${i}.log`);
          const newFile = path.join(this.logDir, `ai.${i + 1}.log`);
          
          if (fs.existsSync(oldFile)) {
            if (i === this.maxFiles - 1) {
              // Delete the oldest file
              fs.unlinkSync(oldFile);
            } else {
              // Move to next number
              fs.renameSync(oldFile, newFile);
            }
          }
        }
        
        // Move current log to .1.log
        const rotatedFile = path.join(this.logDir, 'ai.1.log');
        fs.renameSync(this.currentLogFile, rotatedFile);
      }
    } catch (error) {
      console.error('Log rotation failed:', error);
    }
  }
}

module.exports = RotatingLogger;
