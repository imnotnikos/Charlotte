# Runs the app on a separate, invisible Windows desktop so it can't take focus. Commands arrive on stdin.
import ctypes as C, ctypes.wintypes as W, json, sys, threading, time, os
u, k = C.WinDLL('user32', use_last_error=True), C.WinDLL('kernel32', use_last_error=True)
u.CreateDesktopW.restype = W.HANDLE; u.SendMessageW.restype = C.c_ssize_t
u.SendMessageW.argtypes = [W.HWND, W.UINT, C.c_size_t, C.c_ssize_t]; u.PostMessageW.argtypes = u.SendMessageW.argtypes
u.SetThreadDesktop.argtypes = [W.HANDLE]; u.GetMenuStringW.argtypes = [C.c_void_p, W.UINT, W.LPWSTR, C.c_int, W.UINT]; u.GetMenuItemCount.argtypes = [C.c_void_p]
class SI(C.Structure): _fields_ = [('cb', W.DWORD), ('r', W.LPWSTR), ('desk', W.LPWSTR), ('title', W.LPWSTR)] + [(f'd{i}', W.DWORD) for i in range(8)] + [('sw', W.WORD), ('c2', W.WORD), ('r2', C.c_void_p), ('i', W.HANDLE), ('o', W.HANDLE), ('e', W.HANDLE)]
class PI(C.Structure): _fields_ = [('p', W.HANDLE), ('t', W.HANDLE), ('pid', W.DWORD), ('tid', W.DWORD)]
name = f'charlotte-test-{os.getpid()}'
desk = u.CreateDesktopW(name, None, None, 0, 0x10000000, None); assert desk, C.get_last_error()
assert u.SetThreadDesktop(desk), C.get_last_error()
u.SetProcessDpiAwarenessContext(C.c_void_p(-4))
si, pi = SI(), PI(); si.cb = C.sizeof(si); si.desk = name
assert k.CreateProcessW(None, C.create_unicode_buffer(' '.join(f'"{a}"' for a in sys.argv[1:])), None, None, False, 0, None, None, C.byref(si), C.byref(pi)), C.get_last_error()
say = lambda o: print(json.dumps(o), flush=True)
def watch(): k.WaitForSingleObject(W.HANDLE(pi.p), 0xFFFFFFFF); c = W.DWORD(); k.GetExitCodeProcess(W.HANDLE(pi.p), C.byref(c)); say({'exit': c.value}); os._exit(0)
threading.Thread(target=watch, daemon=True).start()
def work(): r = W.RECT(); u.SystemParametersInfoW(0x30, 0, C.byref(r), 0); return [r.left, r.top, r.right, r.bottom]
def windows(all=False):
    out = []
    @C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
    def cb(h, _):
        pid = W.DWORD(); u.GetWindowThreadProcessId(h, C.byref(pid))
        if (all or pid.value == pi.pid) and u.IsWindowVisible(h):
            t, c = C.create_unicode_buffer(300), C.create_unicode_buffer(100); u.GetWindowTextW(h, t, 300); u.GetClassNameW(h, c, 100); out.append((h, t.value, c.value))
        return True
    u.EnumDesktopWindows(W.HANDLE(desk), cb, 0); return out
main = lambda: next((h, t) for h, t, c in windows() if t.endswith('Charlotte'))
for line in sys.stdin:
    a = line.split()
    try:
        if a[0] == 'info':
            h, t = main(); w, c, p = W.RECT(), W.RECT(), W.POINT(0, 0); u.GetWindowRect(h, C.byref(w)); u.GetClientRect(h, C.byref(c)); u.ClientToScreen(h, C.byref(p))
            say({'title': t, 'window': [w.left, w.top, w.right, w.bottom], 'client': [p.x, p.y, p.x + c.right, p.y + c.bottom], 'zoomed': bool(u.IsZoomed(h)), 'iconic': bool(u.IsIconic(h)), 'dpi': u.GetDpiForWindow(h), 'work': work(), 'screen': [u.GetSystemMetrics(0), u.GetSystemMetrics(1)]})
        elif a[0] == 'titles': say({'titles': [t for h, t, c in windows(True) if t]})  # also the engine's own windows
        elif a[0] == 'last':  # chooses the last line of the engine's own menu over a page
            h = next(h for h, t, c in windows(True) if c == 'Chrome_WidgetWin_1' and not t)
            for key in (0x26, 0x0D): u.PostMessageW(h, 0x100, key, 1); time.sleep(.1)
            say({'ok': 1})
        elif a[0] == 'again':  # starts it once more, with these arguments
            other = PI(); assert k.CreateProcessW(None, C.create_unicode_buffer(' '.join(f'"{x}"' for x in [sys.argv[1], *a[1:]])), None, None, False, 0, None, None, C.byref(si), C.byref(other)); say({'ok': 1})
        elif a[0] == 'move': u.SetWindowPos(main()[0], None, *map(int, a[1:]), 0x14); say({'ok': 1})
        elif a[0] == 'kill': k.TerminateProcess(W.HANDLE(pi.p), 1); say({'ok': 1})
        elif a[0] == 'restore': u.ShowWindow(main()[0], 9); say({'ok': 1})
        elif a[0] == 'drag':  # drag <x1> <y1> <x2> <y2>, inside the window
            h = main()[0]; x1, y1, x2, y2 = map(int, a[1:]); at = lambda x, y: y << 16 | x & 0xFFFF
            for m, w, p in ((0x200, 0, at(x1, y1)), (0x201, 1, at(x1, y1)), (0x200, 1, at(x2, y2)), (0x202, 0, at(x2, y2))): u.SendMessageW(h, m, w, p); time.sleep(.1)
            say({'ok': 1})
        elif a[0] == 'press':  # press <x> <y>, sent to whichever view is there
            x, y = int(a[1]), int(a[2]); h = main()[0]; u.ChildWindowFromPointEx.argtypes = [W.HWND, W.POINT, W.UINT]; u.ChildWindowFromPointEx.restype = W.HWND
            while (c := u.ChildWindowFromPointEx(h, W.POINT(x, y), 1)) and c != h:
                p = W.POINT(x, y); u.MapWindowPoints(W.HWND(h), W.HWND(c), C.byref(p), 1); h, x, y = c, p.x, p.y
            for m, w in ((0x200, 0), (0x201, 1), (0x202, 0)): u.PostMessageW(h, m, w, y << 16 | x); time.sleep(.05)
            say({'ok': 1})
        elif a[0] == 'minwidth':  # the narrowest the window can be dragged
            info = (C.c_int * 10)(); u.SendMessageW(main()[0], 0x24, 0, C.addressof(info)); say({'min': info[6]})
        elif a[0] == 'shot':  # shot <file> [part of a window's title], needs Pillow
            from PIL import Image
            g = C.WinDLL('gdi32'); g.CreateCompatibleDC.restype = g.CreateCompatibleBitmap.restype = g.SelectObject.restype = u.GetDC.restype = C.c_void_p
            h = next(h for h, t, c in windows(True) if ' '.join(a[2:]) in t) if a[2:] else main()[0]; r = W.RECT(); u.GetWindowRect(h, C.byref(r)); w, t = r.right - r.left, r.bottom - r.top
            s = u.GetDC(None); d = C.c_void_p(g.CreateCompatibleDC(C.c_void_p(s))); b = C.c_void_p(g.CreateCompatibleBitmap(C.c_void_p(s), w, t)); g.SelectObject(d, b)
            u.PrintWindow(h, d, 2); info = (C.c_uint32 * 10)(40, w, C.c_uint32(-t).value, 1 | 32 << 16); data = C.create_string_buffer(w * t * 4)
            g.GetDIBits(d, b, 0, t, data, info, 0); Image.frombuffer('RGB', (w, t), data, 'raw', 'BGRX', 0, 1).save(a[1]); say({'size': [w, t]})
    except Exception as e: say({'error': repr(e)})
