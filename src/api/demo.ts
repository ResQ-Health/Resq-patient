// Demo only: the stand-in for Paystack's page and the "what the centre does" buttons. Live builds drop this.
export async function demo(path: string, body: Record<string, unknown> = {}): Promise<void> {
  if (import.meta.env.VITE_DATA_MODE !== 'mock') return;
  const { mockFetch } = await import('./mock/server');
  await mockFetch(`/api/v1/__demo${path}`, { method: 'POST', body: JSON.stringify(body) });
}
export async function resetDemoData(): Promise<void> {
  if (import.meta.env.VITE_DATA_MODE !== 'mock') return;
  const { resetDemo } = await import('./mock/server');
  resetDemo();
}
