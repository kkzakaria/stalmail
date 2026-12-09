// Appels à l'API de l'assistant (/setup/api). Le cookie de session est HttpOnly : le JS ne le voit jamais.
export class ApiError extends Error {
  constructor(
    public status: number,
    public error: string,
    public retryAfter?: number,
    public body: Record<string, unknown> = {},
  ) {
    super(error);
  }
}

export async function call<T = undefined>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/setup/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    // Le serveur exige un corps (Content-Length) sur tout POST.
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* corps non JSON : on garde le statut */
  }
  if (!res.ok) {
    throw new ApiError(res.status, String(data.error ?? `erreur ${res.status}`), data.retryAfter as number | undefined, data);
  }
  return data as T;
}
