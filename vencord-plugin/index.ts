import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import { findAll } from "@webpack";
import { React, useState, useEffect, ApplicationStreamingStore, ChannelStore, PermissionsBits, PermissionStore, SelectedChannelStore, UserStore, VoiceStateStore } from "@webpack/common";

import type { Job, State } from "./protocol";

const native = VencordNative.pluginHelpers.FocusStream as PluginNative<typeof import("./native")>;
function shortcut(description: string, initial: string) {
    const choices = ["off",
        ...Array.from({ length: 12 }, (_, i) => "F" + (13 + i)),
        "Pause", "ScrollLock", "Insert",
        ...Array.from({ length: 11 }, (_, i) => "F" + (1 + i)),
        ...["Ctrl+Alt+", "Ctrl+Shift+"].flatMap(prefix =>
        Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", letter => prefix + letter))];
    return {
        type: OptionType.SELECT as const, description,
        options: choices.map(value => ({ value, label: value === "off" ? "Disabled" : value, default: value === initial }))
    };
}
const settings = definePluginSettings({
    windowKey: shortcut("Global shortcut for the focused window", "Ctrl+Alt+W"),
    screenKey: shortcut("Global shortcut for the saved monitor (requires a selection below)", "Ctrl+Alt+S"),
    registration: {
        type: OptionType.COMPONENT,
        component() {
            const [text, setText] = useState("Checking keyboard shortcuts");
            useEffect(() => {
                let active = true;
                const update = () => native.keyStatus().then(s => { if (active) setText(s); })
                    .catch(() => { if (active) setText("Enable FocusStream to register shortcuts"); });
                update();
                const timer = setInterval(update, 1500);
                return () => { active = false; clearInterval(timer); };
            }, []);
            return React.createElement("div", { style: { color: "var(--text-normal)" } }, text);
        }
    },
    monitor: {
        type: OptionType.COMPONENT, default: "",
        component({ setValue }) {
            const [list, setList] = useState<{ key: string; label: string; }[]>([]);
            const [selected, choose] = useState<string>(settings.store.monitor || "");
            useEffect(() => { native.sources("screen").then(setList).catch(() => setList([])); }, []);
            return React.createElement("label", { style: { color: "var(--text-normal)" } },
                "Screen key only - shares the entire selected monitor",
                React.createElement("select", {
                    style: { display: "block", width: "100%", padding: 8, marginTop: 8, background: "#242633", color: "white" },
                    value: list.some(m => m.key === selected) ? selected : "",
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { choose(e.target.value); setValue(e.target.value); }
                }, React.createElement("option", { value: "" }, list.length ? "Disabled - select a monitor" : "Enable FocusStream to load displays"),
                ...list.map(m => React.createElement("option", { key: m.key, value: m.key }, m.label))));
        }
    },
    resolution: {
        type: OptionType.SELECT, description: "Stream resolution (subject to Discord account limits)",
        options: [{ label: "480p", value: 480 }, { label: "720p", value: 720, default: true }, { label: "1080p", value: 1080 }, { label: "1440p", value: 1440 }]
    },
    fps: {
        type: OptionType.SELECT, description: "Frames per second",
        options: [{ label: "15", value: 15 }, { label: "30", value: 30, default: true }, { label: "60", value: 60 }]
    },
    sound: { type: OptionType.BOOLEAN, description: "Include window audio", default: true }
});

function resolveActions() {
    const matches = new Set(findAll(m => {
        if (!m || typeof m !== "object") return false;
        try {
            return Object.values(m).some(f => typeof f === "function" && Function.prototype.toString.call(f).includes('type:"STREAM_START",streamType:'));
        } catch { return false; }
    }, { topLevelOnly: true }));
    if (matches.size !== 1) throw Error("Ambiguous stream module");
    const functions = [...new Set(Object.values([...matches][0]))].filter((f): f is Function => typeof f === "function");
    function one(...markers: string[]) {
        const found = functions.filter(f => markers.every(marker => Function.prototype.toString.call(f).includes(marker)));
        if (found.length !== 1) throw Error("Unsupported Discord action");
        return found[0];
    }
    return {
        start: one('type:"STREAM_START",streamType:', "appContext:", "channelId:"),
        quality: one('type:"STREAM_UPDATE_SETTINGS"', "soundshareEnabled", "frameRate"),
        stop: one(".getCurrentUserActiveStream()", "arguments.length", "arguments[0]", "&&")
    };
}

function selectWindow(sources: { id: string; }[], hwnd: string) {
    if (!Array.isArray(sources) || !/^[1-9]\d*$/.test(hwnd)) throw Error("Bad window");
    const ids = sources.map(s => {
        if (typeof s.id !== "string" || !/^window:\d+(?::\d+)?$/.test(s.id)) throw Error("Unexpected source");
        return s.id;
    }).filter(id => id.split(":")[1] === hwnd);
    if (ids.length !== 1) throw Error("No unique window");
    return ids[0];
}

let actions: ReturnType<typeof resolveActions> | undefined;
let generation = 0;
let pending: { state: "starting" | "stopping"; until: number; } | undefined;
function status(): State {
    const channel = SelectedChannelStore.getVoiceChannelId();
    if (!channel) { pending = undefined; return "disconnected"; }
    const stream = ApplicationStreamingStore.getCurrentUserActiveStream() as unknown as
        { ownerId: string; channelId: string; state: string; } | null;
    if (stream && (stream.ownerId !== UserStore.getCurrentUser().id || stream.channelId !== channel)) return "error";
    if (pending && Date.now() < pending.until) {
        if (pending.state === "starting" && !stream) return "starting";
        if (pending.state === "stopping" && stream) return "stopping";
    }
    pending = undefined;
    if (stream === null) return "idle";
    switch (stream?.state) {
        case "ACTIVE": case "PAUSED": return "live";
        case "CONNECTING": case "RECONNECTING": return "starting";
        case "ENDED": return "idle";
        default: return "error";
    }
}
function eligible(channelId: string) {
    const channel = ChannelStore.getChannel(channelId);
    const user = UserStore.getCurrentUser();
    return channel && status() === "idle" && SelectedChannelStore.getVoiceChannelId() === channelId
        && VoiceStateStore.getVoiceStateForUser(user.id)?.channelId === channelId
        && ([1, 3].includes(channel.type) || (channel.type === 2 && channel.guild_id
            && PermissionStore.can(PermissionsBits.STREAM, channel)));
}

async function handle({ id, request }: Job, token: number): Promise<State> {
    const state = status();
    if (request.op === "status") return state;
    const api = actions ??= resolveActions();
    if (request.op === "stop") {
        if (state !== "live" || status() !== "live") return "error";
        api.stop(false);
        pending = { state: "stopping", until: Date.now() + 4000 };
        return "stopping";
    }
    if ((request.op !== "start" && request.op !== "screen") || state !== "idle") return "error";
    const channelId = SelectedChannelStore.getVoiceChannelId();
    const fresh = () => token === generation && Date.now() >= request.at && Date.now() - request.at <= 1500;
    if (!channelId || !fresh() || !eligible(channelId) || !await native.verify(id) || !fresh()) return "error";
    const screenKey = request.op === "screen";
    const monitor = settings.store.monitor;
    if (screenKey && !monitor) return "error";
    const sources = await Promise.race([
        native.sources(screenKey ? "screen" : "window"),
        new Promise<never>((_, reject) => setTimeout(() => reject(Error("Window enumeration timed out")), 1200))
    ]);
    let sourceId: string;
    if (request.op === "screen") {
        const matches = sources.filter(s => s.key === monitor && /^screen:\d+:\d+$/.test(s.id));
        if (matches.length !== 1 || settings.store.monitor !== monitor) return "error";
        sourceId = matches[0].id;
    } else sourceId = selectWindow(sources, request.hwnd);
    if (!fresh() || !eligible(channelId)) return "error";
    const { resolution, fps, sound } = settings.store;
    if (![480,720,1080,1440].includes(resolution) || ![15,30,60].includes(fps) || typeof sound !== "boolean") return "error";

    if (!await native.verify(id) || !fresh() || !eligible(channelId)) return "error";
    if (screenKey && settings.store.monitor !== monitor) return "error";
    api.quality({ preset: 3, resolution, frameRate: fps, soundshareEnabled: sound });
    if (!fresh() || !eligible(channelId)) return "error";
    api.start(ChannelStore.getChannel(channelId).getGuildId(), channelId, { sourceId, sound });
    pending = { state: "starting", until: Date.now() + 4000 };
    return "starting";
}

async function run(token: number) {
    while (generation === token) {
        try {
            await native.open();
            while (generation === token) {
                const { windowKey, screenKey, monitor } = settings.store;
                const job = await native.next(windowKey, monitor ? screenKey : "off");
                if (!job || generation !== token) continue;
                let state: State = "error";
                try { state = await handle(job, token); }
                catch (error) { console.warn("[FocusStream] Rejected", error); }
                if (generation === token) await native.complete(job.id, state);
            }
        } catch (error) {
            if (generation !== token) return;
            console.warn("[FocusStream] Bridge unavailable", error);
            await new Promise(resolve => setTimeout(resolve, 3000));
        }
    }
}

export default definePlugin({
    name: "FocusStream",
    description: "Toggle a focused window or a saved monitor with global shortcuts or a Stream Deck.",
    authors: [{ name: "Focus Stream", id: 0n }],
    settings,
    start() { if (native) void run(++generation); },
    stop() {
        generation++;
        pending = actions = undefined;
        void native?.close().catch(() => {});
    }
});
