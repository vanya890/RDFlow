export type CimdAuthMethod = 'none' | 'private_key_jwt';

export interface ProtectedResourceMetadata {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
  readonly bearer_methods_supported?: readonly string[];
  readonly dpop_signing_alg_values_supported?: readonly string[];
  readonly scopes_supported?: readonly string[];
}

export interface AuthorizationServerMetadata {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly revocation_endpoint?: string;
  readonly userinfo_endpoint?: string;
  readonly end_session_endpoint?: string;
  readonly jwks_uri?: string;
  readonly scopes_supported?: readonly string[];
  readonly response_types_supported?: readonly string[];
  readonly grant_types_supported?: readonly string[];
  readonly token_endpoint_auth_methods_supported?: readonly string[];
  readonly code_challenge_methods_supported?: readonly string[];
  readonly client_id_metadata_document_supported?: boolean;
  readonly authorization_response_iss_parameter_supported?: boolean;
}

export interface DiscoveryResult {
  readonly mcpEndpoint: string;
  readonly resourceMetadataUrl: string;
  readonly protectedResource: ProtectedResourceMetadata;
  readonly authorizationServerMetadataUrl: string;
  readonly authorizationServer: AuthorizationServerMetadata;
  readonly discoveredAt: string;
}

export interface ClientIdMetadataDocument {
  readonly client_id: string;
  readonly client_name: string;
  readonly client_uri: string;
  readonly redirect_uris: readonly string[];
  readonly grant_types: readonly string[];
  readonly response_types: readonly string[];
  readonly token_endpoint_auth_method: CimdAuthMethod;
  readonly scope?: string;
  readonly jwks_uri?: string;
  readonly jwks?: {
    readonly keys: readonly Record<string, unknown>[];
  };
}

export interface CimdReachabilityResult {
  readonly clientId: string;
  readonly reachable: boolean;
  readonly httpStatus: number | null;
  readonly isValidJson: boolean;
  readonly clientIdMatches: boolean;
  readonly redirectUriIncluded: boolean;
  readonly message: string;
}

export interface OAuthAuthUrlRequest {
  readonly mcpEndpoint?: string;
  readonly authMethod?: CimdAuthMethod;
  readonly customClientId?: string;
  readonly scopes?: readonly string[];
}

export interface OAuthAuthUrlResponse {
  readonly url: string;
  readonly state: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly resource: string;
  readonly scope: string;
  readonly authMethod: CimdAuthMethod;
  readonly codeChallengeMethod: 'S256';
  readonly authorizationEndpoint: string;
}

export interface OAuthUserProfile {
  readonly sub: string | null;
  readonly email: string | null;
  readonly name: string | null;
}

export interface AuthStatusResponse {
  readonly connected: boolean;
  readonly mcpEndpoint: string;
  readonly resourceUrl: string | null;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly authMethod: CimdAuthMethod;
  readonly scope: string | null;
  readonly expiresAt: string | null;
  readonly mcpSessionId: string | null;
  readonly user: OAuthUserProfile | null;
  readonly revocationSupported: boolean;
  readonly endSessionEndpoint: string | null;
}

export interface McpServerCapabilities {
  readonly protocolVersion: string;
  readonly serverInfo: {
    readonly name: string;
    readonly version: string;
  };
  readonly capabilities: Record<string, unknown>;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: Record<string, unknown>;
}

export interface McpResourceDefinition {
  readonly uri: string;
  readonly name: string;
  readonly description?: string;
  readonly mimeType?: string;
}

export interface McpPromptDefinition {
  readonly name: string;
  readonly description?: string;
  readonly arguments?: readonly {
    readonly name: string;
    readonly description?: string;
    readonly required?: boolean;
  }[];
}

export interface AuditLogEntry {
  readonly id: number;
  readonly method: string;
  readonly direction: 'oauth' | 'mcp';
  readonly statusCode: number;
  readonly durationMs: number;
  readonly requestJson: string | null;
  readonly responseJson: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
}
