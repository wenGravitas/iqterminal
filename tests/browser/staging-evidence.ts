export function stagingClientEvidence(scope: string) {
  const serverUrl = process.env.IQ_STAGING_BROWSER_URL;
  const client = serverUrl
    ? `Browser client served by ${new URL(serverUrl).origin}`
    : 'Playwright-managed local development client';
  return `${client}; ${scope}`;
}
