// "Ask & Show" assistant: Claude (Anthropic Messages API) with tool use.
//
// Runs in the main process so the API key never reaches the page. Each tool call is sent to the renderer
// (src/assistant.js), which runs it with the app's own data functions and 3D controls and returns the result.
// The API key is stored encrypted with Electron safeStorage (Windows DPAPI) in userData/assistant-key.bin.
const fs = require('fs');
const path = require('path');
const { app, safeStorage, net } = require('electron');

const API_URL = process.env.NEO_AGENT_URL || 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced, default)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (most capable)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];
const MAX_STEPS = 14;

let sessionKey = null;            // used when safeStorage is unavailable
let settings = { model: MODELS[0].id };
let history = [];                 // conversation (Messages API format)
let running = null;               // { controller }
let toolBridge = null;            // (name, input) => Promise<result>
let emit = () => {};

const file = (n) => path.join(app.getPath('userData'), n);

function init({ runTool, send }) {
  toolBridge = runTool; emit = send;
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(file('assistant-settings.json'), 'utf8')) }; } catch (_) { /* first run */ }
  if (!MODELS.some((m) => m.id === settings.model)) settings.model = MODELS[0].id;
}

// ---------------------------------------------------------------- key & settings
function getKey() {
  if (process.env.NEO_AGENT_KEY) return process.env.NEO_AGENT_KEY;
  if (sessionKey) return sessionKey;
  try {
    const buf = fs.readFileSync(file('assistant-key.bin'));
    if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf);
  } catch (_) { /* none saved */ }
  return null;
}

function status() {
  const k = getKey();
  return { hasKey: !!k, keyHint: k ? `…${k.slice(-4)}` : '', model: settings.model, models: MODELS, encrypted: safeStorage.isEncryptionAvailable(), running: !!running };
}

function setKey(key) {
  key = String(key || '').trim();
  if (!key) return { ok: false, error: 'Empty key' };
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(file('assistant-key.bin'), safeStorage.encryptString(key));
    sessionKey = null;
    return { ok: true, stored: 'encrypted' };
  }
  sessionKey = key; // not written to disk unencrypted
  return { ok: true, stored: 'session' };
}

function clearKey() {
  sessionKey = null;
  try { fs.unlinkSync(file('assistant-key.bin')); } catch (_) { /* none */ }
  return { ok: true };
}

function setModel(model) {
  if (!MODELS.some((m) => m.id === model)) return { ok: false };
  settings.model = model;
  try { fs.writeFileSync(file('assistant-settings.json'), JSON.stringify(settings)); } catch (_) { /* ignore */ }
  return { ok: true };
}

function reset() { history = []; return { ok: true }; }

function cancel() { if (running) running.controller.abort(); return { ok: true }; }

// ---------------------------------------------------------------- API
async function callClaude(body, signal) {
  const res = await net.fetch(API_URL, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', 'x-api-key': getKey(), 'anthropic-version': API_VERSION },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch (_) { throw new Error(`Unexpected response (HTTP ${res.status})`); }
  if (!res.ok) {
    const msg = (j.error && j.error.message) || `HTTP ${res.status}`;
    const hint = res.status === 401 ? ' Check your API key in the assistant settings.'
      : res.status === 429 ? ' Rate limit reached; wait a moment and try again.'
        : res.status === 529 ? ' The API is busy; try again shortly.' : '';
    throw new Error(msg + hint);
  }
  return j;
}

// One user turn: loop model -> tools -> model until it answers.
async function ask(text, { tools, system }) {
  if (running) return { ok: false, error: 'The assistant is still working on the previous question.' };
  if (!getKey()) return { ok: false, error: 'No API key set. Open the assistant settings (⚙) to add one.' };
  const controller = new AbortController();
  running = { controller };
  const turnStart = history.length;
  history.push({ role: 'user', content: text });
  const usage = { input: 0, output: 0 };
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      emit({ type: 'thinking' });
      const resp = await callClaude({ model: settings.model, max_tokens: 1600, system, tools, messages: history }, controller.signal);
      usage.input += (resp.usage && resp.usage.input_tokens) || 0;
      usage.output += (resp.usage && resp.usage.output_tokens) || 0;
      history.push({ role: 'assistant', content: resp.content });
      const textOut = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      const calls = resp.content.filter((b) => b.type === 'tool_use');
      if (textOut && calls.length) emit({ type: 'note', text: textOut });
      if (resp.stop_reason !== 'tool_use' || !calls.length) {
        emit({ type: 'answer', text: textOut || '(no answer)', usage, model: settings.model });
        return { ok: true };
      }
      const results = [];
      for (const c of calls) {
        emit({ type: 'tool', name: c.name, input: c.input, id: c.id });
        let out, isError = false;
        try { out = await toolBridge(c.name, c.input || {}); } catch (err) { out = { error: String(err.message || err) }; isError = true; }
        if (out && out.error) isError = true;
        emit({ type: 'tool_done', id: c.id, name: c.name, ok: !isError, summary: out && out.summary });
        results.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out).slice(0, 60000), is_error: isError });
      }
      history.push({ role: 'user', content: results });
    }
    emit({ type: 'answer', text: 'I stopped after too many steps. Try a more specific question.', usage, model: settings.model });
    return { ok: true };
  } catch (err) {
    // Roll back this turn so the conversation stays valid for the next question.
    history.length = turnStart;
    const aborted = err.name === 'AbortError';
    emit({ type: aborted ? 'cancelled' : 'error', text: aborted ? 'Stopped.' : String(err.message || err) });
    return { ok: false, error: String(err.message || err) };
  } finally {
    running = null;
  }
}

module.exports = { init, status, setKey, clearKey, setModel, reset, cancel, ask, MODELS };
