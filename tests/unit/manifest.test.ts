import { expect, test } from 'vitest'

import { manifest } from '../../src/extension/manifest'

const [chrome, firefox] = [manifest('chrome'), manifest('firefox')]

test('each browser gets the background it knows', () => {
  expect(chrome.background).toEqual({ type: 'module', service_worker: 'background.js' })
  expect(firefox.background).toEqual({ type: 'module', scripts: ['background.js'] })
})

test('it asks for no more than it needs', () => {
  const both = ['storage', 'unlimitedStorage', 'alarms', 'idle', 'scripting', 'publicSuffix']
  expect(chrome.permissions).toEqual([...both, 'identity'])
  expect(firefox.permissions).toEqual([...both, 'tabHide'])
  for (const one of [chrome, firefox]) {
    expect([one.host_permissions, one.optional_permissions]).toEqual([['*://*/*'], ['privacy']])
  }
})

test('nothing of it can be loaded or called by a website, and its pages load nothing from anywhere', () => {
  for (const one of [chrome, firefox]) {
    expect(Object.keys(one)).not.toEqual(expect.arrayContaining([expect.stringMatching(/web_accessible_resources|externally_connectable/)]))
    expect(one.content_security_policy).toEqual({
      extension_pages:
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    })
  }
})

test('its script for sign-in fields stays away from its own website', () => {
  for (const { content_scripts: [page, ...others] } of [chrome, firefox]) {
    expect(page).toMatchObject({ js: ['page.js'], exclude_matches: ['https://vault.fkn.app/*'] })
    expect(others).toMatchObject([{ js: ['carry.js'], matches: ['https://vault.fkn.app/carry/*'] }])
  }
})

test('the script for web pages stays out of our own website', () => {
  expect(manifest('chrome').content_scripts[0]!.exclude_matches).toEqual(['https://vault.fkn.app/*'])
})
