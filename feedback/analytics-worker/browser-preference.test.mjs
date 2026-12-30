import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const read = file => readFileSync(new URL('../../jekyll/' + file, import.meta.url), 'utf8')
const preference = read('browser-preference.html').split('<script>')[1].split('</script>')[0]
const counter = read('js/site-usage.js').split('---').slice(2).join('---')
  .replace('{{ site.data.analytics_pages | jsonify }}', read('_data/analytics_pages.json'))
const site = 'https://stageoneeducation.com'
const dashboard = 'https://input.stageoneeducation.com'
const noop = () => {}

function browser() {
  const values = new Map()
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  }
  const handlers = {}, replies = []
  const parent = { postMessage: (data, origin) => {
    assert.equal(origin, dashboard)
    replies.push(data)
  } }
  runInNewContext(preference, {
    window: {}, location: { origin: site }, parent, top: parent, localStorage, navigator: {},
    addEventListener: (name, listener) => { handlers[name] = listener }
  })
  function command(action, origin = dashboard, source = parent) {
    handlers.message({ data: 'stageone:' + action, origin, source })
    return replies.pop()?.excluded
  }
  function visit(navigator = {}) {
    const events = [], listeners = {}
    const on = (name, listener) => { listeners[name] = listener }
    runInNewContext(counter, {
      window: { fetch: true }, navigator, localStorage, location: { origin: site, pathname: '/' },
      document: {
        currentScript: { dataset: { publicPage: '/' } }, documentElement: { lang: 'en' },
        addEventListener: on, removeEventListener: noop
      },
      fetch: async (_, options) => events.push(JSON.parse(options.body).kind),
      performance: { now: () => 10 }, innerWidth: 900, addEventListener: on,
      removeEventListener: noop, setTimeout: noop
    })
    return { events, listeners }
  }
  return { values, localStorage, command, visit }
}

test('exclusion silences open tabs and new visits in one browser until resumed', () => {
  const { command, visit, values } = browser()
  assert.equal(command('read'), false)
  const open = visit()
  assert.deepEqual(open.events, ['view'])
  assert.equal(values.size, 0)
  assert.equal(command('exclude'), true)
  assert.equal(command('read'), true)
  assert.equal(values.size, 1)
  const [[key, newValue]] = values
  assert.equal(newValue, '1')
  open.listeners.storage({ key, newValue })
  open.listeners['stageone:plan-accepted']()
  open.listeners.pagehide()
  assert.deepEqual(open.events, ['view'])
  assert.deepEqual(visit().events, [])
  assert.deepEqual(browser().visit().events, ['view'])
  assert.equal(command('resume'), false)
  assert.equal(values.size, 0)
  assert.deepEqual(visit().events, ['view'])
  assert.deepEqual(visit({ globalPrivacyControl: true }).events, [])
  assert.deepEqual(visit({ doNotTrack: '1' }).events, [])
})

test('only the Feedback parent can request a preference change', () => {
  const { command, values } = browser()
  assert.equal(command('exclude', 'http://localhost:5176'), undefined)
  assert.equal(command('exclude', dashboard, {}), undefined)
  assert.equal(command('unknown'), undefined)
  assert.equal(values.size, 0)
})

test('the preference page reports blocked or unsuccessful writes as unconfirmed', () => {
  const { command, localStorage } = browser()
  localStorage.setItem = noop
  assert.equal(command('exclude'), null)
  localStorage.getItem = () => { throw new Error('Storage blocked') }
  assert.equal(command('read'), null)
})
