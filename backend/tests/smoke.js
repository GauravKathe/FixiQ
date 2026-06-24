const assert = require('assert');

const routes = [
  require('../routes/ai'),
  require('../routes/auth'),
  require('../routes/feedback'),
  require('../routes/scripts'),
  require('../routes/system'),
];

const models = [
  require('../models/Feedback'),
  require('../models/Script'),
  require('../models/User'),
];

for (const route of routes) {
  assert(route, 'Expected route module to be defined');
}

for (const model of models) {
  assert(model, 'Expected model module to be defined');
}

console.log('Backend smoke test passed');
