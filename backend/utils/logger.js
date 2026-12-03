// backend/utils/logger.js
const path = require('path');
const winston = require('winston');
require('winston-daily-rotate-file');

const isProduction = process.env.NODE_ENV === 'production';

const consoleFormat = isProduction
  ? winston.format.json()
  : winston.format.combine(
      winston.format.colorize(),
      winston.format.printf((info) => {
        const { level, message, timestamp, stack, ...meta } = info;
        const text = typeof message === 'string' ? message : JSON.stringify(message);
        const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
        return `${timestamp || ''} ${level}: ${text}${extra}${stack ? `\n${stack}` : ''}`;
      })
    );

const transports = [
  new winston.transports.Console({ format: consoleFormat })
];

// Archivo rotativo opcional (en Railway los logs ya son persistentes;
// habilitarlo consume espacio del volumen).
if (String(process.env.LOG_TO_FILE || 'false') === 'true') {
  transports.push(
    new winston.transports.DailyRotateFile({
      dirname: process.env.LOG_DIR || path.join(process.cwd(), 'logs'),
      filename: 'app-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      maxSize: '20m'
    })
  );
}

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports,
  exitOnError: false
});

module.exports = logger;
