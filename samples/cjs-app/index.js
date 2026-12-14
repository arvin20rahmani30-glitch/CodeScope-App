const { createStore } = require('./lib/store');
const helpers = require('./lib/helpers');
const path = require('node:path');

function run() {
  const s = createStore();
  s.set(helpers.slugify('Hello World'), path.sep);
  return helpers.slugify('x');
}

module.exports = { run };
