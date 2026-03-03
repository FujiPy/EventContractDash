export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const url = 'https://gamma-api.polymarket.com/markets?closed=false&active=true&limit=100&order=volume&ascending=false';
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      next: { revalidate: 0 },
    });

    if (!res.ok) {
      return Response.json(
        { error: 'Polymarket API error', status: res.status },
        { status: 502 }
      );
    }

    const data = await res.json();
    return Response.json(data);
  } catch (err) {
    return Response.json(
      { error: 'Failed to fetch Polymarket data', detail: err.message },
      { status: 500 }
    );
  }
}
