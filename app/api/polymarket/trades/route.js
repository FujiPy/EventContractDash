export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const conditionId = searchParams.get('conditionId');
    const slug = searchParams.get('slug');
    const limit = Math.min(parseInt(searchParams.get('limit') || '200', 10), 500);

    // Fetch recent trades - either for a specific market or all recent
    let tradesUrl = `https://data-api.polymarket.com/trades?limit=${limit}`;
    if (conditionId) {
      tradesUrl += `&conditionId=${encodeURIComponent(conditionId)}`;
    }

    const res = await fetch(tradesUrl, {
      headers: { Accept: 'application/json' },
      next: { revalidate: 0 },
    });

    if (!res.ok) {
      return Response.json(
        { error: 'Polymarket trades API error', status: res.status },
        { status: 502 }
      );
    }

    const trades = await res.json();

    // Analyze the trades for informed order flow signals
    const analysis = analyzeOrderFlow(trades, slug);

    return Response.json({
      trades: trades.slice(0, 50), // Return a subset for display
      analysis,
      total: trades.length,
    });
  } catch (err) {
    return Response.json(
      { error: 'Failed to fetch trade data', detail: err.message },
      { status: 500 }
    );
  }
}

function analyzeOrderFlow(trades, targetSlug) {
  if (!trades || trades.length === 0) {
    return { available: false, reason: 'No trades available' };
  }

  // Filter to target market if slug provided
  const relevant = targetSlug
    ? trades.filter((t) => t.slug === targetSlug)
    : trades;

  // Group by wallet
  const walletMap = {};
  for (const trade of relevant) {
    const wallet = trade.proxyWallet;
    if (!walletMap[wallet]) {
      walletMap[wallet] = {
        wallet,
        name: trade.name || trade.pseudonym || wallet.slice(0, 10),
        pseudonym: trade.pseudonym || '',
        trades: [],
        totalSize: 0,
        buys: 0,
        sells: 0,
        buyVolume: 0,
        sellVolume: 0,
        avgPrice: 0,
        markets: new Set(),
      };
    }
    walletMap[wallet].trades.push(trade);
    walletMap[wallet].totalSize += trade.size || 0;
    walletMap[wallet].markets.add(trade.slug);
    if (trade.side === 'BUY') {
      walletMap[wallet].buys++;
      walletMap[wallet].buyVolume += trade.size || 0;
    } else {
      walletMap[wallet].sells++;
      walletMap[wallet].sellVolume += trade.size || 0;
    }
  }

  // Calculate avg price per wallet
  for (const w of Object.values(walletMap)) {
    w.avgPrice =
      w.trades.reduce((s, t) => s + (t.price || 0), 0) / w.trades.length;
    w.markets = w.markets.size;
  }

  const wallets = Object.values(walletMap).sort(
    (a, b) => b.totalSize - a.totalSize
  );

  // Identify large traders (top 10% by volume or > $1000)
  const totalVolume = wallets.reduce((s, w) => s + w.totalSize, 0);
  const largeTraders = wallets.filter(
    (w) => w.totalSize > 1000 || w.totalSize > totalVolume * 0.1
  );

  // Detect informed flow signals
  const signals = [];

  // 1. Large single trades (whale detection)
  const largeTrades = relevant.filter((t) => t.size > 500);
  if (largeTrades.length > 0) {
    const buyLarge = largeTrades.filter((t) => t.side === 'BUY');
    const sellLarge = largeTrades.filter((t) => t.side === 'SELL');
    signals.push({
      type: 'whale_activity',
      severity: largeTrades.length > 5 ? 'high' : 'medium',
      message: `${largeTrades.length} whale trade(s) detected: ${buyLarge.length} buys, ${sellLarge.length} sells`,
      detail: `Largest: $${Math.max(...largeTrades.map((t) => t.size)).toFixed(0)}`,
    });
  }

  // 2. Buy/sell imbalance
  const totalBuys = relevant.filter((t) => t.side === 'BUY').length;
  const totalSells = relevant.filter((t) => t.side === 'SELL').length;
  const buyRatio = totalBuys / (totalBuys + totalSells || 1);
  if (buyRatio > 0.7 || buyRatio < 0.3) {
    signals.push({
      type: 'order_imbalance',
      severity: buyRatio > 0.8 || buyRatio < 0.2 ? 'high' : 'medium',
      message: `Strong ${buyRatio > 0.5 ? 'buy' : 'sell'} imbalance: ${(buyRatio * 100).toFixed(0)}% buys`,
      detail: `${totalBuys} buys vs ${totalSells} sells`,
    });
  }

  // 3. Concentrated trading (few wallets dominating)
  if (wallets.length > 0 && totalVolume > 0) {
    const top3Volume = wallets.slice(0, 3).reduce((s, w) => s + w.totalSize, 0);
    const concentration = top3Volume / totalVolume;
    if (concentration > 0.5) {
      signals.push({
        type: 'concentrated_flow',
        severity: concentration > 0.75 ? 'high' : 'medium',
        message: `Top 3 traders control ${(concentration * 100).toFixed(0)}% of volume`,
        detail: `Suggests informed or coordinated trading`,
      });
    }
  }

  // 4. Price-aware trading (traders buying at extreme prices may be informed)
  const extremeTrades = relevant.filter(
    (t) => (t.side === 'BUY' && t.price > 0.85) || (t.side === 'SELL' && t.price < 0.15)
  );
  if (extremeTrades.length > relevant.length * 0.3 && extremeTrades.length > 3) {
    signals.push({
      type: 'conviction_trading',
      severity: 'medium',
      message: `${extremeTrades.length} high-conviction trades detected`,
      detail: 'Traders buying at >85¢ or selling at <15¢ suggests strong directional views',
    });
  }

  // Overall informed flow score (0-100)
  let informedScore = 0;
  if (largeTrades.length > 0) informedScore += Math.min(30, largeTrades.length * 6);
  if (buyRatio > 0.7 || buyRatio < 0.3) informedScore += 20;
  if (wallets.length > 0) {
    const top3Vol = wallets.slice(0, 3).reduce((s, w) => s + w.totalSize, 0);
    if (top3Vol / (totalVolume || 1) > 0.5) informedScore += 25;
  }
  if (extremeTrades.length > 3) informedScore += 15;
  informedScore = Math.min(100, informedScore);

  return {
    available: true,
    totalTrades: relevant.length,
    totalVolume: Math.round(totalVolume * 100) / 100,
    uniqueTraders: wallets.length,
    buyCount: totalBuys,
    sellCount: totalSells,
    buyRatio: Math.round(buyRatio * 1000) / 1000,
    largeTraders: largeTraders.slice(0, 10).map((w) => ({
      name: w.name,
      pseudonym: w.pseudonym,
      totalSize: Math.round(w.totalSize * 100) / 100,
      buys: w.buys,
      sells: w.sells,
      buyVolume: Math.round(w.buyVolume * 100) / 100,
      sellVolume: Math.round(w.sellVolume * 100) / 100,
      avgPrice: Math.round(w.avgPrice * 1000) / 1000,
      markets: w.markets,
      tradeCount: w.trades.length,
    })),
    signals,
    informedScore,
    informedLevel:
      informedScore >= 60 ? 'high' : informedScore >= 30 ? 'medium' : 'low',
  };
}
