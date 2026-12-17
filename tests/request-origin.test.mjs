import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptsOrigin } from '../server/request-origin.mjs'

test('development accepts localhost and 127.0.0.1 on the configured port', () => {
  assert.equal(acceptsOrigin('http://127.0.0.1:3000', 'http://localhost:3000', false), true)
  assert.equal(acceptsOrigin('http://localhost:3000', 'http://127.0.0.1:3000', false), true)
  for (const origin of ['http://127.0.0.1:3001', 'https://127.0.0.1:3000', 'http://localhost.example.test:3000', 'null']) {
    assert.equal(acceptsOrigin(origin, 'http://localhost:3000', false), false, origin)
  }
})

test('production requires the configured browser origin', () => {
  assert.equal(acceptsOrigin('https://school.example.test', 'https://school.example.test', true), true)
  assert.equal(acceptsOrigin('http://127.0.0.1:3000', 'http://localhost:3000', true), false)
  assert.equal(acceptsOrigin('https://other.example.test', 'https://school.example.test', true), false)
})
