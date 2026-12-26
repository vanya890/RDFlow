import { AlertTriangle, FolderTree, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type {
  McpPromptDefinition,
  McpResourceDefinition,
} from '../../../shared/types';
import { api } from '../../lib/api';

interface ResourcesPromptsPanelProps {
  readonly connected: boolean;
  readonly resources: readonly McpResourceDefinition[];
  readonly prompts: readonly McpPromptDefinition[];
  readonly loading: boolean;
  readonly onRefresh: () => void;
  readonly onGoToConnect: () => void;
}

export function ResourcesPromptsPanel({
  connected,
  resources,
  prompts,
  loading,
  onRefresh,
  onGoToConnect,
}: ResourcesPromptsPanelProps) {
  const [output, setOutput] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyItem, setBusyItem] = useState<string | null>(null);

  const handleReadResource = async (uri: string) => {
    setBusyItem(uri);
    setError(null);
    try {
      const resp = await api.readResource(uri);
      setOutput(resp.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read resource');
    } finally {
      setBusyItem(null);
    }
  };

  const handleGetPrompt = async (name: string) => {
    setBusyItem(name);
    setError(null);
    try {
      const resp = await api.getPrompt(name, {});
      setOutput(resp.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate prompt');
    } finally {
      setBusyItem(null);
    }
  };

  if (!connected) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <FolderTree className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">
            Connect RDexec OAuth to inspect resources &amp; prompts
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Authenticate via OAuth 2.1 first to browse MCP resources and prompt
            templates.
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
            Resources &amp; Prompts
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Read-only context resources and reusable MCP prompt templates.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{loading ? 'Refreshing...' : 'Refresh Context'}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Resources ({resources.length})
          </h2>
          {resources.length === 0 ? (
            <p className="text-sm text-slate-500">
              No resources reported by the MCP server.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {resources.map((resItem) => (
                <li
                  key={resItem.uri}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {resItem.name}
                    </p>
                    <p className="text-xs font-mono text-slate-500 truncate">
                      {resItem.uri}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleReadResource(resItem.uri)}
                    disabled={busyItem === resItem.uri}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md whitespace-nowrap shrink-0"
                  >
                    {busyItem === resItem.uri ? 'Reading...' : 'Read'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Prompts ({prompts.length})
          </h2>
          {prompts.length === 0 ? (
            <p className="text-sm text-slate-500">
              No prompts reported by the MCP server.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {prompts.map((prompt) => (
                <li
                  key={prompt.name}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium font-mono text-slate-900 truncate">
                      {prompt.name}
                    </p>
                    {prompt.description && (
                      <p className="text-xs text-slate-500 truncate">
                        {prompt.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGetPrompt(prompt.name)}
                    disabled={busyItem === prompt.name}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md whitespace-nowrap shrink-0"
                  >
                    {busyItem === prompt.name ? 'Loading...' : 'Inspect'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {output !== null && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Response Payload
          </h2>
          <pre className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-96">
            {JSON.stringify(output, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}
