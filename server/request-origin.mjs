const loopbackHosts = new Set(['localhost', '127.0.0.1'])

export function acceptsOrigin(origin, configured, production) {
  if (!origin || !configured || origin === configured) return true
  if (production) return false

  try {
    const request = new URL(origin)
    const app = new URL(configured)
    return origin === request.origin && app.protocol === 'http:' && request.protocol === app.protocol &&
      request.port === app.port && loopbackHosts.has(request.hostname) && loopbackHosts.has(app.hostname)
  } catch {
    return false
  }
}
