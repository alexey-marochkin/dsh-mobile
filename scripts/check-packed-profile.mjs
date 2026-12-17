import { realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [dshBin, profileDir, home] = process.argv.slice(2)
if (dshBin === undefined || profileDir === undefined || home === undefined) {
  throw new Error('Usage: check-packed-profile.mjs <dsh-bin> <profile> <home>')
}
const require = createRequire(dshBin)
const installation = require.resolve('@deepseek-ai/dsh/package.json')
const { loadProfileDirectory, createRuntimeResolution, PluginPackages } = await import(
  pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot'))
)
const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')))
const { ModuleLoader } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis-plugin-loader')))
const { ClientModuleRegistry } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-client-modules')))
const profile = loadProfileDirectory('dsh', profileDir, installation)
const packageName = '@devos-dsh/dsh-mobile'
const installed = await realpath(join(profileDir, 'node_modules', packageName))
const selected = profile.layers.find(layer => layer.packageName === packageName)
if (selected === undefined || await realpath(selected.packageDir) !== installed) {
  throw new Error('DSH selected Mobile outside the installed test profile; install the DSH runtime without dsh-mobile')
}
const resolution = await createRuntimeResolution({ installAnchor: installation, profile, home })
const context = new Context()
const baseUrl = `${pathToFileURL(profileDir).href}/`
context.baseUrl = baseUrl
try {
  new PluginPackages(context, { resolution })
  const internal = ModuleLoader.fromInternal()
  if (internal === undefined) throw new Error('DSH internal module resolver is unavailable')
  const rows = selected.patches.flatMap(patch => patch.insert ?? [])
  if (rows.length !== 1 || rows[0].id !== 'mobile-access') throw new Error('Expected a single Mobile component')
  const specifier = rows[0].name
  const node = await internal.import(specifier, baseUrl, {})
  if (typeof node.apply !== 'function') throw new Error('Packed question-card component has no Host apply export')
  context.provide('loader', {
    internal,
    *entries() {
      yield {
        // Реестр DSH читает контекст активного плагина при синхронизации настроек.
        options: { name: specifier }, fiber: { ctx: context }, disabled: false,
        parent: { tree: { ctx: { baseUrl } } },
      }
    },
  })
  const registry = new ClientModuleRegistry(context)
  const clientPath = registry.clientPath(packageName)
  if (clientPath === undefined || await realpath(dirname(dirname(clientPath))) !== installed) {
    throw new Error('DSH client discovery did not select the packed question-card component')
  }
  if (!registry.graph().entries.some(candidate => candidate.id === packageName)) {
    throw new Error('Packed question-card component is absent from the DSH client graph')
  }
  console.log('Packed question-card component resolves through DSH from the isolated profile')
} finally { await context.fiber.dispose() }
