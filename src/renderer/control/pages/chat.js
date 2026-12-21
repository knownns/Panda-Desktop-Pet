import { t } from '../i18n.js';
import { esc, toast } from '../ui.js';
import { icon, pandaMark, hydrateIcons } from '../icons.js';
import { namingCardHtml, bindNamingCard } from '../naming.js';

function fmtTime(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

export function mount(root, ctx) {
  const api = ctx.api;
  let chatId = null;
  let streaming = null; // { id, el, text }
  let status = null;
  const name = () => (ctx.identity && ctx.identity.name) || 'Panda';

  root.classList.add('page-chat');
  root.innerHTML = `
    <div class="chat-layout">
      <aside class="chat-side">
        <button class="btn accent chat-new" id="ch-new"><span data-icon="plus"></span><span>${esc(t('ai.newChat'))}</span></button>
        <div class="chat-side-title">${esc(t('ai.history'))}</div>
        <div class="chat-list" id="ch-list"></div>
      </aside>
      <section class="chat-main">
        <header class="chat-head">
          <div class="chat-title"><span class="mark small">${pandaMark()}</span><h1 id="ch-title"></h1></div>
          <div class="chat-head-actions">
            <span class="badge" id="ch-status"></span>
            <button class="icon-btn small" id="ch-del" data-icon="trash" title="${esc(t('ai.deleteChat'))}"></button>
          </div>
        </header>
        <div class="chat-scroll" id="ch-scroll"><div class="chat-msgs" id="ch-msgs"></div></div>
        <div class="chat-naming" id="ch-naming" hidden></div>
        <form class="composer" id="ch-form">
          <textarea class="field" id="ch-input" rows="1" placeholder="${esc(t('ai.placeholder'))}"></textarea>
          <button class="btn accent" type="submit" id="ch-send"><span data-icon="send"></span>${esc(t('ai.send'))}</button>
          <button class="btn" type="button" id="ch-stop" hidden><span data-icon="stop"></span>${esc(t('ai.stop'))}</button>
        </form>
      </section>
    </div>`;

  const $ = (q) => root.querySelector(q);
  const msgsEl = $('#ch-msgs');
  const scrollEl = $('#ch-scroll');
  const input = $('#ch-input');

  const scrollDown = () => { scrollEl.scrollTop = scrollEl.scrollHeight; };

  function bubble(role, text, extra = {}) {
    const el = document.createElement('div');
    el.className = `msg ${role === 'user' ? 'msg-user' : 'msg-panda'}${extra.proactive ? ' msg-proactive' : ''}`;
    el.innerHTML = role === 'user'
      ? `<div class="msg-body"></div>`
      : `<span class="msg-avatar">${pandaMark()}</span><div class="msg-col"><div class="msg-body"></div>
         <div class="msg-tools"><button class="msg-tool" data-save title="${esc(t('ai.saveMoment'))}">${icon('bookmark')}</button></div></div>`;
    el.querySelector('.msg-body').textContent = text;
    const save = el.querySelector('[data-save]');
    if (save) {
      save.addEventListener('click', async () => {
        await api.life.saveMoment(el.querySelector('.msg-body').textContent);
        toast(t('ai.savedMoment'));
      });
    }
    msgsEl.appendChild(el);
    return el;
  }

  function renderEmpty() {
    if (msgsEl.children.length) return;
    msgsEl.innerHTML = `<div class="chat-empty">${esc(t('ai.empty', { name: name() }))}</div>`;
  }

  function clearEmpty() {
    const e = msgsEl.querySelector('.chat-empty');
    if (e) e.remove();
  }

  async function loadChat(id) {
    const chat = await api.ai.chat(id);
    chatId = chat ? chat.id : null;
    msgsEl.innerHTML = '';
    if (chat) for (const m of chat.messages) bubble(m.role, m.content, m);
    renderEmpty();
    scrollDown();
    renderList();
  }

  async function renderList() {
    const { list, currentId } = await api.ai.chats();
    if (!chatId) chatId = currentId;
    $('#ch-list').innerHTML = list.map((c) => `
      <button class="chat-item ${c.id === chatId ? 'active' : ''}" data-id="${c.id}">
        <span class="chat-item-title">${esc(c.title || t('ai.untitled'))}</span>
        <span class="chat-item-time">${esc(fmtTime(c.updatedAt))}</span>
      </button>`).join('');
  }

  function renderHead() {
    $('#ch-title').textContent = t('ai.title', { name: name() });
    const st = $('#ch-status');
    if (!ctx.settings.ai.enabled) {
      st.className = 'badge';
      st.textContent = t('ai.offlineBadge');
      return;
    }
    if (!status) {
      st.className = 'badge';
      st.textContent = t('ai.states.checking');
      return;
    }
    const key = status.ready ? 'ready' : (status.error || 'notRunning');
    st.className = `badge ${status.ready ? 'accent' : 'warn'}`;
    st.textContent = status.ready ? `${t('ai.states.ready')} · ${status.model}` : `${t(`ai.states.${key}`)} · ${t('ai.offlineBadge')}`;
    st.title = `${t('ai.provider')}: ${t('ai.providerName')}`;
  }

  function renderNaming() {
    const box = $('#ch-naming');
    if (ctx.identity && ctx.identity.named) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = namingCardHtml({ allowLater: false });
    bindNamingCard(box, ctx, {
      onDone: () => {
        renderNaming();
        renderHead();
        loadChat(chatId);
      }
    });
  }

  async function refreshStatus(force) {
    status = await api.ai.status(force);
    renderHead();
  }

  function setStreaming(on) {
    $('#ch-send').hidden = on;
    $('#ch-stop').hidden = !on;
  }

  async function send() {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    autosize();
    await api.ai.send(text, chatId);
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(160, input.scrollHeight)}px`;
  }

  // Events from the main process.
  const off = api.ai.onEvent((ev) => {
    if (ev.kind === 'refresh') { loadChat(chatId); return; }
    if (ev.chatId && ev.chatId !== chatId) { renderList(); return; }
    clearEmpty();
    switch (ev.kind) {
      case 'user':
        bubble('user', ev.message.content);
        renderList();
        break;
      case 'start':
        streaming = { id: ev.id, el: bubble('assistant', t('ai.thinking', { name: name() })), text: '' };
        streaming.el.classList.add('msg-thinking');
        setStreaming(true);
        break;
      case 'token':
        if (streaming && streaming.id === ev.id) {
          streaming.text += (streaming.text ? ' ' : '') + ev.text;
          streaming.el.classList.remove('msg-thinking');
          streaming.el.querySelector('.msg-body').textContent = streaming.text;
        }
        break;
      case 'done':
        if (streaming && streaming.id === ev.id) {
          streaming.el.classList.remove('msg-thinking');
          streaming.el.querySelector('.msg-body').textContent = ev.text;
          streaming = null;
        } else {
          bubble('assistant', ev.text);
        }
        setStreaming(false);
        renderList();
        if (ev.source === 'ollama' && status && !status.ready) refreshStatus(true);
        break;
      case 'cancelled':
        if (streaming && streaming.id === ev.id) {
          if (!ev.text) streaming.el.remove();
          streaming = null;
        }
        setStreaming(false);
        break;
      case 'proactive':
        bubble('assistant', ev.text, { proactive: true });
        break;
      case 'nameProposal': {
        const ni = root.querySelector('#name-input');
        if (ni) {
          ni.value = ev.name;
          ni.focus();
        }
        break;
      }
      default:
        break;
    }
    scrollDown();
  });
  const offId = api.identity.onChange((id) => {
    ctx.identity = id;
    renderHead();
    renderNaming();
  });

  // UI events
  $('#ch-form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  input.addEventListener('input', autosize);
  $('#ch-stop').addEventListener('click', () => api.ai.cancel());
  $('#ch-new').addEventListener('click', async () => {
    const c = await api.ai.newChat();
    await loadChat(c.id);
    input.focus();
  });
  $('#ch-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    await api.ai.selectChat(b.dataset.id);
    await loadChat(b.dataset.id);
  });
  $('#ch-del').addEventListener('click', async () => {
    if (!chatId || !(await api.app.confirm(t('ai.deleteConfirm')))) return;
    const c = await api.ai.deleteChat(chatId);
    await loadChat(c.id);
  });

  (async () => {
    const { currentId } = await api.ai.chats();
    await loadChat(currentId);
    renderNaming();
    renderHead();
    hydrateIcons(root);
    refreshStatus(true);
  })();
  const statusTimer = setInterval(() => refreshStatus(false), 15000);

  return {
    onSettings(settings, changed) {
      if (changed.some((k) => k.startsWith('ai.'))) refreshStatus(true);
    },
    unmount() {
      off();
      offId();
      clearInterval(statusTimer);
    }
  };
}
