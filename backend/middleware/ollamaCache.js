const NodeCache = require('node-cache');
const cache = new NodeCache({ stdTTL: 3600 }); // 1hr cache

module.exports = (req, res, next) => {
  const key = req.originalUrl + JSON.stringify(req.body);
  const cached = cache.get(key);
  if (cached) {
    return res.json(cached);
  }
  res.sendResponse = res.json;
  res.json = (body) => {
    cache.set(key, body);
    res.sendResponse(body);
  };
  next();
};
