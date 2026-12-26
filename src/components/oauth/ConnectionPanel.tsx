import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AuthStatusResponse,
  CimdAuthMethod,
  CimdReachabilityResult,
  ClientIdMetadataDocument,
  DiscoveryResult,
  McpServerCapabilities,
  OAuthAuthUrlResponse,
} from '../../../shared/types';

interface ConnectionPanelProps {
  readonly mcpEndpoint: string;
  readonly onChangeMcpEndpoint: (value: string) => void;
  readonly authMethod: CimdAuthMethod;
  readonly onChangeAuthMethod: (method: CimdAuthMethod) => void;
  readonly customClientId: string;
  readonly onChangeCustomClientId: (value: string) => void;
  readonly discovery: DiscoveryResult | null;
  readonly discoveryLoading: boolean;
  readonly discoveryError: string | null;
  readonly onDiscover: () => void;
  readonly authStatus: AuthStatusResponse | null;
  readonly authUrlData: OAuthAuthUrlResponse | null;
  readonly authConnecting: boolean;
  readonly authError: string | null;
  readonly onGenerateAuthUrl: () => void;
  readonly onStartOAuthPopup: () => void;
  readonly onLogout: () => void;
  readonly cimdDocument: ClientIdMetadataDocument | null;
  readonly cimdCheck: CimdReachabilityResult | null;
  readonly cimdCheckLoading: boolean;
  readonly onCheckCimd: () => void;
  readonly mcpCapabilities: McpServerCapabilities | null;
  readonly mcpInitializing: boolean;
  readonly onInitializeMcp: () => void;
}

export function ConnectionPanel({
  mcpEndpoint,
  onChangeMcpEndpoint,
  authMethod,
  onChangeAuthMethod,
  customClientId,
  onChangeCustomClientId,
  discovery,
  discoveryLoading,
  discoveryError,
  onDiscover,
  authStatus,
  authUrlData,
  authConnecting,
  authError,
  onGenerateAuthUrl,
  onStartOAuthPopup,
  onLogout,
  cimdDocument,
  cimdCheck,
  cimdCheckLoading,
  onCheckCimd,
  mcpCapabilities,
  mcpInitializing,
  onInitializeMcp,
}: ConnectionPanelProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCimd, setCopiedCimd] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const callbackUrl =
    authStatus?.redirectUri || `${window.location.origin}/auth/callback`;

  const copyText = async (
    value: string,
    setter: (val: boolean) => void,
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setter(true);
      window.setTimeout(() => setter(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const downloadCimdJson = () => {
    if (!cimdDocument) return;
    const blob = new Blob([JSON.stringify(cimdDocument, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'client-metadata.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            RDexec MCP OAuth Connection
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Streamable HTTP client using OAuth 2.1 authorization code with S256
            PKCE, RFC 9728 resource discovery, and HTTPS Client ID Metadata
            Documents (CIMD).
          </p>
        </div>
        <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
          {authStatus?.connected ? 'Connected' : 'Ready to authorize'} · PKCE S256
        </div>
      </div>

      {/* Primary OAuth Login & Endpoint Panel */}
      <section
        aria-label="OAuth connection configuration"
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        {/* Target MCP Endpoint + Discovery */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-9">
            <label
              htmlFor="mcp-endpoint-input"
              className="block text-sm font-medium text-slate-900 mb-1.5"
            >
              MCP Streamable HTTP Endpoint
            </label>
            <input
              id="mcp-endpoint-input"
              type="url"
              value={mcpEndpoint}
              onChange={(e) => onChangeMcpEndpoint(e.target.value)}
              placeholder="https://app.rdexec.app/mcp"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900"
            />
          </div>
          <div className="lg:col-span-3">
            <button
              type="button"
              onClick={onDiscover}
              disabled={discoveryLoading}
              className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 ${discoveryLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{discoveryLoading ? 'Discovering...' : 'Run Discovery'}</span>
            </button>
          </div>
        </div>

        {discoveryError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
          >
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{discoveryError}</span>
          </div>
        )}

        {/* CIMD Mode & Custom Client ID */}
        <div className="pt-6 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-2">
            <span className="block text-sm font-medium text-slate-900">
              CIMD Client Authentication Mode
            </span>
            <div
              role="group"
              aria-label="CIMD authentication method"
              className="flex flex-wrap sm:inline-flex gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 max-w-full"
            >
              <button
                type="button"
                onClick={() => onChangeAuthMethod('none')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  authMethod === 'none'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Public CIMD (none)
              </button>
              <button
                type="button"
                onClick={() => onChangeAuthMethod('private_key_jwt')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  authMethod === 'private_key_jwt'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Confidential (private_key_jwt)
              </button>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              {authMethod === 'none'
                ? 'Uses S256 PKCE without a client secret.'
                : 'Signs token requests with a server-side ES256 JWK assertion.'}
            </p>
          </div>

          <div className="lg:col-span-7 space-y-2">
            <label
              htmlFor="custom-cimd-input"
              className="block text-sm font-medium text-slate-900"
            >
              HTTPS CIMD Client ID URL (optional override)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="custom-cimd-input"
                type="url"
                value={customClientId}
                onChange={(e) => onChangeCustomClientId(e.target.value)}
                placeholder={
                  authStatus?.clientId ||
                  `${window.location.origin}/oauth/client-metadata.json`
                }
                className="flex-1 h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="button"
                onClick={onCheckCimd}
                disabled={cimdCheckLoading}
                className="h-10 px-4 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {cimdCheckLoading ? 'Checking...' : 'Check Reachability'}
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Leave empty to use this server&apos;s built-in{' '}
              <code className="text-slate-700">/oauth/client-metadata.json</code>.
            </p>
          </div>
        </div>

        {/* CIMD Reachability Diagnostic */}
        {cimdCheck && (
          <div
            className={`p-3.5 rounded-lg border text-sm flex items-start gap-3 ${
              cimdCheck.reachable
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {cimdCheck.reachable ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
            )}
            <div className="space-y-1 min-w-0">
              <p className="font-medium">
                {cimdCheck.reachable
                  ? 'CIMD endpoint is publicly reachable by RDexec'
                  : 'CIMD endpoint is not publicly reachable yet'}
              </p>
              <p className="text-xs leading-relaxed opacity-90">
                {cimdCheck.message}
              </p>
            </div>
          </div>
        )}

        {/* Primary OAuth Login / Connected Session Block */}
        <div className="pt-6 border-t border-slate-100 space-y-4">
          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          {authStatus?.connected ? (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-emerald-700 text-sm font-semibold">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Authenticated with RDexec OAuth</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {authStatus.user?.email || authStatus.user?.name || authStatus.user?.sub || 'Active OAuth session'}
                    {authStatus.expiresAt ? (
                      <>
                        {' · '}
                        <span className="font-mono tabular-nums">
                          Expires {new Date(authStatus.expiresAt).toLocaleString()}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onInitializeMcp}
                    disabled={mcpInitializing}
                    className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${mcpInitializing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {mcpInitializing
                        ? 'Initializing...'
                        : authStatus.mcpSessionId
                          ? 'Re-initialize MCP'
                          : 'Initialize MCP Session'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onLogout}
                    disabled={authConnecting}
                    className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium bg-white text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Disconnect &amp; Revoke</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
                <div>
                  <span className="block text-slate-500">Granted Scopes</span>
                  <span className="mt-1 block font-mono text-slate-800 break-words">
                    {authStatus.scope || '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">MCP Session ID</span>
                  <span className="mt-1 block font-mono text-slate-800 break-all">
                    {authStatus.mcpSessionId || 'Not initialized yet'}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Grant Management</span>
                  <a
                    href="https://app.rdexec.app/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-slate-900 underline underline-offset-2 hover:text-slate-700"
                  >
                    <span>Manage grants in RDexec Settings</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
              </div>

              {mcpCapabilities && (
                <div className="pt-4 border-t border-slate-100">
                  <span className="block text-xs font-medium text-slate-900 mb-2">
                    Negotiated Server Capabilities ({mcpCapabilities.serverInfo.name}{' '}
                    {mcpCapabilities.serverInfo.version} · Protocol{' '}
                    {mcpCapabilities.protocolVersion})
                  </span>
                  <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto">
                    {JSON.stringify(mcpCapabilities.capabilities, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onStartOAuthPopup}
                  disabled={authConnecting}
                  className="h-10 px-5 inline-flex items-center gap-2 text-sm font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {authConnecting
                      ? 'Waiting for OAuth consent...'
                      : 'Sign in with RDexec OAuth'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onGenerateAuthUrl}
                  className="h-10 px-4 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Regenerate OAuth Link
                </button>
              </div>

              {authUrlData && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs font-medium text-slate-900">
                      Direct OAuth 2.1 Authorization Link (S256 PKCE + Resource Indicator)
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => copyText(authUrlData.url, setCopiedUrl)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Copied link</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy OAuth URL</span>
                          </>
                        )}
                      </button>
                      <a
                        href={authUrlData.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700 whitespace-nowrap"
                      >
                        <span>Open in new tab</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 break-all select-all">
                    {authUrlData.url}
                  </div>
                  <p className="text-xs text-slate-500 font-mono">
                    redirect_uri: {authUrlData.redirectUri} · client_id:{' '}
                    {authUrlData.clientId}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Two-Column Metadata & CIMD Document Inspection */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* RFC 9728 / RFC 8414 Discovery Summary */}
        <section
          aria-label="Discovered OAuth metadata"
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">
              Discovered OAuth Metadata
            </h2>
            <span className="text-xs text-slate-500 font-mono">
              RFC 9728 · RFC 8414
            </span>
          </div>

          {discovery ? (
            <dl className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">Resource</dt>
                <dd className="font-mono text-slate-900 break-all sm:text-right">
                  {discovery.protectedResource.resource}
                </dd>
              </div>
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">Issuer</dt>
                <dd className="font-mono text-slate-900 break-all sm:text-right">
                  {discovery.authorizationServer.issuer}
                </dd>
              </div>
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">Authorization Endpoint</dt>
                <dd className="font-mono text-slate-900 break-all sm:text-right">
                  {discovery.authorizationServer.authorization_endpoint}
                </dd>
              </div>
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">Token Endpoint</dt>
                <dd className="font-mono text-slate-900 break-all sm:text-right">
                  {discovery.authorizationServer.token_endpoint}
                </dd>
              </div>
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">CIMD Support</dt>
                <dd className="font-mono text-emerald-700 sm:text-right">
                  {discovery.authorizationServer.client_id_metadata_document_supported
                    ? 'Enabled (client_id_metadata_document_supported: true)'
                    : 'Not advertised'}
                </dd>
              </div>
              <div className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-slate-500 shrink-0">PKCE &amp; Auth Methods</dt>
                <dd className="font-mono text-slate-900 sm:text-right">
                  {(discovery.authorizationServer.code_challenge_methods_supported ?? []).join(', ')}{' '}
                  ·{' '}
                  {(discovery.authorizationServer.token_endpoint_auth_methods_supported ?? []).join(', ')}
                </dd>
              </div>
              <div className="py-2.5 space-y-1">
                <dt className="text-slate-500">Supported Scopes</dt>
                <dd className="font-mono text-slate-800 leading-relaxed">
                  {(discovery.protectedResource.scopes_supported ?? []).join(' · ') || '—'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-slate-500 py-4">
              {discoveryLoading
                ? 'Probing RDexec discovery endpoints...'
                : 'Run discovery to inspect Protected Resource and Authorization Server endpoints.'}
            </p>
          )}
        </section>

        {/* Client ID Metadata Document (CIMD) & Callback Reference */}
        <section
          aria-label="Client ID Metadata Document"
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">
              Client ID Metadata Document (CIMD)
            </h2>
            {cimdDocument && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={downloadCimdJson}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(JSON.stringify(cimdDocument, null, 2), setCopiedCimd)
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                >
                  {copiedCimd ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span>Copied JSON</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy CIMD JSON</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 text-xs">
            <span className="text-slate-500 shrink-0">Registered Callback URI</span>
            <div className="flex items-center gap-2 min-w-0">
              <code className="font-mono text-slate-900 truncate">
                {callbackUrl}
              </code>
              <button
                type="button"
                aria-label="Copy callback URI"
                onClick={() => copyText(callbackUrl, setCopiedCallback)}
                className="text-slate-500 hover:text-slate-900 shrink-0"
              >
                {copiedCallback ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {cimdDocument ? (
            <pre className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto max-h-80">
              {JSON.stringify(cimdDocument, null, 2)}
            </pre>
          ) : (
            <p className="text-sm text-slate-500 py-4">
              Loading CIMD metadata document...
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
