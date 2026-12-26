import { LogIn, LogOut } from 'lucide-react';

export type WorkspaceTab = 'connect' | 'tools' | 'resources' | 'logs';

interface TopBarProps {
  readonly activeTab: WorkspaceTab;
  readonly onSelectTab: (tab: WorkspaceTab) => void;
  readonly connected: boolean;
  readonly busy: boolean;
  readonly onPrimaryAction: () => void;
}

const NAV_ITEMS: readonly { id: WorkspaceTab; label: string }[] = [
  { id: 'connect', label: 'Connect' },
  { id: 'tools', label: 'Tools' },
  { id: 'resources', label: 'Resources' },
  { id: 'logs', label: 'Protocol Log' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  connected,
  busy,
  onPrimaryAction,
}: TopBarProps) {
  return (
    <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Single-line brand wordmark */}
      <a
        href="/"
        onClick={(e) => {
          e.preventDefault();
          onSelectTab('connect');
        }}
        className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
      >
        RDexec MCP Client
      </a>

      {/* Zone 2: Concise single-line navigation links */}
      <nav
        aria-label="Primary sections"
        className="hidden md:flex items-center gap-6 text-sm font-medium"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                isActive
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onPrimaryAction}
          disabled={busy}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            connected
              ? 'bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-200'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {connected ? (
            <>
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Disconnecting...' : 'Disconnect'}</span>
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Authorizing...' : 'Sign in with OAuth'}</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
