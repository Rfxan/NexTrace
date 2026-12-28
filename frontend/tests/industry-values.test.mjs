import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compact, exact } from '../src/workspace/format.ts'

test('exact INR labels keep every paisa beyond the safe integer range', () => {
  assert.equal(exact('0'), '₹0.00')
  assert.equal(exact('21'), '₹0.21')
  assert.equal(exact('12345678901234567'), '₹12,34,56,78,90,12,345.67')
})

test('lakh and crore labels use the unrounded amount to choose the unit', () => {
  assert.equal(compact('9999999'), '₹99,999.99')
  assert.equal(compact('10000000'), '₹1.00 L')
  assert.equal(compact('1000000000'), '₹1.00 Cr')
})

test('rounding to the nearest hundredth uses integer paise', () => {
  assert.equal(compact('10049999'), '₹1.00 L')
  assert.equal(compact('10050000'), '₹1.01 L')
  assert.equal(compact('1004999999'), '₹1.00 Cr')
  assert.equal(compact('1005000000'), '₹1.01 Cr')
})
