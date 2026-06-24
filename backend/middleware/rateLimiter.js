/**
 * Rate Limiting Middleware
 * Prevents API abuse and manages resource usage
 */

const rateLimit = require('express-rate-limit');
const { AI_CONFIG } = require('../config/aiConfig');

// General API rate limiting
const generalLimiter = rateLimit({
  windowMs: AI_CONFIG.rateLimit.windowMs,
  max: AI_CONFIG.rateLimit.max,
  message: {
    error: 'Too many requests',
    message: `Rate limit exceeded. Maximum ${AI_CONFIG.rateLimit.max} requests per ${AI_CONFIG.rateLimit.windowMs / 1000} seconds.`
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// AI-specific rate limiting (development-friendly)
const aiLimiter = rateLimit({
  windowMs: AI_CONFIG.rateLimit.windowMs,
  max: process.env.NODE_ENV === 'development' ? 100 : 20,
  message: {
    error: 'AI rate limit exceeded',
    message: 'Too many AI generation requests. Please wait before trying again.'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Heavy operations rate limiting (script execution, file operations)
const heavyLimiter = rateLimit({
  windowMs: AI_CONFIG.rateLimit.windowMs * 2, // 2 minutes
  max: 3, // 3 heavy operations per 2 minutes
  message: {
    error: 'Heavy operation rate limit exceeded',
    message: 'Too many heavy operations. Please wait before trying again.'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  generalLimiter,
  aiLimiter,
  heavyLimiter
};
