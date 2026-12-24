import { description, version } from '../../package.json'

const everywhere = ['*://*/*']
const icons = Object.fromEntries([16, 32, 48, 128].map((size) => [size, `icon-${size}.png`]))

export const manifest = (browser: 'chrome' | 'firefox') => ({
  manifest_version: 3,
  // in the stores and in the browser's list, where other extensions are called Vault too. Its own screens say Vault
  name: 'FKN Vault',
  description,
  version,
  icons,
  // Firefox puts the button beside the address by itself when asked, Chrome leaves that to the person
  action: { default_popup: 'popup.html', default_icon: icons, ...(browser === 'firefox' && { default_area: 'navbar' }) },
  // Firefox on Linux opens its downloads with the first one, and Ctrl+Shift+U never gets out of a field there. On a Mac both take Ctrl for Command
  commands: { _execute_action: { suggested_key: { default: 'Ctrl+Shift+Y', ...(browser === 'firefox' && { linux: 'Ctrl+Shift+L' }) } } },
  permissions: ['storage', 'unlimitedStorage', 'alarms', 'scripting', 'publicSuffix', ...(browser === 'chrome' ? ['identity', 'idle'] : ['tabHide'])],
  optional_permissions: ['privacy'],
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
  content_security_policy: {
    extension_pages:
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  },
  // both have the browser's list of domains (publicSuffix) from these versions on
  ...(browser === 'chrome' ?
    // messages carry bytes as they are, which Firefox does anyway
    { minimum_chrome_version: '153', message_serialization: 'structured_clone' } :
    { browser_specific_settings: { gecko: {
      id: 'vault@fkn.app',
      strict_min_version: '153.0',
      data_collection_permissions: { required: ['none'] },
    } } }),
})
