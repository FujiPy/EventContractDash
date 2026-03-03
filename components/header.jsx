export function Header() {
    return (
        <nav className="flex items-center gap-4 pt-6 pb-6 sm:pt-8 sm:pb-8 border-b border-slate-800/60 mb-6">
            <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-teal-500/20 flex items-center justify-center">
                    <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 text-teal-400" stroke="currentColor" strokeWidth="2">
                        <path d="M3 3v18h18" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M7 16l4-8 4 4 5-10" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </div>
                <div>
                    <h1 className="text-lg font-bold text-white !text-lg tracking-tight">Event Contract Dashboard</h1>
                    <p className="text-xs text-slate-500">Polymarket + Kalshi Arbitrage</p>
                </div>
            </div>
            <div className="ml-auto flex items-center gap-3">
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                </span>
            </div>
        </nav>
    );
}
