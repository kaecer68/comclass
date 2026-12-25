import assert from 'node:assert/strict';
import { findSimplified } from './check-zh-hant.mjs';

assert.deepEqual(findSimplified('這是繁體中文，沒有簡體字。'), []);
assert.deepEqual(findSimplified(String.fromCodePoint(0x8fd9)), [
  { line: 1, character: String.fromCodePoint(0x8fd9) },
]);
assert.deepEqual(findSimplified('台灣、乾淨、群組、核心、才能、了解'), []);
console.log('繁體中文檢查測試通過');
