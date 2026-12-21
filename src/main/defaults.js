'use strict';

const catalog = require('../shared/catalog.json');

const SETTINGS_VERSION = 1;

function buildAnimationDefaults() {
  const out = {};
  for (const a of catalog.animations) {
    out[a.id] = { enabled: true, auto: a.auto, frequency: a.frequency };
  }
  return out;
}

function buildAccessoryDefaults() {
  const out = {};
  for (const a of catalog.accessories) out[a.id] = false;
  return out;
}

function createDefaults() {
  const normal = catalog.behaviourPresets.normal;
  return {
    version: SETTINGS_VERSION,
    firstRunComplete: false,
    language: 'az',
    theme: 'system',
    appearance: {
      preset: 'classic',
      colors: { ...catalog.appearancePresets.classic },
      accessories: buildAccessoryDefaults(),
      size: 1.0
    },
    animations: buildAnimationDefaults(),
    animationGlobal: {
      movementSpeed: 1.0,
      jumpIntensity: 1.0,
      randomBehaviour: true
    },
    behaviour: {
      preset: 'normal',
      autonomous: true,
      walkSpeed: normal.walkSpeed,
      runSpeed: normal.runSpeed,
      jumpFrequency: normal.jumpFrequency,
      randomMovementFrequency: normal.randomMovementFrequency,
      sleepFrequency: normal.sleepFrequency,
      idleDuration: normal.idleDuration,
      mouseSensitivity: normal.mouseSensitivity,
      reactionIntensity: normal.reactionIntensity
    },
    system: {
      startWithWindows: false,
      multiMonitorRoam: true,
      startDisplay: 'primary',
      fpsLimit: 60,
      renderQuality: 'high',
      idleFpsSaver: true,
      alwaysOnTop: true,
      reassertTopmost: true,
      hideOnFullscreen: true,
      notifications: true,
      notifyTray: true,
      notifyFullscreen: true,
      notifyHungry: true
    },
    fun: {
      speech: true,
      speechFrequency: 50,
      windowWalking: true,
      cursorCatch: true,
      catchChance: 45,
      carryDuration: 5,
      hunger: true,
      hungerHours: 3,
      timeOfDay: true,
      musicDance: true,
      musicSensitivity: 50
    },
    pet: {
      lastFedAt: 0,
      lastGreetDate: ''
    },
    mode: 'balanced',
    ai: {
      enabled: true,
      baseUrl: 'http://127.0.0.1:11434',
      model: '',
      temperature: 0.8,
      bubbleReplies: true,
      memory: true
    },
    life: {
      mood: true,
      friendship: true,
      journal: true,
      autoJournal: true
    },
    proactive: {
      enabled: true,
      frequency: 50,
      quietHours: true,
      quietStart: 23,
      quietEnd: 8,
      dnd: false,
      maxPerDay: 6,
      welcomeBack: true
    },
    drag: {
      enabled: true,
      reactions: true
    },
    desktop: {
      avoidLeft: 0,
      avoidRight: 0
    },
    companion: {
      enabled: true,
      duoFrequency: 50,
      race: true,
      tag: true,
      fight: true,
      hug: true
    },
    focus: {
      work: 25,
      shortBreak: 5,
      longBreak: 15,
      longEvery: 4,
      autoBreak: true,
      quietPanda: true
    },
    reminders: {
      water: false,
      waterEvery: 60,
      eyes: false,
      eyesEvery: 20,
      stretch: true,
      stretchEvery: 50,
      custom: []
    },
    games: {
      catchBest: 0,
      memoryBest: 0,
      reactionBest: 0,
      ballBest: 0
    },
    favorites: [],
    animPresets: [],
    state: {
      paused: false,
      hidden: false,
      trayHintShown: false
    }
  };
}

module.exports = { createDefaults, SETTINGS_VERSION, catalog };
