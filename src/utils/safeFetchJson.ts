export async function safeParseJson<T = Record<string, any>>(
  response: Response
): Promise<T | null> {
  try {
    const contentType = response.headers?.get?.('content-type') || '';
    if (typeof response.text === 'function') {
      const raw = await response.text();
      if (!raw || !raw.trim()) return null;
      // Fast check: if the response body is HTML (e.g. Vercel 404/500 page), do not attempt JSON parse
      const trimmed = raw.trimStart();
      if (
        contentType.includes('text/html') ||
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('The page ') ||
        trimmed.startsWith('An error occurred')
      ) {
        return null;
      }
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }
    if (typeof response.json === 'function') {
      return (await response.json()) as T;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractApiErrorMessage(
  response: Response,
  payload: Record<string, any> | null,
  fallback?: string
): string {
  const msg =
    (typeof payload?.reason === 'string' && payload.reason.trim()) ||
    (typeof payload?.error === 'string' && payload.error.trim()) ||
    (typeof payload?.message === 'string' && payload.message.trim());
  if (msg) return msg;
  if (response.status === 413) {
    return 'Image payload exceeded server upload limit (4.5 MB). Please try a smaller or cropped image.';
  }
  if (response.status === 502 || response.status === 504) {
    return `Serverless gateway timeout (${response.status}). The vision model or external API took too long to respond.`;
  }
  return fallback || `Server responded with HTTP ${response.status}.`;
}
