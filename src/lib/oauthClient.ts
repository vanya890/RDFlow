export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export interface PopupOAuthCallbacks {
  readonly onSuccess: () => void;
  readonly onError: (message: string) => void;
  readonly onClosedWithoutMessage: () => void;
}

export function openOAuthPopup(
  authorizationUrl: string,
  callbacks: PopupOAuthCallbacks,
): () => void {
  const popup = window.open(
    authorizationUrl,
    'rdexec_oauth_popup',
    'width=640,height=740,noopener=false',
  );

  if (!popup) {
    callbacks.onError(
      'Popup was blocked by your browser. Please allow popups or open the OAuth login link directly.',
    );
    return () => {};
  }

  let settled = false;
  let pollTimer: number | null = null;

  const cleanup = () => {
    window.removeEventListener('message', handleMessage);
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const handleMessage = (event: MessageEvent) => {
    if (!isTrustedOAuthOrigin(event.origin)) return;
    if (event.source !== popup) return;

    const data = event.data as { type?: string; error?: string } | undefined;
    if (data?.type === 'OAUTH_AUTH_SUCCESS') {
      settled = true;
      cleanup();
      callbacks.onSuccess();
    } else if (data?.type === 'OAUTH_AUTH_ERROR') {
      settled = true;
      cleanup();
      callbacks.onError(data.error || 'OAuth authorization failed.');
    }
  };

  window.addEventListener('message', handleMessage);

  pollTimer = window.setInterval(() => {
    if (popup.closed && !settled) {
      settled = true;
      cleanup();
      callbacks.onClosedWithoutMessage();
    }
  }, 450);

  return cleanup;
}
