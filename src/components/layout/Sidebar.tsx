import { Activity, FolderTree, KeyRound, Wrench } from 'lucide-react';
import type { AuthStatusResponse } from '../../../shared/types';
import type { WorkspaceTab } from './TopBar';

interface SidebarProps {
  readonly activeTab: WorkspaceTab;
  readonly onSelectTab: (tab: WorkspaceTab) => void;
  readonly authStatus: AuthStatusResponse | null;
  readonly toolsCount: number;
  readonly logsCount: number;
}

const SIDEBAR_ITEMS: readonly {
  id: WorkspaceTab;
  label: string;
  description: string;
  icon: typeof KeyRound;
}[] = [
  {
    id: 'connect',
    label: 'Connect & OAuth',
    description: 'Discovery, PKCE & CIMD',
    icon: KeyRound,
  },
  {
    id: 'tools',
    label: 'Tools & Execution',
    description: 'Invoke remote MCP tools',
    icon: Wrench,
  },
  {
    id: 'resources',
    label: 'Resources & Prompts',
    description: 'Browse server context',
    icon: FolderTree,
  },
  {
    id: 'logs',
    label: 'Protocol Log',
    description: 'JSON-RPC & OAuth audit',
    icon: Activity,
  },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  authStatus,
  toolsCount,
  logsCount,
}: SidebarProps) {
  return (
    <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
      <nav aria-label="Workspace navigation" className="p-4 flex lg:flex-col gap-1 overflow-x-auto">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const countHint =
            item.id === 'tools' && toolsCount > 0
              ? String(toolsCount)
              : item.id === 'logs' && logsCount > 0
                ? String(logsCount)
                : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-auto lg:w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-center justify-between gap-3 shrink-0 lg:shrink ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium whitespace-nowrap truncate">
                    {item.label}
                  </span>
                  <span
                    className={`hidden lg:block text-xs truncate ${
                      isActive ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {item.description}
                  </span>
                </span>
              </span>
              {countHint !== null && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ${
                    isActive ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {countHint}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="hidden lg:block p-4 border-t border-slate-200 text-xs text-slate-600 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-medium text-slate-900">Session State</span>
          <span
            className={`font-medium ${
              authStatus?.connected ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {authStatus?.connected ? 'Authenticated' : 'Disconnected'}
          </span>
        </div>
        <p className="font-mono text-[11px] text-slate-500 break-all">
          {authStatus?.mcpEndpoint ?? 'https://app.rdexec.app/mcp'}
        </p>
        {authStatus?.user?.email && (
          <p className="text-slate-700 truncate" title={authStatus.user.email}>
            {authStatus.user.email}
          </p>
        )}
      </div>
    </aside>
  );
}
