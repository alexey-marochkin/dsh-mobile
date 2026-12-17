/** Граф модулей, адаптированный шлюзом для открытой страницы. */
export const MOBILE_CLIENT_GRAPH_PATH = '/mobile-access/client-graph'
/** Идентификатор страницы, связанной с сеансом и устройством. */
export const MOBILE_DOCUMENT_VIEW_HEADER = 'x-dsh-mobile-view'
/** Штатные версии этих модулей не должны вытеснять мобильные. */
export const MOBILE_OWNED_GRAPH_ROWS: ReadonlySet<string> = new Set([
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-hmr',
])

// Изменение графа или чужого модуля требует обновления. Полный снимок обрабатывается отдельно.
export function mobileGraphFrameRefresh(frame: unknown, ownRows: ReadonlySet<string> = MOBILE_OWNED_GRAPH_ROWS): boolean {
  if (frame === null || typeof frame !== 'object') return false
  const { type, id } = frame as { readonly type?: unknown; readonly id?: unknown }
  if (type === 'graph') return true
  return type === 'rebuilt' && typeof id === 'string' && !ownRows.has(id)
}

// Получаем граф без кэширования и только в рамках текущего сеанса.
export async function readMobileClientGraph(
  view: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<unknown> {
  const response = await request(MOBILE_CLIENT_GRAPH_PATH, {
    headers: { [MOBILE_DOCUMENT_VIEW_HEADER]: view }, credentials: 'same-origin', cache: 'no-store', signal,
  })
  if (!response.ok) throw new Error(`Mobile graph refresh was refused with HTTP ${response.status}`)
  return response.json()
}

// Сводим уведомления, пришедшие во время загрузки, к одному повторному запросу.
export function createMobileGraphRefresher(
  read: (signal: AbortSignal) => Promise<unknown>,
  apply: (graph: unknown) => Promise<void>,
  failed: () => void,
): { refresh: () => void; dispose: () => Promise<void> } {
  const lifetime = new AbortController()
  let pending = false
  let task: Promise<void> | undefined
  // Не применяем результат после закрытия страницы или завершения подписки.
  const drain = async (): Promise<void> => {
    while (pending && !lifetime.signal.aborted) {
      pending = false
      try {
        const projected = await read(lifetime.signal)
        if (!lifetime.signal.aborted) await apply(projected)
      } catch {
        if (!lifetime.signal.aborted) failed()
      }
    }
  }
  // Не запускаем два обновления одновременно, включая момент завершения предыдущего.
  const refresh = (): void => {
    if (lifetime.signal.aborted) return
    pending = true
    task ??= drain().finally(() => {
      task = undefined
      if (pending) refresh()
    })
  }
  return {
    refresh,
    async dispose() {
      pending = false
      lifetime.abort()
      await task
    },
  }
}
