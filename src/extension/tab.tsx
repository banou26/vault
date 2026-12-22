import { render } from 'preact'

import { App } from '../screens/app'
import { host } from './host'
import { steps } from './steps'

render(<App host={{ ...host, steps }} />, document.getElementById('app')!)
