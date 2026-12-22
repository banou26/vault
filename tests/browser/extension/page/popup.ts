// Stands in for the popup: the tests call these from a page of the extension.
import { fill, look } from '../../../../src/extension/page/tab'

Object.assign(globalThis, { fill, look })
