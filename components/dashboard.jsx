'use client';

import { useState, useEffect, useCallback } from 'react';
import { analyzeArbitrage } from '../lib/analysis';

const TABS = ['opportunities', 'markets', 'smartmoney', 'spread', 'liquidity', 'resolution', 'returns', 'risk'];
const TAB_LABELS = {
  opportunities: 'Arbitrage',
  markets: 'Markets',
  smartmoney: 'Smart Money',
  spread: 'Spread Analysis',
  liquidity: 'Liquidity',
  resolution: 'Resolution',
  returns: 'Returns',
  risk: 'Risk',
};

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('opportunities');
  const [selectedOpp, setSelectedOpp] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [orderFlow, setOrderFlow] = useState(null);
  const [orderFlowLoading, setOrderFlowLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [polyRes, kalshiRes] = await Promise.all([
        fetch('/api/polymarket'),
        fetch('/api/kalshi'),
      ]);

      const polyData = polyRes.ok ? await polyRes.json() : [];
      const kalshiData = kalshiRes.ok ? await kalshiRes.json() : [];

      if (!polyRes.ok && !kalshiRes.ok) {
        throw new Error(
          `Both APIs failed: Polymarket ${polyRes.status}, Kalshi ${kalshiRes.status}`
        );
      }

      const polyMarkets = Array.isArray(polyData) ? polyData : polyData.data || polyData.markets || [];
      const kalshiMarkets = Array.isArray(kalshiData) ? kalshiData : kalshiData.data || kalshiData.markets || [];

      const result = analyzeArbitrage(polyMarkets, kalshiMarkets);
      setData(result);
      setLastRefresh(new Date());
      if (result.opportunities.length > 0 && !selectedOpp) {
        setSelectedOpp(result.opportunities[0]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedOpp]);

  const fetchOrderFlow = useCallback(async () => {
    setOrderFlowLoading(true);
    try {
      const res = await fetch('/api/polymarket/trades?limit=200');
      if (res.ok) {
        const flowData = await res.json();
        setOrderFlow(flowData);
      }
    } catch {
      // silently fail - order flow is supplementary
    } finally {
      setOrderFlowLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    fetchOrderFlow();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      fetchData();
      fetchOrderFlow();
    }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchData, fetchOrderFlow]);

  return (
    <div className="flex flex-col gap-6">
      {/* Stats Bar */}
      <StatsBar data={data} loading={loading} lastRefresh={lastRefresh} orderFlow={orderFlow} />

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 text-sm font-medium rounded transition-colors ${
                activeTab === tab
                  ? 'bg-teal-500/20 text-teal-300 ring-1 ring-teal-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
              }`}
            >
              {TAB_LABELS[tab]}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-teal-500"
            />
            Auto-refresh (30s)
          </label>
          <button
            onClick={() => { fetchData(); fetchOrderFlow(); }}
            disabled={loading}
            className="btn text-xs !py-1.5 !px-3"
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="p-4 rounded bg-red-900/30 border border-red-700/50 text-red-300 text-sm">
          <strong>Error:</strong> {error}
          <p className="mt-1 text-red-400/70">
            The dashboard will show analysis once live data is available. External APIs may be temporarily unreachable.
          </p>
        </div>
      )}

      {/* Main Content */}
      {activeTab === 'opportunities' && (
        <OpportunitiesTable
          data={data}
          loading={loading}
          selectedOpp={selectedOpp}
          onSelect={setSelectedOpp}
        />
      )}

      {activeTab === 'markets' && (
        <MarketsOverview data={data} loading={loading} />
      )}

      {activeTab === 'smartmoney' && (
        <SmartMoneyPanel orderFlow={orderFlow} loading={orderFlowLoading} onRefresh={fetchOrderFlow} />
      )}

      {activeTab === 'spread' && (
        <SpreadPanel opp={selectedOpp} data={data} />
      )}

      {activeTab === 'liquidity' && (
        <LiquidityPanel opp={selectedOpp} data={data} />
      )}

      {activeTab === 'resolution' && (
        <ResolutionPanel opp={selectedOpp} data={data} />
      )}

      {activeTab === 'returns' && (
        <ReturnsPanel opp={selectedOpp} data={data} />
      )}

      {activeTab === 'risk' && (
        <RiskPanel opp={selectedOpp} data={data} />
      )}

      {/* Detail panel on opportunities tab */}
      {activeTab === 'opportunities' && selectedOpp && (
        <DetailPanel opp={selectedOpp} />
      )}
    </div>
  );
}

/* ── Stats Bar ─────────────────────────────────────────────────── */

function StatsBar({ data, loading, lastRefresh, orderFlow }) {
  const stats = data?.summary || {};
  const flowLevel = orderFlow?.analysis?.informedLevel;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
      <StatCard label="Matched Markets" value={loading ? '...' : stats.totalMatches ?? 0} />
      <StatCard
        label="Arb Opportunities"
        value={loading ? '...' : stats.arbitrageCount ?? 0}
        highlight={stats.arbitrageCount > 0}
      />
      <StatCard
        label="Avg Spread"
        value={loading ? '...' : `${((stats.averageSpread || 0) * 100).toFixed(1)}¢`}
      />
      <StatCard
        label="Markets Scanned"
        value={loading ? '...' : `${stats.polymarketsScanned ?? 0} / ${stats.kalshiScanned ?? 0}`}
        sublabel={lastRefresh ? `Updated ${lastRefresh.toLocaleTimeString()}` : ''}
      />
      <StatCard
        label="Smart Money"
        value={flowLevel ? flowLevel.toUpperCase() : '...'}
        highlight={flowLevel === 'high'}
        sublabel={orderFlow?.analysis?.available ? `Score: ${orderFlow.analysis.informedScore}/100` : ''}
      />
    </div>
  );
}

function StatCard({ label, value, sublabel, highlight }) {
  return (
    <div className="rounded-lg bg-slate-800/60 border border-slate-700/50 p-4">
      <div className="text-xs text-slate-400 uppercase tracking-wide mb-1">{label}</div>
      <div className={`text-2xl font-bold ${highlight ? 'text-emerald-400' : 'text-white'}`}>
        {value}
      </div>
      {sublabel && <div className="text-xs text-slate-500 mt-1">{sublabel}</div>}
    </div>
  );
}

/* ── Markets Overview ──────────────────────────────────────────── */

function MarketsOverview({ data, loading }) {
  if (loading) return <LoadingState message="Fetching markets..." />;
  if (!data) return <EmptyState message="No data available." />;

  const polyMarkets = data.polyTopMarkets || [];
  const kalshiMarkets = data.kalshiTopMarkets || [];

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title={`Polymarket Top Markets (${data.summary?.polymarketsScanned ?? 0} scanned)`}>
        {polyMarkets.length === 0 ? (
          <div className="text-slate-500 text-sm text-center py-4">No Polymarket data available</div>
        ) : (
          <div className="space-y-1.5 max-h-[500px] overflow-auto">
            {polyMarkets.map((m) => (
              <MarketRow key={m.id} market={m} />
            ))}
          </div>
        )}
      </Panel>

      <Panel title={`Kalshi Top Markets (${data.summary?.kalshiScanned ?? 0} scanned)`}>
        {kalshiMarkets.length === 0 ? (
          <div className="text-slate-500 text-sm text-center py-4">No Kalshi data available</div>
        ) : (
          <div className="space-y-1.5 max-h-[500px] overflow-auto">
            {kalshiMarkets.map((m) => (
              <MarketRow key={m.id} market={m} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function MarketRow({ market }) {
  return (
    <div className="flex items-center gap-3 p-2 rounded hover:bg-slate-700/30 text-sm">
      <div className="flex-1 min-w-0">
        <div className="text-slate-200 truncate">{market.title}</div>
        <div className="text-xs text-slate-500 mt-0.5">
          Vol: {formatUSD(market.volume)} | Liq: {formatUSD(market.liquidity)}
        </div>
      </div>
      <div className="text-right shrink-0">
        {market.yesPrice != null ? (
          <div className="flex gap-3 items-center">
            <span className="text-emerald-400 font-mono text-xs">
              YES {(market.yesPrice * 100).toFixed(1)}¢
            </span>
            {market.noPrice != null && (
              <span className="text-red-400 font-mono text-xs">
                NO {(market.noPrice * 100).toFixed(1)}¢
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-500 text-xs">No price</span>
        )}
      </div>
    </div>
  );
}

/* ── Smart Money Panel ─────────────────────────────────────────── */

function SmartMoneyPanel({ orderFlow, loading, onRefresh }) {
  if (loading && !orderFlow) return <LoadingState message="Analyzing order flow..." />;

  if (!orderFlow || !orderFlow.analysis?.available) {
    return (
      <div className="space-y-4">
        <EmptyState message="Order flow data is loading or unavailable. This feature analyzes recent Polymarket trades to detect informed trading patterns." />
        <div className="text-center">
          <button onClick={onRefresh} className="btn text-xs !py-1.5 !px-3">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const a = orderFlow.analysis;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Informed Flow Score */}
      <div className="md:col-span-2">
        <Panel title="Informed Order Flow Analysis">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-center">
            <div>
              <div className={`text-4xl font-bold ${a.informedLevel === 'high' ? 'text-emerald-400' : a.informedLevel === 'medium' ? 'text-yellow-400' : 'text-slate-400'}`}>
                {a.informedScore}
              </div>
              <div className="text-xs text-slate-400 mt-1">Informed Score</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white">{a.totalTrades}</div>
              <div className="text-xs text-slate-400 mt-1">Total Trades</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white">{a.uniqueTraders}</div>
              <div className="text-xs text-slate-400 mt-1">Unique Traders</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white">{formatUSD(a.totalVolume)}</div>
              <div className="text-xs text-slate-400 mt-1">Total Volume</div>
            </div>
            <div>
              <div className={`text-2xl font-bold ${a.buyRatio > 0.6 ? 'text-emerald-400' : a.buyRatio < 0.4 ? 'text-red-400' : 'text-slate-300'}`}>
                {(a.buyRatio * 100).toFixed(0)}%
              </div>
              <div className="text-xs text-slate-400 mt-1">Buy Ratio</div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Signals */}
      <Panel title="Flow Signals">
        {a.signals.length === 0 ? (
          <div className="text-slate-500 text-sm text-center py-4">No strong signals detected</div>
        ) : (
          <div className="space-y-2">
            {a.signals.map((signal, i) => (
              <div
                key={i}
                className={`p-3 rounded text-sm border ${
                  signal.severity === 'high'
                    ? 'bg-emerald-900/20 border-emerald-700/40 text-emerald-300'
                    : 'bg-yellow-900/20 border-yellow-700/40 text-yellow-300'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium uppercase text-xs">[{signal.type.replace('_', ' ')}]</span>
                  <SignalBadge severity={signal.severity} />
                </div>
                <div>{signal.message}</div>
                {signal.detail && <div className="text-xs mt-1 opacity-70">{signal.detail}</div>}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Buy/Sell Flow Visualization */}
      <Panel title="Order Flow Balance">
        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-xs text-slate-400 mb-1">
              <span>Buys ({a.buyCount})</span>
              <span>Sells ({a.sellCount})</span>
            </div>
            <div className="h-4 rounded-full bg-slate-700 overflow-hidden flex">
              <div
                className="h-full bg-emerald-500/70 transition-all"
                style={{ width: `${a.buyRatio * 100}%` }}
              />
              <div
                className="h-full bg-red-500/70 transition-all"
                style={{ width: `${(1 - a.buyRatio) * 100}%` }}
              />
            </div>
          </div>
          <div className="text-center">
            <span className={`text-lg font-bold ${a.buyRatio > 0.6 ? 'text-emerald-400' : a.buyRatio < 0.4 ? 'text-red-400' : 'text-slate-300'}`}>
              {a.buyRatio > 0.6 ? 'Bullish Flow' : a.buyRatio < 0.4 ? 'Bearish Flow' : 'Balanced Flow'}
            </span>
          </div>
        </div>
      </Panel>

      {/* Large Traders */}
      <div className="md:col-span-2">
        <Panel title="Top Traders by Volume (Successful/Informed Traders)">
          {a.largeTraders.length === 0 ? (
            <div className="text-slate-500 text-sm text-center py-4">No significant traders detected</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-400 uppercase tracking-wider">
                    <th className="text-left p-2">Trader</th>
                    <th className="text-right p-2">Volume</th>
                    <th className="text-center p-2">Trades</th>
                    <th className="text-right p-2">Buy Vol</th>
                    <th className="text-right p-2">Sell Vol</th>
                    <th className="text-right p-2">Avg Price</th>
                    <th className="text-center p-2">Markets</th>
                    <th className="text-center p-2">Bias</th>
                  </tr>
                </thead>
                <tbody>
                  {a.largeTraders.map((trader, i) => {
                    const bias = trader.buyVolume / (trader.buyVolume + trader.sellVolume || 1);
                    return (
                      <tr key={i} className="border-t border-slate-700/30">
                        <td className="p-2 text-slate-200">
                          <div className="font-medium">{trader.pseudonym || trader.name}</div>
                        </td>
                        <td className="p-2 text-right font-mono text-white">{formatUSD(trader.totalSize)}</td>
                        <td className="p-2 text-center">{trader.tradeCount}</td>
                        <td className="p-2 text-right font-mono text-emerald-400">{formatUSD(trader.buyVolume)}</td>
                        <td className="p-2 text-right font-mono text-red-400">{formatUSD(trader.sellVolume)}</td>
                        <td className="p-2 text-right font-mono">{(trader.avgPrice * 100).toFixed(1)}¢</td>
                        <td className="p-2 text-center">{trader.markets}</td>
                        <td className="p-2 text-center">
                          <span className={`px-2 py-0.5 text-xs rounded font-medium ${
                            bias > 0.7 ? 'bg-emerald-500/20 text-emerald-400' :
                            bias < 0.3 ? 'bg-red-500/20 text-red-400' :
                            'bg-slate-500/20 text-slate-400'
                          }`}>
                            {bias > 0.7 ? 'Buyer' : bias < 0.3 ? 'Seller' : 'Mixed'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {/* Recent Trades */}
      <div className="md:col-span-2">
        <Panel title="Recent Trades">
          {!orderFlow.trades || orderFlow.trades.length === 0 ? (
            <div className="text-slate-500 text-sm text-center py-4">No recent trades</div>
          ) : (
            <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-800">
                  <tr className="text-xs text-slate-400 uppercase tracking-wider">
                    <th className="text-left p-2">Market</th>
                    <th className="text-center p-2">Side</th>
                    <th className="text-right p-2">Size</th>
                    <th className="text-right p-2">Price</th>
                    <th className="text-left p-2">Trader</th>
                    <th className="text-right p-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {orderFlow.trades.map((trade, i) => (
                    <tr key={i} className="border-t border-slate-700/30">
                      <td className="p-2 max-w-[200px]">
                        <div className="text-slate-300 truncate">{trade.title}</div>
                        <div className="text-xs text-slate-500">{trade.outcome}</div>
                      </td>
                      <td className="p-2 text-center">
                        <span className={`px-2 py-0.5 text-xs rounded font-medium ${
                          trade.side === 'BUY' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'
                        }`}>
                          {trade.side}
                        </span>
                      </td>
                      <td className="p-2 text-right font-mono text-white">${trade.size?.toFixed(2)}</td>
                      <td className="p-2 text-right font-mono">{(trade.price * 100).toFixed(1)}¢</td>
                      <td className="p-2 text-slate-400 text-xs">{trade.pseudonym || trade.name || trade.proxyWallet?.slice(0, 10)}</td>
                      <td className="p-2 text-right text-xs text-slate-500">
                        {trade.timestamp ? new Date(trade.timestamp * 1000).toLocaleTimeString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function SignalBadge({ severity }) {
  const colors = {
    high: 'bg-emerald-500/20 text-emerald-400',
    medium: 'bg-yellow-500/20 text-yellow-400',
    low: 'bg-slate-500/20 text-slate-400',
  };
  return (
    <span className={`px-1.5 py-0.5 text-[10px] rounded font-medium uppercase ${colors[severity] || colors.low}`}>
      {severity}
    </span>
  );
}

/* ── Opportunities Table ───────────────────────────────────────── */

function OpportunitiesTable({ data, loading, selectedOpp, onSelect }) {
  if (loading) return <LoadingState message="Fetching markets and running analysis..." />;
  if (!data || data.opportunities.length === 0) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded bg-slate-800/60 border border-slate-700/50 text-sm">
          <div className="text-slate-300 font-medium mb-2">No cross-platform matches found</div>
          <div className="text-slate-500">
            Markets are matched by title keyword similarity between Polymarket and Kalshi.
            Check the <strong>Markets</strong> tab to see individual exchange data, or <strong>Smart Money</strong> for order flow analysis.
          </div>
          {data && (
            <div className="mt-3 text-xs text-slate-500">
              Scanned {data.summary?.polymarketsScanned ?? 0} Polymarket and {data.summary?.kalshiScanned ?? 0} Kalshi markets
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-700/50">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-800/80 text-slate-400 text-xs uppercase tracking-wider">
            <th className="text-left p-3">Market</th>
            <th className="text-center p-3">Match</th>
            <th className="text-right p-3">Poly YES</th>
            <th className="text-right p-3">Kalshi YES</th>
            <th className="text-right p-3">Spread</th>
            <th className="text-center p-3">Arb?</th>
            <th className="text-right p-3">Net Profit</th>
            <th className="text-center p-3">Risk</th>
          </tr>
        </thead>
        <tbody>
          {data.opportunities.map((opp) => {
            const isSelected = selectedOpp?.id === opp.id;
            return (
              <tr
                key={opp.id}
                onClick={() => onSelect(opp)}
                className={`border-t border-slate-700/30 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-teal-500/10'
                    : 'hover:bg-slate-700/30'
                }`}
              >
                <td className="p-3 max-w-xs">
                  <div className="font-medium text-white truncate">{opp.polymarket.title}</div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">{opp.kalshi.title}</div>
                </td>
                <td className="p-3 text-center">
                  <ConfidenceBadge level={opp.matchConfidence} />
                </td>
                <td className="p-3 text-right font-mono text-slate-300">
                  {opp.spread.available ? formatCents(opp.spread.polyYes) : '—'}
                </td>
                <td className="p-3 text-right font-mono text-slate-300">
                  {opp.spread.available ? formatCents(opp.spread.kalshiYes) : '—'}
                </td>
                <td className="p-3 text-right font-mono">
                  <span className={opp.spread.yesSpread > 0.05 ? 'text-yellow-400' : 'text-slate-300'}>
                    {opp.spread.available ? formatCents(opp.spread.yesSpread) : '—'}
                  </span>
                </td>
                <td className="p-3 text-center">
                  {opp.spread.hasNetArbitrage ? (
                    <span className="text-emerald-400 font-bold">YES</span>
                  ) : opp.spread.hasArbitrage ? (
                    <span className="text-yellow-400 text-xs">Gross only</span>
                  ) : (
                    <span className="text-slate-500">No</span>
                  )}
                </td>
                <td className="p-3 text-right font-mono">
                  {opp.spread.hasNetArbitrage ? (
                    <span className="text-emerald-400">
                      {formatCents(opp.spread.netArbitrageProfit)}
                    </span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="p-3 text-center">
                  <RiskBadge level={opp.risk.overallLevel} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ── Spread Panel ──────────────────────────────────────────────── */

function SpreadPanel({ opp, data }) {
  if (!data) return <EmptyState message="Load data first to see spread analysis." />;
  if (!opp) return <EmptyState message="Select a market pair from the Opportunities tab." />;

  const s = opp.spread;
  if (!s.available) return <EmptyState message="Price data unavailable for this market pair." />;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Price Comparison">
        <div className="space-y-4">
          <PriceRow label="YES Price" polyVal={formatCents(s.polyYes)} kalshiVal={formatCents(s.kalshiYes)} />
          <PriceRow label="NO Price" polyVal={formatCents(s.polyNo)} kalshiVal={formatCents(s.kalshiNo)} />
          <div className="border-t border-slate-700/50 pt-3">
            <PriceRow label="YES Spread" value={formatCents(s.yesSpread)} />
            {s.noSpread != null && <PriceRow label="NO Spread" value={formatCents(s.noSpread)} />}
          </div>
          <div className="text-xs text-slate-500">
            Direction: {s.spreadDirection === 'poly_higher' ? 'Polymarket priced higher' : 'Kalshi priced higher'}
          </div>
        </div>
      </Panel>

      <Panel title="Arbitrage Analysis">
        <div className="space-y-3">
          <div className="flex justify-between">
            <span className="text-slate-400">Buy YES on</span>
            <span className="font-medium capitalize">{s.buyYesOn}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Buy NO on</span>
            <span className="font-medium capitalize">{s.buyNoOn}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Total cost</span>
            <span className="font-mono">{formatCents(s.totalCost)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Gross profit</span>
            <span className="font-mono text-emerald-400">{formatCents(s.rawArbitrageProfit)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Est. fees</span>
            <span className="font-mono text-red-400">-{formatCents(s.fees)}</span>
          </div>
          <div className="border-t border-slate-700/50 pt-2 flex justify-between font-bold">
            <span>Net profit</span>
            <span className={s.hasNetArbitrage ? 'text-emerald-400' : 'text-red-400'}>
              {formatCents(s.netArbitrageProfit)}
            </span>
          </div>
          {s.strategy && (
            <div className="mt-3 p-3 rounded bg-emerald-900/20 border border-emerald-700/30 text-sm text-emerald-300">
              {s.strategy}
            </div>
          )}
        </div>
      </Panel>

      {/* All opportunities spread overview */}
      <div className="md:col-span-2">
        <Panel title="All Matched Spreads">
          <div className="space-y-2">
            {data.opportunities.map((o) => (
              <div key={o.id} className="flex items-center gap-3 text-sm">
                <div className="flex-1 truncate text-slate-300">{o.polymarket.title}</div>
                <div className="w-24 text-right font-mono">
                  {o.spread.available ? formatCents(o.spread.yesSpread) : '—'}
                </div>
                <div className="w-20">
                  <div
                    className="h-2 rounded-full bg-teal-500/60"
                    style={{ width: `${Math.min(100, (o.spread.yesSpread || 0) * 500)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ── Liquidity Panel ───────────────────────────────────────────── */

function LiquidityPanel({ opp, data }) {
  if (!data) return <EmptyState message="Load data first to see liquidity analysis." />;
  if (!opp) return <EmptyState message="Select a market pair from the Opportunities tab." />;

  const liq = opp.liquidity;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Polymarket Liquidity">
        <MetricList
          items={[
            { label: 'Total Volume', value: formatUSD(liq.polymarket.volume) },
            { label: '24h Volume', value: formatUSD(liq.polymarket.volume24h) },
            { label: 'Liquidity Pool', value: formatUSD(liq.polymarket.liquidity) },
            { label: 'Score', value: `${liq.polymarket.score}/100` },
            { label: 'Rating', value: liq.polymarket.rating, badge: true },
          ]}
        />
      </Panel>

      <Panel title="Kalshi Liquidity">
        <MetricList
          items={[
            { label: 'Total Volume', value: formatNumber(liq.kalshi.volume) + ' contracts' },
            { label: '24h Volume', value: formatNumber(liq.kalshi.volume24h) + ' contracts' },
            { label: 'Open Interest', value: formatNumber(liq.kalshi.openInterest) },
            { label: 'Bid-Ask Spread', value: liq.kalshi.bidAskSpread != null ? formatCents(liq.kalshi.bidAskSpread) : '—' },
            { label: 'Score', value: `${liq.kalshi.score}/100` },
            { label: 'Rating', value: liq.kalshi.rating, badge: true },
          ]}
        />
      </Panel>

      <div className="md:col-span-2">
        <Panel title="Combined Assessment">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-3xl font-bold text-teal-400">{liq.combinedScore}</div>
              <div className="text-xs text-slate-400 mt-1">Combined Score</div>
            </div>
            <div>
              <div className={`text-3xl font-bold ${liq.executionRisk === 'low' ? 'text-emerald-400' : liq.executionRisk === 'medium' ? 'text-yellow-400' : 'text-red-400'}`}>
                {liq.executionRisk.toUpperCase()}
              </div>
              <div className="text-xs text-slate-400 mt-1">Execution Risk</div>
            </div>
            <div>
              <div className={`text-3xl font-bold ${liq.slippageWarning ? 'text-red-400' : 'text-emerald-400'}`}>
                {liq.slippageWarning ? 'YES' : 'NO'}
              </div>
              <div className="text-xs text-slate-400 mt-1">Slippage Warning</div>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ── Resolution Panel ──────────────────────────────────────────── */

function ResolutionPanel({ opp, data }) {
  if (!data) return <EmptyState message="Load data first to see resolution analysis." />;
  if (!opp) return <EmptyState message="Select a market pair from the Opportunities tab." />;

  const res = opp.resolution;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <Panel title="Alignment Overview">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
            <div>
              <div className="text-3xl font-bold text-teal-400">{res.alignmentScore}</div>
              <div className="text-xs text-slate-400 mt-1">Alignment Score</div>
            </div>
            <div>
              <div className={`text-lg font-bold capitalize ${res.alignmentRating === 'strong' ? 'text-emerald-400' : res.alignmentRating === 'moderate' ? 'text-yellow-400' : 'text-red-400'}`}>
                {res.alignmentRating}
              </div>
              <div className="text-xs text-slate-400 mt-1">Rating</div>
            </div>
            <div>
              <div className="text-lg font-bold text-slate-200">{res.ruleOverlap != null ? `${(res.ruleOverlap * 100).toFixed(0)}%` : '—'}</div>
              <div className="text-xs text-slate-400 mt-1">Rule Overlap</div>
            </div>
            <div>
              <div className="text-lg font-bold text-slate-200">{res.timeDiffDays != null ? `${res.timeDiffDays.toFixed(0)}d` : '—'}</div>
              <div className="text-xs text-slate-400 mt-1">Date Difference</div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Polymarket Resolution">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">End Date</span>
            <span>{res.polyEndDate ? new Date(res.polyEndDate).toLocaleDateString() : '—'}</span>
          </div>
          <div>
            <div className="text-slate-400 mb-1">Rules / Source</div>
            <div className="p-2 rounded bg-slate-900/50 text-xs text-slate-300 max-h-40 overflow-auto whitespace-pre-wrap">
              {res.polyRules}
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Kalshi Resolution">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">End Date</span>
            <span>{res.kalshiEndDate ? new Date(res.kalshiEndDate).toLocaleDateString() : '—'}</span>
          </div>
          <div>
            <div className="text-slate-400 mb-1">Rules / Source</div>
            <div className="p-2 rounded bg-slate-900/50 text-xs text-slate-300 max-h-40 overflow-auto whitespace-pre-wrap">
              {res.kalshiRules}
            </div>
          </div>
        </div>
      </Panel>

      {res.flags.length > 0 && (
        <div className="md:col-span-2">
          <Panel title="Flags & Warnings">
            <div className="space-y-2">
              {res.flags.map((flag, i) => (
                <div
                  key={i}
                  className={`p-3 rounded text-sm border ${
                    flag.severity === 'high'
                      ? 'bg-red-900/20 border-red-700/40 text-red-300'
                      : 'bg-yellow-900/20 border-yellow-700/40 text-yellow-300'
                  }`}
                >
                  <span className="font-medium uppercase text-xs mr-2">[{flag.type}]</span>
                  {flag.message}
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

/* ── Returns Panel ─────────────────────────────────────────────── */

function ReturnsPanel({ opp, data }) {
  if (!data) return <EmptyState message="Load data first to see returns analysis." />;
  if (!opp) return <EmptyState message="Select a market pair from the Opportunities tab." />;

  const ret = opp.returns;

  if (!ret.available) {
    return (
      <Panel title="Expected Returns">
        <div className="text-slate-400 text-center py-8">{ret.reason}</div>
      </Panel>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Return Metrics">
        <MetricList
          items={[
            { label: 'Capital Required', value: formatCents(ret.capitalRequired) + ' per unit' },
            { label: 'Gross Profit', value: formatCents(ret.grossProfit) },
            { label: 'Fees', value: formatCents(ret.fees) },
            { label: 'Net Profit', value: formatCents(ret.netProfit), highlight: true },
            { label: 'Return on Capital', value: `${ret.absoluteReturn.toFixed(2)}%`, highlight: true },
          ]}
        />
      </Panel>

      <Panel title="Time Horizon">
        <MetricList
          items={[
            { label: 'Days to Expiry', value: ret.daysToExpiry ?? '—' },
            {
              label: 'Time Horizon',
              value: { short: 'Short (< 7d)', medium: 'Medium (7-30d)', long: 'Long (30-90d)', very_long: 'Very Long (90d+)', unknown: 'Unknown' }[ret.timeHorizon],
              badge: true,
            },
            { label: 'Annualized Return', value: ret.annualizedReturn != null ? `${ret.annualizedReturn.toFixed(1)}%` : '—', highlight: true },
            { label: 'Breakeven', value: formatCents(ret.breakeven) + ' per unit' },
          ]}
        />
      </Panel>

      {ret.strategy && (
        <div className="md:col-span-2">
          <Panel title="Strategy">
            <div className="p-4 rounded bg-emerald-900/20 border border-emerald-700/30 text-emerald-300">
              {ret.strategy}
            </div>
          </Panel>
        </div>
      )}

      {/* All opportunities returns table */}
      <div className="md:col-span-2">
        <Panel title="Returns Overview (All Opportunities)">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 uppercase tracking-wider">
                  <th className="text-left p-2">Market</th>
                  <th className="text-right p-2">Net Profit</th>
                  <th className="text-right p-2">ROC</th>
                  <th className="text-right p-2">Days</th>
                  <th className="text-right p-2">Annualized</th>
                </tr>
              </thead>
              <tbody>
                {data.opportunities.filter((o) => o.returns.available).map((o) => (
                  <tr key={o.id} className="border-t border-slate-700/30">
                    <td className="p-2 truncate max-w-xs text-slate-300">{o.polymarket.title}</td>
                    <td className="p-2 text-right font-mono text-emerald-400">{formatCents(o.returns.netProfit)}</td>
                    <td className="p-2 text-right font-mono">{o.returns.absoluteReturn.toFixed(1)}%</td>
                    <td className="p-2 text-right">{o.returns.daysToExpiry ?? '—'}</td>
                    <td className="p-2 text-right font-mono text-teal-400">
                      {o.returns.annualizedReturn != null ? `${o.returns.annualizedReturn.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
                {data.opportunities.filter((o) => o.returns.available).length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-slate-500">No arbitrage returns available</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ── Risk Panel ────────────────────────────────────────────────── */

function RiskPanel({ opp, data }) {
  if (!data) return <EmptyState message="Load data first to see risk assessment." />;
  if (!opp) return <EmptyState message="Select a market pair from the Opportunities tab." />;

  const risk = opp.risk;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <Panel title="Overall Risk Assessment">
          <div className="flex items-center gap-6 justify-center py-4">
            <div className="text-center">
              <div className={`text-5xl font-bold ${risk.overallLevel === 'low' ? 'text-emerald-400' : risk.overallLevel === 'medium' ? 'text-yellow-400' : 'text-red-400'}`}>
                {risk.overallScore}
              </div>
              <div className="text-sm text-slate-400 mt-1">Risk Score</div>
            </div>
            <div className="text-left">
              <div className={`text-lg font-bold capitalize ${risk.overallLevel === 'low' ? 'text-emerald-400' : risk.overallLevel === 'medium' ? 'text-yellow-400' : 'text-red-400'}`}>
                {risk.overallLevel} Risk
              </div>
              <div className="text-sm text-slate-400 mt-1">{risk.recommendation}</div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Group risks by category */}
      {Object.entries(groupBy(risk.risks, 'category')).map(([category, risks]) => (
        <Panel key={category} title={`${category} Risk`}>
          <div className="space-y-3">
            {risks.map((r, i) => (
              <div key={i} className="flex items-start gap-3">
                <RiskBadge level={r.level} />
                <div>
                  <div className="text-sm font-medium text-slate-200">{r.factor}</div>
                  <div className="text-xs text-slate-400">{r.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ))}

      {/* Risk comparison across all opportunities */}
      <div className="md:col-span-2">
        <Panel title="Risk Comparison (All Opportunities)">
          <div className="space-y-2">
            {data.opportunities.map((o) => (
              <div key={o.id} className="flex items-center gap-3 text-sm">
                <RiskBadge level={o.risk.overallLevel} />
                <div className="flex-1 truncate text-slate-300">{o.polymarket.title}</div>
                <div className="w-16 text-right font-mono text-slate-400">{o.risk.overallScore}</div>
                <div className="w-24">
                  <div className="h-2 rounded-full bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${o.risk.overallLevel === 'low' ? 'bg-emerald-500' : o.risk.overallLevel === 'medium' ? 'bg-yellow-500' : 'bg-red-500'}`}
                      style={{ width: `${o.risk.overallScore}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ── Detail Panel (shown below opportunities table) ────────────── */

function DetailPanel({ opp }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Panel title="Spread Summary">
        {opp.spread.available ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-400">YES Spread</span>
              <span className="font-mono">{formatCents(opp.spread.yesSpread)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Net Arb Profit</span>
              <span className={`font-mono ${opp.spread.hasNetArbitrage ? 'text-emerald-400' : 'text-slate-400'}`}>
                {formatCents(opp.spread.netArbitrageProfit)}
              </span>
            </div>
            {opp.spread.strategy && (
              <div className="mt-2 p-2 rounded bg-emerald-900/20 border border-emerald-700/30 text-xs text-emerald-300">
                {opp.spread.strategy}
              </div>
            )}
          </div>
        ) : (
          <div className="text-slate-500 text-sm">No price data</div>
        )}
      </Panel>

      <Panel title="Liquidity">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">Combined Score</span>
            <span className="font-mono">{opp.liquidity.combinedScore}/100</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Execution Risk</span>
            <span className={`capitalize ${opp.liquidity.executionRisk === 'low' ? 'text-emerald-400' : opp.liquidity.executionRisk === 'medium' ? 'text-yellow-400' : 'text-red-400'}`}>
              {opp.liquidity.executionRisk}
            </span>
          </div>
        </div>
      </Panel>

      <Panel title="Risk & Returns">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">Risk Level</span>
            <RiskBadge level={opp.risk.overallLevel} />
          </div>
          {opp.returns.available ? (
            <>
              <div className="flex justify-between">
                <span className="text-slate-400">Return</span>
                <span className="font-mono text-emerald-400">{opp.returns.absoluteReturn.toFixed(1)}%</span>
              </div>
              {opp.returns.annualizedReturn != null && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Annualized</span>
                  <span className="font-mono text-teal-400">{opp.returns.annualizedReturn.toFixed(1)}%</span>
                </div>
              )}
            </>
          ) : (
            <div className="text-slate-500 text-xs">No arb returns</div>
          )}
        </div>
      </Panel>
    </div>
  );
}

/* ── Shared components ─────────────────────────────────────────── */

function Panel({ title, children }) {
  return (
    <div className="rounded-lg bg-slate-800/60 border border-slate-700/50 overflow-hidden">
      {title && (
        <div className="px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/50">
          <h3 className="text-sm font-semibold text-slate-300 !text-sm">{title}</h3>
        </div>
      )}
      <div className="p-4">{children}</div>
    </div>
  );
}

function PriceRow({ label, polyVal, kalshiVal, value }) {
  if (value) {
    return (
      <div className="flex justify-between text-sm">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-bold text-teal-400">{value}</span>
      </div>
    );
  }
  return (
    <div className="flex justify-between text-sm">
      <span className="text-slate-400">{label}</span>
      <div className="flex gap-6">
        <span className="font-mono text-blue-400" title="Polymarket">{polyVal}</span>
        <span className="font-mono text-purple-400" title="Kalshi">{kalshiVal}</span>
      </div>
    </div>
  );
}

function MetricList({ items }) {
  return (
    <div className="space-y-2.5">
      {items.map((item, i) => (
        <div key={i} className="flex justify-between items-center text-sm">
          <span className="text-slate-400">{item.label}</span>
          {item.badge ? (
            <span className="px-2 py-0.5 text-xs rounded bg-slate-700/60 text-slate-300 capitalize">
              {item.value}
            </span>
          ) : (
            <span className={`font-mono ${item.highlight ? 'text-teal-400 font-bold' : 'text-slate-200'}`}>
              {item.value}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function ConfidenceBadge({ level }) {
  const colors = {
    high: 'bg-emerald-500/20 text-emerald-400',
    medium: 'bg-yellow-500/20 text-yellow-400',
    low: 'bg-slate-500/20 text-slate-400',
  };
  return (
    <span className={`px-2 py-0.5 text-xs rounded font-medium ${colors[level] || colors.low}`}>
      {level}
    </span>
  );
}

function RiskBadge({ level }) {
  const colors = {
    high: 'bg-red-500/20 text-red-400',
    medium: 'bg-yellow-500/20 text-yellow-400',
    low: 'bg-emerald-500/20 text-emerald-400',
  };
  return (
    <span className={`px-2 py-0.5 text-xs rounded font-medium capitalize ${colors[level] || colors.medium}`}>
      {level}
    </span>
  );
}

function LoadingState({ message }) {
  return (
    <div className="text-center py-16">
      <div className="inline-block w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full animate-spin mb-4" />
      <div className="text-slate-400">{message}</div>
    </div>
  );
}

function EmptyState({ message }) {
  return (
    <div className="text-center py-12">
      <div className="text-slate-500">{message}</div>
    </div>
  );
}

/* ── Helpers ────────────────────────────────────────────────────── */

function formatCents(value) {
  if (value == null) return '—';
  return `${(value * 100).toFixed(1)}¢`;
}

function formatUSD(value) {
  if (value == null || value === 0) return '$0';
  if (value >= 1000000) return `$${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `$${(value / 1000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatNumber(value) {
  if (value == null || value === 0) return '0';
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return value.toLocaleString();
}

function groupBy(arr, key) {
  return arr.reduce((acc, item) => {
    const k = item[key];
    (acc[k] = acc[k] || []).push(item);
    return acc;
  }, {});
}
