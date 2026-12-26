import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { AuditLogEntry } from '../../../shared/types';

interface AuditLogPanelProps {
  readonly logs: readonly AuditLogEntry[];
  readonly loading: boolean;
  readonly onRefresh: () => void;
}

export function AuditLogPanel({ logs, loading, onRefresh }: AuditLogPanelProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Protocol &amp; OAuth Audit Log
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Server-side relational history of RFC discovery, OAuth token
            exchanges, and Streamable HTTP JSON-RPC calls.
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
          <span>{loading ? 'Refreshing...' : 'Refresh Log'}</span>
        </button>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No OAuth or MCP requests recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 w-8" aria-label="Expand" />
                  <th className="py-2.5 px-4">Method</th>
                  <th className="py-2.5 px-4">Protocol</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                  <th className="py-2.5 px-4 text-right">Duration</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  const isOk = entry.statusCode >= 200 && entry.statusCode < 300;
                  return (
                    <Fragment key={entry.id}>
                      <tr className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            aria-label={`Toggle details for ${entry.method}`}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedId(isExpanded ? null : entry.id)
                            }
                            className="p-1 text-slate-500 hover:text-slate-900"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-900">
                          {entry.method}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 uppercase">
                          {entry.direction}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono text-xs tabular-nums ${
                            isOk ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {isOk ? 'OK ' : 'ERR '}
                          {entry.statusCode}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                          {entry.durationMs} ms
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {new Date(entry.createdAt).toLocaleTimeString()}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${entry.id}-detail`} className="bg-slate-50">
                          <td colSpan={6} className="p-4 space-y-3">
                            {entry.errorMessage && (
                              <p className="text-xs text-red-700 font-medium">
                                Error: {entry.errorMessage}
                              </p>
                            )}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              <div>
                                <span className="block text-xs font-medium text-slate-500 mb-1">
                                  Request
                                </span>
                                <pre className="p-3 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-56">
                                  {entry.requestJson
                                    ? JSON.stringify(
                                        JSON.parse(entry.requestJson),
                                        null,
                                        2,
                                      )
                                    : '—'}
                                </pre>
                              </div>
                              <div>
                                <span className="block text-xs font-medium text-slate-500 mb-1">
                                  Response
                                </span>
                                <pre className="p-3 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-56">
                                  {entry.responseJson
                                    ? JSON.stringify(
                                        JSON.parse(entry.responseJson),
                                        null,
                                        2,
                                      )
                                    : '—'}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
