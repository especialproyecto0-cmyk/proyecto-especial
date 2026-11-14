// Lo que dice Google cuando rechaza una consulta, para el registro de Railway:
// « PERMISSION_DENIED (API_KEY_SERVICE_BLOCKED): Requests to this API … are blocked.»
// Nunca lleva la clave (si Google la repitiera, se tapa) y se corta en 300 letras.
export async function googleReason(
  res: { text(): Promise<string> },
  apiKey?: string,
): Promise<string> {
  try {
    const raw = await res.text();
    let status = '';
    let reason = '';
    let message = '';
    try {
      const data = JSON.parse(raw) as {
        error?: {
          status?: string;
          message?: string;
          details?: Array<{ reason?: string }>;
        };
        status?: string;
        error_message?: string;
      };
      status = data.error?.status ?? data.status ?? '';
      reason = data.error?.details?.find((d) => d?.reason)?.reason ?? '';
      message = data.error?.message ?? data.error_message ?? '';
    } catch {
      message = raw;
    }
    let text = [status, reason && `(${reason})`].filter(Boolean).join(' ');
    if (message) text += `${text ? ': ' : ''}${message}`;
    if (apiKey) text = text.split(apiKey).join('***');
    text = text.replace(/\s+/g, ' ').trim().slice(0, 300);
    return text ? ` ${text}` : '';
  } catch {
    return '';
  }
}
