const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");

process.chdir(__dirname);
const revision = "39263b01c71bc93d0c31dab5df4d28dfc99f29aa";
const upstream = "https://github.com/Vendicated/Vencord.git";
const plugin = "Vencord/src/userplugins/focusStream";
const deck = "streamdeck/com.local.focusstream.sdPlugin";
const dist = "Vencord/dist";
const client = "FocusStream-Windows.zip";
const action = "com.local.focusstream.streamDeckPlugin";
const sha = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const run = (exe, args, cwd = ".") => execFileSync(exe, args, { cwd, stdio: "inherit" });
const node = (...args) => run(process.execPath, args);
const git = (...args) => run("git", ["-C", "Vencord", ...args]);
const mkdir = dir => fs.mkdirSync(dir, { recursive: true });

function compile(main, output, ...sources) {
    const compiler = path.join(process.env.WINDIR, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
    const input = sources.map(s => path.resolve(s));
    run(compiler, ["/nologo", "/r:System.Web.Extensions.dll", "/main:" + main, "/out:" + path.resolve(output), ...input]);
}

function prepare() {
    if (!fs.existsSync("Vencord/.git")) {
        assert(!fs.existsSync("Vencord"), "Move the existing Vencord folder before building");
        run("git", ["init", "Vencord"]);
        git("fetch", "--depth", "1", upstream, revision);
        git("checkout", "--detach", "FETCH_HEAD");
    }
    const head = execFileSync("git", ["-C", "Vencord", "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    assert.equal(head, revision, "Unexpected upstream checkout");
    git("diff", "--exit-code", "HEAD");
    run(path.resolve("node_modules/@pnpm/exe.win32-x64/pnpm.exe"), ["install", "--frozen-lockfile"], "Vencord");
    mkdir("work");
    mkdir("release");
    mkdir(plugin);
    compile("FocusBroker", "work/FocusBroker2.exe", "streamdeck/Foreground.cs", "streamdeck/broker/FocusBroker.cs");
    compile("FocusKeys", "work/FocusKeys.exe", "streamdeck/Foreground.cs", "keyboard/FocusKeys.cs");
    compile("Foreground", deck + "/Foreground.exe", "streamdeck/Foreground.cs");
    compile("Foreground", deck + "/KeyForeground.exe", "streamdeck/KeyForeground.cs");
    for (const file of ["index.ts", "protocol.ts", "native.ts"]) {
        const text = fs.readFileSync("vencord-plugin/" + file, "utf8")
            .replace("__BROKER_SHA256__", sha("work/FocusBroker2.exe"))
            .replace("__KEYS_SHA256__", sha("work/FocusKeys.exe"));
        fs.writeFileSync(plugin + "/" + file, text);
    }
    process.env.VENCORD_HASH = revision.slice(0, 7);
    process.env.VENCORD_REMOTE = "Vendicated/Vencord";
    run(process.execPath, ["--require=./scripts/suppressExperimentalWarnings.js", "scripts/build/build.mjs"], "Vencord");
    run(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit"], "Vencord");
    for (const exe of ["FocusBroker2.exe", "FocusKeys.exe"]) {
        assert(fs.readFileSync(dist + "/patcher.js", "utf8").includes(sha("work/" + exe)));
        fs.copyFileSync("work/" + exe, dist + "/" + exe);
    }
}

function pack() {
    node("node_modules/@elgato/cli/bin/streamdeck.mjs", "pack", deck, "--output", "release", "--force");
    const temp = fs.mkdtempSync("work/package-");
    const dir = temp + "/FocusStream-Windows";
    function put(source, name = source) {
        mkdir(path.dirname(dir + "/" + name));
        fs.copyFileSync(source, dir + "/" + name);
    }
    for (const file of ["FocusBroker2.exe", "FocusKeys.exe", "patcher.js", "renderer.js", "preload.js",
        "renderer.css", "patcher.js.LEGAL.txt", "renderer.js.LEGAL.txt"]) put(dist + "/" + file, "dist/" + file);
    for (const file of ["runInstaller.mjs", "checkNodeVersion.js"]) put("Vencord/scripts/" + file, "scripts/" + file);
    for (const file of ["UPDATES.txt", "READ-ME-FIRST.txt"]) put("docs/" + file, file);
    put("LICENSE");
    // Ship corresponding source without local caches or installer state.
    for (const file of ["build.cjs", "package.json", "package-lock.json", "README.md", "bridge-test.cjs",
        "keyboard/FocusKeys.cs", "keyboard/KeyTests.cs", "keyboard/check-bindings.cjs",
        "streamdeck/Foreground.cs", "streamdeck/KeyForeground.cs", "streamdeck/broker/FocusBroker.cs",
        "streamdeck/broker/test.cjs", "streamdeck/host-test.cjs", "streamdeck/test.cjs",
        "docs/READ-ME-FIRST.txt", "docs/UPDATES.txt", "LICENSE",
        "vencord-plugin/index.ts", "vencord-plugin/native.ts", "vencord-plugin/protocol.ts"]) put(file, "source/" + file);
    for (const file of ["manifest.json","plugin.js","action.svg","key.svg","screen.svg","plugin.png","plugin@2x.png"])
        put(deck + "/" + file, "source/" + deck + "/" + file);
    git("archive", "--format=zip", "-o", path.resolve(dir + "/source/Vencord.zip"), revision);
    run("tar.exe", ["-a", "-cf", "release/" + client, "-C", temp, "FocusStream-Windows"]);
    fs.writeFileSync("release/SHA256SUMS.txt", [client, action].map(f => sha("release/" + f) + "  " + f + "\n").join(""));
}

function test() {
    compile("KeyTests", "work/KeyTests.exe", "streamdeck/Foreground.cs", "keyboard/FocusKeys.cs", "keyboard/KeyTests.cs");
    run(path.resolve("work/KeyTests.exe"), []);
    node("streamdeck/test.cjs");
    node("bridge-test.cjs", "--mock");
    node("streamdeck/broker/test.cjs");
    node("streamdeck/host-test.cjs");
}
if (process.argv[2] === "test") test();
else { prepare(); pack(); }
