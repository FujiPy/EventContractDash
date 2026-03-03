export const dynamic = 'force-dynamic';

import crypto from 'crypto';

function getKalshiAuth(method, path) {
  const keyId = process.env.KALSHI_API_KEY_ID;
  const b64Key = process.env.KALSHI_RSA_PRIVATE_KEY_B64;

  if (!keyId || !b64Key) return null;

  try {
    const privateKeyPem = Buffer.from(b64Key, 'base64').toString('utf-8');
    const timestampMs = Date.now();
    const message = `${timestampMs}\n${method}\n${path}`;

    const signature = crypto.sign('sha256', Buffer.from(message), {
      key: privateKeyPem,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    });

    return {
      'KALSHI-ACCESS-KEY': keyId,
      'KALSHI-ACCESS-SIGNATURE': signature.toString('base64'),
      'KALSHI-ACCESS-TIMESTAMP': String(timestampMs),
    };
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const basePath = '/trade-api/v2/events';
    const params = '?status=open&limit=200&with_nested_markets=true';
    const fullPath = basePath + params;
    const url = `https://api.elections.kalshi.com${fullPath}`;

    const headers = { 'Accept': 'application/json' };
    const auth = getKalshiAuth('GET', fullPath);
    if (auth) Object.assign(headers, auth);

    const res = await fetch(url, {
      headers,
      next: { revalidate: 0 },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return Response.json(
        { error: 'Kalshi API error', status: res.status, detail: text },
        { status: 502 }
      );
    }

    const data = await res.json();
    const events = data.events || [];

    // Flatten: extract all markets from events, attach event-level metadata
    const markets = [];
    for (const event of events) {
      for (const market of event.markets || []) {
        markets.push({
          ...market,
          event_title: event.title,
          event_category: event.category,
          event_ticker: event.ticker || market.event_ticker,
        });
      }
    }

    // Filter to markets with some activity or pricing
    const active = markets.filter(
      (m) => m.status === 'active' || m.status === 'open'
    );

    return Response.json(active);
  } catch (err) {
    return Response.json(
      { error: 'Failed to fetch Kalshi data', detail: err.message },
      { status: 500 }
    );
  }
}
