export const API_BASE_URL =
  import.meta.env?.VITE_API_URL || 'http://localhost:5000';

let tokenProvider = null;

export function setTokenProvider(fn) {
  tokenProvider = fn;
}

async function resolveAuthToken(explicitToken) {
  if (explicitToken !== undefined) {
    return explicitToken;
  }
  if (tokenProvider) {
    return tokenProvider();
  }
  const { auth } = await import('../../../server/firebase/firebase-config.js');
  return auth.currentUser?.getIdToken();
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const resolvedToken = await resolveAuthToken(token);

  const headers = {
    'Content-Type': 'application/json',
  };

  if (resolvedToken) {
    headers.Authorization = `Bearer ${resolvedToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(data?.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}
