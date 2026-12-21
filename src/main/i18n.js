'use strict';

const path = require('path');
const fs = require('fs');

const LOCALE_DIR = path.join(__dirname, '..', 'locales');
const CODES = ['az', 'tr', 'ru', 'en'];

function loadLocales() {
  const out = {};
  for (const code of CODES) {
    out[code] = JSON.parse(fs.readFileSync(path.join(LOCALE_DIR, `${code}.json`), 'utf8'));
  }
  return out;
}

function lookup(dict, key) {
  return key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dict);
}

function createTranslator(locales, getLang) {
  return function t(key, vars) {
    const lang = getLang();
    let value = lookup(locales[lang], key);
    if (value === undefined) value = lookup(locales.en, key);
    if (typeof value !== 'string') return key;
    if (vars) value = value.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return value;
  };
}

module.exports = { loadLocales, createTranslator, lookup, CODES };
