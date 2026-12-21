'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, fn) {
  const handler = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  settings: {
    update: (patch) => ipcRenderer.invoke('settings:update', patch),
    reset: () => ipcRenderer.invoke('settings:reset'),
    onChange: (fn) => subscribe('settings:changed', fn)
  },
  app: {
    action: (name) => ipcRenderer.send('app:action', name),
    openDataFolder: () => ipcRenderer.send('app:openDataFolder'),
    openExternal: (url) => ipcRenderer.send('app:openExternal', url),
    confirm: (message) => ipcRenderer.invoke('app:confirm', { message }),
    onState: (fn) => subscribe('app:state', fn),
    onError: (fn) => subscribe('app:error', fn),
    onNavigate: (fn) => subscribe('nav:go', fn)
  },
  identity: {
    get: () => ipcRenderer.invoke('identity:get'),
    setName: (name) => ipcRenderer.invoke('identity:setName', name),
    setPersonality: (style) => ipcRenderer.invoke('identity:setPersonality', style),
    onChange: (fn) => subscribe('identity:changed', fn)
  },
  ai: {
    status: (force) => ipcRenderer.invoke('ai:status', force),
    recommended: () => ipcRenderer.invoke('ai:recommended'),
    send: (text, chatId) => ipcRenderer.invoke('ai:send', { text, chatId }),
    cancel: () => ipcRenderer.send('ai:cancel'),
    startOllama: () => ipcRenderer.invoke('ai:startOllama'),
    chats: () => ipcRenderer.invoke('ai:chats'),
    chat: (id) => ipcRenderer.invoke('ai:chat', id),
    newChat: () => ipcRenderer.invoke('ai:newChat'),
    selectChat: (id) => ipcRenderer.invoke('ai:selectChat', id),
    deleteChat: (id) => ipcRenderer.invoke('ai:deleteChat', id),
    facts: () => ipcRenderer.invoke('ai:facts'),
    forget: (id) => ipcRenderer.invoke('ai:forget', id),
    clearConversations: () => ipcRenderer.invoke('ai:clearConversations'),
    proactiveNow: () => ipcRenderer.invoke('ai:proactiveNow'),
    onEvent: (fn) => subscribe('ai:event', fn)
  },
  life: {
    get: () => ipcRenderer.invoke('life:get'),
    deleteJournal: (id) => ipcRenderer.invoke('life:deleteJournal', id),
    clearJournal: () => ipcRenderer.invoke('life:clearJournal'),
    resetFriendship: () => ipcRenderer.invoke('life:resetFriendship'),
    saveMoment: (text) => ipcRenderer.invoke('life:saveMoment', text),
    addMilestone: (key, params) => ipcRenderer.invoke('life:addMilestone', { key, params }),
    event: (name) => ipcRenderer.send('pet:event', name),
    onUpdate: (fn) => subscribe('life:update', fn)
  },
  focus: {
    get: () => ipcRenderer.invoke('focus:get'),
    start: () => ipcRenderer.invoke('focus:start'),
    startBreak: () => ipcRenderer.invoke('focus:break'),
    stop: () => ipcRenderer.invoke('focus:stop'),
    pause: () => ipcRenderer.invoke('focus:pause'),
    resume: () => ipcRenderer.invoke('focus:resume'),
    skip: () => ipcRenderer.invoke('focus:skip'),
    testReminder: (kind) => ipcRenderer.invoke('reminders:test', kind),
    onState: (fn) => subscribe('focus:state', fn)
  },
  window: {
    control: (cmd) => ipcRenderer.send('window:control', cmd),
    onMaximized: (fn) => subscribe('window:maximized', fn)
  },
  pet: {
    ready: () => ipcRenderer.send('pet:ready'),
    move: (x, y) => ipcRenderer.send('pet:move', { x, y }),
    setInteractive: (on) => ipcRenderer.send('pet:interactive', !!on),
    status: (s) => ipcRenderer.send('pet:status', s),
    contextMenu: () => ipcRenderer.send('pet:contextmenu'),
    command: (cmd) => ipcRenderer.send('pet:command', cmd),
    onCommand: (fn) => subscribe('pet:command', fn),
    onCursor: (fn) => subscribe('pet:cursor', fn),
    onDisplays: (fn) => subscribe('pet:displays', fn),
    onStatus: (fn) => subscribe('pet:status', fn),
    onPlatforms: (fn) => subscribe('pet:platforms', fn),
    holdCursor: (x, y) => ipcRenderer.send('pet:holdCursor', { x, y }),
    releaseCursor: () => ipcRenderer.send('pet:releaseCursor'),
    onCursorReleased: (fn) => subscribe('pet:cursorReleased', fn),
    notify: (title, body, type) => ipcRenderer.send('pet:notify', { title, body, type }),
    event: (name) => ipcRenderer.send('pet:event', name),
    peer: (info) => ipcRenderer.send('pet:peer', info),
    onPeer: (fn) => subscribe('pet:peer', fn),
    duoSend: (msg) => ipcRenderer.send('duo:msg', msg),
    onDuo: (fn) => subscribe('duo:msg', fn)
  },
  test: {
    petEval: (code) => ipcRenderer.invoke('test:petEval', code),
    petCapture: () => ipcRenderer.invoke('test:petCapture'),
    holdState: () => ipcRenderer.invoke('test:holdState'),
    proactive: (kind) => ipcRenderer.invoke('test:proactive', kind),
    music: (on) => ipcRenderer.invoke('test:music', on),
    lifeEvent: (name) => ipcRenderer.invoke('test:lifeEvent', name),
    koalaEval: (code) => ipcRenderer.invoke('test:koalaEval', code),
    focusFinish: () => ipcRenderer.invoke('test:focusFinish')
  }
};

contextBridge.exposeInMainWorld('panda', api);
