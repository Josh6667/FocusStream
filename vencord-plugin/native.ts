import { spawn } from "child_process";
import { createHash } from "crypto";
import type { IpcMainInvokeEvent as Event } from "electron";
import { lstatSync, readFileSync, realpathSync } from "fs";
import { isAbsolute, join } from "path";
import { createInterface } from "readline";

import type { Job, State } from "./protocol";

const digest = "__BROKER_SHA256__";
let active: ReturnType<typeof session> | undefined;

function session(event: Event) {
    const owner = event.sender;
    const frame = event.senderFrame;
    const exe = join(__dirname, "FocusBroker2.exe");
    if (process.platform !== "win32" || !isAbsolute(exe) || !lstatSync(exe).isFile()
        || realpathSync.native(exe).toLowerCase() !== exe.toLowerCase()
        || createHash("sha256").update(readFileSync(exe)).digest("hex") !== digest)
        throw Error("FocusBroker integrity check failed");

    const child = spawn(exe, [], { windowsHide: true, shell: false });
    const lines = createInterface({ input: child.stdout });
    let keys: ReturnType<typeof spawn> | undefined;
    let bindings = "";
    let keyStatus = "Waiting for shortcuts";
    function configure(windowKey: string, screenKey: string) {
        const next = windowKey + "/" + screenKey;
        if (bindings === next) return;
        bindings = next;
        keys?.kill();
        keys = undefined;
        if (next === "off/off") { keyStatus = "Keyboard shortcuts disabled"; return; }
        if (![windowKey, screenKey].every(k => /^(off|F(?:[1-9]|1[013-9]|2[0-4])|Pause|ScrollLock|Insert|Ctrl\+(Alt|Shift)\+[A-Z])$/.test(k))) {
            keyStatus = "Invalid shortcut";
            return;
        }
        try {
            const path = join(__dirname, "FocusKeys.exe");
            if (!lstatSync(path).isFile() || realpathSync.native(path).toLowerCase() !== path.toLowerCase()
                || createHash("sha256").update(readFileSync(path)).digest("hex") !== "__KEYS_SHA256__")
                throw Error("FocusKeys integrity check failed");
            keyStatus = "Registering shortcuts";
            const helper = keys = spawn(path, [windowKey, screenKey], { windowsHide: true, shell: false });
            helper.stderr.resume();
            const lost = () => { if (keys === helper) keyStatus = "Shortcut helper unavailable"; };
            helper.on("error", lost);
            helper.on("exit", lost);
            createInterface({ input: helper.stdout }).on("line", line => {
                if (keys !== helper || !/^keys [01] [01]$/.test(line)) return;
                const [, w, s] = line.split(" ");
                const show = (key: string, ok: string) => key === "off" ? "disabled" : ok === "1" ? key : key + " unavailable";
                keyStatus = "Window " + show(windowKey, w) + " / Screen " + show(screenKey, s);
            });
        } catch { keyStatus = "Shortcut helper missing or changed"; }
    }
    let job: Job | undefined;
    let delivered = false, closed = false;
    let receive: ((value: Job | null) => void) | undefined;
    let checking: ((valid: boolean) => void) | undefined;
    let lease: NodeJS.Timeout;
    function renew() {
        clearTimeout(lease);
        lease = setTimeout(dispose, 5000);
    }
    function reset() {
        checking?.(false);
        checking = undefined;
        job = undefined;
        delivered = false;
    }
    function dispose() {
        if (closed) return;
        closed = true;
        clearTimeout(lease);
        reset();
        receive?.(null);
        lines.close();
        keys?.kill();
        child.kill();
        owner.removeListener("destroyed", dispose);
        owner.removeListener("did-navigate", dispose);
        owner.removeListener("render-process-gone", dispose);
        if (active?.dispose === dispose) active = undefined;
    }
    function send(message: object) {
        child.stdin.write(JSON.stringify(message) + "\n");
    }
    child.once("exit", dispose);
    child.on("error", dispose);
    child.stdin.on("error", dispose);
    child.stderr.resume();
    owner.once("destroyed", dispose);
    owner.once("did-navigate", dispose);
    owner.once("render-process-gone", dispose);
    renew();
    lines.on("line", line => {
        try {
            if (Buffer.byteLength(line) > 2048) return dispose();
            const m = JSON.parse(line);
            if (m.request && !job && typeof m.id === "string") {
                job = { id: m.id, request: m.request };
                receive?.(job);
            } else if (job && m.id === job.id) {
                if (m.cancel) reset();
                else if (typeof m.valid === "boolean") checking?.(m.valid);
            }
        } catch { dispose(); }
    });
    return {
        dispose,
        owns: (e: Event) => !closed && e.sender === owner && e.senderFrame === frame,
        status: () => keyStatus,
        next(windowKey: string, screenKey: string) {
            configure(windowKey, screenKey);
            renew();
            if (receive || delivered) throw Error("Already polling");
            return new Promise<Job | null>(resolve => {
                const timeout = setTimeout(() => receive?.(null), 1000);
                receive = value => {
                    clearTimeout(timeout);
                    receive = undefined;
                    delivered = !!value;
                    resolve(value);
                };
                if (job) receive(job);
            });
        },
        verify(id: string) {
            if (!delivered || job?.id !== id || (job.request.op !== "start" && job.request.op !== "screen") || checking) return false;
            return new Promise<boolean>(resolve => {
                const timeout = setTimeout(dispose, 500);
                checking = valid => {
                    clearTimeout(timeout);
                    checking = undefined;
                    resolve(valid);
                };
                send({ id, verify: true });
            });
        },
        complete(id: string, state: State) {
            if (!delivered || job?.id !== id) return;
            if (!["disconnected","idle","starting","live","stopping","error"].includes(state)) return dispose();
            send({ id, response: { v: 1, state, code: state === "error" ? "REJECTED" : undefined } });
            reset();
        }
    };
}

function current(e: Event) {
    if (!active?.owns(e)) throw Error("No active FocusStream session");
    return active;
}
export function open(e: Event) {
    const frame = e.senderFrame;
    if (!frame || frame !== e.sender.mainFrame || !/^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\//.test(frame.url))
        throw Error("Invalid Discord frame");
    if (active) current(e).dispose();
    active = session(e);
}
export function next(e: Event, windowKey = "off", screenKey = "off") { return current(e).next(windowKey, screenKey); }
export function keyStatus(e: Event) { return current(e).status(); }
export function verify(e: Event, id: string) { return current(e).verify(id); }
export function complete(e: Event, id: string, state: State) { current(e).complete(id, state); }
export function close(e: Event) { if (active?.owns(e)) active.dispose(); }


export async function sources(e: Event, kind: "screen" | "window") {
    current(e);
    if (kind !== "screen" && kind !== "window") throw Error("Invalid source type");
    const { desktopCapturer, screen } = require("electron") as typeof import("electron");
    const rows = await desktopCapturer.getSources({ types: [kind], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
    current(e);
    if (kind === "window") return rows.map(({ id }) => ({ id, label: "", key: "" }));
    const displays = screen.getAllDisplays();
    return rows.flatMap(row => {
        const display = displays.find(d => String(d.id) === row.display_id);
        if (!display || !/^screen:\d+:\d+$/.test(row.id)) return [];
        const { width, height, x, y } = display.bounds;
        const label = display.label || row.name;
        return [{ id: row.id, key: JSON.stringify([display.id, label, x, y, width, height]), label: row.name + " - " + label + " (" + width + " x " + height + ", " + x + ", " + y + ")" }];
    });
}
