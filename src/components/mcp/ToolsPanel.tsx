import { AlertTriangle, Play, RefreshCw, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { McpToolDefinition } from '../../../shared/types';
import { api } from '../../lib/api';

interface ToolsPanelProps {
  readonly connected: boolean;
  readonly tools: readonly McpToolDefinition[];
  readonly loading: boolean;
  readonly onRefreshTools: () => void;
  readonly onGoToConnect: () => void;
}

export function ToolsPanel({
  connected,
  tools,
  loading,
  onRefreshTools,
  onGoToConnect,
}: ToolsPanelProps) {
  const [selectedName, setSelectedName] = useState<string>('');
  const [argsText, setArgsText] = useState<string>('{}');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tools.length > 0 && !tools.some((t) => t.name === selectedName)) {
      const first = tools[0];
      if (first) {
        setSelectedName(first.name);
        setArgsText('{}');
      }
    }
  }, [tools, selectedName]);

  const activeTool = tools.find((t) => t.name === selectedName) ?? null;

  const handleInvoke = async () => {
    if (!activeTool) return;
    setError(null);
    setResult(null);

    let parsedArgs: Record<string, unknown>;
    try {
      const raw = JSON.parse(argsText || '{}') as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Arguments must be a JSON object.');
      }
      parsedArgs = raw as Record<string, unknown>;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON arguments');
      return;
    }

    setRunning(true);
    try {
      const resp = await api.callTool(activeTool.name, parsedArgs);
      setResult(resp.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tool invocation failed');
    } finally {
      setRunning(false);
    }
  };

  if (!connected) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <Wrench className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">
            Connect RDexec OAuth to inspect tools
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Remote MCP tools are protected by OAuth 2.1. Sign in via the Connect
            panel to list and invoke RDexec tools over Streamable HTTP.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToConnect}
          className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
        >
          Go to Connect &amp; OAuth
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            MCP Tools &amp; Execution
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse tools exposed by <code className="font-mono">tools/list</code>{' '}
            and execute <code className="font-mono">tools/call</code> requests.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshTools}
          disabled={loading}
          className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{loading ? 'Loading tools...' : 'Refresh Tools'}</span>
        </button>
      </div>

      {tools.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-slate-600">
            {loading
              ? 'Fetching remote MCP tools...'
              : 'No tools loaded yet. Click Refresh Tools after initializing your MCP session.'}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {tools.map((tool) => {
              const isSelected = tool.name === selectedName;
              return (
                <button
                  key={tool.name}
                  type="button"
                  onClick={() => {
                    setSelectedName(tool.name);
                    setResult(null);
                    setError(null);
                  }}
                  className={`w-full text-left p-4 transition-colors ${
                    isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <span className="block font-mono text-sm font-medium truncate">
                    {tool.name}
                  </span>
                  {tool.description && (
                    <span
                      className={`mt-1 block text-xs line-clamp-2 ${
                        isSelected ? 'text-slate-300' : 'text-slate-600'
                      }`}
                    >
                      {tool.description}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            {activeTool && (
              <>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold font-mono text-slate-900">
                    {activeTool.name}
                  </h2>
                  {activeTool.description && (
                    <p className="text-sm text-slate-600">
                      {activeTool.description}
                    </p>
                  )}
                </div>

                {activeTool.inputSchema && (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-500">
                      Input Schema
                    </span>
                    <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 overflow-x-auto max-h-48">
                      {JSON.stringify(activeTool.inputSchema, null, 2)}
                    </pre>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="tool-args-json"
                    className="block text-sm font-medium text-slate-900"
                  >
                    Arguments (JSON)
                  </label>
                  <textarea
                    id="tool-args-json"
                    rows={5}
                    value={argsText}
                    onChange={(e) => setArgsText(e.target.value)}
                    className="w-full p-3 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleInvoke}
                  disabled={running}
                  className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>{running ? 'Running...' : 'Execute Tool'}</span>
                </button>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                  >
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                {result !== null && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <span className="block text-xs font-medium text-slate-900">
                      Tool Output
                    </span>
                    <pre className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-80">
                      {JSON.stringify(result, null, 2)}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
