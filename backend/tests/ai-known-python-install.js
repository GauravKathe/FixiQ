const assert = require('assert');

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

async function invokeRoute(router, method, routePath, body) {
  const handler = findRouteHandler(router, method, routePath);
  assert(handler, `Expected to find ${method.toUpperCase()} ${routePath} route handler`);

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

async function main() {
  const prompt = 'install python 3.11';
  const { statusCode, payload } = await invokeRoute(aiRoutes, 'post', '/generate', { prompt });

  assert.strictEqual(statusCode, 200, 'Expected 200 response');
  assert(payload, 'Expected response JSON');
  assert(typeof payload.script === 'string', 'Expected script to be a string');
  assert(payload.fileName && payload.fileName.endsWith('.sh'), 'Expected a .sh filename for system install');
  assert(payload.script.includes('$BREW_CMD install "python@3.11"'), 'Expected Homebrew python@3.11 install line');
  assert(payload.script.includes('$BREW_CMD list --versions "python@3.11"'), 'Expected Homebrew verification for python@3.11');
  assert(!payload.script.includes('sudo brew'), 'Must not run brew with sudo natively, expect wrapper or sudo -u');

  console.log('AI known python install test passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
