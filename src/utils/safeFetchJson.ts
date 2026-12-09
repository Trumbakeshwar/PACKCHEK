export async function safeParseJson<T = Record<string, any>>(
  response: Response
): Promise<T | null> {
  try {
    if (typeof response.text === 'function') {
      const raw = await response.text();
      if (!raw || !raw.trim()) return null;
      return JSON.parse(raw) as T;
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
  return fallback || `Server responded with HTTP ${response.status}.`;
}
