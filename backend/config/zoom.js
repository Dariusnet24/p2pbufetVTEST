// backend/config/zoom.js
const axios = require('axios');

const ZOOM_ACCOUNT_ID = process.env.ZOOM_ACCOUNT_ID;
const ZOOM_CLIENT_ID = process.env.ZOOM_CLIENT_ID;
const ZOOM_CLIENT_SECRET = process.env.ZOOM_CLIENT_SECRET;
const ZOOM_API_BASE = process.env.ZOOM_API_BASE || 'https://api.zoom.us/v2';
const ZOOM_OAUTH_TOKEN_URL = process.env.ZOOM_OAUTH_TOKEN_URL || 'https://zoom.us/oauth/token';

let cachedToken = null;
let tokenExpiresAt = 0;

async function getZoomAccessToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 5 * 60 * 1000) {
    return cachedToken;
  }

  const basicAuth = Buffer.from(
    `${ZOOM_CLIENT_ID}:${ZOOM_CLIENT_SECRET}`
  ).toString('base64');

  const params = new URLSearchParams({
    grant_type: 'account_credentials',
    account_id: ZOOM_ACCOUNT_ID
  });

  const { data } = await axios.post(ZOOM_OAUTH_TOKEN_URL, params.toString(), {
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    timeout: 15_000
  });

  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + (data.expires_in * 1000);
  return cachedToken;
}

const zoomClient = axios.create({ baseURL: ZOOM_API_BASE, timeout: 20_000 });

zoomClient.interceptors.request.use(async (config) => {
  const token = await getZoomAccessToken();
  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

module.exports = { zoomClient };
