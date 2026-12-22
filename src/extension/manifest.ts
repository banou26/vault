import { description, version } from '../../package.json'

/** The page of the vault's site where the extension talks to FKN. */
const matches = ['https://vault.fkn.app/carry/*']

export const manifest = (browser: 'chrome' | 'firefox') => ({
  manifest_version: 3,
  name: 'Vault',
  description,
  version,
  action: { default_popup: 'popup.html' },
  permissions: ['storage', ...(browser === 'chrome' ? ['identity'] : ['scripting', 'tabHide'])],
  background: {
    type: 'module',
    ...(browser === 'chrome' ? { service_worker: 'background.js' } : { scripts: ['background.js'] }),
  },
  // FKN's library does not work in the world that Firefox gives the scripts of an extension
  content_scripts: [{ matches, js: ['carry.js'], run_at: 'document_start', ...(browser === 'firefox' && { world: 'MAIN' }) }],
  ...(browser === 'chrome' ?
    // messages carry bytes as they are, which Firefox does anyway
    { minimum_chrome_version: '148', message_serialization: 'structured_clone' } :
    { host_permissions: matches,
      browser_specific_settings: { gecko: {
        id: 'vault@fkn.app',
        strict_min_version: '153.0',
        data_collection_permissions: { required: ['none'] },
      } } }),
})
