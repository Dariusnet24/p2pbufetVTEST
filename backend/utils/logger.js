// backend/utils/logger.js
const winston = require('winston');
require('winston-daily-rotate-file');
const axios = require('axios');

const transports = [
  new winston.transports.Console({
    format: process.env.NODE_ENV === 'production'
      ? winston.format.json()
      : winston.format.combine(
          winston.format.colorize(),
          winston.format.simple()
        )
  }),
  new winston.transports.DailyRotateFile({
    dirname: 'logs',
    filename: 'app-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    maxFiles: '30d',
    maxSize: '20m'
  })
];

// Envío opcional a logging externo (Better Stack / Logtail)
const externalUrl = process.env.LOG_EXTERNAL_URL;
const externalToken = process.env.LOG_EXTERNAL_TOKEN;

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports
});

if (externalUrl && externalToken) {
  logger.on('data', (log) => {
    axios.post(externalUrl, log, {
      headers: { Authorization: `Bearer ${externalToken}` },
      timeout: 3000
    }).catch(() => { /* no romper si falla el logger remoto */ });
  });
}

module.exports = logger;