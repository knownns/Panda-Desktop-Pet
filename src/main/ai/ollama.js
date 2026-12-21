'use strict';

/**
 * Minimal Ollama client (local REST API, default http://127.0.0.1:11434).
 * Free, local, offline after a model is pulled. No API keys.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_URL = 'http://127.0.0.1:11434';
const RECOMMENDED_MODELS = ['qwen2.5:3b', 'llama3.2:3b', 'gemma2:2b'];

function normalizeUrl(url) {
  const u = String(url || DEFAULT_URL).trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(u) ? u : `http://${u}`;
}

/** Look for an installed Ollama executable (Windows default locations, then PATH). */
function findOllamaExecutable() {
  const candidates = [];
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || '';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(local, 'Programs', 'Ollama', 'ollama.exe'),
      path.join(pf, 'Ollama', 'ollama.exe')
    );
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama');
  }
  const exeName = process.platform === 'win32' ? 'ollama.exe' : 'ollama';
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, exeName));
  }
  return candidates.find((p) => {
    try { return fs.statSync(p).isFile(); } catch { return false; }
  }) || null;
}

async function fetchJson(url, { timeout = 2500, ...opts } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

class OllamaClient {
  constructor(getConfig) {
    this.getConfig = getConfig; // () => ({ baseUrl, model })
  }

  get baseUrl() {
    return normalizeUrl(this.getConfig().baseUrl);
  }

  /**
   * Full readiness report.
   * @returns {Promise<{provider:string, installed:boolean, executable:string|null, running:boolean,
   *   version:string|null, models:string[], model:string|null, modelAvailable:boolean, ready:boolean, error:string|null}>}
   */
  async status() {
    const executable = findOllamaExecutable();
    const report = {
      provider: 'Ollama',
      baseUrl: this.baseUrl,
      installed: !!executable,
      executable,
      running: false,
      version: null,
      models: [],
      model: null,
      modelAvailable: false,
      ready: false,
      error: null
    };
    try {
      const v = await fetchJson(`${this.baseUrl}/api/version`);
      report.running = true;
      report.installed = true; // a responding server means it is installed (possibly elsewhere)
      report.version = v.version || null;
      const tags = await fetchJson(`${this.baseUrl}/api/tags`);
      report.models = (tags.models || []).map((m) => m.name || m.model).filter(Boolean).sort();
    } catch (err) {
      report.error = report.installed ? 'notRunning' : 'notInstalled';
      return report;
    }
    const wanted = this.getConfig().model;
    report.model = wanted && report.models.includes(wanted) ? wanted : (report.models[0] || null);
    report.modelAvailable = !!report.model;
    report.ready = report.running && report.modelAvailable;
    if (!report.modelAvailable) report.error = 'noModel';
    return report;
  }

  /** Try to start the local server (the desktop app normally does this itself). */
  start() {
    const exe = findOllamaExecutable();
    if (!exe) return false;
    try {
      const child = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => {});
      child.unref();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Streaming chat. Calls onToken(text) for each chunk; resolves with the full text.
   * @param {{model:string, messages:object[], options?:object, signal?:AbortSignal}} req
   */
  async chat({ model, messages, options = {}, signal }, onToken) {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, options }),
      signal
    });
    if (!res.ok || !res.body) {
      let detail = '';
      try { detail = (await res.json()).error || ''; } catch { /* ignore */ }
      throw Object.assign(new Error(detail || `HTTP ${res.status}`), { status: res.status });
    }
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.error) throw new Error(msg.error);
        const piece = msg.message && msg.message.content;
        if (piece) {
          full += piece;
          onToken(piece);
        }
        if (msg.done) return full;
      }
    }
    return full;
  }
}

module.exports = { OllamaClient, findOllamaExecutable, normalizeUrl, DEFAULT_URL, RECOMMENDED_MODELS };
