import { describe, expect, it } from 'vitest';
import { googleReason } from './google-reason.js';

const body = (value: unknown) => ({
  text: () =>
    Promise.resolve(typeof value === 'string' ? value : JSON.stringify(value)),
});

describe('el motivo que da Google, para el registro de Railway', () => {
  it('al medir caminos (Routes API): estado, motivo y mensaje', async () => {
    const text = await googleReason(
      body({
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message:
            'Requests to this API routes.googleapis.com method google.maps.routing.v2.Routes.ComputeRouteMatrix are blocked.',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'API_KEY_SERVICE_BLOCKED',
            },
          ],
        },
      }),
      'AIzaClave123',
    );
    expect(text).toBe(
      ' PERMISSION_DENIED (API_KEY_SERVICE_BLOCKED): Requests to this API routes.googleapis.com method google.maps.routing.v2.Routes.ComputeRouteMatrix are blocked.',
    );
  });

  it('al ubicar (Geocoding API), y nunca la clave', async () => {
    expect(
      await googleReason(
        body({
          status: 'REQUEST_DENIED',
          error_message: 'The provided API key AIzaClave123 is invalid.',
        }),
        'AIzaClave123',
      ),
    ).toBe(' REQUEST_DENIED: The provided API key *** is invalid.');
  });

  it('lo que no es JSON va tal cual, corto; si no hay nada, nada', async () => {
    expect(await googleReason(body('<html>Bad gateway</html>'))).toBe(
      ' <html>Bad gateway</html>',
    );
    expect((await googleReason(body('x'.repeat(1000)))).length).toBe(301);
    expect(await googleReason(body(''))).toBe('');
    expect(
      await googleReason({ text: () => Promise.reject(new Error('cortado')) }),
    ).toBe('');
  });
});
