/**
 * Package entry used by plugin loaders before the compiled implementation is built.
 * The implementation lives in ./lib/index.mjs; this file only re-exports it.
 */
import { apply as baseApply, inject, name, originGatewayConfig } from './lib/index.mjs'
export * from './lib/index.mjs'
export { inject, name, originGatewayConfig }

// Проверяет доступность Host API-ручек DSH для мобильного шлюза и публикует статус в __DEVOS_API_HEALTH__.
function reportMobileApiHealth(ctx) {
  const handles = [
    { id: 'webServer.register', kind: 'critical', ok: typeof ctx?.webServer?.register === 'function' },
    { id: 'commands.register', kind: 'optional', ok: typeof ctx?.commands?.register === 'function' },
    { id: 'llm', kind: 'optional', ok: Boolean(ctx?.llm) },
  ]
  const missing = handles.filter(h => !h.ok && h.kind === 'critical').map(h => h.id)
  const degraded = handles.filter(h => !h.ok && h.kind !== 'critical').map(h => h.id)
  const store = globalThis.__DEVOS_API_HEALTH__ || (globalThis.__DEVOS_API_HEALTH__ = Object.create(null))
  for (const key of ['@devos-dsh/dsh-mobile', 'dsh-mobile']) {
    store[key] = {
      ...(store[key] || {}),
      host: { version: '0.8.17', ok: missing.length === 0, handles, missing, degraded, checkedAt: Date.now() },
    }
  }
}

// Оборачивает штатную точку входа мобильного шлюза неблокирующей проверкой ручек DSH.
export function apply(ctx, config) {
  reportMobileApiHealth(ctx)
  return baseApply(ctx, config)
}
