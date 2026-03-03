export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const url = 'https://trading-api.kalshi.com/trade-api/v2/markets?status=open&limit=100';
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      next: { revalidate: 0 },
    });

    if (!res.ok) {
      return Response.json(
        { error: 'Kalshi API error', status: res.status },
        { status: 502 }
      );
    }

    const data = await res.json();
    const markets = data.markets || [];
    return Response.json(markets);
  } catch (err) {
    return Response.json(
      { error: 'Failed to fetch Kalshi data', detail: err.message },
      { status: 500 }
    );
  }
}
