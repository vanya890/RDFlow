import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuditLogEntry,
  AuthStatusResponse,
  CimdAuthMethod,
  CimdReachabilityResult,
  ClientIdMetadataDocument,
  DiscoveryResult,
  McpPromptDefinition,
  McpResourceDefinition,
  McpServerCapabilities,
  McpToolDefinition,
  OAuthAuthUrlResponse,
} from '../shared/types';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar, type WorkspaceTab } from './components/layout/TopBar';
import { AuditLogPanel } from './components/mcp/AuditLogPanel';
import { ResourcesPromptsPanel } from './components/mcp/ResourcesPromptsPanel';
import { ToolsPanel } from './components/mcp/ToolsPanel';
import { ConnectionPanel } from './components/oauth/ConnectionPanel';
import { api } from './lib/api';
import { openOAuthPopup } from './lib/oauthClient';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('connect');

  const [mcpEndpoint, setMcpEndpoint] = useState('https://app.rdexec.app/mcp');
  const [authMethod, setAuthMethod] = useState<CimdAuthMethod>('none');
  const [customClientId, setCustomClientId] = useState(() => {
    try {
      return window.localStorage.getItem('rdexec_custom_cimd_url') || '';
    } catch {
      return '';
    }
  });

  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authUrlData, setAuthUrlData] = useState<OAuthAuthUrlResponse | null>(null);
  const [authConnecting, setAuthConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [cimdDocument, setCimdDocument] = useState<ClientIdMetadataDocument | null>(null);
  const [cimdCheck, setCimdCheck] = useState<CimdReachabilityResult | null>(null);
  const [cimdCheckLoading, setCimdCheckLoading] = useState(false);

  const [mcpCapabilities, setMcpCapabilities] = useState<McpServerCapabilities | null>(null);
  const [mcpInitializing, setMcpInitializing] = useState(false);
  const [tools, setTools] = useState<McpToolDefinition[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [resources, setResources] = useState<McpResourceDefinition[]>([]);
  const [prompts, setPrompts] = useState<McpPromptDefinition[]>([]);
  const [contextLoading, setContextLoading] = useState(false);

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const cleanupPopupRef = useRef<(() => void) | null>(null);

  const refreshLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const data = await api.listLogs(60);
      setLogs(data.logs);
    } catch {
      // Ignore transient log read errors
    } finally {
      setLogsLoading(false);
    }
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
      if (status.mcpEndpoint) {
        setMcpEndpoint(status.mcpEndpoint);
      }
      return status;
    } catch {
      return null;
    }
  }, []);

  const refreshCimdPreview = useCallback(
    async (method: CimdAuthMethod, clientIdOverride: string) => {
      try {
        const preview = await api.getCimdPreview(method, clientIdOverride);
        setCimdDocument(preview.document);
      } catch {
        // Keep previous preview if custom URL is partially typed
      }
    },
    [],
  );

  const handleGenerateAuthUrl = useCallback(
    async (
      endpointOverride?: string,
      methodOverride?: CimdAuthMethod,
      clientIdOverride?: string,
    ) => {
      setAuthError(null);
      try {
        const targetEndpoint = endpointOverride ?? mcpEndpoint;
        const targetMethod = methodOverride ?? authMethod;
        const targetClientId = clientIdOverride ?? customClientId;
        const data = await api.generateAuthUrl({
          mcpEndpoint: targetEndpoint,
          authMethod: targetMethod,
          customClientId: targetClientId || undefined,
        });
        setAuthUrlData(data);
        void refreshLogs();
        return data;
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Failed to generate OAuth link',
        );
        return null;
      }
    },
    [authMethod, customClientId, mcpEndpoint, refreshLogs],
  );

  const handleDiscover = useCallback(
    async (endpointOverride?: string) => {
      setDiscoveryLoading(true);
      setDiscoveryError(null);
      try {
        const target = endpointOverride ?? mcpEndpoint;
        const result = await api.discoverMcp(target);
        setDiscovery(result);
        await refreshCimdPreview(authMethod, customClientId);
        await handleGenerateAuthUrl(target, authMethod, customClientId);
        void refreshLogs();
      } catch (err) {
        setDiscoveryError(
          err instanceof Error ? err.message : 'Discovery failed',
        );
      } finally {
        setDiscoveryLoading(false);
      }
    },
    [authMethod, customClientId, handleGenerateAuthUrl, mcpEndpoint, refreshCimdPreview, refreshLogs],
  );

  const handleCheckCimd = useCallback(async () => {
    setCimdCheckLoading(true);
    try {
      const result = await api.checkCimdReachability(authMethod, customClientId);
      setCimdCheck(result);
    } catch (err) {
      setCimdCheck({
        clientId: customClientId || `${window.location.origin}/oauth/client-metadata.json`,
        reachable: false,
        httpStatus: null,
        isValidJson: false,
        clientIdMatches: false,
        redirectUriIncluded: false,
        message: err instanceof Error ? err.message : 'Reachability check failed',
      });
    } finally {
      setCimdCheckLoading(false);
    }
  }, [authMethod, customClientId]);

  const handleRefreshTools = useCallback(async () => {
    setToolsLoading(true);
    try {
      const data = await api.listTools();
      setTools(data.tools);
      void refreshLogs();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to load MCP tools');
    } finally {
      setToolsLoading(false);
    }
  }, [refreshLogs]);

  const handleRefreshContext = useCallback(async () => {
    setContextLoading(true);
    try {
      const [resData, promptData] = await Promise.all([
        api.listResources(),
        api.listPrompts(),
      ]);
      setResources(resData.resources);
      setPrompts(promptData.prompts);
      void refreshLogs();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Failed to load MCP resources/prompts',
      );
    } finally {
      setContextLoading(false);
    }
  }, [refreshLogs]);

  const handleInitializeMcp = useCallback(async () => {
    setMcpInitializing(true);
    setAuthError(null);
    try {
      const caps = await api.initializeMcp();
      setMcpCapabilities(caps);
      await refreshAuthStatus();
      await Promise.all([handleRefreshTools(), handleRefreshContext()]);
      void refreshLogs();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'MCP initialize failed',
      );
    } finally {
      setMcpInitializing(false);
    }
  }, [handleRefreshContext, handleRefreshTools, refreshAuthStatus, refreshLogs]);

  const handleStartOAuthPopup = useCallback(async () => {
    setAuthError(null);
    setAuthConnecting(true);

    const urlData = await handleGenerateAuthUrl();
    if (!urlData) {
      setAuthConnecting(false);
      return;
    }

    cleanupPopupRef.current?.();
    cleanupPopupRef.current = openOAuthPopup(urlData.url, {
      onSuccess: async () => {
        setAuthConnecting(false);
        setAuthError(null);
        const status = await refreshAuthStatus();
        void refreshLogs();
        if (status?.connected) {
          void handleInitializeMcp();
        }
      },
      onError: (message) => {
        setAuthConnecting(false);
        setAuthError(message);
        void refreshLogs();
      },
      onClosedWithoutMessage: async () => {
        setAuthConnecting(false);
        const status = await refreshAuthStatus();
        void refreshLogs();
        if (status?.connected) {
          void handleInitializeMcp();
        }
      },
    });
  }, [handleGenerateAuthUrl, handleInitializeMcp, refreshAuthStatus, refreshLogs]);

  const handleLogout = useCallback(async () => {
    setAuthConnecting(true);
    setAuthError(null);
    try {
      await api.logout();
      setMcpCapabilities(null);
      setTools([]);
      setResources([]);
      setPrompts([]);
      await refreshAuthStatus();
      await handleGenerateAuthUrl();
      void refreshLogs();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Logout failed');
    } finally {
      setAuthConnecting(false);
    }
  }, [handleGenerateAuthUrl, refreshAuthStatus, refreshLogs]);

  useEffect(() => {
    void (async () => {
      const status = await refreshAuthStatus();
      await handleDiscover(status?.mcpEndpoint || 'https://app.rdexec.app/mcp');
      void handleCheckCimd();
      if (status?.connected) {
        void handleRefreshTools();
        void handleRefreshContext();
      }
      void refreshLogs();
    })();

    return () => {
      cleanupPopupRef.current?.();
    };
    // Initial boot load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const trimmed = customClientId.trim();
    try {
      if (trimmed) {
        window.localStorage.setItem('rdexec_custom_cimd_url', trimmed);
      } else {
        window.localStorage.removeItem('rdexec_custom_cimd_url');
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }

    let isReadyToPreview = trimmed === '';
    if (!isReadyToPreview) {
      try {
        const parsed = new URL(trimmed);
        isReadyToPreview =
          parsed.protocol === 'https:' && parsed.pathname.length > 1;
      } catch {
        isReadyToPreview = false;
      }
    }

    if (!isReadyToPreview) {
      setAuthError(null);
      return;
    }

    void refreshCimdPreview(authMethod, trimmed);
    if (discovery && !authStatus?.connected) {
      void handleGenerateAuthUrl(mcpEndpoint, authMethod, trimmed);
    }
    // Regenerate live preview & OAuth link when CIMD settings are valid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authMethod, customClientId]);

  const handlePrimaryHeaderAction = () => {
    if (authStatus?.connected) {
      void handleLogout();
    } else {
      setActiveTab('connect');
      void handleStartOAuthPopup();
    }
  };

  return (
    <Fragment>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <TopBar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          connected={Boolean(authStatus?.connected)}
          busy={authConnecting}
          onPrimaryAction={handlePrimaryHeaderAction}
        />

        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            authStatus={authStatus}
            toolsCount={tools.length}
            logsCount={logs.length}
          />

          <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto">
            {activeTab === 'connect' && (
              <ConnectionPanel
                mcpEndpoint={mcpEndpoint}
                onChangeMcpEndpoint={setMcpEndpoint}
                authMethod={authMethod}
                onChangeAuthMethod={setAuthMethod}
                customClientId={customClientId}
                onChangeCustomClientId={setCustomClientId}
                discovery={discovery}
                discoveryLoading={discoveryLoading}
                discoveryError={discoveryError}
                onDiscover={() => void handleDiscover()}
                authStatus={authStatus}
                authUrlData={authUrlData}
                authConnecting={authConnecting}
                authError={authError}
                onGenerateAuthUrl={() => void handleGenerateAuthUrl()}
                onStartOAuthPopup={() => void handleStartOAuthPopup()}
                onLogout={() => void handleLogout()}
                cimdDocument={cimdDocument}
                cimdCheck={cimdCheck}
                cimdCheckLoading={cimdCheckLoading}
                onCheckCimd={() => void handleCheckCimd()}
                mcpCapabilities={mcpCapabilities}
                mcpInitializing={mcpInitializing}
                onInitializeMcp={() => void handleInitializeMcp()}
              />
            )}

            {activeTab === 'tools' && (
              <ToolsPanel
                connected={Boolean(authStatus?.connected)}
                tools={tools}
                loading={toolsLoading}
                onRefreshTools={() => void handleRefreshTools()}
                onGoToConnect={() => setActiveTab('connect')}
              />
            )}

            {activeTab === 'resources' && (
              <ResourcesPromptsPanel
                connected={Boolean(authStatus?.connected)}
                resources={resources}
                prompts={prompts}
                loading={contextLoading}
                onRefresh={() => void handleRefreshContext()}
                onGoToConnect={() => setActiveTab('connect')}
              />
            )}

            {activeTab === 'logs' && (
              <AuditLogPanel
                logs={logs}
                loading={logsLoading}
                onRefresh={() => void refreshLogs()}
              />
            )}
          </main>
        </div>
      </div>
    </Fragment>
  );
}
