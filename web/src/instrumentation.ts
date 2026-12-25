export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build'
    || process.env.NODE_ENV === 'test' || process.env.PUBLIC_TELEMETRY_ENABLED === '0') return

  const { startPublicTelemetry } = await import('./lib/public-telemetry')
  startPublicTelemetry()
}
