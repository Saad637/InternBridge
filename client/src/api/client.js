// One axios instance for the whole app.
// - Adds "Authorization: Bearer <token>" to every request.
// - When the server says 401 (token expired or signed out elsewhere), it tells the app to log out.
import axios from 'axios';

const TOKEN_KEY = 'internbridge.token';

// The login token lives in sessionStorage, which belongs to ONE browser tab.
// It used to live in localStorage, which every tab of the site shares: logging in as a
// Student in a second tab replaced the Incharge's token in the first tab too, so that
// tab started getting "You do not have permission" and showed the Student after a refresh.
// sessionStorage survives a page refresh, but each tab (and each normal or incognito
// window) keeps its own login. Closing the tab ends that login.
const store = () => window.sessionStorage;

// Old versions kept the token in localStorage. Remove it so no tab can pick it up again.
try {
  window.localStorage.removeItem(TOKEN_KEY);
} catch {
  /* storage blocked: nothing to clean up */
}

export const tokenStore = {
  get: () => store().getItem(TOKEN_KEY),
  set: (token) => store().setItem(TOKEN_KEY, token),
  clear: () => store().removeItem(TOKEN_KEY),
};

export const api = axios.create({ baseURL: '/api/v1' });

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// "Something changed": fired after every successful save in this tab, so lists elsewhere on
// the screen (useFetch) and the logged-in user's own details reload without a page refresh.
const DATA_CHANGED = 'internbridge:data-changed';
export function onDataChanged(fn) {
  window.addEventListener(DATA_CHANGED, fn);
  return () => window.removeEventListener(DATA_CHANGED, fn);
}

api.interceptors.response.use(
  (response) => {
    const method = String(response.config?.method || 'get').toLowerCase();
    const url = String(response.config?.url || '');
    if (!['get', 'head', 'options'].includes(method) && !url.startsWith('/auth/')) {
      setTimeout(() => window.dispatchEvent(new Event(DATA_CHANGED)), 0);
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 401 && tokenStore.get()) {
      tokenStore.clear();
      window.dispatchEvent(new Event('internbridge:logout'));
    }
    return Promise.reject(error);
  }
);

const SERVER_DOWN = 'Cannot reach the server. Check that "npm run dev" is running in the server folder and says "InternBridge API running".';

// Turns any API error into one readable sentence (the server sends { error: { message, details } }).
export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error?.response) return error?.message === 'Network Error' ? SERVER_DOWN : error?.message || fallback;
  const body = error.response.data?.error;
  // No error body from our API: in development this means the Vite proxy could not reach the server.
  if (!body) return error.response.status >= 500 ? SERVER_DOWN : fallback;
  if (body.details?.length) return body.details.map((d) => d.message).join(' ');
  return body.message || fallback;
}

export const errorCode = (error) => error?.response?.data?.error?.code;
