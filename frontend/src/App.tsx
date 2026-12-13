import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  Brain,
  CheckCircle2,
  FlaskConical,
  Globe,
  LayoutGrid,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AccountInfo,
  BacktestRun,
  OrderItem,
  PositionItem,
  QuoteItem,
  RecommendationItem,
  SocialFeedItem,
  TechnicalSummary,
  TradingViewTechnicals,
  MainAccountSummary,
  EtoroPortfolioResponse,
} from './types';

type TabKey = 'screener' | 'technicals' | 'portfolio' | 'main' | 'advisor' | 'social' | 'backtest';

const DEFAULT_API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL?.replace(/\/$/, '') || '';

function getApiBase(): string {
  const saved = typeof window !== 'undefined' ? window.localStorage.getItem('TRADEBOT_API_URL') : null;
  return (saved || DEFAULT_API_BASE).replace(/\/$/, '');
}

async function safeJson(res: Response) {
  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('application/json')) {
    throw new Error('Backend API unreachable — connect your local FastAPI server (ngrok / localhost:8000).');
  }
  return res.json();
}

const PIE_COLORS = ['#111111', '#4B5563', '#6B7280', '#9CA3AF', '#D1D5DB', '#346538'];

function heatmapColor(chg: number): string {
  if (chg >= 2.0) return 'bg-[#EDF3EC] border-[#C8DEC6] text-[#224725]';
  if (chg >= 0.3) return 'bg-[#F4F8F3] border-[#DCE8DA] text-[#346538]';
  if (chg > -0.3) return 'bg-[#FFFFFF] border-[#EAEAEA] text-[#2F3437]';
  if (chg > -2.0) return 'bg-[#FDF4F4] border-[#F4DADA] text-[#9F2F2D]';
  return 'bg-[#FDEBEC] border-[#F2C7C9] text-[#7D1D1B]';
}

function verdictPill(verdict?: string): string {
  if (!verdict) return 'bg-[#F7F6F3] text-[#787774] border-[#EAEAEA]';
  if (verdict.includes('BUY')) return 'bg-[#EDF3EC] text-[#346538] border-[#C8DEC6]';
  if (verdict.includes('SELL')) return 'bg-[#FDEBEC] text-[#9F2F2D] border-[#F2C7C9]';
  return 'bg-[#F7F6F3] text-[#787774] border-[#EAEAEA]';
}

function ratingColor(rating: string): string {
  const r = rating.toLowerCase();
  if (r.includes('buy')) return 'text-[#346538]';
  if (r.includes('sell')) return 'text-[#9F2F2D]';
  return 'text-[#787774]';
}

function GaugeMeter({ title, summary }: { title: string; summary: TechnicalSummary }) {
  const angle = Math.max(-75, Math.min(75, summary.score * 75));
  return (
    <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-5 flex flex-col items-center">
      <div className="text-[11px] font-medium uppercase tracking-wider text-[#787774] mb-2">{title}</div>
      <svg viewBox="0 0 200 115" className="w-48 h-28">
        <path d="M 20 100 A 80 80 0 0 1 43 43" fill="none" stroke="#E8B4B5" strokeWidth="9" strokeLinecap="round" />
        <path d="M 47 39 A 80 80 0 0 1 82 22" fill="none" stroke="#F2D7D7" strokeWidth="9" />
        <path d="M 86 21 A 80 80 0 0 1 114 21" fill="none" stroke="#E5E5E3" strokeWidth="9" />
        <path d="M 118 22 A 80 80 0 0 1 153 39" fill="none" stroke="#CBE0CA" strokeWidth="9" />
        <path d="M 157 43 A 80 80 0 0 1 180 100" fill="none" stroke="#9EC89D" strokeWidth="9" strokeLinecap="round" />
        <g transform={`translate(100, 100) rotate(${angle})`}>
          <line x1="0" y1="0" x2="0" y2="-66" stroke="#111111" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="0" cy="0" r="4.5" fill="#111111" />
        </g>
      </svg>
      <div className={`text-sm font-semibold font-mono -mt-1 ${ratingColor(summary.rating)}`}>
        {summary.rating}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-4 text-center font-mono text-xs w-full">
        <div>
          <div className="text-[#9F2F2D] font-semibold">{summary.sell}</div>
          <div className="text-[10px] text-[#787774]">Sell</div>
        </div>
        <div>
          <div className="text-[#2F3437] font-semibold">{summary.neutral}</div>
          <div className="text-[10px] text-[#787774]">Neutral</div>
        </div>
        <div>
          <div className="text-[#346538] font-semibold">{summary.buy}</div>
          <div className="text-[10px] text-[#787774]">Buy</div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabKey>('screener');
  const [wsConnected, setWsConnected] = useState(false);
  const [lastTickAt, setLastTickAt] = useState<string>('');
  const [moomooMode, setMoomooMode] = useState('CHECKING...');
  const [executionMode, setExecutionMode] = useState<'SEMI_AUTO' | 'FULL_AUTO'>('SEMI_AUTO');
  const [circuitBreaker, setCircuitBreaker] = useState(false);

  const [quotes, setQuotes] = useState<QuoteItem[]>([]);
  const [movers, setMovers] = useState<QuoteItem[]>([]);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [tradeHistory, setTradeHistory] = useState<OrderItem[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [navHistory, setNavHistory] = useState<Array<{ ts: string; nav: number }>>([]);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [socialItems, setSocialItems] = useState<SocialFeedItem[]>([]);
  const [backtests, setBacktests] = useState<BacktestRun[]>([]);
  const [mainAccount, setMainAccount] = useState<MainAccountSummary | null>(null);
  const [etoroData, setEtoroData] = useState<EtoroPortfolioResponse | null>(null);

  const [searchTicker, setSearchTicker] = useState('US.MU');
  const [bulkTickers, setBulkTickers] = useState('');
  const [techTicker, setTechTicker] = useState('US.MU');
  const [techTimeframe, setTechTimeframe] = useState<'1H' | '1D' | '1W'>('1D');
  const [technicalsData, setTechnicalsData] = useState<TradingViewTechnicals | null>(null);
  const [socialFilter, setSocialFilter] = useState('');
  const [socialPlatformFilter, setSocialPlatformFilter] = useState<'ALL' | 'NEWS' | 'REDDIT' | 'SOCIAL'>('ALL');
  const [recFilter, setRecFilter] = useState<'ALL' | 'BUY' | 'SELL' | 'HOLD'>('ALL');
  const [recUniqueOnly, setRecUniqueOnly] = useState(true);
  const [btTicker, setBtTicker] = useState('US.NVDA');
  const [btStrategy, setBtStrategy] = useState('rsi_macd_momentum');
  const [btBenchmark, setBtBenchmark] = useState('US.SPY');
  const [btDays, setBtDays] = useState(730);

  const [manualTicker, setManualTicker] = useState('US.AAPL');
  const [manualSide, setManualSide] = useState<'BUY' | 'SELL'>('BUY');
  const [manualQty, setManualQty] = useState(5);
  const [manualSL, setManualSL] = useState(215);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [closingTickers, setClosingTickers] = useState<Record<string, boolean>>({});
  const [customApiUrl, setCustomApiUrl] = useState<string>(() => getApiBase());
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  const showToast = (kind: 'ok' | 'err', msg: string) => {
    setToast({ kind, msg });
    setTimeout(() => setToast(null), 5000);
  };

  const fetchTradeHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/trade-history`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await safeJson(res);
      setTradeHistory(data.orders || []);
    } catch {
      showToast('err', 'Failed to load full trade history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'backtest' && tradeHistory === null && !historyLoading) fetchTradeHistory();
  }, [tab, tradeHistory, historyLoading]);

  const exportTradeHistory = () => {
    if (!tradeHistory || tradeHistory.length === 0) return;
    const header = ['time', 'order_id', 'ticker', 'side', 'qty', 'filled_qty', 'fill_price', 'order_type', 'status'];
    const rows = tradeHistory.map((o) => [
      o.ts, o.order_id, o.ticker, o.side, o.qty, o.filled_qty ?? 0, o.fill_price ?? '', o.order_type, o.status,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tradebot_trade_history_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fetchAll = async () => {
    const base = getApiBase();
    try {
      const [hRes, qRes, mRes, pRes, rRes, sRes, bRes] = await Promise.all([
        fetch(`${base}/api/health`).then(safeJson),
        fetch(`${base}/api/quotes`).then(safeJson),
        fetch(`${base}/api/movers?limit=12`).then(safeJson),
        fetch(`${base}/api/portfolio`).then(safeJson),
        fetch(`${base}/api/recommendations`).then(safeJson),
        fetch(`${base}/api/social?limit=80`).then(safeJson),
        fetch(`${base}/api/backtests`).then(safeJson),
      ]);
      setMoomooMode(hRes.moomoo_mode || 'OFFLINE');
      setExecutionMode(hRes.execution_mode || 'SEMI_AUTO');
      setQuotes(qRes.quotes || []);
      setMovers(mRes.movers || []);
      setAccount(pRes.account || null);
      setPositions(pRes.positions || []);
      setOrders(pRes.orders || []);
      setNavHistory(pRes.nav_history || []);
      setCircuitBreaker(Boolean(pRes.circuit_breaker_tripped));
      setRecommendations(rRes.recommendations || []);
      setSocialItems(sRes.items || []);
      setBacktests(bRes.backtests || []);
    } catch {
      setMoomooMode('BACKEND_OFFLINE');
    }
  };

  useEffect(() => {
    fetchAll();
    const base = getApiBase();
    const wsBase = base
      ? base.replace(/^http/, 'ws')
      : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
    const ws = new WebSocket(`${wsBase}/ws/stream`);
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'tick_update') {
          setLastTickAt(new Date().toLocaleTimeString());
          if (msg.account) {
            setAccount(msg.account);
            setNavHistory((prev) => [
              ...prev.slice(-199),
              { ts: new Date().toISOString(), nav: Number(msg.account.nav) },
            ]);
          }
          if (msg.positions) setPositions(msg.positions);
          if (msg.orders) setOrders(msg.orders);
          if (msg.quotes) {
            setQuotes((prev) => {
              const prevMap = new Map(prev.map((p) => [p.symbol, p]));
              return msg.quotes.map((q: QuoteItem) => ({
                ...prevMap.get(q.symbol),
                ...q,
              }));
            });
          }
          if (msg.execution_mode) setExecutionMode(msg.execution_mode);
          setCircuitBreaker(Boolean(msg.circuit_breaker));
        }
      } catch {
        // ignore malformed frame
      }
    };
    return () => ws.close();
  }, []);

  const toggleMode = async (mode: 'SEMI_AUTO' | 'FULL_AUTO') => {
    const res = await fetch(`${getApiBase()}/api/settings/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (res.ok) {
      setExecutionMode(mode);
      showToast('ok', `Execution mode switched to ${mode}`);
    }
  };

  const runResearch = async (ticker: string) => {
    setBusyAction(`research:${ticker}`);
    try {
      const res = await fetch(`${getApiBase()}/api/research/${encodeURIComponent(ticker)}`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Research failed');
      showToast('ok', `${data.recommendation.ticker}: ${data.recommendation.verdict} (${data.recommendation.confidence}%)`);
      await fetchAll();
      setTab('advisor');
    } catch (e: unknown) {
      showToast('err', e instanceof Error ? e.message : 'Research failed');
    } finally {
      setBusyAction(null);
    }
  };

  const loadMainAccount = async (forceRefresh = false) => {
    setBusyAction('main_account');
    try {
      const [mRes, eRes] = await Promise.all([
        fetch(`${getApiBase()}/api/main-account?refresh=${forceRefresh}`).then(safeJson),
        fetch(`${getApiBase()}/api/etoro/portfolio`).then(safeJson).catch(() => null),
      ]);
      setMainAccount(mRes);
      if (eRes) setEtoroData(eRes);
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load main account');
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    if (tab === 'main' && mainAccount === null) {
      loadMainAccount(false);
    }
  }, [tab]);

  const loadTechnicals = async (ticker: string, tf: '1H' | '1D' | '1W' = techTimeframe) => {
    setBusyAction(`tech:${ticker}`);
    try {
      const res = await fetch(`${getApiBase()}/api/technicals/${encodeURIComponent(ticker)}?timeframe=${tf}`);
      const ctype = res.headers.get('content-type') || '';
      if (!ctype.includes('application/json')) {
        throw new Error('Backend API unreachable (set VITE_API_URL in Vercel or use http://127.0.0.1:8000)');
      }
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Failed to load technicals');
      setTechnicalsData(data);
    } catch (e: unknown) {
      showToast('err', e instanceof Error ? e.message : 'Failed to load technicals');
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    if (tab === 'technicals') {
      loadTechnicals(techTicker, techTimeframe);
    }
  }, [tab, techTicker, techTimeframe]);

  const refreshPortfolioOnly = async () => {
    const base = getApiBase();
    const pRes = await fetch(`${base}/api/portfolio`).then(safeJson);
    setAccount(pRes.account || null);
    setPositions(pRes.positions || []);
    setOrders(pRes.orders || []);
    setNavHistory(pRes.nav_history || []);
    setCircuitBreaker(Boolean(pRes.circuit_breaker_tripped));
  };

  const addMultipleStocks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkTickers.trim()) return;
    setBusyAction('add_stocks');
    try {
      const res = await fetch(`${getApiBase()}/api/watchlist/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickers: bulkTickers }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Failed to add stocks');
      setQuotes(data.quotes || []);
      setBulkTickers('');
      showToast('ok', `Added ${data.added.length ? data.added.join(', ') : 'watchlist'} immediately`);
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Failed to add stocks');
    } finally {
      setBusyAction(null);
    }
  };

  const scanAllWatchlist = async () => {
    setBusyAction('scan_all');
    try {
      const res = await fetch(`${getApiBase()}/api/scan-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Batch scan failed');
      showToast('ok', `Scanned ${data.scanned_count} watchlist stocks`);
      await fetchAll();
      setTab('advisor');
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Batch scan failed');
    } finally {
      setBusyAction(null);
    }
  };

  const scanTopMovers = async () => {
    setBusyAction('scan_movers');
    try {
      const res = await fetch(`${getApiBase()}/api/scan-movers?top_n=10`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Mover scan failed');
      showToast('ok', `Scanned ${data.scanned_count} top high-moving stocks`);
      await fetchAll();
      setTab('advisor');
    } catch (e: unknown) {
      showToast('err', e instanceof Error ? e.message : 'Mover scan failed');
    } finally {
      setBusyAction(null);
    }
  };

  const approveRec = async (recId: string) => {
    setBusyAction(`exec:${recId}`);
    try {
      const res = await fetch(`${getApiBase()}/api/recommendations/${recId}/execute`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Execution rejected');
      showToast('ok', `Order ${data.order.order_id} (${data.order.side} ${data.order.qty} ${data.order.ticker}) -> ${data.order.status}`);
      await refreshPortfolioOnly();
    } catch (e: unknown) {
      showToast('err', e instanceof Error ? e.message : 'Order rejected');
    } finally {
      setBusyAction(null);
    }
  };

  const submitManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('manual_order');
    try {
      const res = await fetch(`${getApiBase()}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: manualTicker,
          side: manualSide,
          qty: manualQty,
          stop_loss: manualSide === 'BUY' ? manualSL : null,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Order rejected');
      showToast('ok', `Order ${data.order.order_id} -> ${data.order.status}`);
      await refreshPortfolioOnly();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Order failed');
    } finally {
      setBusyAction(null);
    }
  };

  const closePosition = async (pos: PositionItem) => {
    setClosingTickers((prev) => ({ ...prev, [pos.ticker]: true }));
    try {
      const side = pos.qty < 0 ? 'BUY' : 'SELL';
      const qty = Math.abs(pos.qty);
      const res = await fetch(`${getApiBase()}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: pos.ticker,
          side,
          qty,
          stop_loss: null,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Close failed');
      showToast('ok', `Closed ${pos.symbol} (${side} ${qty}) — P&L booked in SIMULATE`);
      await refreshPortfolioOnly();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Close failed');
    } finally {
      setClosingTickers((prev) => {
        const next = { ...prev };
        delete next[pos.ticker];
        return next;
      });
    }
  };

  const closeAllPositions = async () => {
    setBusyAction('close_all');
    try {
      const res = await fetch(`${getApiBase()}/api/positions/close-all`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Close all failed');
      showToast('ok', `Submitted closing orders for ${data.closed_count} position(s) in SIMULATE`);
      await refreshPortfolioOnly();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Close all failed');
    } finally {
      setBusyAction(null);
    }
  };

  const cancelOrder = async (orderId: string) => {
    setBusyAction(`cancel:${orderId}`);
    try {
      const res = await fetch(`${getApiBase()}/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Cancel failed');
      showToast('ok', `Cancelled order ${orderId}`);
      await refreshPortfolioOnly();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusyAction(null);
    }
  };

  const cancelAllOrders = async () => {
    setBusyAction('cancel_all');
    try {
      const res = await fetch(`${getApiBase()}/api/orders/cancel-all`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Cancel all failed');
      showToast('ok', `Cancelled ${data.cancelled_count} open order(s)`);
      await refreshPortfolioOnly();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Cancel all failed');
    } finally {
      setBusyAction(null);
    }
  };

  const runBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('backtest');
    try {
      const res = await fetch(`${getApiBase()}/api/backtest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: btTicker,
          strategy: btStrategy,
          benchmark: btBenchmark,
          lookback_days: btDays,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.detail || 'Backtest failed');
      showToast(data.passed_gatekeeper ? 'ok' : 'err', data.gatekeeper_reason);
      await fetchAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Backtest failed');
    } finally {
      setBusyAction(null);
    }
  };

  const filteredSocial = useMemo(() => {
    const q = socialFilter.trim().toUpperCase();
    return socialItems.filter((it) => {
      if (socialPlatformFilter === 'NEWS' && !it.platform.startsWith('yahoo') && !it.platform.startsWith('seeking') && !it.platform.startsWith('google') && !it.platform.startsWith('sec')) return false;
      if (socialPlatformFilter === 'REDDIT' && !it.platform.startsWith('reddit')) return false;
      if (socialPlatformFilter === 'SOCIAL' && !['x_twitter', 'threads', 'linkedin', 'instagram'].includes(it.platform)) return false;
      if (!q) return true;
      return it.ticker.toUpperCase().includes(q) || it.platform.toUpperCase().includes(q) || it.title.toUpperCase().includes(q);
    });
  }, [socialItems, socialFilter, socialPlatformFilter]);

  const filteredRecommendations = useMemo(() => {
    const seen = new Set<string>();
    return recommendations.filter((r) => {
      if (recUniqueOnly) {
        if (seen.has(r.ticker)) return false;
        seen.add(r.ticker);
      }
      if (recFilter === 'BUY') return r.verdict.includes('BUY');
      if (recFilter === 'SELL') return r.verdict.includes('SELL');
      if (recFilter === 'HOLD') return r.verdict === 'HOLD';
      return true;
    });
  }, [recommendations, recFilter, recUniqueOnly]);

  const openOrders = useMemo(
    () => orders.filter((o) => ['OPEN', 'SUBMITTED', 'SUBMITTED_MOOMOO_SIM', 'UNSUBMITTED'].includes(String(o.status).toUpperCase())),
    [orders]
  );

  const latestBacktest = backtests[0] || null;

  return (
    <div className="min-h-screen bg-[#F7F6F3] text-[#111111] flex flex-col">
      {/* Minimalist Top Bar */}
      <header className="border-b border-[#EAEAEA] bg-[#FFFFFF] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold tracking-tight text-[#111111] font-mono">
            QUANT<span className="text-[#787774] font-normal">TERMINAL</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[#C8DEC6] bg-[#EDF3EC] px-2 py-0.5 text-[11px] font-medium text-[#346538]">
            <ShieldCheck className="w-3 h-3" /> Paper Mode
          </span>
          <span className="inline-flex items-center gap-1.5 rounded border border-[#EAEAEA] bg-[#FBFBFA] px-2 py-0.5 text-[11px] text-[#2F3437]">
            <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-[#346538]' : 'bg-[#956400]'}`} />
            {moomooMode === 'MOOMOO_CLI_SIMULATE'
              ? 'Moomoo Live'
              : moomooMode === 'VERCEL_CLOUD_SIM'
              ? 'Cloud Sim'
              : moomooMode === 'LOCAL_SIM_FALLBACK'
              ? 'Local Sim'
              : moomooMode}
          </span>
          {circuitBreaker && (
            <span className="inline-flex items-center gap-1 rounded border border-[#F2C7C9] bg-[#FDEBEC] px-2 py-0.5 text-[11px] font-semibold text-[#9F2F2D]">
              <AlertTriangle className="w-3 h-3" /> Circuit Breaker (-2%)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-[#FBFBFA] border border-[#EAEAEA] rounded overflow-hidden">
            <input
              value={searchTicker}
              onChange={(e) => setSearchTicker(e.target.value.toUpperCase())}
              placeholder="US.MU"
              className="bg-transparent px-2 py-1 text-xs font-mono w-20 focus:outline-none"
            />
            <button
              onClick={() => runResearch(searchTicker)}
              disabled={busyAction !== null}
              className="bg-[#111111] hover:bg-[#333333] disabled:opacity-50 text-white px-2.5 py-1 text-xs font-medium flex items-center gap-1"
            >
              <Search className="w-3 h-3" />
              {busyAction === `research:${searchTicker}` ? 'Scanning...' : 'AI Scan'}
            </button>
          </div>

          <button
            onClick={scanTopMovers}
            disabled={busyAction !== null}
            className="border border-[#EAEAEA] bg-[#FFFFFF] hover:bg-[#F7F6F3] disabled:opacity-50 text-[#111111] px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap"
          >
            {busyAction === 'scan_movers' ? 'Scanning...' : 'Top 10 Movers'}
          </button>

          <button
            onClick={scanAllWatchlist}
            disabled={busyAction !== null}
            className="border border-[#EAEAEA] bg-[#FFFFFF] hover:bg-[#F7F6F3] disabled:opacity-50 text-[#111111] px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap"
          >
            {busyAction === 'scan_all' ? 'Scanning...' : 'Scan Watchlist'}
          </button>

          <div className="flex rounded border border-[#EAEAEA] overflow-hidden text-[11px]">
            {([
              { id: 'SEMI_AUTO', label: 'Manual' },
              { id: 'FULL_AUTO', label: 'Auto' },
            ] as const).map((m) => (
              <button
                key={m.id}
                onClick={() => toggleMode(m.id)}
                className={`px-2 py-1 ${
                  executionMode === m.id
                    ? 'bg-[#111111] text-white font-medium'
                    : 'bg-[#FBFBFA] text-[#2F3437] hover:bg-[#EAEAEA]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={fetchAll}
            className="p-1.5 rounded border border-[#EAEAEA] bg-[#FFFFFF] hover:bg-[#F7F6F3] text-[#2F3437]"
            title="Refresh workspace"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Live Scrolling Ticker Tape with Edge Fade */}
      <div className="border-b border-[#EAEAEA] bg-[#FBFBFA] px-3 py-1.5 flex items-center gap-3 overflow-hidden text-xs font-mono">
        <div className="shrink-0 flex items-center gap-1.5 pr-3 border-r border-[#EAEAEA]">
          <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-[#346538]' : 'bg-[#956400]'}`} />
          <span className="text-[11px] font-semibold text-[#346538]">LIVE</span>
          {lastTickAt && <span className="text-[10px] text-[#787774]">{lastTickAt}</span>}
        </div>
        <div className="overflow-hidden flex-1 ticker-mask">
          <div className="ticker-marquee gap-6 whitespace-nowrap">
            {[...quotes, ...quotes].map((q, idx) => (
              <div key={`${q.ticker}-${idx}`} className="flex items-center gap-1.5">
                <span className="font-semibold text-[#111111]">{q.symbol}</span>
                <span className="text-[#2F3437]">${q.price.toFixed(2)}</span>
                <span className={q.change_pct >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'}>
                  {q.change_pct >= 0 ? '+' : ''}
                  {q.change_pct.toFixed(2)}%
                </span>
                <span className={`px-1.5 py-0.2 rounded border text-[10px] ${verdictPill(q.ai_verdict)}`}>
                  {q.ai_verdict || 'HOLD'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <nav className="border-b border-[#EAEAEA] bg-[#FFFFFF] px-4 flex items-center gap-1 overflow-x-auto">
        {[
          { key: 'screener', label: 'Screener', icon: LayoutGrid },
          { key: 'technicals', label: 'Technicals', icon: BarChart2 },
          { key: 'portfolio', label: 'Paper', icon: Wallet },
          { key: 'main', label: 'Main Portfolio', icon: Lock },
          { key: 'advisor', label: `AI Desk (${filteredRecommendations.length})`, icon: Brain },
          { key: 'social', label: `Feed (${socialItems.length})`, icon: Globe },
          { key: 'backtest', label: 'Backtest', icon: FlaskConical },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key as TabKey)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-1 focus-visible:ring-[#111111] ${
              tab === key
                ? 'border-[#111111] text-[#111111] bg-[#F7F6F3]/60'
                : 'border-transparent text-[#787774] hover:text-[#111111]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </nav>

      {moomooMode === 'BACKEND_OFFLINE' && (
        <div className="mx-4 mt-3 px-3 py-2 rounded border border-[#E6D6A8] bg-[#FBF3DB] text-xs font-mono flex flex-wrap items-center justify-between gap-2">
          <span className="text-[#956400]">
            Backend offline. Run <code className="bg-black/40 px-1 rounded">ngrok http 8000</code> locally and paste the URL:
          </span>
          <div className="flex items-center gap-2">
            <input
              value={customApiUrl}
              onChange={(e) => setCustomApiUrl(e.target.value)}
              placeholder="https://xxxx.ngrok-free.app"
              className="bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2 py-1 text-xs w-64"
            />
            <button
              onClick={() => {
                window.localStorage.setItem('TRADEBOT_API_URL', customApiUrl.trim());
                window.location.reload();
              }}
              className="px-2.5 py-1 rounded bg-[#111111] hover:bg-[#333333] text-white text-xs font-semibold"
            >
              Connect
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`mx-4 mt-3 px-3 py-2 rounded border text-xs font-mono flex items-center gap-2 ${
            toast.kind === 'ok'
              ? 'bg-[#EDF3EC] border-[#C8DEC6] text-[#346538]'
              : 'bg-[#FDEBEC] border-[#F2C7C9] text-[#9F2F2D]'
          }`}
        >
          {toast.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {toast.msg}
        </div>
      )}

      <main className="flex-1 p-4 space-y-4 max-w-[1600px] w-full mx-auto">
        {/* TAB 1: SCREENER & HEATMAP */}
        {tab === 'screener' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <section className="lg:col-span-5 border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium uppercase tracking-wider text-[#787774]">
                  Watchlist Heatmap
                </h2>
                <span className="text-[11px] text-[#787774] font-mono">24h Chg %</span>
              </div>
              {quotes.length === 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="h-16 rounded border border-[#EAEAEA] bg-[#FBFBFA] animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {quotes.map((q) => (
                    <button
                      key={q.ticker}
                      onClick={() => {
                        setTechTicker(q.ticker);
                        setTab('technicals');
                      }}
                      className={`border rounded p-2.5 text-left transition-transform hover:scale-[1.01] ${heatmapColor(
                        q.change_pct
                      )}`}
                      title={`View ${q.symbol} technicals`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold font-mono text-xs">{q.symbol}</span>
                        <span className="text-[10px] font-mono opacity-80">{q.ai_verdict || 'HOLD'}</span>
                      </div>
                      <div className="text-sm font-semibold font-mono mt-1">
                        {q.change_pct >= 0 ? '+' : ''}
                        {q.change_pct.toFixed(2)}%
                      </div>
                      <div className="text-[11px] font-mono opacity-75">
                        ${q.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-7 border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#EAEAEA] flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-medium uppercase tracking-wider text-[#787774]">
                  Watchlist Screener ({quotes.length})
                </h2>
                <form onSubmit={addMultipleStocks} className="flex items-center gap-1.5">
                  <input
                    value={bulkTickers}
                    onChange={(e) => setBulkTickers(e.target.value.toUpperCase())}
                    placeholder="Add: MU, TSM, COIN"
                    className="bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1 text-xs font-mono w-44 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyAction === 'add_stocks'}
                    className="px-2.5 py-1 rounded bg-[#111111] hover:bg-[#333333] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                  >
                    {busyAction === 'add_stocks' ? 'Adding...' : '+ Add'}
                  </button>
                </form>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                      <th className="py-2 px-3">Ticker</th>
                      <th className="py-2 px-3 text-right">Price</th>
                      <th className="py-2 px-3 text-right">Chg %</th>
                      <th className="py-2 px-3 text-right">Volume</th>
                      <th className="py-2 px-3 text-center">AI Signal</th>
                      <th className="py-2 px-3 text-right">Conf</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quotes.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[#787774]">
                          Loading watchlist quotes...
                        </td>
                      </tr>
                    ) : (
                      quotes.map((q) => (
                        <tr
                          key={q.ticker}
                          className="border-b border-[#F2F1EE] hover:bg-[#F7F6F3] transition-colors"
                        >
                          <td className="py-1.5 px-3 font-semibold text-[#111111]">
                            <button
                              onClick={() => {
                                setTechTicker(q.ticker);
                                setTab('technicals');
                              }}
                              className="hover:underline"
                              title="Open Technicals"
                            >
                              {q.symbol}
                            </button>
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            ${q.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td
                            className={`py-1.5 px-3 text-right font-semibold ${
                              q.change_pct >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'
                            }`}
                          >
                            {q.change_pct >= 0 ? '+' : ''}
                            {q.change_pct.toFixed(2)}%
                          </td>
                          <td className="py-1.5 px-3 text-right text-[#787774]">
                            {(q.volume / 1_000_000).toFixed(2)}M
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] ${verdictPill(q.ai_verdict)}`}>
                              {q.ai_verdict || 'HOLD'}
                            </span>
                          </td>
                          <td className="py-1.5 px-3 text-right text-[#787774]">{(q.ai_confidence ?? 50).toFixed(0)}%</td>
                          <td className="py-1.5 px-3 text-right">
                            <button
                              onClick={() => runResearch(q.ticker)}
                              disabled={busyAction !== null}
                              className="px-2 py-0.5 rounded bg-[#FFFFFF] border border-[#EAEAEA] hover:bg-[#F2F1EE] text-[#111111] text-[11px]"
                            >
                              {busyAction === `research:${q.ticker}` ? '...' : 'Scan'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="lg:col-span-12 border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#EAEAEA] flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wider text-[#787774]">
                  Top High-Moving Stocks (Ranked by |Chg %|)
                </h2>
                <button
                  onClick={scanTopMovers}
                  disabled={busyAction !== null}
                  className="px-2.5 py-1 rounded bg-[#111111] hover:bg-[#333333] disabled:opacity-50 text-white text-xs font-medium"
                >
                  {busyAction === 'scan_movers' ? 'Scanning...' : 'Scan Top 10 Movers'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                      <th className="py-2 px-3">Ticker</th>
                      <th className="py-2 px-3 text-right">Price</th>
                      <th className="py-2 px-3 text-right">Chg %</th>
                      <th className="py-2 px-3 text-right">Volume</th>
                      <th className="py-2 px-3 text-center">AI Signal</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movers.map((m) => (
                      <tr key={m.ticker} className="border-b border-[#F2F1EE] hover:bg-[#F7F6F3]">
                        <td className="py-1.5 px-3 font-semibold text-[#111111]">
                          <button
                            onClick={() => {
                              setTechTicker(m.ticker);
                              setTab('technicals');
                            }}
                            className="hover:underline"
                          >
                            {m.symbol}
                          </button>
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          ${m.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td
                          className={`py-1.5 px-3 text-right font-semibold ${
                            m.change_pct >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'
                          }`}
                        >
                          {m.change_pct >= 0 ? '+' : ''}
                          {m.change_pct.toFixed(2)}%
                        </td>
                        <td className="py-1.5 px-3 text-right text-[#787774]">
                          {(m.volume / 1_000_000).toFixed(2)}M
                        </td>
                        <td className="py-1.5 px-3 text-center">
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] ${verdictPill(m.ai_verdict)}`}>
                            {m.ai_verdict || 'HOLD'}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          <button
                            onClick={() => runResearch(m.ticker)}
                            disabled={busyAction !== null}
                            className="px-2 py-0.5 rounded bg-[#FFFFFF] border border-[#EAEAEA] hover:bg-[#F2F1EE] text-[#111111] text-[11px]"
                          >
                            {busyAction === `research:${m.ticker}` ? '...' : 'Scan'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: TECHNICALS VIEW */}
        {tab === 'technicals' && (
          <div className="space-y-4">
            <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {['US.MU', 'US.NVDA', 'US.AMD', 'US.AVGO', 'US.AAPL', 'US.MSFT', 'US.TSLA', 'US.META', 'US.PLTR', 'US.SPY', 'US.QQQ'].map((sym) => (
                  <button
                    key={sym}
                    onClick={() => setTechTicker(sym)}
                    className={`px-2.5 py-1 rounded text-xs font-mono border ${
                      techTicker === sym
                        ? 'bg-[#111111] border-[#111111] text-white font-medium'
                        : 'bg-[#FBFBFA] border-[#EAEAEA] text-[#2F3437] hover:bg-[#F2F1EE]'
                    }`}
                  >
                    {sym.replace('US.', '')}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {(['1H', '1D', '1W'] as const).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTechTimeframe(tf)}
                    className={`px-2.5 py-1 rounded text-xs font-mono border ${
                      techTimeframe === tf
                        ? 'bg-[#111111] border-[#111111] text-white font-medium'
                        : 'bg-[#FBFBFA] border-[#EAEAEA] text-[#2F3437] hover:bg-[#F2F1EE]'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
                <button
                  onClick={() => runResearch(techTicker)}
                  disabled={busyAction !== null}
                  className="ml-1 px-3 py-1 rounded bg-[#111111] hover:bg-[#333333] text-white text-xs font-medium"
                >
                  AI Scan {techTicker.replace('US.', '')}
                </button>
              </div>
            </div>

            {technicalsData ? (
              <>
                <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3 font-mono">
                    <div className="flex items-baseline gap-3">
                      <span className="text-lg font-semibold text-[#111111]">{technicalsData.ticker}</span>
                      <span className="text-base font-semibold text-[#111111]">
                        ${technicalsData.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-xs text-[#787774]">Timeframe: {technicalsData.timeframe}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-[#787774]">
                      <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-[#111111] inline-block" /> Close</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2.5 h-0.5 bg-[#9CA3AF] inline-block" /> EMA 20</span>
                    </div>
                  </div>
                  {technicalsData.chart && technicalsData.chart.length > 0 && (
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={technicalsData.chart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EFEFED" vertical={false} />
                          <XAxis dataKey="date" stroke="#787774" fontSize={10} tickLine={false} minTickGap={24} />
                          <YAxis
                            domain={['auto', 'auto']}
                            stroke="#787774"
                            fontSize={10}
                            tickLine={false}
                            tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                          />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                            formatter={(val: unknown) => `$${Number(val).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          />
                          <Line type="monotone" dataKey="close" stroke="#111111" strokeWidth={1.75} dot={false} name="Close" />
                          <Line type="monotone" dataKey="ema20" stroke="#9CA3AF" strokeDasharray="4 4" strokeWidth={1.25} dot={false} name="EMA 20" />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <GaugeMeter title="Oscillators" summary={technicalsData.oscillators_summary} />
                  <GaugeMeter title="Summary" summary={technicalsData.overall_summary} />
                  <GaugeMeter title="Moving Averages" summary={technicalsData.moving_averages_summary} />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-[#EAEAEA] text-xs font-medium uppercase tracking-wider text-[#787774]">
                      Oscillators ({technicalsData.oscillators.length})
                    </div>
                    <table className="w-full text-left font-mono text-xs">
                      <thead>
                        <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                          <th className="py-2 px-4">Name</th>
                          <th className="py-2 px-4 text-right">Value</th>
                          <th className="py-2 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {technicalsData.oscillators.map((row) => (
                          <tr key={row.name} className="border-b border-[#F2F1EE]">
                            <td className="py-1.5 px-4 font-sans text-[#2F3437]">{row.name}</td>
                            <td className="py-1.5 px-4 text-right text-[#2F3437]">{row.value.toFixed(2)}</td>
                            <td
                              className={`py-1.5 px-4 text-right font-semibold ${
                                row.action === 'Buy'
                                  ? 'text-[#346538]'
                                  : row.action === 'Sell'
                                  ? 'text-[#9F2F2D]'
                                  : 'text-[#787774]'
                              }`}
                            >
                              {row.action}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-[#EAEAEA] text-xs font-medium uppercase tracking-wider text-[#787774]">
                      Moving Averages ({technicalsData.moving_averages.length})
                    </div>
                    <table className="w-full text-left font-mono text-xs">
                      <thead>
                        <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                          <th className="py-2 px-4">Name</th>
                          <th className="py-2 px-4 text-right">Value</th>
                          <th className="py-2 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {technicalsData.moving_averages.map((row) => (
                          <tr key={row.name} className="border-b border-[#F2F1EE]">
                            <td className="py-1.5 px-4 font-sans text-[#2F3437]">{row.name}</td>
                            <td className="py-1.5 px-4 text-right text-[#2F3437]">${row.value.toFixed(2)}</td>
                            <td
                              className={`py-1.5 px-4 text-right font-semibold ${
                                row.action === 'Buy'
                                  ? 'text-[#346538]'
                                  : row.action === 'Sell'
                                  ? 'text-[#9F2F2D]'
                                  : 'text-[#787774]'
                              }`}
                            >
                              {row.action}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-8 text-center text-[#787774] text-xs font-mono">
                Loading technical indicators for {techTicker}...
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PAPER PORTFOLIO */}
        {tab === 'portfolio' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: 'Total Equity (NAV)', val: `$${(account?.nav ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
                {
                  label: `Margin Cash (BP: $${(account?.buying_power ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })})`,
                  val: `$${(account?.cash ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                },
                {
                  label: 'Day P&L',
                  val: `${(account?.day_pnl ?? 0) > 0 ? '+' : (account?.day_pnl ?? 0) < 0 ? '-' : ''}$${Math.abs(account?.day_pnl ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${(account?.day_pnl_pct ?? 0) > 0 ? '+' : ''}${(account?.day_pnl_pct ?? 0).toFixed(2)}%)`,
                  color: (account?.day_pnl ?? 0) > 0 ? 'text-[#346538]' : (account?.day_pnl ?? 0) < 0 ? 'text-[#9F2F2D]' : 'text-[#111111]',
                },
                {
                  label: 'Unrealized / Realized P&L',
                  val: (
                    <>
                      <span
                        className={
                          (account?.unrealized_pnl ?? 0) > 0
                            ? 'text-[#346538]'
                            : (account?.unrealized_pnl ?? 0) < 0
                            ? 'text-[#9F2F2D]'
                            : 'text-[#787774]'
                        }
                      >
                        ${(account?.unrealized_pnl ?? 0).toFixed(2)}
                      </span>
                      <span className="text-[#9CA3AF]"> / </span>
                      <span
                        className={
                          (account?.realized_pnl ?? 0) > 0
                            ? 'text-[#346538]'
                            : (account?.realized_pnl ?? 0) < 0
                            ? 'text-[#9F2F2D]'
                            : 'text-[#787774]'
                        }
                      >
                        ${(account?.realized_pnl ?? 0).toFixed(2)}
                      </span>
                    </>
                  ),
                  color: 'text-[#111111]',
                },
              ].map((kpi) => (
                <div key={kpi.label} className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#787774]">{kpi.label}</div>
                  <div className={`text-lg font-semibold font-mono mt-1 ${kpi.color || 'text-[#111111]'}`}>
                    {kpi.val}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                <h3 className="text-xs font-medium uppercase tracking-wider text-[#787774] mb-3 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#111111]" /> Paper Equity Curve
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={navHistory} margin={{ top: 4, right: 8, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEFED" vertical={false} />
                      <XAxis
                        dataKey="ts"
                        stroke="#787774"
                        fontSize={10}
                        tickLine={false}
                        minTickGap={30}
                        tickFormatter={(v) => String(v).slice(11, 16) || String(v).slice(0, 10)}
                      />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#787774"
                        fontSize={10}
                        tickLine={false}
                        tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                        formatter={(v: unknown) => [`$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'NAV']}
                      />
                      <Area type="monotone" dataKey="nav" stroke="#111111" strokeWidth={1.75} fill="#111111" fillOpacity={0.08} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                <h3 className="text-xs font-medium uppercase tracking-wider text-[#787774] mb-3">Asset Allocation</h3>
                {positions.length > 0 ? (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={positions.map((p) => ({ ...p, abs_value: Math.abs(p.market_value) }))}
                          dataKey="abs_value"
                          nameKey="symbol"
                          innerRadius={45}
                          outerRadius={78}
                        >
                          {positions.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                          formatter={(v: unknown) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-64 flex flex-col items-center justify-center text-[#787774] font-mono text-xs gap-3">
                    <div className="w-28 h-28 rounded-full border-[10px] border-[#EAEAEA] flex items-center justify-center text-[11px] font-semibold text-[#2F3437]">
                      100% Cash
                    </div>
                    <span>No open paper positions</span>
                  </div>
                )}
              </div>
            </div>

            {openOrders.length > 0 && (
              <div className="border border-[#E6D6A8] rounded bg-[#FFFFFF] overflow-hidden">
                <div className="px-3 py-2 border-b border-[#EAEAEA] flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-[#956400]">
                    Open / Queued Orders ({openOrders.length}) — Waiting for Market / Fill
                  </span>
                  <button
                    onClick={cancelAllOrders}
                    disabled={busyAction !== null}
                    className="px-2.5 py-1 rounded bg-[#9F2F2D] hover:bg-[#7D1D1B] disabled:opacity-50 text-white text-[11px] font-semibold"
                  >
                    {busyAction === 'cancel_all' ? 'Cancelling...' : `Cancel All (${openOrders.length})`}
                  </button>
                </div>
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                      <th className="py-2 px-3">Order ID</th>
                      <th className="py-2 px-3">Ticker</th>
                      <th className="py-2 px-3">Side</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Limit Price</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openOrders.map((o) => (
                      <tr key={o.order_id} className="border-b border-[#F2F1EE]">
                        <td className="py-1.5 px-3 text-[#2F3437]">{o.order_id}</td>
                        <td className="py-1.5 px-3 font-bold text-[#111111]">{o.ticker}</td>
                        <td className={`py-1.5 px-3 font-bold ${o.side === 'BUY' ? 'text-[#346538]' : 'text-[#9F2F2D]'}`}>
                          {o.side}
                        </td>
                        <td className="py-1.5 px-3 text-right">{o.qty}</td>
                        <td className="py-1.5 px-3 text-right">${o.price.toFixed(2)}</td>
                        <td className="py-1.5 px-3 text-[#956400]">{o.status}</td>
                        <td className="py-1.5 px-3 text-right">
                          <button
                            onClick={() => cancelOrder(o.order_id)}
                            disabled={busyAction !== null}
                            className="px-2 py-0.5 rounded bg-[#9F2F2D] hover:bg-[#7D1D1B] disabled:opacity-50 text-white text-[11px] font-semibold"
                          >
                            {busyAction === `cancel:${o.order_id}` ? '...' : 'Cancel'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 border border-[#EAEAEA] rounded bg-[#FFFFFF] overflow-hidden">
                <div className="px-3 py-2 border-b border-[#EAEAEA] flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-[#2F3437]">Live Paper Holdings</span>
                  {positions.length > 0 && (
                    <button
                      onClick={closeAllPositions}
                      disabled={busyAction !== null}
                      className="px-2.5 py-1 rounded bg-[#2F3437] hover:bg-[#111111] disabled:opacity-50 text-white text-[11px] font-semibold"
                    >
                      {busyAction === 'close_all' ? 'Closing All...' : `Cover & Book All (${positions.length})`}
                    </button>
                  )}
                </div>
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                      <th className="py-2 px-3">Ticker</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Avg Cost</th>
                      <th className="py-2 px-3 text-right">Last</th>
                      <th className="py-2 px-3 text-right">Weight</th>
                      <th className="py-2 px-3 text-right">Unrealized P&L</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {positions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#787774]">
                          No open paper positions.
                        </td>
                      </tr>
                    ) : (
                      positions.map((p) => (
                        <tr key={p.ticker} className="border-b border-[#F2F1EE]">
                          <td className="py-2 px-3 font-bold text-[#111111]">{p.symbol}</td>
                          <td className="py-2 px-3 text-right">{p.qty}</td>
                          <td className="py-2 px-3 text-right">${p.avg_cost.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right">${p.current_price.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right">{p.weight_pct.toFixed(1)}%</td>
                          <td
                            className={`py-2 px-3 text-right font-semibold ${
                              p.unrealized_pnl >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'
                            }`}
                          >
                            ${p.unrealized_pnl.toFixed(2)} ({p.unrealized_pnl_pct.toFixed(2)}%)
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              onClick={() => closePosition(p)}
                              disabled={Boolean(closingTickers[p.ticker]) || busyAction === 'close_all'}
                              className="px-2 py-0.5 rounded bg-[#2F3437] hover:bg-[#111111] disabled:opacity-50 text-white text-[11px] font-semibold"
                            >
                              {closingTickers[p.ticker] ? '...' : p.qty < 0 ? 'Cover & Book' : 'Close & Book'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <form onSubmit={submitManualOrder} className="border border-[#EAEAEA] rounded bg-[#FFFFFF] p-3 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[#2F3437]">
                  Paper Order Ticket (SIMULATE)
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#787774]">Ticker</label>
                    <input
                      value={manualTicker}
                      onChange={(e) => setManualTicker(e.target.value.toUpperCase())}
                      className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#787774]">Side</label>
                    <select
                      value={manualSide}
                      onChange={(e) => setManualSide(e.target.value as 'BUY' | 'SELL')}
                      className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2 py-1 text-xs font-mono"
                    >
                      <option value="BUY">BUY</option>
                      <option value="SELL">SELL</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-[#787774]">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={manualQty}
                      onChange={(e) => setManualQty(Number(e.target.value))}
                      className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#787774]">Stop-Loss ($)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={manualSL}
                      onChange={(e) => setManualSL(Number(e.target.value))}
                      className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2 py-1 text-xs font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="w-full py-1.5 rounded bg-[#111111] hover:bg-[#333333] text-white text-xs font-semibold"
                >
                  Submit Paper Order
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 2B: MAIN ACCOUNT PORTFOLIO (READ-ONLY) */}
        {tab === 'main' && (() => {
          const moomooAssets = mainAccount?.totals?.total_assets ?? 0;
          const moomooFunds = mainAccount?.totals?.funds_assets ?? 0;
          const moomooCash = mainAccount?.totals?.cash ?? 0;
          const etoroInvested = etoroData?.real?.total_invested ?? 0;
          const etoroCurrent = etoroData?.real?.total_current_value ?? etoroInvested;
          const etoroPnl = etoroData?.real?.total_pnl ?? 0;
          const etoroPnlPct = etoroData?.real?.total_pnl_pct ?? 0;
          const etoroCash = etoroData?.real?.credit ?? 0;

          const combinedInvested = moomooFunds + etoroInvested;
          const combinedValue = moomooAssets + etoroCurrent + etoroCash;
          const combinedCash = moomooCash + etoroCash;
          const byStock = etoroData?.real?.by_stock ?? [];

          return (
            <div className="space-y-4">
              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-[#2F3437]">
                  <Lock className="w-3.5 h-3.5 text-[#787774]" />
                  <span>
                    <b className="text-[#111111]">Read-Only Main Portfolio</b> — Combined Moomoo + eToro invested capital and live P&amp;L. Order execution remains locked to <code className="bg-[#F7F6F3] px-1.5 py-0.5 rounded border border-[#EAEAEA]">TrdEnv.SIMULATE</code>.
                  </span>
                </div>
                <button
                  onClick={() => loadMainAccount(true)}
                  disabled={busyAction === 'main_account'}
                  className="px-3 py-1.5 rounded bg-[#111111] hover:bg-[#333333] disabled:opacity-50 text-white text-xs font-medium transition-transform active:scale-[0.98]"
                >
                  {busyAction === 'main_account' ? 'Syncing...' : 'Refresh Balances'}
                </button>
              </div>

              {mainAccount?.error && (
                <div className="border border-[#F2C7C9] bg-[#FDEBEC] rounded-lg px-4 py-2.5 text-xs text-[#9F2F2D]">
                  {mainAccount.error}
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#787774]">Total Amount Invested</div>
                  <div className="text-xl font-semibold font-mono mt-1 text-[#111111]">
                    ${combinedInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-[#787774] mt-0.5 font-mono">
                    Moomoo ${moomooFunds.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · eToro ${etoroInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#787774]">Total Current Value</div>
                  <div className="text-xl font-semibold font-mono mt-1 text-[#111111]">
                    ${combinedValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-[#787774] mt-0.5 font-mono">
                    Across Moomoo + eToro
                  </div>
                </div>

                <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#787774]">Equities Profit / Loss</div>
                  <div
                    className={`text-xl font-semibold font-mono mt-1 ${
                      etoroPnl >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'
                    }`}
                  >
                    {etoroPnl >= 0 ? '+' : '-'}${Math.abs(etoroPnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({etoroPnlPct >= 0 ? '+' : ''}{etoroPnlPct.toFixed(2)}%)
                  </div>
                  <div className="text-[11px] text-[#787774] mt-0.5 font-mono">
                    eToro Current ${etoroCurrent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-[#787774]">Available Cash</div>
                  <div className="text-xl font-semibold font-mono mt-1 text-[#111111]">
                    ${combinedCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-[#787774] mt-0.5 font-mono">
                    eToro Demo: ${(etoroData?.demo?.credit ?? 0).toLocaleString()}
                  </div>
                </div>
              </div>

              {byStock.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                    <div className="text-xs font-medium uppercase tracking-wider text-[#787774] mb-3">
                      Invested vs. Current Value by Stock ($)
                    </div>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={byStock} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EFEFED" vertical={false} />
                          <XAxis dataKey="symbol" stroke="#787774" fontSize={11} tickLine={false} />
                          <YAxis stroke="#787774" fontSize={11} tickLine={false} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                          />
                          <Bar dataKey="invested" name="Invested ($)" fill="#D4D3CE" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="current_value" name="Current Value ($)" fill="#111111" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4">
                    <div className="text-xs font-medium uppercase tracking-wider text-[#787774] mb-3">
                      Unrealized Profit / Loss by Stock ($)
                    </div>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={byStock} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EFEFED" vertical={false} />
                          <XAxis dataKey="symbol" stroke="#787774" fontSize={11} tickLine={false} />
                          <YAxis stroke="#787774" fontSize={11} tickLine={false} />
                          <ReferenceLine y={0} stroke="#D4D3CE" />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                          />
                          <Bar dataKey="pnl_usd" name="P&L ($)" radius={[4, 4, 0, 0]}>
                            {byStock.map((entry, idx) => (
                              <Cell key={idx} fill={entry.pnl_usd >= 0 ? '#346538' : '#9F2F2D'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#EAEAEA] text-xs font-medium uppercase tracking-wider text-[#787774]">
                  Moomoo Main Accounts ({mainAccount?.accounts?.length ?? 0})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead>
                      <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                        <th className="py-2 px-4">Account ID</th>
                        <th className="py-2 px-4">Type / Firm</th>
                        <th className="py-2 px-4">Currency</th>
                        <th className="py-2 px-4 text-right">Total Assets</th>
                        <th className="py-2 px-4 text-right">Funds Invested</th>
                        <th className="py-2 px-4 text-right">Securities</th>
                        <th className="py-2 px-4 text-right">Cash (US / SG / HK)</th>
                        <th className="py-2 px-4 text-right">Unrealized P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!mainAccount?.accounts?.length ? (
                        <tr>
                          <td colSpan={8} className="py-6 text-center text-[#787774]">
                            {busyAction === 'main_account' ? 'Fetching main Moomoo accounts...' : 'No main account data loaded.'}
                          </td>
                        </tr>
                      ) : (
                        mainAccount.accounts.map((acc) => (
                          <tr key={acc.account_id} className="border-b border-[#F2F1EE] hover:bg-[#FBFBFA]">
                            <td className="py-2.5 px-4 font-semibold text-[#111111]">
                              {acc.account_id}
                              <div className="text-[10px] text-[#787774] font-normal">Card: {acc.card_number}</div>
                            </td>
                            <td className="py-2.5 px-4 uppercase text-[#2F3437]">
                              {acc.acc_type} / {acc.security_firm}
                            </td>
                            <td className="py-2.5 px-4">{acc.currency}</td>
                            <td className="py-2.5 px-4 text-right font-semibold text-[#111111]">
                              ${acc.total_assets.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#2F3437]">
                              ${acc.funds_assets.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#787774]">
                              ${acc.securities_assets.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#2F3437]">
                              ${acc.cash.toFixed(2)}
                              <div className="text-[10px] text-[#787774]">
                                US ${acc.us_cash.toFixed(2)} · SG ${acc.sg_cash.toFixed(2)} · HK ${acc.hk_cash.toFixed(2)}
                              </div>
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-semibold ${
                                acc.unrealized_pl > 0
                                  ? 'text-[#346538]'
                                  : acc.unrealized_pl < 0
                                  ? 'text-[#9F2F2D]'
                                  : 'text-[#787774]'
                              }`}
                            >
                              ${acc.unrealized_pl.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#EAEAEA] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium uppercase tracking-wider text-[#787774]">
                    eToro Real Holdings ({etoroData?.real?.position_count ?? 0})
                  </span>
                  <div className="flex items-center gap-4 font-mono text-xs text-[#2F3437]">
                    <span>Invested: <b>${etoroInvested.toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
                    <span>Value: <b>${etoroCurrent.toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
                    <span className={etoroPnl >= 0 ? 'text-[#346538] font-semibold' : 'text-[#9F2F2D] font-semibold'}>
                      P&amp;L: {etoroPnl >= 0 ? '+' : '-'}${Math.abs(etoroPnl).toFixed(2)} ({etoroPnlPct >= 0 ? '+' : ''}{etoroPnlPct.toFixed(2)}%)
                    </span>
                  </div>
                </div>
                {etoroData?.real?.error && (
                  <div className="px-4 py-2 text-xs font-mono text-[#956400] bg-[#FBF3DB]">{etoroData.real.error}</div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead>
                      <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                        <th className="py-2 px-4">Instrument</th>
                        <th className="py-2 px-4">Side</th>
                        <th className="py-2 px-4 text-right">Invested ($)</th>
                        <th className="py-2 px-4 text-right">Current Value</th>
                        <th className="py-2 px-4 text-right">Open → Live</th>
                        <th className="py-2 px-4 text-right">P&amp;L ($ / %)</th>
                        <th className="py-2 px-4 text-right">Opened</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!etoroData?.real?.positions?.length ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-[#787774]">
                            No open eToro real positions loaded.
                          </td>
                        </tr>
                      ) : (
                        etoroData.real.positions.map((ep) => (
                          <tr key={ep.position_id} className="border-b border-[#F2F1EE] hover:bg-[#FBFBFA]">
                            <td className="py-2 px-4 font-sans font-medium text-[#111111]">
                              {ep.name} <span className="text-[11px] font-mono text-[#787774]">{ep.symbol}</span>
                            </td>
                            <td className="py-2 px-4">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  ep.side === 'BUY'
                                    ? 'bg-[#EDF3EC] text-[#346538]'
                                    : 'bg-[#FDEBEC] text-[#9F2F2D]'
                                }`}
                              >
                                {ep.side}
                              </span>
                            </td>
                            <td className="py-2 px-4 text-right">${ep.amount.toFixed(2)}</td>
                            <td className="py-2 px-4 text-right font-semibold text-[#111111]">
                              ${(ep.current_value ?? ep.amount).toFixed(2)}
                            </td>
                            <td className="py-2 px-4 text-right text-[#787774]">
                              ${ep.open_rate.toFixed(2)} → ${(ep.current_price ?? ep.open_rate).toFixed(2)}
                            </td>
                            <td
                              className={`py-2 px-4 text-right font-semibold ${
                                (ep.pnl_usd ?? 0) > 0
                                  ? 'text-[#346538]'
                                  : (ep.pnl_usd ?? 0) < 0
                                  ? 'text-[#9F2F2D]'
                                  : 'text-[#787774]'
                              }`}
                            >
                              {(ep.pnl_usd ?? 0) >= 0 ? '+' : '-'}${Math.abs(ep.pnl_usd ?? 0).toFixed(2)} ({(ep.pnl_pct ?? 0) >= 0 ? '+' : ''}{(ep.pnl_pct ?? 0).toFixed(2)}%)
                            </td>
                            <td className="py-2 px-4 text-right text-[#787774]">{ep.open_date}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 5: AI DECISION DESK */}
        {tab === 'advisor' && (
          <div className="space-y-3">
            <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['ALL', 'BUY', 'SELL', 'HOLD'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setRecFilter(f)}
                    className={`px-2.5 py-1 rounded text-xs font-mono border ${
                      recFilter === f
                        ? 'bg-[#111111] border-[#111111] text-white font-medium'
                        : 'bg-[#FBFBFA] border-[#EAEAEA] text-[#2F3437] hover:bg-[#F2F1EE]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-xs text-[#787774] cursor-pointer">
                <input
                  type="checkbox"
                  checked={recUniqueOnly}
                  onChange={(e) => setRecUniqueOnly(e.target.checked)}
                  className="accent-[#111111]"
                />
                Latest per ticker ({filteredRecommendations.length})
              </label>
            </div>

            {filteredRecommendations.length === 0 ? (
              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-6 text-center text-[#787774] text-xs">
                Click <b>AI Scan</b> in the top bar or click any tile in the Heatmap to generate a recommendation.
              </div>
            ) : (
              filteredRecommendations.map((rec) => (
                <div key={rec.rec_id} className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="text-base font-semibold font-mono text-[#111111]">{rec.ticker}</span>
                      <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${verdictPill(rec.verdict)}`}>
                        {rec.verdict}
                      </span>
                      <span className="text-xs font-mono text-[#2F3437]">
                        Confidence: <b>{rec.confidence.toFixed(1)}%</b>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F7F6F3] border border-[#EAEAEA] text-[10px] font-mono uppercase text-[#787774]">
                        {rec.status}
                      </span>
                    </div>
                    {rec.status === 'PENDING' && rec.verdict !== 'HOLD' && (() => {
                      const isSell = rec.verdict.includes('SELL');
                      const hasLong = positions.some((p) => p.ticker === rec.ticker && p.qty > 0);
                      const label = !isSell
                        ? '1-Click Approve BUY'
                        : hasLong
                        ? '1-Click Close Long'
                        : '1-Click Short Sell';
                      return (
                        <button
                          onClick={() => approveRec(rec.rec_id)}
                          disabled={busyAction !== null}
                          className={`px-3 py-1 rounded text-white text-xs font-medium ${
                            isSell && !hasLong
                              ? 'bg-[#9F2F2D] hover:bg-[#7D1D1B]'
                              : 'bg-[#111111] hover:bg-[#333333]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs font-mono">
                    <div className="bg-[#FBFBFA] border border-[#F2F1EE] rounded p-2">
                      <div className="text-[10px] text-[#787774]">TECH SCORE</div>
                      <div className="font-semibold">{rec.technical_score.toFixed(2)}</div>
                    </div>
                    <div className="bg-[#FBFBFA] border border-[#F2F1EE] rounded p-2">
                      <div className="text-[10px] text-[#787774]">CATALYST</div>
                      <div className="font-semibold">{rec.catalyst_score.toFixed(2)}</div>
                    </div>
                    <div className="bg-[#FBFBFA] border border-[#F2F1EE] rounded p-2">
                      <div className="text-[10px] text-[#787774]">SOCIAL</div>
                      <div className="font-semibold">{rec.social_score.toFixed(2)}</div>
                    </div>
                    <div className="bg-[#FBFBFA] border border-[#F2F1EE] rounded p-2">
                      <div className="text-[10px] text-[#787774]">ENTRY ZONE</div>
                      <div className="font-semibold">${rec.entry_low.toFixed(2)}–${rec.entry_high.toFixed(2)}</div>
                    </div>
                    <div className="bg-[#FBFBFA] border border-[#F2F1EE] rounded p-2">
                      <div className="text-[10px] text-[#787774]">SL / TP1 (R:R)</div>
                      <div className="font-semibold">
                        ${rec.stop_loss.toFixed(2)} / ${rec.take_profit_1.toFixed(2)} ({rec.risk_reward}R)
                      </div>
                    </div>
                  </div>

                  <ul className="list-disc list-inside space-y-1 text-xs text-[#2F3437]">
                    {rec.thesis.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 6: SOCIAL & NEWS FEED */}
        {tab === 'social' && (
          <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#EAEAEA] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'NEWS', label: 'News & SEC' },
                  { id: 'REDDIT', label: 'Reddit' },
                  { id: 'SOCIAL', label: 'Social' },
                ] as const).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setSocialPlatformFilter(p.id)}
                    className={`px-2.5 py-1 rounded text-xs border ${
                      socialPlatformFilter === p.id
                        ? 'bg-[#111111] border-[#111111] text-white font-medium'
                        : 'bg-[#FBFBFA] border-[#EAEAEA] text-[#2F3437] hover:bg-[#F2F1EE]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                value={socialFilter}
                onChange={(e) => setSocialFilter(e.target.value)}
                placeholder="Search ticker or headline..."
                className="bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1 text-xs font-mono w-56 focus:outline-none"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                    <th className="py-2 px-4">Source</th>
                    <th className="py-2 px-3">Ticker</th>
                    <th className="py-2 px-3 text-right">Sentiment</th>
                    <th className="py-2 px-4">Headline / Post</th>
                    <th className="py-2 px-4 text-right">Link</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSocial.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[#787774]">
                        No matching intelligence items.
                      </td>
                    </tr>
                  ) : (
                    filteredSocial.map((it) => {
                      const sourceLabel =
                        it.platform === 'yahoo_finance'
                          ? 'Yahoo Finance'
                          : it.platform === 'seeking_alpha'
                          ? 'Seeking Alpha'
                          : it.platform === 'google_news'
                          ? 'Google News'
                          : it.platform === 'sec_edgar'
                          ? 'SEC EDGAR'
                          : it.platform === 'x_twitter'
                          ? 'X'
                          : it.platform === 'instagram'
                          ? 'Instagram'
                          : it.platform === 'linkedin'
                          ? 'LinkedIn'
                          : it.platform === 'threads'
                          ? 'Threads'
                          : it.platform.replace('reddit/', '');
                      return (
                        <tr key={it.item_hash} className="border-b border-[#F2F1EE] hover:bg-[#F7F6F3]">
                          <td className="py-2 px-4 text-[#787774] whitespace-nowrap">{sourceLabel}</td>
                          <td className="py-2 px-3 font-semibold text-[#111111]">{it.ticker}</td>
                          <td
                            className={`py-2 px-3 text-right font-semibold ${
                              it.sentiment_score > 0
                                ? 'text-[#346538]'
                                : it.sentiment_score < 0
                                ? 'text-[#9F2F2D]'
                                : 'text-[#787774]'
                            }`}
                          >
                            {it.sentiment_score > 0 ? '+' : ''}
                            {it.sentiment_score.toFixed(2)}
                          </td>
                          <td className="py-2 px-4 font-sans text-[#2F3437] max-w-xl truncate">{it.title}</td>
                          <td className="py-2 px-4 text-right">
                            {it.url && (
                              <a
                                href={it.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#111111] underline underline-offset-2 hover:text-[#787774]"
                              >
                                Read ↗
                              </a>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 7: BACKTEST LAB & BLOTTER */}
        {tab === 'backtest' && (
          <div className="space-y-4">
            <form
              onSubmit={runBacktest}
              className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4 grid grid-cols-2 md:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="text-[11px] text-[#787774]">Ticker</label>
                <input
                  value={btTicker}
                  onChange={(e) => setBtTicker(e.target.value.toUpperCase())}
                  className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#787774]">Strategy</label>
                <select
                  value={btStrategy}
                  onChange={(e) => setBtStrategy(e.target.value)}
                  className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1.5 text-xs font-mono"
                >
                  <option value="rsi_macd_momentum">RSI + MACD Momentum</option>
                  <option value="bb_mean_reversion">BB Mean Reversion</option>
                  <option value="ema_trend_following">EMA 20/50 Trend</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-[#787774]">Benchmark</label>
                <input
                  value={btBenchmark}
                  onChange={(e) => setBtBenchmark(e.target.value.toUpperCase())}
                  className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#787774]">Lookback (Days)</label>
                <input
                  type="number"
                  min={120}
                  max={1825}
                  value={btDays}
                  onChange={(e) => setBtDays(Number(e.target.value))}
                  className="w-full mt-0.5 bg-[#FBFBFA] border border-[#EAEAEA] rounded px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="py-1.5 px-3 rounded bg-[#111111] hover:bg-[#333333] text-white text-xs font-medium"
              >
                {busyAction === 'backtest' ? 'Running...' : 'Run Backtest'}
              </button>
            </form>

            {latestBacktest && (
              <div className="border border-[#EAEAEA] rounded-lg bg-[#FFFFFF] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono font-semibold text-[#111111]">
                      {latestBacktest.ticker} —{' '}
                      {latestBacktest.strategy === 'rsi_macd_momentum'
                        ? 'RSI + MACD Momentum'
                        : latestBacktest.strategy === 'bb_mean_reversion'
                        ? 'BB Mean Reversion'
                        : 'EMA 20/50 Trend'}
                    </span>
                    <div className="flex items-center gap-3 text-[11px] text-[#787774] font-mono">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block w-3 h-0.5 bg-[#111111]" />
                        Strategy
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block w-3 border-t border-dashed border-[#9CA3AF]" />
                        Benchmark
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded border text-[11px] font-mono ${
                      latestBacktest.passed_gatekeeper
                        ? 'bg-[#EDF3EC] border-[#C8DEC6] text-[#346538]'
                        : 'bg-[#FDEBEC] border-[#F2C7C9] text-[#9F2F2D]'
                    }`}
                  >
                    {latestBacktest.gatekeeper_reason}
                  </span>
                </div>

                <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-xs font-mono">
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">CAGR</div>
                    <div className={`font-semibold ${latestBacktest.cagr >= 0 ? 'text-[#346538]' : 'text-[#9F2F2D]'}`}>
                      {latestBacktest.cagr.toFixed(2)}%
                    </div>
                  </div>
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">SHARPE</div>
                    <div className={`font-semibold ${latestBacktest.sharpe >= 1.2 ? 'text-[#346538]' : latestBacktest.sharpe < 0 ? 'text-[#9F2F2D]' : 'text-[#111111]'}`}>
                      {latestBacktest.sharpe.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">SORTINO</div>
                    <div className={`font-semibold ${latestBacktest.sortino >= 0 ? 'text-[#111111]' : 'text-[#9F2F2D]'}`}>
                      {latestBacktest.sortino.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">MAX DD</div>
                    <div className="font-semibold text-[#9F2F2D]">{latestBacktest.max_drawdown.toFixed(2)}%</div>
                  </div>
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">WIN RATE</div>
                    <div className="font-semibold">{latestBacktest.win_rate.toFixed(1)}%</div>
                  </div>
                  <div className="bg-[#FBFBFA] p-2.5 rounded border border-[#F2F1EE]">
                    <div className="text-[10px] text-[#787774]">PROFIT FACTOR</div>
                    <div className="font-semibold">{latestBacktest.profit_factor.toFixed(2)}</div>
                  </div>
                </div>

                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={latestBacktest.equity_curve} margin={{ top: 4, right: 8, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFEFED" vertical={false} />
                      <XAxis dataKey="date" stroke="#787774" fontSize={10} tickLine={false} minTickGap={36} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#787774"
                        fontSize={10}
                        tickLine={false}
                        tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#EAEAEA', color: '#111111', borderRadius: 8 }}
                        formatter={(v: unknown) => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      />
                      <Line type="monotone" dataKey="strategy_equity" stroke="#111111" strokeWidth={1.75} dot={false} name="Strategy" />
                      <Line type="monotone" dataKey="benchmark_equity" stroke="#9CA3AF" strokeDasharray="4 4" strokeWidth={1.5} dot={false} name="Benchmark" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="border border-[#EAEAEA] rounded bg-[#FFFFFF] overflow-hidden">
              <div className="px-3 py-2 border-b border-[#EAEAEA] text-xs font-semibold uppercase text-[#2F3437] flex items-center justify-between">
                <span>Full Trade History — {tradeHistory ? tradeHistory.length : 0} orders (all sessions)</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={exportTradeHistory}
                    disabled={!tradeHistory || tradeHistory.length === 0}
                    className="px-2 py-0.5 rounded border border-[#EAEAEA] text-[11px] text-[#2F3437] hover:bg-[#F2F1EE] disabled:opacity-50"
                  >
                    Export CSV
                  </button>
                  <button
                    onClick={fetchTradeHistory}
                    disabled={historyLoading}
                    className="px-2 py-0.5 rounded border border-[#EAEAEA] text-[11px] text-[#2F3437] hover:bg-[#F2F1EE] disabled:opacity-50"
                  >
                    {historyLoading ? 'Loading…' : 'Refresh'}
                  </button>
                </div>
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="sticky top-0 bg-[#FBFBFA]">
                    <tr className="text-[#787774] border-b border-[#EAEAEA]">
                      <th className="py-2 px-3">Time</th>
                      <th className="py-2 px-3">Order ID</th>
                      <th className="py-2 px-3">Ticker</th>
                      <th className="py-2 px-3">Side</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Filled</th>
                      <th className="py-2 px-3 text-right">Fill Price</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!tradeHistory || tradeHistory.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-[#787774]">
                          {historyLoading ? 'Loading full history…' : 'No trade history.'}
                        </td>
                      </tr>
                    ) : (
                      tradeHistory.map((o) => (
                        <tr key={o.order_id} className="border-b border-[#F2F1EE]">
                          <td className="py-1.5 px-3 text-[#787774]">{o.ts}</td>
                          <td className="py-1.5 px-3 text-[#2F3437]">{o.order_id}</td>
                          <td className="py-1.5 px-3 font-bold text-[#111111]">{o.ticker}</td>
                          <td className={`py-1.5 px-3 font-bold ${o.side === 'BUY' ? 'text-[#346538]' : 'text-[#9F2F2D]'}`}>
                            {o.side}
                          </td>
                          <td className="py-1.5 px-3 text-right">{o.qty}</td>
                          <td className="py-1.5 px-3 text-right">{o.filled_qty ?? 0}</td>
                          <td className="py-1.5 px-3 text-right">{o.fill_price ? `$${o.fill_price.toFixed(2)}` : '—'}</td>
                          <td className="py-1.5 px-3">{o.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="border border-[#EAEAEA] rounded bg-[#FFFFFF] overflow-hidden">
              <div className="px-3 py-2 border-b border-[#EAEAEA] text-xs font-semibold uppercase text-[#2F3437]">
                Simulated Order Execution Blotter (TrdEnv.SIMULATE)
              </div>
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="bg-[#FBFBFA] text-[#787774] border-b border-[#EAEAEA]">
                    <th className="py-2 px-3">Order ID</th>
                    <th className="py-2 px-3">Ticker</th>
                    <th className="py-2 px-3">Side</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                    <th className="py-2 px-3 text-right">Price</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Env</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[#787774]">
                        No simulated orders yet.
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.order_id} className="border-b border-[#F2F1EE]">
                        <td className="py-1.5 px-3 text-[#2F3437]">{o.order_id}</td>
                        <td className="py-1.5 px-3 font-bold text-[#111111]">{o.ticker}</td>
                        <td className={`py-1.5 px-3 font-bold ${o.side === 'BUY' ? 'text-[#346538]' : 'text-[#9F2F2D]'}`}>
                          {o.side}
                        </td>
                        <td className="py-1.5 px-3 text-right">{o.qty}</td>
                        <td className="py-1.5 px-3 text-right">${o.price.toFixed(2)}</td>
                        <td className="py-1.5 px-3">{o.status}</td>
                        <td className="py-1.5 px-3 text-[#346538]">{o.trd_env}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
