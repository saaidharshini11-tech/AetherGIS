import { Loader2 } from 'lucide-react';
import type { ActiveTab } from '../types/disaster';

interface TopBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onRunAgenticAnalysis: () => void;
  isAnalyzingAgents: boolean;
}

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'map', label: 'Mission Map' },
  { id: 'uav', label: 'UAV Analytics' },
  { id: 'agents', label: 'Agentic Command' },
  { id: 'georef', label: 'Georeferencing' },
  { id: 'exports', label: 'Exports & Edge' },
];

export default function TopBar({
  activeTab,
  onTabChange,
  onRunAgenticAnalysis,
  isAnalyzingAgents,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 h-14 bg-[#07090E]/95 backdrop-blur-sm border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-8">
      {/* Zone 1: Single-line brand wordmark */}
      <button
        type="button"
        onClick={() => onTabChange('map')}
        className="text-lg font-bold tracking-tight text-slate-100 hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-sm"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        AetherGIS
      </button>

      {/* Zone 2: Clean single-line typography navigation */}
      <nav aria-label="Primary Workspace" className="hidden md:flex items-center gap-6 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                isActive ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-cyan-400"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onRunAgenticAnalysis}
          disabled={isAnalyzingAgents}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:bg-cyan-400/50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          {isAnalyzingAgents && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{isAnalyzingAgents ? 'Coordinating Agents...' : 'Run Agentic Analysis'}</span>
        </button>
      </div>
    </header>
  );
}
