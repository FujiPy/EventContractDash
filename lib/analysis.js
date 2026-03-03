/**
 * Arbitrage analysis engine for cross-exchange event contracts.
 * Handles market matching, spread analysis, liquidity scoring,
 * resolution alignment, expected returns, and risk assessment.
 */

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall',
  'should', 'may', 'might', 'must', 'can', 'could', 'to', 'of', 'in',
  'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
  'during', 'before', 'after', 'above', 'below', 'between', 'out', 'off',
  'over', 'under', 'again', 'further', 'then', 'once', 'here', 'there',
  'when', 'where', 'why', 'how', 'all', 'each', 'every', 'both', 'few',
  'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only',
  'own', 'same', 'so', 'than', 'too', 'very', 'and', 'but', 'or', 'if',
  'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom',
  'it', 'its', 'he', 'she', 'they', 'them', 'we', 'us', 'you', 'i', 'me',
  'my', 'your', 'his', 'her', 'our', 'their'
]);

const POLYMARKET_FEE_RATE = 0.02;
const KALSHI_FEE_RATE = 0.01;

/* ── Normalization ────────────────────────────────────────────────── */

export function normalizePolymarket(market) {
  let yesPrice = null;
  let noPrice = null;

  if (market.outcomePrices) {
    try {
      const prices = typeof market.outcomePrices === 'string'
        ? JSON.parse(market.outcomePrices)
        : market.outcomePrices;
      yesPrice = parseFloat(prices[0]) || null;
      noPrice = parseFloat(prices[1]) || null;
    } catch {
      // ignore parse errors
    }
  }

  if (market.tokens && Array.isArray(market.tokens)) {
    for (const t of market.tokens) {
      if (t.outcome === 'Yes') yesPrice = yesPrice ?? (parseFloat(t.price) || null);
      if (t.outcome === 'No') noPrice = noPrice ?? (parseFloat(t.price) || null);
    }
  }

  // Use eventTitle (from nested event data) for better matching
  const title = market.question || market.eventTitle || market.title || '';
  const conditionId = market.conditionId || market.condition_id || '';

  return {
    id: market.id || conditionId,
    exchange: 'polymarket',
    title,
    conditionId,
    category: market.category || '',
    yesPrice,
    noPrice,
    yesBid: yesPrice,
    yesAsk: yesPrice,
    noBid: noPrice,
    noAsk: noPrice,
    volume: market.volumeNum || parseFloat(market.volume) || 0,
    volume24h: parseFloat(market.volume24hr) || 0,
    liquidity: market.liquidityNum || parseFloat(market.liquidity) || 0,
    endDate: market.endDate || market.end_date_iso || null,
    description: market.description || '',
    resolutionSource: market.resolutionSource || '',
    active: market.active !== false && !market.closed,
    slug: market.slug || '',
    raw: market,
  };
}

export function normalizeKalshi(market) {
  // Kalshi prices are in cents (0-100), convert to 0-1 range
  const yesBid = market.yes_bid != null && market.yes_bid > 0 ? market.yes_bid / 100 : null;
  const yesAsk = market.yes_ask != null && market.yes_ask > 0 && market.yes_ask < 100 ? market.yes_ask / 100 : null;
  const noBid = market.no_bid != null && market.no_bid > 0 ? market.no_bid / 100 : null;
  const noAsk = market.no_ask != null && market.no_ask > 0 && market.no_ask < 100 ? market.no_ask / 100 : null;

  let yesPrice = null;
  if (yesBid != null && yesAsk != null) {
    yesPrice = (yesBid + yesAsk) / 2;
  } else if (market.last_price > 0) {
    yesPrice = market.last_price / 100;
  }

  let noPrice = null;
  if (noBid != null && noAsk != null) {
    noPrice = (noBid + noAsk) / 2;
  } else if (yesPrice != null) {
    noPrice = 1 - yesPrice;
  }

  // Use event_title if available (from our flattened events response)
  const title = market.event_title || market.title || '';

  return {
    id: market.ticker,
    exchange: 'kalshi',
    title,
    category: market.event_category || market.category || '',
    yesPrice,
    noPrice,
    yesBid,
    yesAsk,
    noBid,
    noAsk,
    volume: market.volume || 0,
    volume24h: market.volume_24h || 0,
    liquidity: market.open_interest || 0,
    endDate: market.close_time || market.expiration_time || market.expected_expiration_time || null,
    description: market.subtitle || '',
    resolutionSource: market.rules_primary || '',
    active: market.status === 'open' || market.status === 'active',
    slug: market.ticker || '',
    raw: market,
  };
}

/* ── Market matching ──────────────────────────────────────────────── */

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

function bigrams(tokens) {
  const bi = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bi.push(tokens[i] + ' ' + tokens[i + 1]);
  }
  return bi;
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function matchMarkets(polyMarkets, kalshiMarkets, threshold = 0.2) {
  const matches = [];
  const usedKalshi = new Set();

  const polyTokenized = polyMarkets.map((m) => {
    const tokens = tokenize(m.title);
    return {
      market: m,
      tokens: new Set(tokens),
      bigrams: new Set(bigrams(tokens)),
    };
  });

  const kalshiTokenized = kalshiMarkets.map((m) => {
    const tokens = tokenize(m.title);
    return {
      market: m,
      tokens: new Set(tokens),
      bigrams: new Set(bigrams(tokens)),
    };
  });

  for (const poly of polyTokenized) {
    let bestMatch = null;
    let bestScore = 0;

    for (const kalshi of kalshiTokenized) {
      if (usedKalshi.has(kalshi.market.id)) continue;

      // Combine unigram and bigram similarity for better matching
      const uniScore = jaccardSimilarity(poly.tokens, kalshi.tokens);
      const biScore = poly.bigrams.size > 0 && kalshi.bigrams.size > 0
        ? jaccardSimilarity(poly.bigrams, kalshi.bigrams)
        : 0;
      const score = uniScore * 0.6 + biScore * 0.4;

      if (score > bestScore && score >= threshold) {
        bestScore = score;
        bestMatch = kalshi;
      }
    }

    if (bestMatch) {
      usedKalshi.add(bestMatch.market.id);
      matches.push({
        polymarket: poly.market,
        kalshi: bestMatch.market,
        matchScore: bestScore,
        matchConfidence: bestScore >= 0.5 ? 'high' : bestScore >= 0.3 ? 'medium' : 'low',
      });
    }
  }

  return matches.sort((a, b) => b.matchScore - a.matchScore);
}

/* ── Spread analysis ──────────────────────────────────────────────── */

export function analyzeSpread(match) {
  const { polymarket: poly, kalshi } = match;

  if (poly.yesPrice == null || kalshi.yesPrice == null) {
    return { available: false };
  }

  const yesSpread = Math.abs(poly.yesPrice - kalshi.yesPrice);
  const noSpread = poly.noPrice != null && kalshi.noPrice != null
    ? Math.abs(poly.noPrice - kalshi.noPrice)
    : null;

  const polyYes = poly.yesPrice;
  const kalshiYes = kalshi.yesPrice;
  const polyNo = poly.noPrice ?? 1 - polyYes;
  const kalshiNo = kalshi.noPrice ?? 1 - kalshiYes;

  // Cross-exchange arbitrage: buy Yes on cheaper platform, buy No on cheaper platform
  // If total cost < 1.00, there's a guaranteed profit
  const cheapestYes = Math.min(polyYes, kalshiYes);
  const cheapestNo = Math.min(polyNo, kalshiNo);
  const totalCost = cheapestYes + cheapestNo;
  const hasArbitrage = totalCost < 1.0;
  const rawArbitrageProfit = hasArbitrage ? 1.0 - totalCost : 0;

  const fees = cheapestYes * (polyYes <= kalshiYes ? POLYMARKET_FEE_RATE : KALSHI_FEE_RATE)
    + cheapestNo * (polyNo <= kalshiNo ? POLYMARKET_FEE_RATE : KALSHI_FEE_RATE);
  const netArbitrageProfit = Math.max(0, rawArbitrageProfit - fees);
  const hasNetArbitrage = netArbitrageProfit > 0;

  const buyYesOn = polyYes <= kalshiYes ? 'polymarket' : 'kalshi';
  const buyNoOn = polyNo <= kalshiNo ? 'polymarket' : 'kalshi';

  return {
    available: true,
    yesSpread: round(yesSpread),
    noSpread: noSpread != null ? round(noSpread) : null,
    polyYes: round(polyYes),
    kalshiYes: round(kalshiYes),
    polyNo: round(polyNo),
    kalshiNo: round(kalshiNo),
    spreadDirection: polyYes > kalshiYes ? 'poly_higher' : 'kalshi_higher',
    hasArbitrage,
    hasNetArbitrage,
    rawArbitrageProfit: round(rawArbitrageProfit),
    netArbitrageProfit: round(netArbitrageProfit),
    totalCost: round(totalCost),
    fees: round(fees),
    buyYesOn,
    buyNoOn,
    strategy: hasNetArbitrage
      ? `Buy YES on ${buyYesOn} at ${round(cheapestYes)}¢, buy NO on ${buyNoOn} at ${round(cheapestNo)}¢`
      : null,
  };
}

/* ── Liquidity analysis ───────────────────────────────────────────── */

export function analyzeLiquidity(match) {
  const { polymarket: poly, kalshi } = match;

  const polyScore = liquidityScore(poly);
  const kalshiScore = liquidityScore(kalshi);

  const kalshiBidAskSpread = kalshi.yesBid != null && kalshi.yesAsk != null
    ? round(kalshi.yesAsk - kalshi.yesBid)
    : null;

  return {
    polymarket: {
      volume: poly.volume,
      volume24h: poly.volume24h,
      liquidity: poly.liquidity,
      score: polyScore,
      rating: liquidityRating(polyScore),
    },
    kalshi: {
      volume: kalshi.volume,
      volume24h: kalshi.volume24h,
      openInterest: kalshi.liquidity,
      bidAskSpread: kalshiBidAskSpread,
      score: kalshiScore,
      rating: liquidityRating(kalshiScore),
    },
    combinedScore: round((polyScore + kalshiScore) / 2),
    combinedRating: liquidityRating((polyScore + kalshiScore) / 2),
    executionRisk: (polyScore + kalshiScore) / 2 < 30 ? 'high' : (polyScore + kalshiScore) / 2 < 60 ? 'medium' : 'low',
    slippageWarning: (polyScore < 20 || kalshiScore < 20),
  };
}

function liquidityScore(market) {
  let score = 0;
  if (market.volume > 100000) score += 35;
  else if (market.volume > 10000) score += 25;
  else if (market.volume > 1000) score += 15;
  else if (market.volume > 0) score += 5;

  if (market.volume24h > 10000) score += 25;
  else if (market.volume24h > 1000) score += 18;
  else if (market.volume24h > 100) score += 10;
  else if (market.volume24h > 0) score += 3;

  if (market.liquidity > 50000) score += 40;
  else if (market.liquidity > 10000) score += 30;
  else if (market.liquidity > 1000) score += 20;
  else if (market.liquidity > 0) score += 8;

  return Math.min(100, score);
}

function liquidityRating(score) {
  if (score >= 75) return 'excellent';
  if (score >= 50) return 'good';
  if (score >= 25) return 'fair';
  return 'poor';
}

/* ── Resolution alignment ─────────────────────────────────────────── */

export function analyzeResolution(match) {
  const { polymarket: poly, kalshi } = match;

  const polyEnd = poly.endDate ? new Date(poly.endDate) : null;
  const kalshiEnd = kalshi.endDate ? new Date(kalshi.endDate) : null;

  let timeDiffDays = null;
  if (polyEnd && kalshiEnd) {
    timeDiffDays = Math.abs(polyEnd - kalshiEnd) / (1000 * 60 * 60 * 24);
  }

  const polyKeywords = new Set(tokenize(poly.resolutionSource + ' ' + poly.description));
  const kalshiKeywords = new Set(tokenize(kalshi.resolutionSource + ' ' + kalshi.description));
  const ruleOverlap = jaccardSimilarity(polyKeywords, kalshiKeywords);

  const flags = [];

  if (timeDiffDays != null && timeDiffDays > 7) {
    flags.push({
      type: 'timing',
      severity: timeDiffDays > 30 ? 'high' : 'medium',
      message: `Resolution dates differ by ${Math.round(timeDiffDays)} days`,
    });
  }

  if (ruleOverlap < 0.15 && (poly.resolutionSource || kalshi.resolutionSource)) {
    flags.push({
      type: 'rules',
      severity: 'high',
      message: 'Low overlap in resolution criteria language',
    });
  }

  if (poly.resolutionSource && kalshi.resolutionSource) {
    const polyLower = poly.resolutionSource.toLowerCase();
    const kalshiLower = kalshi.resolutionSource.toLowerCase();
    if (
      (polyLower.includes('associated press') && !kalshiLower.includes('associated press')) ||
      (!polyLower.includes('associated press') && kalshiLower.includes('associated press'))
    ) {
      flags.push({
        type: 'source',
        severity: 'medium',
        message: 'Different resolution sources referenced',
      });
    }
  }

  const alignmentScore = Math.round(
    (match.matchScore * 40) +
    (ruleOverlap * 30) +
    (timeDiffDays != null && timeDiffDays < 3 ? 30 : timeDiffDays != null && timeDiffDays < 14 ? 15 : 0)
  );

  return {
    polyEndDate: polyEnd?.toISOString() ?? null,
    kalshiEndDate: kalshiEnd?.toISOString() ?? null,
    timeDiffDays: timeDiffDays != null ? round(timeDiffDays) : null,
    ruleOverlap: round(ruleOverlap),
    alignmentScore: Math.min(100, alignmentScore),
    alignmentRating: alignmentScore >= 70 ? 'strong' : alignmentScore >= 40 ? 'moderate' : 'weak',
    flags,
    polyRules: poly.resolutionSource || 'Not available',
    kalshiRules: kalshi.resolutionSource || 'Not available',
  };
}

/* ── Expected returns ─────────────────────────────────────────────── */

export function calculateReturns(match, spread) {
  if (!spread.available || !spread.hasNetArbitrage) {
    return {
      available: false,
      reason: spread.available ? 'No net arbitrage after fees' : 'Price data unavailable',
    };
  }

  const capital = spread.totalCost;
  const profit = spread.netArbitrageProfit;
  const absoluteReturn = capital > 0 ? round(profit / capital) : 0;

  const now = new Date();
  const endDate = match.polymarket.endDate
    ? new Date(match.polymarket.endDate)
    : match.kalshi.endDate
      ? new Date(match.kalshi.endDate)
      : null;

  let daysToExpiry = null;
  let annualizedReturn = null;
  let timeHorizon = 'unknown';

  if (endDate && endDate > now) {
    daysToExpiry = Math.ceil((endDate - now) / (1000 * 60 * 60 * 24));
    annualizedReturn = daysToExpiry > 0 ? round(absoluteReturn * (365 / daysToExpiry)) : null;
    timeHorizon = daysToExpiry <= 7 ? 'short' : daysToExpiry <= 30 ? 'medium' : daysToExpiry <= 90 ? 'long' : 'very_long';
  }

  return {
    available: true,
    capitalRequired: round(capital),
    grossProfit: round(spread.rawArbitrageProfit),
    fees: round(spread.fees),
    netProfit: round(profit),
    absoluteReturn: round(absoluteReturn * 100),
    daysToExpiry,
    annualizedReturn: annualizedReturn != null ? round(annualizedReturn * 100) : null,
    timeHorizon,
    strategy: spread.strategy,
    breakeven: round(capital),
  };
}

/* ── Risk assessment ──────────────────────────────────────────────── */

export function assessRisk(match, spread, liquidity, resolution) {
  const risks = [];

  // Platform risk
  risks.push({
    category: 'Platform',
    factor: 'Polymarket regulatory status',
    level: 'medium',
    score: 40,
    detail: 'Polymarket operates offshore; US access restrictions apply',
  });
  risks.push({
    category: 'Platform',
    factor: 'Kalshi regulatory status',
    level: 'low',
    score: 20,
    detail: 'CFTC-regulated designated contract market',
  });

  // Liquidity risk
  if (liquidity.combinedScore < 30) {
    risks.push({
      category: 'Liquidity',
      factor: 'Low market liquidity',
      level: 'high',
      score: 80,
      detail: 'Thin order books may result in significant slippage',
    });
  } else if (liquidity.combinedScore < 60) {
    risks.push({
      category: 'Liquidity',
      factor: 'Moderate market liquidity',
      level: 'medium',
      score: 45,
      detail: 'Some slippage possible on larger orders',
    });
  } else {
    risks.push({
      category: 'Liquidity',
      factor: 'Adequate liquidity',
      level: 'low',
      score: 15,
      detail: 'Sufficient depth for reasonable trade sizes',
    });
  }

  // Settlement / basis risk
  if (resolution.alignmentRating === 'weak') {
    risks.push({
      category: 'Settlement',
      factor: 'Weak resolution alignment',
      level: 'high',
      score: 85,
      detail: 'Contracts may resolve differently due to differing rules or timing',
    });
  } else if (resolution.alignmentRating === 'moderate') {
    risks.push({
      category: 'Settlement',
      factor: 'Moderate resolution alignment',
      level: 'medium',
      score: 50,
      detail: 'Some differences in resolution criteria detected',
    });
  } else {
    risks.push({
      category: 'Settlement',
      factor: 'Strong resolution alignment',
      level: 'low',
      score: 15,
      detail: 'Resolution criteria appear well-aligned',
    });
  }

  // Time risk
  if (resolution.timeDiffDays != null && resolution.timeDiffDays > 7) {
    risks.push({
      category: 'Timing',
      factor: 'Resolution date mismatch',
      level: resolution.timeDiffDays > 30 ? 'high' : 'medium',
      score: resolution.timeDiffDays > 30 ? 75 : 45,
      detail: `${Math.round(resolution.timeDiffDays)}-day gap between contract expiration dates`,
    });
  }

  // Capital lockup risk
  const returns = calculateReturns(match, spread);
  if (returns.available && returns.daysToExpiry && returns.daysToExpiry > 90) {
    risks.push({
      category: 'Capital',
      factor: 'Extended capital lockup',
      level: 'medium',
      score: 50,
      detail: `Capital locked for ${returns.daysToExpiry} days until resolution`,
    });
  }

  // Execution risk
  if (spread.available && spread.hasNetArbitrage && spread.netArbitrageProfit < 0.02) {
    risks.push({
      category: 'Execution',
      factor: 'Thin margin',
      level: 'high',
      score: 70,
      detail: 'Net profit margin is very thin; execution costs may eliminate gains',
    });
  }

  const avgScore = risks.reduce((sum, r) => sum + r.score, 0) / risks.length;
  const overallLevel = avgScore >= 60 ? 'high' : avgScore >= 35 ? 'medium' : 'low';

  return {
    risks,
    overallScore: Math.round(avgScore),
    overallLevel,
    recommendation: overallLevel === 'high'
      ? 'Exercise caution — significant risk factors present'
      : overallLevel === 'medium'
        ? 'Proceed with awareness — moderate risks identified'
        : 'Favorable risk profile — standard precautions apply',
  };
}

/* ── Full pipeline ────────────────────────────────────────────────── */

export function analyzeArbitrage(polyRaw, kalshiRaw) {
  const polyMarkets = polyRaw.map(normalizePolymarket).filter((m) => m.active && m.yesPrice != null);
  const kalshiMarkets = kalshiRaw.map(normalizeKalshi).filter((m) => m.active && m.yesPrice != null);

  const matches = matchMarkets(polyMarkets, kalshiMarkets);

  const opportunities = matches.map((match) => {
    const spread = analyzeSpread(match);
    const liquidity = analyzeLiquidity(match);
    const resolution = analyzeResolution(match);
    const returns = calculateReturns(match, spread);
    const risk = assessRisk(match, spread, liquidity, resolution);

    return {
      id: `${match.polymarket.id}_${match.kalshi.id}`,
      polymarket: match.polymarket,
      kalshi: match.kalshi,
      matchScore: match.matchScore,
      matchConfidence: match.matchConfidence,
      spread,
      liquidity,
      resolution,
      returns,
      risk,
    };
  });

  // Sort: arbitrage opportunities first (by net profit desc), then by spread
  opportunities.sort((a, b) => {
    if (a.spread.hasNetArbitrage && !b.spread.hasNetArbitrage) return -1;
    if (!a.spread.hasNetArbitrage && b.spread.hasNetArbitrage) return 1;
    if (a.spread.hasNetArbitrage && b.spread.hasNetArbitrage) {
      return b.spread.netArbitrageProfit - a.spread.netArbitrageProfit;
    }
    return (b.spread.yesSpread || 0) - (a.spread.yesSpread || 0);
  });

  const arbCount = opportunities.filter((o) => o.spread.hasNetArbitrage).length;
  const avgSpread = opportunities.reduce((s, o) => s + (o.spread.yesSpread || 0), 0) / (opportunities.length || 1);

  // Also provide standalone market summaries for dashboard display when no matches found
  const polyTopMarkets = polyMarkets
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 20)
    .map((m) => ({
      id: m.id,
      title: m.title,
      exchange: 'polymarket',
      yesPrice: m.yesPrice,
      noPrice: m.noPrice,
      volume: m.volume,
      liquidity: m.liquidity,
      slug: m.slug,
      endDate: m.endDate,
    }));

  const kalshiTopMarkets = kalshiMarkets
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 20)
    .map((m) => ({
      id: m.id,
      title: m.title,
      exchange: 'kalshi',
      yesPrice: m.yesPrice,
      noPrice: m.noPrice,
      volume: m.volume,
      liquidity: m.liquidity,
      slug: m.slug,
      endDate: m.endDate,
    }));

  return {
    opportunities,
    polyTopMarkets,
    kalshiTopMarkets,
    summary: {
      totalMatches: opportunities.length,
      arbitrageCount: arbCount,
      averageSpread: round(avgSpread),
      polymarketsScanned: polyMarkets.length,
      kalshiScanned: kalshiMarkets.length,
      timestamp: new Date().toISOString(),
    },
  };
}

/* ── Utility ──────────────────────────────────────────────────────── */

function round(n, decimals = 4) {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}
