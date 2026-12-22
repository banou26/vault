import './site.css'

import { render } from 'preact'

import { App } from '../screens/app'
import { Front } from '../screens/parts'
import { host } from './host'

// Safari erases what a website keeps after a week without a visit, except for one on the Home Screen. A Mac has `standalone` too (Safari 27.2), but only
// an iPhone and an iPad know this property
const isLost = CSS.supports('-webkit-touch-callout', 'none') && 'standalone' in navigator && !navigator.standalone

render(isLost ? <div class="app"><Front><p>Add to Home Screen</p></Front></div> : <App host={host} />, document.getElementById('app')!)

if (import.meta.env.PROD) navigator.serviceWorker?.register('/worker.js').catch(() => {})
