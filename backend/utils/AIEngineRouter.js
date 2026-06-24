/**
 * Deterministic AI Engine Router
 * Eliminates race conditions and provides reliable AI engine selection
 */

const axios = require('axios');
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { AI_CONFIG } = require('../config/aiConfig');

class AIEngineRouter {
  constructor() {
    this.healthStatus = {
      ollama: 'unknown',
      gemini: 'unknown'
    };
    this.lastHealthCheck = 0;
    this.healthCheckInterval = 30000; // 30 seconds
  }

  async healthCheck() {
    const now = Date.now();
    if (now - this.lastHealthCheck < this.healthCheckInterval) {
      return this.healthStatus;
    }

    // Check Ollama
    try {
      const response = await axios.get(`${AI_CONFIG.ollama.url}/api/tags`, {
        timeout: 5000
      });
      this.healthStatus.ollama = response.status === 200 ? 'healthy' : 'unhealthy';
    } catch (error) {
      this.healthStatus.ollama = 'unhealthy';
    }

    // Check Gemini
    if (AI_CONFIG.gemini.apiKey) {
      try {
        const genAI = new GoogleGenerativeAI(AI_CONFIG.gemini.apiKey);
        const model = genAI.getGenerativeModel({ model: AI_CONFIG.gemini.model });
        await model.generateContent('health check');
        this.healthStatus.gemini = 'healthy';
      } catch (error) {
        this.healthStatus.gemini = 'unhealthy';
      }
    } else {
      this.healthStatus.gemini = 'no_config';
    }

    this.lastHealthCheck = now;
    return this.healthStatus;
  }

  async generate(prompt, options = {}) {
    const health = await this.healthCheck();
    const maxRetries = options.maxRetries || AI_CONFIG.validation.maxRetries;
    
    let lastError = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        // Try primary engine first
        if (AI_CONFIG.engine === 'ollama' && health.ollama === 'healthy') {
          const result = await this._callOllama(prompt, options);
          const validated = this._validateResponse(result);
          if (validated.valid) {
            return { success: true, data: validated.data, steps: validated.steps, engine: 'ollama' };
          }
        }

        // Fallback to Gemini
        if (health.gemini === 'healthy') {
          const result = await this._callGemini(prompt, options);
          const validated = this._validateResponse(result);
          if (validated.valid) {
            return { success: true, data: validated.data, steps: validated.steps, engine: 'gemini' };
          }
        }

        // Try secondary engine if primary failed
        if (AI_CONFIG.engine === 'gemini' && health.ollama === 'healthy') {
          const result = await this._callOllama(prompt, options);
          const validated = this._validateResponse(result);
          if (validated.valid) {
            return { success: true, data: validated.data, steps: validated.steps, engine: 'ollama' };
          }
        }

        throw new Error('All engines failed validation');

      } catch (error) {
        lastError = error;
        console.warn(`AI Engine attempt ${attempt + 1} failed:`, error.message);
        
        // Wait before retry
        if (attempt < maxRetries - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
        }
      }
    }

    return { 
      success: false, 
      error: lastError?.message || 'All AI engines failed',
      engines: health 
    };
  }

  async _callOllama(prompt, options = {}) {
    const response = await axios.post(
      `${AI_CONFIG.ollama.url}/api/generate`,
      {
        model: AI_CONFIG.ollama.model,
        prompt: prompt,
        stream: false,
        options: {
          temperature: options.temperature || 0.1,
          top_p: options.top_p || 0.8
        }
      },
      { timeout: AI_CONFIG.ollama.timeout }
    );
    return response.data.response.trim();
  }

  async _callGemini(prompt, options = {}) {
    const genAI = new GoogleGenerativeAI(AI_CONFIG.gemini.apiKey);
    const model = genAI.getGenerativeModel({ 
      model: AI_CONFIG.gemini.model,
      generationConfig: { 
        response_mime_type: "application/json",
        temperature: options.temperature || 0.1
      }
    });
    
    const result = await model.generateContent(prompt);
    return result.response.text().trim();
  }

  _validateResponse(response) {
    try {
      console.log('[AI ROUTER] Raw response:', response);
      
      // Remove markdown fences if present
      const cleaned = response.replace(/```json\n?|```/g, '').trim();
      console.log('[AI ROUTER] Cleaned response:', cleaned);

      const normalizedSteps = this._extractSteps(cleaned);
      if (normalizedSteps.length > 0) {
        console.log('[AI ROUTER] Validation successful with steps:', normalizedSteps);
        return { valid: true, data: normalizedSteps[0], steps: normalizedSteps };
      }

      console.log('[AI ROUTER] Invalid format - missing required fields');
      return { valid: false, error: 'Invalid format. Expected action JSON or a plan array.' };
      
    } catch (error) {
      console.log('[AI ROUTER] Validation error:', error.message);
      return { valid: false, error: `JSON parsing failed: ${error.message}` };
    }
  }

  _extractSteps(cleaned) {
    const parsed = JSON.parse(cleaned);
    console.log('[AI ROUTER] Parsed JSON:', parsed);

    // New V4 JSON Compiler schema support
    if (parsed.steps && Array.isArray(parsed.steps)) {
        return parsed.steps.map(step => this._normalizeStep(step)).filter(Boolean);
    }

    if (Array.isArray(parsed)) {
      return parsed.map((step) => this._normalizeStep(step)).filter(Boolean);
    }

    if (parsed.plan && Array.isArray(parsed.plan)) {
      console.log('[AI ROUTER] Valid plan format detected');
      return parsed.plan.map((step) => this._normalizeStep(step)).filter(Boolean);
    }

    const normalizedSingle = this._normalizeStep(parsed);
    return normalizedSingle ? [normalizedSingle] : [];
  }

  _normalizeStep(step) {
    if (!step || typeof step !== 'object') {
      return null;
    }

    // Support new JSON schema: { command, description }
    if (step.command && typeof step.command === 'string') {
        return { 
            name: step.description || 'Command', 
            payload: { command: step.command },
            command: step.command,
            description: step.description
        };
    }

    if (step.name && step.payload && typeof step.name === 'string' && typeof step.payload === 'object') {
      return { name: step.name, payload: step.payload };
    }

    if (step.action && step.payload && typeof step.action === 'string' && typeof step.payload === 'object') {
      return { name: step.action, payload: step.payload };
    }

    return null;
  }
}

module.exports = AIEngineRouter;
