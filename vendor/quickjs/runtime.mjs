import { newQuickJSWASMModuleFromVariant } from './core.mjs'

const releaseSync = {
  type: 'sync',
  importFFI: () => import('./ffi.mjs').then(module => module.QuickJSFFI),
  importModuleLoader: () => import('./emscripten-module.mjs').then(module => module.default),
}

let pendingModule

export async function getFeatureVM() {
  pendingModule ??= newQuickJSWASMModuleFromVariant(releaseSync).catch(error => {
    pendingModule = undefined
    throw error
  })
  return pendingModule
}
