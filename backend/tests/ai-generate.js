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
  const prompt = 'professional, comprehensive script to install nginx';

  const { statusCode, payload } = await invokeRoute(aiRoutes, 'post', '/generate', { prompt });

  assert.strictEqual(statusCode, 200, 'Expected 200 response');
  assert(payload, 'Expected response JSON');
  assert(typeof payload.script === 'string', 'Expected script to be a string');
  assert(payload.script.length > 50, 'Expected non-trivial script length');
  assert(payload.fileName && payload.fileName.endsWith('.sh'), 'Expected a .sh filename');

  // Standardized template placeholders should be resolved
  const script = payload.script;
  const unresolvedPlaceholders = [
    '[SCRIPT_NAME]',
    '[SUPPORTED_OS1]',
    '[REQUIREMENT1]',
    '[PERMISSION1]',
    '[STEP1]',
    '[SUCCESS_CONDITION]',
    '[SAFETY_FEATURE1]',
    '[BRIEF_PURPOSE]',
    '[LIST_MAJOR_ACTIONS]',
    '[LIST_PERMISSIONS_NEEDED]',
    '[LIST_SYSTEM_REQUIREMENTS]',
    '[POST_EXECUTION_INSTRUCTIONS]',
  ];

  for (const placeholder of unresolvedPlaceholders) {
    assert(!script.includes(placeholder), `Unexpected unresolved placeholder: ${placeholder}`);
  }

  console.log('AI generate test passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
