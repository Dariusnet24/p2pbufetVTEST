// frontend/src/api/axiosClient.js
import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({
  baseURL,
  timeout: 30000,
  withCredentials: true
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Refresh coordinado: una sola petición aunque haya varias respuestas 401.
let refreshPromise = null;

function refreshSession() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = axios
    .post(`${baseURL}/auth/refresh`, null, {
      withCredentials: true,
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
    })
    .then(({ data }) => {
      if (data?.access_token) {
        localStorage.setItem('token', data.access_token);
        if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
        return data.access_token;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => { refreshPromise = null; });
  return refreshPromise;
}

api.interceptors.response.use(
  (r) => r,
  async (err) => {
    const config = err.config || {};
    const status = err.response?.status;
    const isRefreshCall = String(config.url || '').includes('/auth/refresh');

    if (status === 401 && !config._retry && !isRefreshCall) {
      config._retry = true;
      const token = await refreshSession();
      if (token) {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
        return api(config);
      }
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login.html') {
        window.location.href = '/login.html';
      }
    }

    return Promise.reject(err);
  }
);

export default api;
