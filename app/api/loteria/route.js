import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getConfig() {
  const url = (process.env.GAS_WEB_APP_URL || '').trim();
  const secret = (process.env.GAS_API_SECRET || '').trim();
  return { url, secret };
}

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Pobiera adres IP użytkownika z nagłówków Vercel / reverse proxy.
 * Zwalidowany pod kątem znaków IPv4/IPv6 (chroni m.in. przed wstrzyknięciem formuły do arkusza).
 */
function extractClientIp(request) {
  const forwardedFor = request.headers.get('x-forwarded-for');
  const realIp = request.headers.get('x-real-ip');
  const vercelForwarded = request.headers.get('x-vercel-forwarded-for');
  const raw = (forwardedFor ? forwardedFor.split(',')[0] : '') || realIp || vercelForwarded || '';
  const cleaned = raw.trim();

  if (cleaned && cleaned.length <= 45 && /^[0-9a-fA-F.:]+$/.test(cleaned)) {
    return cleaned;
  }
  return 'nieznane';
}

/**
 * GET /api/loteria
 * Pobiera listę uczestników (imię + informacja, czy już wylosowano).
 * Adresy e-mail, przypisane osoby, blokady i logi nigdy nie są zwracane do przeglądarki.
 */
export async function GET() {
  const { url, secret } = getConfig();
  if (!url || !secret) {
    return NextResponse.json(
      {
        ok: false,
        code: 'MISSING_CONFIG',
        message: 'Brak konfiguracji połączenia z Google Sheets (ustaw GAS_WEB_APP_URL i GAS_API_SECRET w Vercel).',
      },
      { status: 500 }
    );
  }

  try {
    const endpoint = `${url}?action=list&secret=${encodeURIComponent(secret)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: 'GAS_INVALID_RESPONSE',
          message: 'Google Apps Script zwrócił niepoprawną odpowiedź. Sprawdź, czy aplikacja jest wdrożona jako "Każdy".',
        },
        { status: 502 }
      );
    }

    return NextResponse.json(data, {
      status: data.ok ? 200 : 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        code: 'NETWORK_ERROR',
        message: 'Nie udało się połączyć z arkuszem. Odśwież stronę i spróbuj ponownie.',
      },
      { status: 502 }
    );
  }
}

/**
 * POST /api/loteria
 * Przekazuje bezpiecznie żądanie losowania (wraz z IP) do Google Apps Script.
 */
export async function POST(request) {
  const { url, secret } = getConfig();
  if (!url || !secret) {
    return NextResponse.json(
      {
        ok: false,
        code: 'MISSING_CONFIG',
        message: 'Brak konfiguracji połączenia z Google Sheets (ustaw GAS_WEB_APP_URL i GAS_API_SECRET w Vercel).',
      },
      { status: 500 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'BAD_JSON', message: 'Nieprawidłowe dane formularza.' },
      { status: 400 }
    );
  }

  const name = String(body?.name || '').trim();
  const email = String(body?.email || '').trim().toLowerCase();
  const confirmed = Boolean(body?.confirmed);
  const clientIp = extractClientIp(request);

  if (!name) {
    return NextResponse.json(
      { ok: false, code: 'MISSING_NAME', message: 'Wybierz swoje imię z listy.' },
      { status: 400 }
    );
  }

  if (!isValidEmail(email)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_EMAIL', message: 'Podaj poprawny adres e-mail.' },
      { status: 400 }
    );
  }

  if (!confirmed) {
    return NextResponse.json(
      { ok: false, code: 'NOT_CONFIRMED', message: 'Potwierdź, że Twoje dane są poprawne.' },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'draw',
        secret,
        name,
        email,
        ip: clientIp,
      }),
      signal: AbortSignal.timeout(25000),
    });

    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: 'GAS_INVALID_RESPONSE',
          message: 'Nie udało się odczytać odpowiedzi z arkusza. Sprawdź wdrożenie Google Apps Script.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json(data, {
      status: data.ok ? 200 : 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: 'NETWORK_ERROR',
        message: 'Połączenie trwało zbyt długo lub zostało przerwane. Nie klikaj drugi raz bez sprawdzenia skrzynki mailowej!',
      },
      { status: 504 }
    );
  }
}
