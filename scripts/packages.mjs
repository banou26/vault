// Looks through the three builds before they may go anywhere. The gate does it after a build, and a release does it once more.
//
//   node scripts/packages.mjs [word]     none of the files may hold that word either

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const { version, dependencies } = JSON.parse(readFileSync('package.json', 'utf8'))

/** Whatever else is in a build is refused until it is named here. A new kind of file on the website also needs its type in places.mjs. */
const everywhere = [/^icon-\d+\.png$/, /^licenses\/\w+\.txt$/]
const extension = [...everywhere, /^manifest\.json$/, /^[\w-]+\.(css|html|js)$/]
const belongs = {
  site: [
    ...everywhere,
    /^(_headers|icon\.svg|manifest\.webmanifest|privacy\/privacy\.css|worker\.js)$/,
    /^(404|index|carry\/index|privacy\/index)\.html$/,
    /^assets\/[\w-]+\.(css|js)$/,
  ],
  chrome: extension,
  firefox: extension,
}
// of a source map, and of this computer
const traces = ['sourceMappingURL=', homedir(), process.cwd(), ...process.argv.slice(2)]

const refuse = (why) => {
  console.error(why)
  process.exitCode = 1
}

for (const [name, patterns] of Object.entries(belongs)) {
  const folder = join('build', name)
  const names = readdirSync(folder, { recursive: true }).filter((file) => statSync(join(folder, file)).isFile())
  const files = Object.fromEntries(names.map((file) => [file, readFileSync(join(folder, file), 'latin1')]))
  for (const [file, content] of Object.entries(files)) {
    if (!patterns.some((pattern) => pattern.test(file))) refuse(`${name}/${file} does not belong into the package`)
    for (const trace of traces) if (content.includes(trace)) refuse(`${name}/${file} holds ${trace}`)
  }
  const licenses = names.filter((file) => file.startsWith('licenses/')).map((file) => files[file]).join('\n')
  for (const library of Object.keys(dependencies)) if (!licenses.includes(`## ${library} - `)) refuse(`${name} holds no license of ${library}`)

  // by its start page a release knows the website of another version, also when only the headers are new
  const page = name === 'site' ? 'index.html' : 'manifest.json'
  if (!files[page]?.includes(`"${version}"`)) refuse(`${name}/${page} is not of ${version}`)
  // without it Cloudflare may change a page on the way: it hides mail addresses, and can add scripts
  if (name === 'site' && !files._headers?.includes('no-transform')) refuse('site/_headers has to say no-transform')
}
