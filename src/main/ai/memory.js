'use strict';

/**
 * Conversation storage:
 *  - chats: independent conversations (New Chat starts a fresh context);
 *  - longTerm: facts the user explicitly asked Panda to remember (shared by all chats).
 * Identity is NOT stored here (see identity.js).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_CHATS = 50;
const MAX_MESSAGES = 200;
const MAX_FACTS = 50;

class ChatMemory {
  constructor(dir) {
    this.file = path.join(dir, 'conversations.json');
    this.dir = dir;
    this.data = this.load();
    this.timer = null;
  }

  load() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        chats: Array.isArray(d.chats) ? d.chats.filter((c) => c && c.id && Array.isArray(c.messages)) : [],
        currentId: typeof d.currentId === 'string' ? d.currentId : null,
        longTerm: Array.isArray(d.longTerm) ? d.longTerm.filter((f) => f && typeof f.text === 'string') : []
      };
    } catch {
      return { chats: [], currentId: null, longTerm: [] };
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 200);
  }

  saveNow() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch { /* disk full / locked — keep in memory */ }
  }

  /** Summaries for the chat list, newest first. */
  list() {
    return this.data.chats
      .map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, count: c.messages.length }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id) {
    return this.data.chats.find((c) => c.id === id) || null;
  }

  current() {
    let c = this.get(this.data.currentId);
    if (!c) c = this.newChat();
    return c;
  }

  /** Start an empty conversation; earlier chats stay in history. */
  newChat() {
    const existing = this.get(this.data.currentId);
    if (existing && existing.messages.length === 0) return existing; // reuse an empty chat
    const now = Date.now();
    const chat = { id: crypto.randomUUID(), title: '', createdAt: now, updatedAt: now, messages: [] };
    this.data.chats.push(chat);
    this.data.currentId = chat.id;
    if (this.data.chats.length > MAX_CHATS) {
      this.data.chats.sort((a, b) => a.updatedAt - b.updatedAt);
      this.data.chats.splice(0, this.data.chats.length - MAX_CHATS);
    }
    this.save();
    return chat;
  }

  select(id) {
    if (!this.get(id)) return null;
    this.data.currentId = id;
    this.save();
    return this.get(id);
  }

  remove(id) {
    this.data.chats = this.data.chats.filter((c) => c.id !== id);
    if (this.data.currentId === id) this.data.currentId = null;
    this.save();
  }

  add(chatId, role, content, extra = {}) {
    const chat = this.get(chatId);
    if (!chat) return null;
    const msg = { role, content, at: Date.now(), ...extra };
    chat.messages.push(msg);
    if (chat.messages.length > MAX_MESSAGES) chat.messages.splice(0, chat.messages.length - MAX_MESSAGES);
    if (!chat.title && role === 'user') chat.title = content.replace(/\s+/g, ' ').trim().slice(0, 48);
    chat.updatedAt = msg.at;
    this.save();
    return msg;
  }

  /** Context for the model: only messages of this conversation. */
  context(chatId, limit = 14) {
    const chat = this.get(chatId);
    if (!chat) return [];
    return chat.messages.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-limit)
      .map((m) => ({ role: m.role, content: m.content }));
  }

  remember(text) {
    const clean = String(text).trim();
    if (!clean || this.data.longTerm.some((f) => f.text.toLowerCase() === clean.toLowerCase())) return false;
    this.data.longTerm.push({ id: crypto.randomUUID(), text: clean, at: Date.now() });
    if (this.data.longTerm.length > MAX_FACTS) this.data.longTerm.shift();
    this.save();
    return true;
  }

  forget(id) {
    this.data.longTerm = this.data.longTerm.filter((f) => f.id !== id);
    this.save();
  }

  facts() {
    return this.data.longTerm.slice();
  }

  clearAll() {
    this.data = { chats: [], currentId: null, longTerm: [] };
    this.saveNow();
  }
}

module.exports = { ChatMemory };
