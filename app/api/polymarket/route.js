export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    // Fetch from the Gamma API events endpoint for richer data
    const eventsUrl =
      'https://gamma-api.polymarket.com/events?closed=false&active=true&limit=50&order=volume&ascending=false';
    const marketsUrl =
      'https://gamma-api.polymarket.com/markets?closed=false&active=true&limit=200&order=volume&ascending=false';

    const [eventsRes, marketsRes] = await Promise.all([
      fetch(eventsUrl, {
        headers: { Accept: 'application/json' },
        next: { revalidate: 0 },
      }),
      fetch(marketsUrl, {
        headers: { Accept: 'application/json' },
        next: { revalidate: 0 },
      }),
    ]);

    const seen = new Set();
    const allMarkets = [];

    // Events contain nested markets with better metadata
    if (eventsRes.ok) {
      const events = await eventsRes.json();
      for (const event of events) {
        for (const market of event.markets || []) {
          if (!seen.has(market.id)) {
            seen.add(market.id);
            allMarkets.push({
              ...market,
              eventTitle: event.title,
              eventSlug: event.slug,
            });
          }
        }
      }
    }

    // Also fetch standalone markets for broader coverage
    if (marketsRes.ok) {
      const markets = await marketsRes.json();
      for (const market of markets) {
        if (!seen.has(market.id)) {
          seen.add(market.id);
          allMarkets.push(market);
        }
      }
    }

    if (allMarkets.length === 0) {
      return Response.json(
        { error: 'No markets returned from Polymarket', status: 0 },
        { status: 502 }
      );
    }

    return Response.json(allMarkets);
  } catch (err) {
    return Response.json(
      { error: 'Failed to fetch Polymarket data', detail: err.message },
      { status: 500 }
    );
  }
}
