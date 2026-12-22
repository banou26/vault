import { description, version } from '../../package.json'

export const manifest = (browser: 'chrome' | 'firefox') => ({
  manifest_version: 3,
  name: 'Vault',
  description,
  version,
  action: { default_popup: 'popup.html' },
  permissions: ['storage'],
  background: {
    type: 'module',
    ...(browser === 'chrome' ? { service_worker: 'background.js' } : { scripts: ['background.js'] }),
  },
  ...(browser === 'chrome' ?
    { minimum_chrome_version: '127' } :
    { browser_specific_settings: { gecko: {
      id: 'vault@fkn.app',
      strict_min_version: '149.0',
      data_collection_permissions: { required: ['none'] },
    } } }),
})
