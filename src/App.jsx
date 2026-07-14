import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import {
  ArrowUpRight,
  Activity,
  TrendingUp,
  TrendingDown,
  X,
  Search,
} from 'lucide-react'

// -----------------------------------------------------------------------------
// Config
// -----------------------------------------------------------------------------

const GOLDRUSH_URL = 'https://hypercore.goldrushdata.com/info'
const API_KEY = import.meta.env.VITE_GOLDRUSH_API_KEY

const DEXES = ['xyz', 'flx', 'vntl', 'km', 'cash', 'mkts']
const POLL_INTERVAL_MS = 3500
const SPARKLINE_LENGTH = 30

// symbol (without dex prefix) -> sector
const SECTOR_MAP = {
  AAPL: 'Tech',
  NVDA: 'Tech',
  TSLA: 'Auto / EV',
  GOLD: 'Commodities',
  SILVER: 'Commodities',
  OIL: 'Commodities',
  EUR: 'Forex',
  GBP: 'Forex',
  JPY: 'Forex',
  SP500: 'Indices',
  VIX: 'Indices',
  SPACEX: 'Private Companies',
  OPENAI: 'Private Companies',
}

function getSector(symbol) {
  const s = symbol.toUpperCase()
  for (const key of Object.keys(SECTOR_MAP)) {
    if (s.includes(key)) return SECTOR_MAP[key]
  }
  return 'Other'
}

function safeNum(v, fallback = 0) {
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : fallback
}

function fmtPrice(n) {
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 3 : 5
  return n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

function fmtCompact(n) {
  if (!Number.isFinite(n)) return '—'
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n)
}

function fmtPct(n) {
  if (!Number.isFinite(n)) return '—'
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`
}

// -----------------------------------------------------------------------------
// Data fetching
// -----------------------------------------------------------------------------

async function fetchDex(dexId) {
  const res = await fetch(GOLDRUSH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({ type: 'metaAndAssetCtxs', dex: dexId }),
  })

  if (!res.ok) {
    throw new Error(`[${dexId}] request failed: ${res.status}`)
  }

  const data = await res.json()
  const [meta, assetCtxs] = data || []
  if (!meta?.universe || !Array.isArray(assetCtxs)) {
    throw new Error(`[${dexId}] malformed response`)
  }

  return meta.universe.map((u, i) => {
    const ctx = assetCtxs[i] || {}
    const markPx = safeNum(ctx.markPx)
    const prevDayPx = safeNum(ctx.prevDayPx, markPx)
    const funding = safeNum(ctx.funding)
    const openInterest = safeNum(ctx.openInterest)
    const dayNtlVlm = safeNum(ctx.dayNtlVlm)
    const changePct = prevDayPx ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0
    const fundingApr = funding * 24 * 365 * 100
    const rawName = u.name || `${dexId}:?`
    const symbol = rawName.includes(':') ? rawName.split(':')[1] : rawName

    return {
      id: rawName,
      dex: dexId,
      symbol,
      markPx,
      prevDayPx,
      changePct,
      funding,
      fundingApr,
      openInterest,
      openInterestUsd: openInterest * markPx,
      dayNtlVlm,
      sector: getSector(symbol),
    }
  })
}

// -----------------------------------------------------------------------------
// Small presentational bits
// -----------------------------------------------------------------------------

function LiveDot() {
  return (
    <span className="inline-flex items-center gap-2 font-inter text-xs tracking-widest uppercase text-white/60">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full rounded-full bg-white animate-pulse-live" />
      </span>
      Live
    </span>
  )
}

function Sparkline({ values }) {
  if (!values || values.length < 2) {
    return <svg viewBox="0 0 100 30" className="w-full h-8" />
  }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const trendUp = values[values.length - 1] >= values[0]
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 100
      const y = 28 - ((v - min) / range) * 26
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  return (
    <svg viewBox="0 0 100 30" className="w-full h-8" preserveAspectRatio="none">
      <polyline
        points={points}
        fill="none"
        stroke={trendUp ? '#34d399' : '#fb7185'}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChangePill({ value }) {
  const positive = value >= 0
  const Icon = positive ? TrendingUp : TrendingDown
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-inter text-[11px] font-semibold tracking-wide ${
        positive
          ? 'bg-emerald-400/10 text-emerald-400'
          : 'bg-rose-400/10 text-rose-400'
      }`}
    >
      <Icon size={12} strokeWidth={2.5} />
      {fmtPct(value)}
    </span>
  )
}

function DexBadge({ dex }) {
  return (
    <span className="border border-white/20 text-white/60 text-[10px] tracking-widest uppercase px-2 py-0.5 rounded-full font-inter">
      {dex}
    </span>
  )
}

// -----------------------------------------------------------------------------
// Ticker row
// -----------------------------------------------------------------------------

function TickerRow({ ticker, spark, onSelect }) {
  return (
    <button
      onClick={() => onSelect(ticker)}
      className="w-full text-left grid grid-cols-[1fr_auto] sm:grid-cols-[1.4fr_1fr_1fr] items-center gap-3 py-3 px-3 -mx-3 rounded-lg hover:bg-white/5 transition"
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-inter font-semibold text-white text-sm truncate">
              {ticker.symbol}
            </span>
            <DexBadge dex={ticker.dex} />
          </div>
          <div className="font-inter text-[11px] text-white/40 tracking-wide mt-0.5">
            Fund {fmtPct(ticker.fundingApr)} APR
          </div>
        </div>
      </div>

      <div className="hidden sm:block">
        <Sparkline values={spark} />
      </div>

      <div className="flex flex-col items-end gap-1">
        <span
          key={`${ticker.id}-${ticker.markPx}`}
          className="font-podium text-white text-base sm:text-lg animate-fade-in"
        >
          {fmtPrice(ticker.markPx)}
        </span>
        <ChangePill value={ticker.changePct} />
      </div>
    </button>
  )
}

// -----------------------------------------------------------------------------
// Sector card
// -----------------------------------------------------------------------------

function SectorCard({ sector, tickers, sparkMap, onSelect, delayClass }) {
  return (
    <div
      className={`bg-white/5 border border-white/10 rounded-2xl p-5 sm:p-6 ${delayClass}`}
    >
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="font-podium uppercase tracking-tight text-white text-lg sm:text-xl">
          {sector}
        </h3>
        <span className="font-inter text-[10px] tracking-widest uppercase text-white/40">
          {tickers.length} {tickers.length === 1 ? 'ticker' : 'tickers'}
        </span>
      </div>

      <div className="divide-y divide-white/5">
        {tickers.map((t) => (
          <TickerRow
            key={t.id}
            ticker={t}
            spark={sparkMap.current[t.id]}
            onSelect={onSelect}
          />
        ))}
      </div>

      <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-3 gap-3 font-inter text-[11px] text-white/50 tracking-wide">
        <div>
          <div className="text-white/30 uppercase text-[9px] mb-0.5">Vol 24h</div>
          {fmtCompact(tickers.reduce((s, t) => s + t.dayNtlVlm, 0))}
        </div>
        <div>
          <div className="text-white/30 uppercase text-[9px] mb-0.5">OI</div>
          {fmtCompact(tickers.reduce((s, t) => s + t.openInterestUsd, 0))}
        </div>
        <div>
          <div className="text-white/30 uppercase text-[9px] mb-0.5">Avg Fund</div>
          {fmtPct(
            tickers.reduce((s, t) => s + t.fundingApr, 0) / (tickers.length || 1),
          )}
        </div>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Sidebar panels
// -----------------------------------------------------------------------------

function SidebarPanel({ title, rows, renderValue, onSelect, delayClass }) {
  return (
    <div
      className={`bg-white/5 border border-white/10 rounded-2xl p-5 ${delayClass}`}
    >
      <h4 className="font-podium uppercase tracking-tight text-white text-sm mb-3">
        {title}
      </h4>
      <div className="flex flex-col">
        {rows.length === 0 && (
          <span className="font-inter text-xs text-white/30 py-2">
            No data yet
          </span>
        )}
        {rows.map((t) => (
          <button
            key={t.id}
            onClick={() => onSelect(t)}
            className="flex items-center justify-between gap-2 py-2 px-2 -mx-2 rounded-lg hover:bg-white/10 transition text-left"
          >
            <span className="font-inter text-xs text-white/80 truncate">
              {t.symbol}
              <span className="text-white/30"> · {t.dex}</span>
            </span>
            <span className="font-inter text-xs font-semibold text-white whitespace-nowrap">
              {renderValue(t)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// KPI stat
// -----------------------------------------------------------------------------

function KpiStat({ value, label, delayClass }) {
  return (
    <div className={delayClass}>
      <div className="font-podium text-white text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
        {value}
      </div>
      <div className="text-white/50 text-[9px] sm:text-xs tracking-widest uppercase mt-1 font-inter">
        {label}
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Detail modal
// -----------------------------------------------------------------------------

function TickerModal({ ticker, spark, onClose }) {
  if (!ticker) return null
  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-black border border-white/20 rounded-2xl p-6 sm:p-8 w-full max-w-md animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-podium text-white text-2xl sm:text-3xl uppercase tracking-tight">
                {ticker.symbol}
              </h2>
              <DexBadge dex={ticker.dex} />
            </div>
            <span className="font-inter text-xs text-white/40 tracking-widest uppercase">
              {ticker.sector}
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-white/60 hover:text-white transition"
          >
            <X size={22} />
          </button>
        </div>

        <Sparkline values={spark} />

        <div className="grid grid-cols-2 gap-4 mt-6 font-inter">
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              Mark Price
            </div>
            <div className="font-podium text-white text-xl mt-1">
              {fmtPrice(ticker.markPx)}
            </div>
          </div>
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              24h Change
            </div>
            <div className="mt-1">
              <ChangePill value={ticker.changePct} />
            </div>
          </div>
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              Funding (APR)
            </div>
            <div className="text-white text-sm mt-1">
              {fmtPct(ticker.fundingApr)}
            </div>
          </div>
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              Open Interest
            </div>
            <div className="text-white text-sm mt-1">
              {fmtCompact(ticker.openInterestUsd)}
            </div>
          </div>
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              24h Volume
            </div>
            <div className="text-white text-sm mt-1">
              {fmtCompact(ticker.dayNtlVlm)}
            </div>
          </div>
          <div>
            <div className="text-white/40 text-[10px] uppercase tracking-widest">
              Prev Day Px
            </div>
            <div className="text-white text-sm mt-1">
              {fmtPrice(ticker.prevDayPx)}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Header
// -----------------------------------------------------------------------------

function Header({ activeDex, setActiveDex, search, setSearch, menuOpen, setMenuOpen }) {
  const tabs = ['All', ...DEXES]

  return (
    <header className="sticky top-0 z-40 bg-black/95 backdrop-blur-sm border-b border-white/10">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="font-podium text-white font-bold uppercase text-2xl sm:text-3xl tracking-wider">
            RWA/PERPS
          </span>
          <LiveDot />
        </div>

        {/* Desktop tabs */}
        <nav className="hidden md:flex items-center gap-6">
          {tabs.map((tab) => {
            const id = tab === 'All' ? 'All' : tab
            const active = activeDex === id
            return (
              <button
                key={tab}
                onClick={() => setActiveDex(id)}
                className={`font-inter text-sm tracking-widest uppercase transition ${
                  active ? 'text-white' : 'text-white/60 hover:text-white'
                }`}
              >
                {tab}
              </button>
            )
          })}
        </nav>

        {/* Desktop search */}
        <div className="hidden md:flex items-center border border-white/30 focus-within:border-white/60 px-6 py-3 gap-3 transition">
          <Search size={14} className="text-white/50" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticker"
            className="bg-transparent outline-none text-white placeholder-white/40 font-inter text-xs tracking-widest uppercase w-32"
          />
        </div>

        {/* Mobile hamburger */}
        <button
          className="md:hidden flex flex-col gap-1.5 w-7"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
        >
          <div className="h-0.5 w-full bg-white" />
          <div className="h-0.5 w-full bg-white" />
          <div className="h-0.5 w-3/4 bg-white" />
        </button>
      </div>

      {/* Mobile overlay */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex flex-col">
          <div className="flex items-center justify-between px-4 py-4 border-b border-white/10">
            <span className="font-podium text-white font-bold uppercase text-2xl tracking-wider">
              RWA/PERPS
            </span>
            <button onClick={() => setMenuOpen(false)} className="text-white">
              <X size={26} />
            </button>
          </div>

          <div className="px-4 py-4">
            <div className="flex items-center border border-white/30 focus-within:border-white/60 px-5 py-3 gap-3">
              <Search size={14} className="text-white/50" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ticker"
                className="bg-transparent outline-none text-white placeholder-white/40 font-inter text-xs tracking-widest uppercase w-full"
              />
            </div>
          </div>

          <div className="flex flex-col px-4 gap-1 overflow-y-auto">
            {tabs.map((tab, i) => {
              const id = tab === 'All' ? 'All' : tab
              const active = activeDex === id
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveDex(id)
                    setMenuOpen(false)
                  }}
                  className="text-left py-3 animate-fade-up"
                  style={{ transitionDelay: `${i * 80 + 100}ms`, animationDelay: `${i * 80 + 100}ms` }}
                >
                  <span
                    className={`font-podium uppercase text-3xl tracking-tight ${
                      active ? 'text-white' : 'text-white/50'
                    }`}
                  >
                    {tab}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </header>
  )
}

// -----------------------------------------------------------------------------
// Missing key screen
// -----------------------------------------------------------------------------

function ApiKeyMissing() {
  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-6">
      <div className="max-w-md text-center animate-fade-up">
        <span className="font-podium text-white font-bold uppercase text-3xl tracking-wider">
          RWA/PERPS
        </span>
        <h1 className="font-inter text-white text-lg mt-6 mb-3">
          API key missing
        </h1>
        <p className="font-inter text-white/50 text-sm leading-relaxed">
          Create a <code className="text-white/70">.env</code> file in the
          project root with:
        </p>
        <pre className="mt-4 bg-white/5 border border-white/10 rounded-lg p-4 text-left text-white/80 text-xs overflow-x-auto">
          VITE_GOLDRUSH_API_KEY=YOUR_GOLDRUSH_API_KEY
        </pre>
        <p className="font-inter text-white/40 text-xs mt-4">
          Get a key at{' '}
          <span className="text-white/70">goldrush.dev</span>, then restart
          the dev server.
        </p>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// App
// -----------------------------------------------------------------------------

export default function App() {
  const [tickersById, setTickersById] = useState({})
  const [failedDexes, setFailedDexes] = useState([])
  const [lastUpdated, setLastUpdated] = useState(null)
  const [activeDex, setActiveDex] = useState('All')
  const [search, setSearch] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [selectedTicker, setSelectedTicker] = useState(null)

  const sparkRef = useRef({}) // id -> [prices]

  const poll = useCallback(async () => {
    const results = await Promise.allSettled(DEXES.map((d) => fetchDex(d)))

    setTickersById((prev) => {
      const next = { ...prev }
      const failed = []

      results.forEach((res, i) => {
        const dexId = DEXES[i]
        if (res.status === 'fulfilled') {
          res.value.forEach((t) => {
            next[t.id] = t
            const buf = sparkRef.current[t.id] || []
            const updated = [...buf, t.markPx].slice(-SPARKLINE_LENGTH)
            sparkRef.current[t.id] = updated
          })
        } else {
          failed.push(dexId)
          // drop that dex's rows for this cycle only
          Object.keys(next).forEach((id) => {
            if (next[id].dex === dexId) delete next[id]
          })
        }
      })

      setFailedDexes(failed)
      return next
    })

    setLastUpdated(new Date())
  }, [])

  useEffect(() => {
    if (!API_KEY) return
    poll()
    const interval = setInterval(poll, POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [poll])

  const allTickers = useMemo(() => Object.values(tickersById), [tickersById])

  const filtered = useMemo(() => {
    return allTickers.filter((t) => {
      const dexOk = activeDex === 'All' || t.dex === activeDex
      const searchOk =
        !search.trim() ||
        t.symbol.toLowerCase().includes(search.trim().toLowerCase())
      return dexOk && searchOk
    })
  }, [allTickers, activeDex, search])

  const bySector = useMemo(() => {
    const map = {}
    filtered.forEach((t) => {
      if (!map[t.sector]) map[t.sector] = []
      map[t.sector].push(t)
    })
    Object.values(map).forEach((arr) =>
      arr.sort((a, b) => a.symbol.localeCompare(b.symbol)),
    )
    return map
  }, [filtered])

  const sectorOrder = [
    'Tech',
    'Auto / EV',
    'Commodities',
    'Forex',
    'Indices',
    'Private Companies',
    'Other',
  ]

  const kpis = useMemo(() => {
    const count = filtered.length
    const totalVol = filtered.reduce((s, t) => s + t.dayNtlVlm, 0)
    const gainers = filtered.filter((t) => t.changePct > 0).length
    const losers = filtered.filter((t) => t.changePct < 0).length
    return { count, totalVol, gainers, losers }
  }, [filtered])

  const topMovers = useMemo(
    () =>
      [...filtered].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 6),
    [filtered],
  )
  const volumeLeaders = useMemo(
    () => [...filtered].sort((a, b) => b.dayNtlVlm - a.dayNtlVlm).slice(0, 6),
    [filtered],
  )
  const fundingLeaders = useMemo(
    () =>
      [...filtered]
        .sort((a, b) => Math.abs(b.fundingApr) - Math.abs(a.fundingApr))
        .slice(0, 6),
    [filtered],
  )

  if (!API_KEY) return <ApiKeyMissing />

  return (
    <div className="min-h-screen bg-black text-white">
      <Header
        activeDex={activeDex}
        setActiveDex={setActiveDex}
        search={search}
        setSearch={setSearch}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-12">
        {/* KPI row */}
        <div className="flex flex-wrap gap-6 sm:gap-12 lg:gap-16 mb-10 sm:mb-14">
          <KpiStat
            value={kpis.count}
            label="Ticker Count"
            delayClass="animate-fade-up-delay-1"
          />
          <KpiStat
            value={fmtCompact(kpis.totalVol)}
            label="Total Volume"
            delayClass="animate-fade-up-delay-2"
          />
          <KpiStat
            value={kpis.gainers}
            label="Gainers"
            delayClass="animate-fade-up-delay-3"
          />
          <KpiStat
            value={kpis.losers}
            label="Losers"
            delayClass="animate-fade-up-delay-4"
          />
        </div>

        {failedDexes.length > 0 && (
          <div className="mb-8 flex items-center gap-2 font-inter text-xs text-white/50 tracking-wide">
            <Activity size={14} />
            {failedDexes.join(', ')} unavailable this cycle — retrying
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-8">
          {/* Sector cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-5">
            {sectorOrder
              .filter((s) => bySector[s]?.length)
              .map((sector, i) => (
                <SectorCard
                  key={sector}
                  sector={sector}
                  tickers={bySector[sector]}
                  sparkMap={sparkRef}
                  onSelect={setSelectedTicker}
                  delayClass="animate-fade-up"
                />
              ))}

            {filtered.length === 0 && (
              <div className="col-span-full text-center py-16 font-inter text-white/40 text-sm">
                {allTickers.length === 0
                  ? 'Connecting to Hyperliquid…'
                  : 'No tickers match your filters'}
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="flex flex-col gap-5">
            <SidebarPanel
              title="Top Movers"
              rows={topMovers}
              onSelect={setSelectedTicker}
              renderValue={(t) => (
                <span className="inline-flex items-center gap-1">
                  {t.changePct >= 0 ? (
                    <TrendingUp size={12} />
                  ) : (
                    <TrendingDown size={12} />
                  )}
                  {fmtPct(t.changePct)}
                </span>
              )}
              delayClass="animate-fade-up-delay-1"
            />
            <SidebarPanel
              title="Volume Leaders"
              rows={volumeLeaders}
              onSelect={setSelectedTicker}
              renderValue={(t) => fmtCompact(t.dayNtlVlm)}
              delayClass="animate-fade-up-delay-2"
            />
            <SidebarPanel
              title="Funding Rate Leaders"
              rows={fundingLeaders}
              onSelect={setSelectedTicker}
              renderValue={(t) => fmtPct(t.fundingApr)}
              delayClass="animate-fade-up-delay-3"
            />
          </div>
        </div>

        <div className="mt-12 flex items-center gap-2 font-inter text-[11px] text-white/30 tracking-widest uppercase">
          <ArrowUpRight size={12} />
          {lastUpdated
            ? `Last updated ${lastUpdated.toLocaleTimeString()}`
            : 'Waiting for first poll'}
        </div>
      </main>

      <TickerModal
        ticker={selectedTicker}
        spark={selectedTicker ? sparkRef.current[selectedTicker.id] : []}
        onClose={() => setSelectedTicker(null)}
      />
    </div>
  )
}
