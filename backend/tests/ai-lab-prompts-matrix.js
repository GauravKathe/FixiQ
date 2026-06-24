/**
 * Matrix test: AI Lab / POST /generate for all agreed QA prompts.
 * - Asserts HTTP 200 and non-empty script for each.
 * - Runs syntax-only checks (bash -n, py_compile, node --check) — does NOT execute script logic.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// When Ollama is enabled via .env, cap per-request wait so the matrix does not hang indefinitely.
if (!process.env.OLLAMA_TIMEOUT_MS) {
  process.env.OLLAMA_TIMEOUT_MS = '120000';
}

const aiRoutes = require('../routes/ai');

function findRouteHandler(router, method, routePath) {
  const httpMethod = method.toLowerCase();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    if (layer.route.path !== routePath) continue;
    if (!layer.route.methods || !layer.route.methods[httpMethod]) continue;
    const routeLayer = layer.route.stack.find((s) => typeof s.handle === 'function');
    if (routeLayer) return routeLayer.handle;
  }
  return null;
}

async function invokeGenerate(body) {
  const handler = findRouteHandler(aiRoutes, 'post', '/generate');
  assert(handler, 'Expected POST /generate route handler');

  let statusCode = 200;
  return new Promise((resolve, reject) => {
    const req = { body };
    const res = {
      status(code) {
        statusCode = code;
        return res;
      },
      json(payload) {
        resolve({ statusCode, payload });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

const PROMPTS = [
  { id: 'A1', group: 'known', prompt: 'install python 3.11' },
  { id: 'A2', group: 'known', prompt: 'setup python 3.12 on my machine' },
  { id: 'A3', group: 'known', prompt: 'install mongodb' },
  { id: 'A4', group: 'known', prompt: 'what is my python version' },
  { id: 'B5', group: 'language', prompt: 'Write a bash script that prints disk usage for the current directory' },
  { id: 'B6', group: 'language', prompt: 'Write a python script that prints the OS name and Python version' },
  { id: 'B7', group: 'language', prompt: 'Write a node script that lists files in the current directory' },
  { id: 'B8', group: 'language', prompt: 'Create a shell script to check if Docker is installed and running' },
  { id: 'C9', group: 'standard', prompt: 'Professional enterprise script to install and start nginx on Ubuntu' },
  { id: 'C10', group: 'standard', prompt: 'Comprehensive cross-platform script to free disk cache safely' },
  {
    id: 'D11',
    group: 'ailab_suggestion',
    prompt: "Set up a secure Nginx reverse proxy with automated SSL via Let's Encrypt on Ubuntu 22.04",
  },
  {
    id: 'D12',
    group: 'ailab_suggestion',
    prompt: 'Create a hardened Node.js API server with rate limiting, CORS, and input validation',
  },
  {
    id: 'D13',
    group: 'ailab_suggestion',
    prompt: 'Generate a Dockerfile and docker-compose setup for a production-ready Node.js application',
  },
  {
    id: 'D14',
    group: 'ailab_suggestion',
    prompt: 'Configure Prometheus, Grafana, and AlertManager for server monitoring',
  },
  { id: 'E15', group: 'edge', prompt: 'ok' },
  {
    id: 'E16',
    group: 'edge',
    prompt:
      'Here are 400 lines of logs; fix the root cause:\n' +
      Array.from({ length: 80 }, (_, i) => `[${i}] ERR timeout connecting to upstream=10.0.${i % 255}.1:443`).join('\n'),
  },
  { id: 'E17', group: 'edge', prompt: 'Generate a powershell script to list services' },
];

function extFromPayload(payload) {
  const { fileName = '', extension = '' } = payload;
  if (extension) return extension.startsWith('.') ? extension : `.${extension}`;
  return path.extname(fileName) || '';
}

function syntaxCheck(script, ext) {
  const tmpDir = path.join(__dirname, '.ai-lab-matrix-tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  const lower = (ext || '').toLowerCase();
  if (lower === '.sh' || script.trimStart().startsWith('#!/bin/') || script.trimStart().startsWith('#!/usr/bin/env bash')) {
    const filePath = path.join(tmpDir, `snippet-${Date.now()}.sh`);
    fs.writeFileSync(filePath, script, 'utf8');
    const r = spawnSync('bash', ['-n', filePath], { encoding: 'utf8' });
    if (r.status !== 0) {
      return { ok: false, tool: 'bash -n', stderr: (r.stderr || '') + (r.stdout || '') };
    }
    return { ok: true, tool: 'bash -n' };
  }

  if (lower === '.py' || script.includes('#!/usr/bin/env python')) {
    const filePath = path.join(tmpDir, `snippet-${Date.now()}.py`);
    fs.writeFileSync(filePath, script, 'utf8');
    const r = spawnSync('python3', ['-m', 'py_compile', filePath], { encoding: 'utf8' });
    if (r.status !== 0) {
      return { ok: false, tool: 'python3 -m py_compile', stderr: (r.stderr || '') + (r.stdout || '') };
    }
    return { ok: true, tool: 'python3 -m py_compile' };
  }

  if (lower === '.js' || script.trimStart().startsWith('#!/usr/bin/env node')) {
    const filePath = path.join(tmpDir, `snippet-${Date.now()}.js`);
    fs.writeFileSync(filePath, script, 'utf8');
    const r = spawnSync('node', ['--check', filePath], { encoding: 'utf8' });
    if (r.status !== 0) {
      return { ok: false, tool: 'node --check', stderr: (r.stderr || '') + (r.stdout || '') };
    }
    return { ok: true, tool: 'node --check' };
  }

  return { ok: true, tool: 'skip', note: `no syntax rule for ext "${lower}"` };
}

async function main() {
  const rows = [];
  let failed = 0;

  for (const item of PROMPTS) {
    const row = { ...item, http: null, chars: 0, ext: '', syntax: null, error: null };
    try {
      const { statusCode, payload } = await invokeGenerate({ prompt: item.prompt });
      row.http = statusCode;
      if (statusCode !== 200) {
        row.error = payload?.error || JSON.stringify(payload);
        failed += 1;
        rows.push(row);
        continue;
      }
      const script = payload?.script;
      if (typeof script !== 'string' || script.length < 20) {
        row.error = 'missing or trivial script';
        failed += 1;
        rows.push(row);
        continue;
      }
      row.chars = script.length;
      row.ext = extFromPayload(payload);
      row.syntax = syntaxCheck(script, row.ext);
      if (!row.syntax.ok) {
        row.error = `${row.syntax.tool} failed`;
        failed += 1;
      }
    } catch (e) {
      row.error = e.message;
      failed += 1;
    }
    rows.push(row);
  }

  console.log('\n=== AI Lab prompt matrix ===\n');
  for (const r of rows) {
    const syn = r.syntax ? (r.syntax.ok ? `syntax:${r.syntax.tool}` : `SYNTAX_FAIL:${r.syntax.tool}`) : '';
    const err = r.error ? ` ERROR:${r.error}` : '';
    const stderr = r.syntax && !r.syntax.ok && r.syntax.stderr ? `\n    ${String(r.syntax.stderr).trim().slice(0, 200)}` : '';
    console.log(`${r.id} [${r.group}] http=${r.http} ext=${r.ext || '?'} chars=${r.chars} ${syn}${err}${stderr}`);
  }

  console.log(`\nSummary: ${PROMPTS.length - failed}/${PROMPTS.length} passed (200 + body + syntax when applicable)\n`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
