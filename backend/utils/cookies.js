// backend/utils/cookies.js
// Cookie de refresh token: HttpOnly + Secure + SameSite configurable.
// El frontend (otro subdominio) usa credentials:'include' para /auth/refresh.

const REFRESH_COOKIE = 'refresh_token';

function cookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = (process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax')).toLowerCase();
  const maxAge = 30 * 24 * 3600 * 1000;

  return {
    httpOnly: true,
    secure: isProd || sameSite === 'none',
    sameSite: ['lax', 'strict', 'none'].includes(sameSite) ? sameSite : 'lax',
    path: '/api/auth',
    maxAge
  };
}

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE, token, cookieOptions());
}

function clearRefreshCookie(res) {
  const opts = cookieOptions();
  delete opts.maxAge;
  res.clearCookie(REFRESH_COOKIE, opts);
}

module.exports = { REFRESH_COOKIE, cookieOptions, setRefreshCookie, clearRefreshCookie };
