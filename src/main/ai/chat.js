'use strict';

/**
 * Conversation orchestrator. Local logic first (naming, commands, memory requests,
 * context-aware animations); Ollama only when real conversation is needed.
 */
const crypto = require('crypto');
const { buildSystemPrompt, StreamFilter, guardText, parseTags, personaLine } = require('./persona');
const { parseCommand, extractName, isRenameRequest, extractRemember } = require('./commands');

/** Animation commands understood by the pet. */
const ACTION_TO_PET = {
  jump: { type: 'play', name: 'jump' },
  sit: { type: 'play', name: 'sit' },
  sleep: { type: 'play', name: 'sleep' },
  dance: { type: 'play', name: 'dance' },
  roll: { type: 'play', name: 'roll' },
  somersault: { type: 'play', name: 'somersaultF' },
  backflip: { type: 'play', name: 'somersaultB' },
  celebrate: { type: 'play', name: 'celebrate' },
  stretch: { type: 'play', name: 'stretch' },
  wave: { type: 'play', name: 'wave' },
  lookAround: { type: 'play', name: 'lookAround' },
  playful: { type: 'play', name: 'playful' },
  eat: { type: 'feed' },
  come: { type: 'callHere' },
  lookAtUser: { type: 'play', name: 'lookAtUser' },
  laugh: { type: 'play', name: 'clickReact' }
};

const EMOTION_TO_PET = {
  happy: 'clickReact', love: 'clickReact', excited: 'playful', surprised: 'surprised',
  sad: 'sad', thinking: 'lookAround', sleepy: 'stretch'
};

const EMOTION_TO_MOOD_EVENT = { happy: 'click', love: 'click', excited: 'play', surprised: 'surprise', sad: 'hungry', sleepy: null, thinking: 'chat' };

// Context cues in the user's message → fitting existing animation.
const CONTEXT_CUES = [
  ['wave', [/^\s*(salam|salamlar|hey|hi|hello|hola|merhaba|selam|привет|здравствуй|добр\S* (утро|день|вечер)|sabah(ın|ınız) xeyir|günaydın|good (morning|evening|afternoon))\b/i]],
  ['wave', [/(sağ ?ol|görüşərik|hələlik|xudahafiz|bye|goodbye|see you|good ?night|gecən xeyrə|hoşça ?kal|görüşürüz|iyi geceler|пока|до свидания|спокойной ночи)/i]],
  ['laugh', [/(haha|hehe|xaxa|ahah|lol|😂|🤣|ха-?ха|хех|çox gülməli|çok komik|so funny)/i]],
  ['sit', [/(dincəl|istirahət et|rahatla|dinlen|rest\b|relax|отдохни|расслабься)/i]],
  ['celebrate', [/(əla xəbər|super xəbər|harika haber|great news|guess what|i passed|i won|qazandım|kazandım|ура|я выиграл|я сдал)/i]],
  ['lookAtUser', [/(mənə bax|üzümə bax|bana bak|look at me|посмотри на меня)/i]]
];

function contextAction(text) {
  for (const [action, res] of CONTEXT_CUES) if (res.some((re) => re.test(text))) return action;
  return null;
}

class ChatService {
  constructor({ ollama, identity, memory, life, getSettings, emit, petCommand, t, onJournal, onFriendship }) {
    Object.assign(this, { ollama, identity, memory, life, getSettings, emit, petCommand, t, onJournal, onFriendship });
    this.active = null; // { id, controller }
    this.statusCache = { at: 0, value: null };
  }

  async status(force = false) {
    const now = Date.now();
    if (!force && this.statusCache.value && now - this.statusCache.at < 8000) return this.statusCache.value;
    const value = await this.ollama.status();
    this.statusCache = { at: now, value };
    return value;
  }

  cancel() {
    if (this.active) this.active.controller.abort();
  }

  lang() {
    return this.getSettings().language;
  }

  reply(id, chatId, text, extra = {}) {
    const msg = this.memory.add(chatId, 'assistant', text, extra.meta || {});
    this.emit({ id, chatId, kind: 'done', text, emotion: extra.emotion || null, action: extra.action || null, source: extra.source || 'local', message: msg });
    if (this.getSettings().ai.bubbleReplies) this.petCommand({ type: 'aiSay', text });
    return text;
  }

  runAction(action) {
    const cmd = action && ACTION_TO_PET[action];
    if (cmd) this.petCommand({ ...cmd, fromChat: true });
    return !!cmd;
  }

  /** Main entry: a message typed by the user. */
  async send(text, chatIdIn) {
    const s = this.getSettings();
    const clean = String(text || '').trim().slice(0, 2000);
    const id = crypto.randomUUID();
    if (!clean) return { id };
    const chat = (chatIdIn && this.memory.get(chatIdIn)) || this.memory.current();
    const chatId = chat.id;
    const userMsg = this.memory.add(chatId, 'user', clean);
    this.emit({ id, chatId, kind: 'user', message: userMsg });

    this.life.count('chats');
    this.life.moodEvent('chat', s.life.mood);
    const fr = this.life.interact('chat', s.life.friendship);
    if (fr.levelUp && this.onFriendship) this.onFriendship(fr.level);

    const ident = this.identity.get();

    // 1) Naming: Panda has no name yet.
    if (!ident.named) {
      const proposed = extractName(clean);
      if (proposed) {
        this.emit({ id, chatId, kind: 'nameProposal', name: proposed });
        return { id, chatId, text: this.reply(id, chatId, this.t('identity.confirmPrompt', { name: proposed }), { emotion: 'excited' }) };
      }
      return { id, chatId, text: this.reply(id, chatId, this.t('identity.intro')) };
    }

    // 2) Rename attempts are handled by the app, never by the AI.
    if (isRenameRequest(clean)) {
      this.runAction('lookAtUser');
      return { id, chatId, text: this.reply(id, chatId, this.t('identity.renameRefuse', { name: ident.name })) };
    }

    // 3) Explicit "remember ..." requests → long-term memory (user-approved).
    const fact = extractRemember(clean);
    if (fact) {
      const added = this.memory.remember(fact);
      if (added && s.life.journal) this.onJournal({ type: 'memory', key: 'journal.memory', text: fact });
      this.runAction('celebrate');
      return { id, chatId, text: this.reply(id, chatId, this.t('ai.remembered', { name: ident.name })) };
    }

    // 4) Commands and context-aware animations (instant, no AI needed).
    const command = parseCommand(clean);
    const cue = command ? null : contextAction(clean);
    if (command) this.runAction(command);
    else if (cue) this.runAction(cue);

    // 5) Conversation through Ollama when available.
    if (!s.ai.enabled) {
      return { id, chatId, text: this.reply(id, chatId, command ? this.t('ai.ok') : this.t('ai.offline.disabled', { name: ident.name })) };
    }
    let st;
    try { st = await this.status(); } catch { st = { ready: false, error: 'notRunning' }; }
    if (!st.ready) {
      const text2 = command ? this.t('ai.ok') : this.t(`ai.offline.${st.error || 'notRunning'}`, { name: ident.name });
      return { id, chatId, text: this.reply(id, chatId, text2, { source: 'offline' }) };
    }
    return this.stream({ id, chatId, ident, model: st.model, command: command || cue });
  }

  systemPrompt(ident) {
    const s = this.getSettings();
    const lang = this.lang();
    const life = this.life.snapshot();
    const parts = [buildSystemPrompt(ident, lang)];
    if (s.life.mood) parts.push(`\nYour current simulated mood: ${life.mood}. Let it colour your tone a little.`);
    if (s.life.friendship) {
      const lvl = life.friendship.level;
      parts.push(`Friendship level with the user: ${lvl} of 5 (based on ${life.friendship.days} day(s) of interaction). ${lvl >= 3 ? 'Be warm and familiar, like an old friend.' : lvl >= 1 ? 'Be friendly and open.' : 'You are just getting to know each other.'}`);
    }
    const facts = this.memory.facts();
    if (facts.length) parts.push(`Things the user asked you to remember:\n${facts.slice(-20).map((f) => `- ${f.text}`).join('\n')}`);
    const now = new Date();
    parts.push(`Local time: ${now.toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`);
    return parts.join('\n');
  }

  async stream({ id, chatId, ident, model, command }) {
    const s = this.getSettings();
    this.cancel();
    const controller = new AbortController();
    this.active = { id, controller };
    const filter = new StreamFilter(ident.name, this.lang());
    const messages = [{ role: 'system', content: this.systemPrompt(ident) }];
    // Only this conversation's messages: a New Chat starts with a clean context.
    messages.push(...this.memory.context(chatId, s.ai.memory ? 14 : 1));
    if (command) {
      messages.push({ role: 'system', content: `(You are already doing the "${command}" animation the user asked for. Acknowledge it briefly.)` });
    }
    this.emit({ id, chatId, kind: 'start', model });
    this.petCommand({ type: 'aiThinking', on: true });
    let shown = '';
    try {
      await this.ollama.chat({
        model,
        messages,
        options: { temperature: s.ai.temperature, num_predict: 220 },
        signal: controller.signal
      }, (token) => {
        const out = filter.push(token);
        if (out) {
          shown += (shown ? ' ' : '') + out;
          this.emit({ id, chatId, kind: 'token', text: out });
        }
      });
      const tail = filter.flush();
      if (tail) {
        shown += (shown ? ' ' : '') + tail;
        this.emit({ id, chatId, kind: 'token', text: tail });
      }
      if (!shown.trim()) shown = personaLine(ident.name, this.lang());
      const final = guardText(shown, ident.name, this.lang()).text;
      this.petCommand({ type: 'aiThinking', on: false });
      const emotion = filter.emotion;
      if (emotion && EMOTION_TO_MOOD_EVENT[emotion]) this.life.moodEvent(EMOTION_TO_MOOD_EVENT[emotion], s.life.mood);
      if (!command) {
        if (filter.action) this.runAction(filter.action);
        else if (emotion && EMOTION_TO_PET[emotion]) this.petCommand({ type: 'play', name: EMOTION_TO_PET[emotion], fromChat: true, soft: true });
      }
      return { id, chatId, text: this.reply(id, chatId, final, { emotion, action: filter.action, source: 'ollama', meta: { model } }) };
    } catch (err) {
      this.petCommand({ type: 'aiThinking', on: false });
      if (controller.signal.aborted) {
        const partial = shown.trim();
        if (partial) this.memory.add(chatId, 'assistant', partial, { cancelled: true });
        this.emit({ id, chatId, kind: 'cancelled', text: partial });
        return { id, chatId, text: partial };
      }
      this.statusCache.at = 0;
      const msg = this.t('ai.error', { name: ident.name });
      return { id, chatId, text: this.reply(id, chatId, msg, { source: 'error' }), error: String(err && err.message) };
    } finally {
      if (this.active && this.active.id === id) this.active = null;
    }
  }

  /** A short proactive line from the AI (or null when unavailable). */
  async proactiveLine(kind, avoid) {
    const s = this.getSettings();
    const ident = this.identity.get();
    if (!s.ai.enabled || !ident.named) return null;
    let st;
    try { st = await this.status(); } catch { return null; }
    if (!st.ready) return null;
    const prompts = {
      hello: 'Say a short, warm hello to the user, as if you just noticed them.',
      howAreYou: 'Ask the user how they are doing, in one short sentence.',
      funny: 'Make one short, light, funny comment about life as a desktop panda.',
      topic: 'Start an interesting light conversation with one short question or fun fact.',
      welcomeBack: 'The user just came back to the computer after a break. Welcome them back in one short sentence.'
    };
    const messages = [
      { role: 'system', content: this.systemPrompt(ident) },
      { role: 'user', content: `${prompts[kind] || prompts.hello} Do not repeat any of these: ${avoid.slice(-8).join(' | ') || '(none)'}. One sentence only.` }
    ];
    const filter = new StreamFilter(ident.name, this.lang());
    let text = '';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      await this.ollama.chat({ model: st.model, messages, options: { temperature: 0.95, num_predict: 80 }, signal: controller.signal }, (tok) => {
        const out = filter.push(tok);
        if (out) text += (text ? ' ' : '') + out;
      });
      clearTimeout(timer);
      const tail = filter.flush();
      if (tail) text += (text ? ' ' : '') + tail;
    } catch {
      return null;
    }
    text = parseTags(text).clean.trim();
    return text ? guardText(text, ident.name, this.lang()).text : null;
  }
}

module.exports = { ChatService, contextAction, ACTION_TO_PET, EMOTION_TO_PET };
