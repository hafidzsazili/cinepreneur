const DEFAULT_BACKEND_ORIGIN = 'https://cinepreneur.ai.studio';

/**
 * Resolves the backend API base URL:
 * - Same-origin ('') when hosted on the Node/Express server (AI Studio, cinepreneur.ai.studio, localhost).
 * - External backend (VITE_API_BASE_URL or https://cinepreneur.ai.studio) when served statically on GitHub Pages.
 */
export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  if (typeof window !== 'undefined' && /\.github\.io$/i.test(window.location.hostname)) {
    return DEFAULT_BACKEND_ORIGIN;
  }
  return '';
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalized}`;
}
