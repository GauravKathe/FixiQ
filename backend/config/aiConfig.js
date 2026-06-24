/**
 * Unified AI Configuration System
 * Eliminates environment variable conflicts and provides deterministic configuration
 */

const os = require('os');

const AI_CONFIG = {
  // Primary AI engine selection
  engine: (process.env.AI_ENGINE || 'ollama').toLowerCase(),
  
  // Operation mode
  mode: 'structured',
  
  // Output format
  output: 'json',
  
  // Template version
  template: 'v1',
  
  // Ollama configuration
  ollama: {
    url: process.env.OLLAMA_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'llama3.2:3b', // Use available model
    timeout: parseInt(process.env.OLLAMA_TIMEOUT_MS || '120000', 10), // 2 minutes
    maxRetries: 2
  },
  
  // Gemini configuration
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    model: 'gemini-2.0-flash',
    maxRetries: 2
  },
  
  // Cross-platform configuration
  platform: {
    os: os.platform(),
    arch: os.arch(),
    isWindows: os.platform() === 'win32',
    isMacOS: os.platform() === 'darwin',
    isLinux: os.platform() === 'linux'
  },
  
  // Validation settings
  validation: {
    strict: true,
    maxRetries: 2,
    timeoutMs: 30000
  },
  
  // Rate limiting
  rateLimit: {
    windowMs: 60000, // 1 minute
    max: 10 // requests per minute
  }
};

// Validate configuration
function validateConfig() {
  if (!['ollama', 'gemini'].includes(AI_CONFIG.engine)) {
    throw new Error(`Invalid AI engine: ${AI_CONFIG.engine}. Must be 'ollama' or 'gemini'`);
  }
  
  if (AI_CONFIG.engine === 'gemini' && !AI_CONFIG.gemini.apiKey) {
    throw new Error('GEMINI_API_KEY is required when using Gemini engine');
  }
  
  return true;
}

// Get platform-specific package manager
function getPackageManager() {
  if (AI_CONFIG.platform.isWindows) return 'chocolatey';
  if (AI_CONFIG.platform.isMacOS) return 'brew';
  if (AI_CONFIG.platform.isLinux) return 'apt';
  return 'brew'; // fallback
}

// Get platform-specific shell
function getShell() {
  if (AI_CONFIG.platform.isWindows) return 'powershell';
  return 'bash';
}

module.exports = {
  AI_CONFIG,
  validateConfig,
  getPackageManager,
  getShell
};
