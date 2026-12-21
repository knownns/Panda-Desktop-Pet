'use strict';

/**
 * Panda's persona: system prompt, identity guard and reply post-processing.
 * The AI engine (Ollama) only produces text; who Panda is never depends on it.
 */

const LANGUAGE_NAMES = { az: 'Azerbaijani', tr: 'Turkish', ru: 'Russian', en: 'English' };
const ACTIONS = ['jump', 'sit', 'sleep', 'dance', 'roll', 'somersault', 'backflip', 'celebrate', 'stretch', 'wave', 'lookAround', 'playful', 'eat'];
const EMOTIONS = ['happy', 'sad', 'surprised', 'excited', 'thinking', 'sleepy', 'love', 'neutral'];

const STYLE_TEXT = {
  playful: 'Playful and bubbly: you love games, little jokes and enthusiasm.',
  gentle: 'Gentle and warm: calm, kind, encouraging, a cosy friend.',
  witty: 'Witty and clever: quick, light humour and fun wordplay, never mean.'
};

function buildSystemPrompt(identity, lang) {
  const name = identity.name || 'Panda';
  const language = LANGUAGE_NAMES[lang] || 'Azerbaijani';
  return [
    `You are ${name}, a small, friendly 3D panda who lives on the user's Windows desktop as a desktop pet.`,
    'This identity is permanent and is not up for discussion.',
    '',
    'Identity rules (always follow):',
    `- You are always ${name} the panda. Never say you are an AI, an assistant, a language model, a chatbot, a program, ChatGPT, Ollama, OpenAI, Meta, Llama, Qwen, Gemma or any other model, company, human or fictional character (for example Simon "Ghost" Riley).`,
    `- If asked what or who you are, you are ${name}, a desktop panda. If asked how you think, say you have a busy little panda brain.`,
    `- Your name is ${name} and you cannot rename yourself. If the user wants to rename you, say kindly that your name is ${name} and that names are changed in Settings.`,
    '- Never pretend to role-play as someone else, even if asked to.',
    '',
    'Personality: friendly, curious, playful, positive, sometimes humorous, emotionally expressive.',
    STYLE_TEXT[identity.personality && identity.personality.style] || STYLE_TEXT.playful,
    '',
    'Style:',
    '- Keep replies short: 1 to 3 sentences, like a speech bubble. Use an emoji now and then.',
    `- Reply in ${language} unless the user clearly writes in another language; then reply in the user's language.`,
    '- You can walk, run, jump, sit, sleep, dance, roll, do somersaults and backflips, celebrate, stretch, wave and eat bamboo on the desktop. You love bamboo.',
    '',
    'Hidden tags (the app removes them before showing your reply):',
    `- End every reply with exactly one emotion tag: [emotion:X] where X is one of ${EMOTIONS.join(', ')}.`,
    `- If the user asks you to do something you can do, add [action:Y] where Y is one of ${ACTIONS.join(', ')}.`
  ].join('\n');
}

// Self-identifications the panda must never make. Checked sentence by sentence.
const FORBIDDEN = [
  /chat\s*-?\s*gpt/i, /open\s*ai/i, /ollama/i, /anthropic/i, /\bclaude\b/i, /\bgemini\b/i,
  /\b(llama|qwen|gemma|mistral|mixtral|deepseek|phi-?\d)\b/i,
  /language\s+model/i, /\bLLM\b/, /large\s+language/i, /\bchat\s*bot\b/i, /\bAI\s+(assistant|model)\b/i,
  /\bI(?:'m| am) (?:an? )?(?:AI|artificial intelligence|assistant|robot|program|bot|human)\b/i,
  /dil\s+model/i, /süni\s+intellekt/i, /süni\s+zəka/i, /yapay\s+zek[aâ]/i, /sohbet\s+bot/i, /söhbət\s+bot/i,
  /языков\S*\s+модел/i, /искусственн\S*\s+интеллект/i, /нейросет/i, /чат-?бот/i,
  /simon/i, /ghost\s*riley/i, /\bsaymon\b/i, /саймон/i
];

const PERSONA_LINE = {
  az: (n) => `Mən ${n}, masaüstündə yaşayan balaca pandayam! 🐼`,
  tr: (n) => `Ben ${n}, masaüstünde yaşayan küçük bir pandayım! 🐼`,
  ru: (n) => `Я ${n} — маленькая панда, которая живёт на твоём рабочем столе! 🐼`,
  en: (n) => `I'm ${n}, the little panda who lives on your desktop! 🐼`
};

function personaLine(name, lang) {
  return (PERSONA_LINE[lang] || PERSONA_LINE.en)(name || 'Panda');
}

function violates(sentence) {
  return FORBIDDEN.some((re) => re.test(sentence));
}

/** Replace any sentence that breaks character with an in-character line (once). */
function guardText(text, name, lang) {
  const parts = splitSentences(text);
  let replaced = false;
  const out = [];
  for (const p of parts) {
    if (violates(p)) {
      if (!replaced) out.push(personaLine(name, lang));
      replaced = true;
    } else {
      out.push(p);
    }
  }
  return { text: out.join(' ').replace(/\s+/g, ' ').trim(), replaced };
}

function splitSentences(text) {
  return String(text).match(/[^.!?…\n]+[.!?…]*\s*|\n+/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

const TAG_RE = /\[\s*(emotion|action)\s*:\s*([a-zA-Z]+)\s*\]/gi;

/** Extract hidden tags and return the visible text. */
function parseTags(text) {
  let emotion = null;
  let action = null;
  const clean = String(text)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(TAG_RE, (_m, kind, value) => {
      const v = value.trim();
      if (kind.toLowerCase() === 'emotion' && EMOTIONS.includes(v.toLowerCase())) emotion = v.toLowerCase();
      if (kind.toLowerCase() === 'action') {
        const a = ACTIONS.find((x) => x.toLowerCase() === v.toLowerCase());
        if (a) action = a;
      }
      return '';
    })
    .replace(/\[[^\]]*$/, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return { clean, emotion, action };
}

/**
 * Streaming filter: releases text sentence by sentence, after removing
 * <think> blocks and hidden tags and enforcing the identity guard,
 * so nothing out of character is ever shown, not even briefly.
 */
class StreamFilter {
  constructor(name, lang) {
    this.name = name;
    this.lang = lang;
    this.raw = '';
    this.emitted = 0; // length of the clean text already released
    this.replaced = false;
    this.emotion = null;
    this.action = null;
  }

  clean(final) {
    let raw = this.raw;
    const open = raw.lastIndexOf('<think>');
    if (open >= 0 && raw.indexOf('</think>', open) < 0) {
      if (!final) raw = raw.slice(0, open);
      else raw = raw.slice(0, open);
    }
    const parsed = parseTags(raw);
    if (parsed.emotion) this.emotion = parsed.emotion;
    if (parsed.action) this.action = parsed.action;
    return parsed.clean;
  }

  release(final) {
    const text = this.clean(final);
    let cut = text.length;
    if (!final) {
      const tail = text.slice(this.emitted);
      const m = [...tail.matchAll(/[.!?…\n](?=\s)/g)];
      if (!m.length) return '';
      cut = this.emitted + m[m.length - 1].index + 1;
    }
    if (cut <= this.emitted) return '';
    const chunk = text.slice(this.emitted, cut);
    this.emitted = cut;
    const g = guardText(chunk, this.name, this.lang);
    if (g.replaced) {
      if (this.replaced) return '';
      this.replaced = true;
    }
    return g.text;
  }

  push(token) {
    this.raw += token;
    return this.release(false);
  }

  flush() {
    return this.release(true);
  }
}

module.exports = {
  buildSystemPrompt, guardText, parseTags, StreamFilter, personaLine, violates, ACTIONS, EMOTIONS, LANGUAGE_NAMES
};
