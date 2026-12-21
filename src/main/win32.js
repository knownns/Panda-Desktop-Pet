'use strict';

/**
 * Thin Win32 bridge (koffi FFI, no native compilation):
 *  - lists visible top-level windows in z-order and turns their visible top
 *    edges into platforms the panda can stand on;
 *  - moves the system cursor (used when the panda "carries" the cursor).
 * On other platforms every call is a safe no-op.
 */

const GW_HWNDNEXT = 2;
const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;
const WS_CHILD = 0x40000000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;
const IGNORED_CLASSES = new Set([
  'Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow',
  'NotifyIconOverflowWindow', 'TopLevelWindowForOverflowXamlIsland', 'XamlExplorerHostIslandWindow',
  'Xaml_WindowedPopupClass', 'tooltips_class32', '#32768'
]);

function createWin32() {
  if (process.platform !== 'win32') {
    return { available: false, listWindows: () => [], setCursorPos: () => false };
  }
  try {
    // eslint-disable-next-line global-require
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const dwmapi = koffi.load('dwmapi.dll');
    const HWND = koffi.pointer('HWND', koffi.opaque());

    const GetTopWindow = user32.func('HWND __stdcall GetTopWindow(HWND hWnd)');
    const GetWindow = user32.func('HWND __stdcall GetWindow(HWND hWnd, uint32_t uCmd)');
    const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(HWND hWnd)');
    const IsIconic = user32.func('bool __stdcall IsIconic(HWND hWnd)');
    const GetWindowLongPtrW = user32.func('intptr_t __stdcall GetWindowLongPtrW(HWND hWnd, int nIndex)');
    const GetWindowTextLengthW = user32.func('int __stdcall GetWindowTextLengthW(HWND hWnd)');
    const GetClassNameW = user32.func('int __stdcall GetClassNameW(HWND hWnd, void *buf, int maxCount)');
    const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND hWnd, _Out_ uint32_t *pid)');
    const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)');
    const DwmGetWindowAttribute = dwmapi.func('long __stdcall DwmGetWindowAttribute(HWND hwnd, uint32_t attr, void *pv, uint32_t cb)');

    const classBuf = Buffer.alloc(512);
    const rectBuf = Buffer.alloc(16);
    const cloakBuf = Buffer.alloc(4);

    return {
      available: true,
      /**
       * @param {bigint[]} excludeHandles windows never treated as platforms or occluders
       * @returns {{handle: bigint, own: boolean, rect: {x:number,y:number,width:number,height:number}}[]}
       *   physical-pixel rects, top-most first
       */
      listWindows(excludeHandles = []) {
        const out = [];
        let hwnd = GetTopWindow(null);
        let guard = 0;
        while (hwnd && guard++ < 800) {
          const id = koffi.address(hwnd);
          const next = GetWindow(hwnd, GW_HWNDNEXT);
          try {
            if (excludeHandles.includes(id) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) { hwnd = next; continue; }
            const style = Number(GetWindowLongPtrW(hwnd, GWL_STYLE));
            const ex = Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
            if ((style & WS_CHILD) || (ex & WS_EX_TOOLWINDOW) || (ex & WS_EX_NOACTIVATE)) { hwnd = next; continue; }
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloakBuf, 4) === 0 && cloakBuf.readUInt32LE(0) !== 0) { hwnd = next; continue; }
            const n = GetClassNameW(hwnd, classBuf, 256);
            const cls = classBuf.toString('utf16le', 0, n * 2);
            if (IGNORED_CLASSES.has(cls)) { hwnd = next; continue; }
            if (GetWindowTextLengthW(hwnd) === 0) { hwnd = next; continue; }
            if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rectBuf, 16) !== 0) { hwnd = next; continue; }
            const l = rectBuf.readInt32LE(0);
            const tp = rectBuf.readInt32LE(4);
            const r = rectBuf.readInt32LE(8);
            const b = rectBuf.readInt32LE(12);
            if (r - l < 120 || b - tp < 60) { hwnd = next; continue; }
            const pid = [0];
            GetWindowThreadProcessId(hwnd, pid);
            out.push({ handle: id, own: pid[0] === process.pid, rect: { x: l, y: tp, width: r - l, height: b - tp } });
          } catch {
            // Window vanished mid-query; skip it.
          }
          hwnd = next;
        }
        return out;
      },
      setCursorPos(x, y) {
        return SetCursorPos(Math.round(x), Math.round(y));
      }
    };
  } catch (err) {
    return { available: false, error: String(err && err.message), listWindows: () => [], setCursorPos: () => false };
  }
}

/**
 * Turns z-ordered window rects (DIP, top-most first) into walkable platforms:
 * the parts of each window's top edge that are not covered by windows above it.
 */
function computePlatforms(windows, displays, { minWidth = 70, minHeadroom = 110 } = {}) {
  const platforms = [];
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (w.own) continue;
    const y = w.rect.y;
    // Need room above the window for the panda on the display it sits on.
    const disp = displays.find((d) => {
      const wa = d.workArea;
      return w.rect.x + w.rect.width / 2 >= wa.x && w.rect.x + w.rect.width / 2 < wa.x + wa.width
        && y >= wa.y && y < wa.y + wa.height;
    });
    if (!disp || y - disp.workArea.y < minHeadroom) continue;
    if (y >= disp.workArea.y + disp.workArea.height - 40) continue;

    let segs = [[Math.max(w.rect.x, disp.workArea.x), Math.min(w.rect.x + w.rect.width, disp.workArea.x + disp.workArea.width)]];
    for (let j = 0; j < i && segs.length; j++) {
      const o = windows[j].rect;
      // Occluder covers the edge line or the band just above it, where the panda stands.
      if (o.y >= y || o.y + o.height <= y - 40) continue;
      const ol = o.x;
      const orr = o.x + o.width;
      const next = [];
      for (const [a, b] of segs) {
        if (orr <= a || ol >= b) { next.push([a, b]); continue; }
        if (ol > a) next.push([a, ol]);
        if (orr < b) next.push([orr, b]);
      }
      segs = next;
    }
    segs.filter(([a, b]) => b - a >= minWidth).forEach(([a, b], k) => {
      platforms.push({ id: `${w.handle}:${k}`, win: String(w.handle), x1: a, x2: b, y, wx: w.rect.x });
    });
  }
  return platforms;
}

module.exports = { createWin32, computePlatforms };
