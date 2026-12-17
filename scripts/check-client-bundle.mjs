import { readFile, stat } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { pathToFileURL } from 'node:url'

/** Предел одного загрузочного модуля; тест сверяет его с MAX_MOBILE_BOOT_ENTRY_BYTES шлюза. */
export const OWNED_BOOT_BUNDLE_LIMIT = 8 * 1024 * 1024

/** Ограничение для скриптов и стилей, которые шлюз отдаёт как пользовательские файлы. */
export const CUSTOMIZATION_ASSET_LIMIT = 256 * 1024

/** Размер файла проверяем по тому маршруту, с которого его запросит браузер. */
export const OWNED_BUNDLE_LIMITS = Object.freeze({
  'mobile-graph-follower.js': OWNED_BOOT_BUNDLE_LIMIT,
  'mobile-layout.js': CUSTOMIZATION_ASSET_LIMIT,
  'mobile-compat.js': CUSTOMIZATION_ASSET_LIMIT,
})

// Останавливаем сборку, если шлюз не сможет отдать файл по указанному пути.
export function checkOwnedBundleSize(bytes, limit, label) {
  if (bytes > limit) {
    throw new Error(`${label} is ${bytes} bytes; the gateway serves an owned boot bundle only up to ${limit} bytes`)
  }
}

/**
 * Refuse imports the browser's DSH module loader cannot supply.
 * @param source - generated client bundle.
 * @param runtimeDependencies - packages shipped as npm runtime dependencies, not DSH client providers.
 * @returns nothing; throws for Node builtins or unbundled runtime package imports.
 */
export function checkClientBundleImports(source, runtimeDependencies = []) {
  const imports = [...source.matchAll(/\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/gu)].map(match => match[2])
  const builtins = imports.filter(specifier => isBuiltin(specifier))
  if (builtins.length > 0) {
    throw new Error(`Browser client bundle imports Node builtins: ${[...new Set(builtins)].join(', ')}`)
  }
  const unbundled = imports.filter(specifier => runtimeDependencies.some(name => specifier === name || specifier.startsWith(name + '/')))
  if (unbundled.length > 0) {
    throw new Error(`Browser client runtime dependencies must be bundled: ${[...new Set(unbundled)].join(', ')}`)
  }
}

// Допускаем только модули из supplied, доступные через загрузчик DSH.
// После минификации имя функции require берём из объявления фабрики.
export function checkOwnedBundleImports(source, supplied = []) {
  const loader = /factory:\s*([A-Za-z_$][\w$]*)\s*=>/u.exec(source)?.[1] ?? 'require'
  const calls = new RegExp('(?<![\\w$])' + loader.replace(/\$/gu, '\\$') + '\\s*\\(\\s*([\'"`])([^\'"`]+)\\1\\s*\\)', 'gu')
  const imports = [...source.matchAll(calls)].map(match => match[2])
  if (imports.length === 0) {
    throw new Error(`Owned boot bundle imports none of the modules the DSH page supplies: ${supplied.join(', ')}`)
  }
  const builtins = imports.filter(specifier => isBuiltin(specifier))
  if (builtins.length > 0) {
    throw new Error(`Browser client bundle imports Node builtins: ${[...new Set(builtins)].join(', ')}`)
  }
  const unsupplied = imports.filter(specifier => !supplied.includes(specifier))
  if (unsupplied.length > 0) {
    throw new Error(`Owned boot bundle imports modules the DSH page does not supply: ${[...new Set(unsupplied)].join(', ')}`)
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  checkClientBundleImports(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'), Object.keys(manifest.dependencies ?? {}))
  for (const [name, limit] of Object.entries(OWNED_BUNDLE_LIMITS)) {
    const url = new URL(`../lib/${name}`, import.meta.url)
    const info = await stat(url).catch((error) => { if (error.code === 'ENOENT') return undefined; throw error })
    if (!info) throw new Error(`lib/${name} was not built`)
    checkOwnedBundleSize(info.size, limit, `lib/${name}`)
  }
  // Эти две зависимости доступны и штатному модулю HMR, и его мобильной замене.
  const follower = await readFile(new URL('../lib/mobile-graph-follower.js', import.meta.url), 'utf8')
  checkOwnedBundleImports(follower, ['@deepseek-ai/dsh-api-gateway/client', 'zod'])
}
