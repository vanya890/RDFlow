export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusHeading = success ? 'Authorization Complete' : 'Authorization Failed';
  const statusText = success
    ? 'Your RDexec OAuth session is active. This window will close automatically.'
    : errorMessage || 'Authentication failed. You can close this window and try again.';

  const safeStatusText = statusText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${statusHeading} · RDexec MCP</title>
    <style>
      body {
        font-family: system-ui, -apple-system, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100vh;
        margin: 0;
        padding: 24px;
      }
      .card {
        max-width: 420px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 24px;
      }
      h1 { font-size: 16px; margin: 0 0 8px; }
      p { font-size: 14px; color: #475569; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>${statusHeading}</h1>
      <p>${safeStatusText}</p>
    </main>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          setTimeout(function () {
            window.location.href = '/';
          }, 1200);
        }
      })();
    </script>
  </body>
</html>`;
}
