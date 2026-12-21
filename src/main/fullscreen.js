'use strict';

/**
 * Detects whether a full-screen application (game, video, presentation) is in
 * the foreground on Windows, using shell32!SHQueryUserNotificationState.
 *
 * QUERY_USER_NOTIFICATION_STATE:
 *   2 QUNS_BUSY                     full-screen app running / presentation settings
 *   3 QUNS_RUNNING_D3D_FULL_SCREEN  exclusive full-screen Direct3D app (games)
 *   4 QUNS_PRESENTATION_MODE        presentation mode
 */
const FULLSCREEN_STATES = new Set([2, 3, 4]);

function createFullscreenDetector() {
  if (process.platform !== 'win32') {
    return { available: false, isFullscreen: () => false };
  }
  try {
    // koffi ships prebuilt N-API binaries for win32, no compiler needed.
    // eslint-disable-next-line global-require
    const koffi = require('koffi');
    const shell32 = koffi.load('shell32.dll');
    const query = shell32.func('long __stdcall SHQueryUserNotificationState(_Out_ int *pquns)');
    return {
      available: true,
      isFullscreen() {
        const out = [0];
        const hr = query(out);
        if (hr !== 0) return false;
        return FULLSCREEN_STATES.has(out[0]);
      }
    };
  } catch (err) {
    return { available: false, isFullscreen: () => false, error: String(err && err.message) };
  }
}

module.exports = { createFullscreenDetector, FULLSCREEN_STATES };
