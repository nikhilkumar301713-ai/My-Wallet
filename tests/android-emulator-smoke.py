"""Exercise Quick Add through a real Android launcher on a disposable emulator."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
from threading import Thread
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

PKG = "com.mywallet.tracker"
RUNNER = PKG + ".test/" + PKG + ".QuickAddDeviceChecks"
HOST = "http://127.0.0.1:8300"
API = HOST + "/api"
DEVICE_WALLET = "http://10.0.2.2:8301"
ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "emulator-evidence"
OUTPUT.mkdir(exist_ok=True)
RESULTS = []


class DeviceGateway(BaseHTTPRequestHandler):
    """Expose the fixture API through a connection that can be physically closed."""
    def forward(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        headers = {name: self.headers[name] for name in ("Authorization", "Content-Type") if name in self.headers}
        upstream = HTTPConnection("127.0.0.1", 8300, timeout=8)
        try:
            upstream.request(self.command, self.path, body=body or None, headers=headers)
            response = upstream.getresponse()
            data = response.read()
            self.send_response(response.status)
            self.send_header("Content-Type", response.getheader("Content-Type") or "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)
        finally:
            upstream.close()

    do_GET = do_POST = do_DELETE = forward

    def log_message(self, *_):
        pass


def start_gateway():
    gateway = ThreadingHTTPServer(("127.0.0.1", 8301), DeviceGateway)
    Thread(target=gateway.serve_forever, daemon=True).start()
    return gateway


def record(message):
    print(message, flush=True)
    RESULTS.append(message)
    (OUTPUT / "results.txt").write_text("\n".join(RESULTS) + "\n", encoding="utf-8")


def adb(*args, binary=False, timeout=35):
    try:
        result = subprocess.run(["adb", *args], check=False, capture_output=True,
                                text=not binary, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise TimeoutError("Emulator adb command timed out") from None
    if result.returncode:
        raise ConnectionError("Emulator adb command failed with status " + str(result.returncode))
    return result.stdout


def shell(*args):
    return adb("shell", *args)


def wait_until(description, fn, seconds=40):
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        try:
            value = fn()
            if value:
                return value
        except (subprocess.SubprocessError, ET.ParseError, OSError):
            pass
        time.sleep(1)
    raise AssertionError(description)


def http(path, *, token=None, body=None, method=None, status=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                      headers=headers, method=method)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        assert response.status == status, (path, response.status, status)
        content = response.read()
        return json.loads(content) if content else None


def tree():
    shell("uiautomator", "dump", "/sdcard/wallet-ui.xml")
    nodes = ET.fromstring(shell("cat", "/sdcard/wallet-ui.xml")).iter("node")
    return [node.attrib for node in nodes]


def find(check):
    return next((node for node in tree() if check(node)), None)


def named(*names):
    options = {name.casefold() for name in names}
    return lambda node: node.get("text", "").casefold() in options or node.get("content-desc", "").casefold() in options


def contains(text):
    return lambda node: text.casefold() in (node.get("text", "") + " " + node.get("content-desc", "") + " " + node.get("hint", "")).casefold()


def point(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node["bounds"]))
    return str((left + right) // 2), str((top + bottom) // 2)


def tap(node):
    shell("input", "tap", *point(node))


def screen_size():
    width, height = re.findall(r"(\d+)x(\d+)", shell("wm", "size"))[-1]
    return int(width), int(height)


def swipe(up=True):
    w, h = screen_size()
    start, end = (0.81, 0.31) if up else (0.30, 0.82)
    shell("input", "swipe", str(w // 2), str(int(start*h)), str(w // 2), str(int(end*h)), "320")
    time.sleep(0.3)


def scroll_to(check, description):
    for direction in (True, False):
        for _ in range(6):
            node = find(check)
            if node:
                return node
            swipe(direction)
    raise AssertionError(description)


def save_screenshot(name):
    data = adb("exec-out", "screencap", "-p", binary=True)
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    (OUTPUT / (name + ".png")).write_bytes(data)


def open_main():
    # Clear a foreground Quick Add screen rather than resuming the previous task as-is.
    shell("am", "start", "-W", "-f", "0x14000000", "-n", PKG + "/.MainActivity")
    try:
        wait_until("MainActivity did not load", lambda: find(contains("Link payment apps")))
    except AssertionError:
        save_screenshot("main-activity-navigation")
        raise


def instrumentation(mode=None, *args):
    extras = ("-e", "mode", mode, *args) if mode else ()
    log = adb("shell", "am", "instrument", "-w", "-r", *extras, RUNNER, timeout=100)
    if "INSTRUMENTATION_CODE: -1" not in log or "Quick Add device checks passed" not in log:
        raise AssertionError(log[-2500:])


def go_to_widgets(required):
    # A pin confirmation may have already brought us to the page with the new widget.
    present = find(required)
    if present:
        return present
    shell("input", "keyevent", "KEYCODE_HOME")
    w, h = screen_size()
    left, right = str(w // 7), str(w * 6 // 7)
    # Swipe between the widget area and the dock so a widget does not consume the gesture.
    y = str(h * 4 // 5)
    for start, end in ((right, left), (left, right)):
        for _ in range(4):
            present = find(required)
            if present:
                return present
            shell("input", "swipe", start, y, end, y, "450")
            time.sleep(1)
    return find(required)


def launcher_widget(expanded):
    mode = "pin-expanded" if expanded else "pin-compact"
    is_add = named("Add", "Add automatically", "Add widget", "Add to Home screen")

    def confirmation():
        nodes = tree()
        if any(contains("Pixel Launcher isn't responding")(n) for n in nodes):
            keep_waiting = next((n for n in nodes if named("Wait")(n)), None)
            if keep_waiting:
                tap(keep_waiting)
                return None
        return next((n for n in nodes if is_add(n) and n.get("clickable") == "true"), None)

    with ThreadPoolExecutor(max_workers=1) as executor:
        pin = executor.submit(instrumentation, mode)
        try:
            confirm = wait_until("Launcher did not display a tappable widget pin confirmation", confirmation, 45)
            tap(confirm)
            pin.result()
        except AssertionError:
            save_screenshot(mode + "-confirmation")
            raise
    required = named("Add income") if expanded else named("Add expense")
    if not go_to_widgets(required):
        save_screenshot(mode + "-launcher")
        (OUTPUT / (mode + "-host.txt")).write_text(shell("dumpsys", "appwidget"), encoding="utf-8")
        raise AssertionError("Launcher widget actions not visible")


def type_text(node, text):
    tap(node)
    shell("input", "text", text)


def pair(account_details, device):
    instrumentation("pair", "-e", "server", DEVICE_WALLET, "-e", "deviceKey", device["token"])
    open_main()

    def paired():
        devices = http("/payments", token=account_details["token"])["devices"]
        return any(item["_id"] == device["id"] and item.get("pairedAt") for item in devices)

    try:
        wait_until("Device did not pair", paired, 45)
    except AssertionError:
        current = shell("dumpsys", "activity", "activities")
        record("Pairing foreground: " + next((l.strip().split(" u0 ")[-1].split(" ")[0]
               for l in current.splitlines() if "topResumedActivity=" in l), "unavailable"))
        check = shell("printf 'GET / HTTP/1.0\\r\\n\\r\\n' | toybox nc -w 2 10.0.2.2 8301")
        record("Emulator gateway health: " + (check.splitlines()[0] if check else "no response"))
        # Clear the pairing form before saving a diagnostic image.
        open_main()
        save_screenshot("pairing-diagnostic")
        raise
    scroll_to(named("Sync and refresh detection history"), "Pairing succeeded on the server, but the app did not confirm it")


def open_status():
    open_main()
    tap(scroll_to(named("View Quick Add sync status"), "Missing status button"))
    wait_until("Quick Add status did not open", lambda: find(named("Quick Add sync")))


def account(name):
    data = {"name": name, "email": name.lower().replace(" ", "-") + "@wallet.example",
            "password": os.urandom(18).hex()}
    return http("/auth/signup", body=data, status=201)


def key(account_details):
    return http("/payments/devices", token=account_details["token"], body={}, status=201)


def rows(account_details):
    return http("/transactions?limit=100", token=account_details["token"])["transactions"]


def main():
    emulators = re.findall(r"^(emulator-\d+)\s+device$", adb("devices"), re.MULTILINE)
    assert len(emulators) == 1, "Exactly one running Android emulator is required for this fixture"
    os.environ["ANDROID_SERIAL"] = emulators[0]
    shell("settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
    wait_until("Disposable backend did not start", lambda: urlopen(HOST, timeout=2).status == 200, 60)
    apk = ROOT / "android/app/build/outputs/apk"
    adb("install", "-r", str(apk / "debug/app-debug.apk"))
    adb("install", "-r", str(apk / "androidTest/debug/app-debug-androidTest.apk"))
    instrumentation()
    record("PASS instrumentation checks for provider registration, storage, interrupted state, privacy and account isolation")

    owner = account("Widget Fixture A")
    other = account("Widget Fixture B")
    owner_key = key(owner)
    other_key = key(other)
    gateway = start_gateway()
    launcher_issues = []
    launcher_widget(False)
    assert find(named("Add expense"))
    assert not find(named("Add income"))
    save_screenshot("widget-compact")
    record("PASS compact native widget on the launcher")

    def verify_launcher(description, action):
        try:
            action()
            record("PASS " + description)
            return True
        except AssertionError as failure:
            launcher_issues.append(description)
            record(f"FAIL {description} ({failure})")
            return False

    def expand():
        launcher_widget(True)
        save_screenshot("widget-expanded-unpaired")
    expanded = verify_launcher("expanded native widget exposes both launcher actions", expand)
    pair(owner, owner_key)
    record("PASS paired the Android app through its actual UI")
    if expanded:
        def privacy():
            assert go_to_widgets(named("Add income")), "Expanded widget was not found after pairing"
            try:
                wait_until("Expected hidden amounts", lambda: find(contains("Amounts hidden")))
            except AssertionError:
                save_screenshot("widget-after-pairing")
                raise
            save_screenshot("widget-expanded-private")
            open_main()
            tap(scroll_to(contains("Hide financial amounts"), "Privacy switch absent"))
            assert go_to_widgets(named("Add income")), "Expanded widget not found after privacy toggle"
            wait_until("Expected visible wallet totals", lambda: find(contains("Today ·")), 40)
            save_screenshot("widget-expanded")
        verify_launcher("widget privacy defaults and toggle", privacy)

        def add_income():
            income = go_to_widgets(named("Add income"))
            assert income, "Expanded income action absent"
            tap(income)
            wait_until("Income action did not launch Quick Add", lambda: find(named("Quick Add")))
            assert find(named("Income")), "Quick Add did not select Income"
            tap(wait_until("Cancel action absent", lambda: find(named("Cancel"))))
        verify_launcher("Add Income launcher action", add_income)

    gateway.shutdown()
    gateway.server_close()
    expense = go_to_widgets(named("Add expense"))
    assert expense, "Expense action absent"
    tap(expense)
    wait_until("Expense form did not open", lambda: find(named("Quick Add")))
    assert find(named("Expense"))
    amount = wait_until("Amount field absent", lambda: find(lambda node: node.get("class") == "android.widget.EditText"))
    type_text(amount, "137.42")
    if "mInputShown=true" in shell("dumpsys", "input_method"):
        shell("input", "keyevent", "KEYCODE_BACK")
    save_screenshot("quick-add-expense")
    tap(scroll_to(named("Save", "Save transaction"), "Save action absent"))
    if expanded:
        def pending_indicator():
            assert go_to_widgets(named("Add income")), "Expanded widget not found after offline save"
            wait_until("Expected one unsynced draft", lambda: find(contains("1 unsynced")), 30)
            save_screenshot("widget-pending-sync")
        verify_launcher("widget shows one unsynced draft", pending_indicator)
    open_status()
    wait_until("Offline draft not visible", lambda: find(contains("137.42")))
    assert not rows(owner)
    record("PASS offline expense persisted locally and no transaction reached the backend")

    before = shell("cat", "/proc/sys/kernel/random/boot_id").strip()
    adb("reboot")
    adb("wait-for-device", timeout=150)
    wait_until("Android did not finish rebooting", lambda: shell("getprop", "sys.boot_completed").strip() == "1" and
               shell("cat", "/proc/sys/kernel/random/boot_id").strip() != before, 150)
    shell("input", "keyevent", "KEYCODE_WAKEUP")
    shell("wm", "dismiss-keyguard")
    open_status()
    wait_until("Offline draft did not survive the Android reboot", lambda: find(contains("137.42")), 30)
    assert not rows(owner)
    save_screenshot("draft-after-reboot")
    record("PASS draft survived a reboot with backend still unreachable")

    http("/payments/devices/" + owner_key["id"], token=owner["token"], method="DELETE", status=204)
    gateway = start_gateway()
    wait_until("Revoked device was not rejected", lambda: http("/payments/device/session",
               token=owner_key["token"], status=401) is not None, 10)
    # Force a manual retry through the ordinary UI if the worker has not observed revocation yet.
    retry = find(named("Retry sync"))
    if retry:
        tap(retry)
    wait_until("Phone did not mark the draft authentication-required", lambda: find(contains("Authentication required")), 150)
    assert not rows(owner)
    record("PASS revoked credential preserved the queued draft and prevented upload")

    pair(other, other_key)
    open_status()
    wait_until("Other account did not have an isolated empty queue", lambda: find(contains("No entries for the current")))
    assert not rows(other) and not rows(owner)
    record("PASS wrong-account pairing did not see or upload the original draft")
    open_main()
    tap(scroll_to(contains("Disconnect and clear"), "Disconnect action absent"))
    tap(wait_until("Disconnect confirmation missing", lambda: find(named("Disconnect"))))
    pair(owner, key(owner))
    wait_until("Draft did not sync after re-pairing the original account", lambda: len(rows(owner)) == 1, 180)
    open_status()
    wait_until("Queue did not acknowledge the synchronized draft", lambda: find(named("Synchronized")), 60)
    row = rows(owner)[0]
    assert row["amountMinor"] == 13742 and row["source"] == "widget" and not rows(other)
    save_screenshot("draft-synchronized")
    record("PASS restored sync created exactly one widget expense for the original account")

    env = {**os.environ, "WALLET_SMOKE_TOKEN": owner["token"], "WALLET_SMOKE_OWNER": owner["user"]["_id"],
           "WALLET_SMOKE_OUTPUT": str(OUTPUT)}
    subprocess.run(["node", str(ROOT / "tests/android-emulator-ledger.cjs")], env=env, check=True, timeout=90)
    record("PASS MongoDB row count and web dashboard both reconciled to the same ₹137.42 expense")
    if launcher_issues:
        raise AssertionError("Launcher verification failed: " + ", ".join(launcher_issues))


if __name__ == "__main__":
    try:
        main()
    except Exception as failure:
        record("FAILED " + str(failure))
        raise
