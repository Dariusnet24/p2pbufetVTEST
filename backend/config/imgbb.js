// backend/config/imgbb.js
const axios = require('axios');
const https = require('https');

const IMGBB_API_KEY = process.env.IMGBB_API_KEY;
const IMGBB_UPLOAD_URL = process.env.IMGBB_UPLOAD_URL
  || 'https://api.imgbb.com/1/upload';

if (!IMGBB_API_KEY) {
  throw new Error('❌ IMGBB_API_KEY no definida');
}

const imgbbClient = axios.create({
  baseURL: IMGBB_UPLOAD_URL,
  timeout: 30_000,
  maxBodyLength: 10 * 1024 * 1024,
  maxContentLength: 10 * 1024 * 1024,
  httpsAgent: new https.Agent({ keepAlive: true })
});

module.exports = { imgbbClient, IMGBB_API_KEY };