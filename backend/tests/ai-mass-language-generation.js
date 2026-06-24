const assert = require('assert');
const fs = require('fs');
const path = require('path');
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

async function invokeGenerate(prompt) {
  const handler = findRouteHandler(aiRoutes, 'post', '/generate');
  assert(handler, 'Expected POST /generate route handler');

  let statusCode = 200;
  return new Promise((resolve, reject) => {
    const req = { body: { prompt } };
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

async function main() {
  const languages = [
    'python', 'python@3.11', 'node', 'deno', 'bun', 'java', 'openjdk', 
    'scala', 'kotlin', 'groovy', 'go', 'rust', 'swift', 'ruby', 'php', 
    'perl', 'lua', 'r', 'julia', 'zig', 'nim', 'crystal', 'haskell-stack', 
    'ghc', 'ocaml', 'elixir', 'erlang', 'dart', 'clojure'
  ];

  console.log(`Starting mass language generation test for ${languages.length} targets...`);

  const outDir = path.join(__dirname, '..', 'generated-projects', 'scripts', 'mass-test');
  fs.mkdirSync(outDir, { recursive: true });

  const promises = languages.map(async (lang) => {
    console.log(`Generating script for: install ${lang}`);
    const prompt = `install ${lang} on macOS`;
    
    // Invoke AI generation endpoint
    const { statusCode, payload } = await invokeGenerate(prompt);
    
    assert.strictEqual(statusCode, 200, `Expected 200 response for ${lang}`);
    assert(payload, `Expected response JSON for ${lang}`);
    assert(typeof payload.script === 'string', `Expected script to be a string for ${lang}`);
    assert(payload.fileName, `Expected a filename for ${lang}`);

    const script = payload.script;

    // Write to disk for manual verification
    const safeLangName = lang.replace(/[^a-zA-Z0-9]/g, '_');
    const filePath = path.join(outDir, `install_${safeLangName}.sh`);
    fs.writeFileSync(filePath, script);

    // Validate the robust Homebrew wrapper logic is present (since it's an install prompt, it must output bash)
    // The known scripts do not output brew() wrapper, they use inline $BREW_CMD wrapper.
    const hasBrewCmd = script.includes('BREW_CMD="brew"');
    const hasBrewWrapper = script.includes('brew() {');
    const hasRunCmd = script.includes('run_cmd() {');

    assert(hasBrewCmd || hasBrewWrapper || hasRunCmd, `Expected privilege dropping logic in ${lang}`);
    
    // Validate PATH overwrite fallback
    if (script.includes('export PATH=') && !script.includes('export PATH="/opt/homebrew/bin:$PATH"')) {
      assert(script.includes('$PATH') || script.includes('${PATH}'), `Expected PATH overwrite to append existing PATH in ${lang}`);
    }
  });

  await Promise.all(promises);

  console.log('✅ Mass language generation test completed successfully!');
  console.log(`Generated scripts saved to: ${outDir}`);
}

main().catch((err) => {
  console.error('❌ Mass language test failed:', err);
  process.exit(1);
});
