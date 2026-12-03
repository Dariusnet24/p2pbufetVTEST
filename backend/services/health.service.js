// backend/services/health.service.js
const storage = require('./storage');

async function storageHealth() {
  return storage.health();
}

module.exports = { storageHealth };
