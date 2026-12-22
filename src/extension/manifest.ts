import { description, version } from '../../package.json'

const everywhere = ['*://*/*']

export const manifest = (browser: 'chrome' | 'firefox') => ({
  manifest_version: 3,
  name: 'Vault',
  description,
  version,
  action: { default_popup: 'popup.html' },
  permissions: ['storage', 'scripting', browser === 'chrome' ? 'identity' : 'tabHide'],
  host_permissions: everywhere,
  background: {
    type: 'module',
    ...(browser === 'chrome' ? { service_worker: 'background.js' } : { scripts: ['background.js'] }),
  },
  content_scripts: [
    { matches: everywhere, exclude_matches: ['https://vault.fkn.app/*'], js: ['page.js'], run_at: 'document_start', all_frames: true },
    // FKN's library does not work in the world that Firefox gives the scripts of an extension
    { matches: ['https://vault.fkn.app/carry/*'], js: ['carry.js'], run_at: 'document_start', ...(browser === 'firefox' && { world: 'MAIN' }) },
  ],
  ...(browser === 'chrome' ?
    // messages carry bytes as they are, which Firefox does anyway
    { minimum_chrome_version: '148', message_serialization: 'structured_clone' } :
    { browser_specific_settings: { gecko: {
      id: 'vault@fkn.app',
      strict_min_version: '153.0',
      data_collection_permissions: { required: ['none'] },
    } } }),
})
