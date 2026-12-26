# FocusStream

**Start or stop a Discord stream without leaving your game.** Share the focused application or a saved monitor with one Stream Deck button or a global keyboard shortcut.

> [!WARNING]
> **Public beta. This is an unofficial Discord client modification.** FocusStream uses a custom Vencord build. [Discord's Terms of Service](https://discord.com/terms) prohibit unauthorized client modifications. Using this software may put your account at risk, including suspension or termination.
>
> **One press starts sharing without confirmation.** The screen shortcut shares the entire selected monitor, including notifications. Check the target and audio settings before use. If the indicator looks wrong, check Discord directly and use **Stop Streaming**.
>
> Discord updates can break the integration. Compatibility, fixes and ongoing support are not guaranteed. [Recovery and rollback instructions](docs/UPDATES.txt) are included in the Windows ZIP.

[Download FocusStream for Windows](https://github.com/Josh6667/FocusStream/raw/refs/heads/main/downloads/FocusStream-Windows.zip) · [Download the Stream Deck plugin](https://github.com/Josh6667/FocusStream/raw/refs/heads/main/downloads/com.local.focusstream.streamDeckPlugin) · [SHA-256 checksums](downloads/SHA256SUMS.txt)

## How FocusStream started

**OpenAI Codex developed FocusStream** on top of the open-source Vencord project.

FocusStream began as a single Stream Deck button for sharing the game in focus. FocusStream checks the active window, starts sharing it without opening a picker, and shows the live status on the key.

A second action added whole-monitor sharing. Global keyboard shortcuts came next, bringing both actions to anyone with a keyboard. For example, you can bind F15 to the focused window and F16 to a saved monitor.

| Action | Default shortcut | Stream Deck |
| --- | --- | --- |
| Share the focused window | Ctrl + Alt + W | Toggle Focus Stream |
| Share a saved monitor | Ctrl + Alt + S | Toggle Selected Screen |
| Stop your current share | Either shortcut | Either key |

**Sharing starts without a picker or confirmation.** The window action checks the foreground handle and process twice and rejects ambiguous matches. It never substitutes a monitor. The screen action shares the whole saved display, including notifications. It stays disabled until you select a monitor. Either action can stop a manually started stream.

## Install on Windows

1. Download **FocusStream-Windows.zip** using the first link above. The GitHub source archive is for developers. Use Windows 10 or 11 x64, Discord desktop and Node.js 24. Extract the whole ZIP to a permanent folder.
2. Back up existing Vencord settings. Quit Discord from its tray icon. Open PowerShell inside the extracted folder containing dist and scripts. Run the following command to download the upstream Vencord installer and point Discord to this custom build.

       & "C:\Program Files\nodejs\node.exe" .\scripts\runInstaller.mjs -- --install

3. Reopen Discord. In **Settings > Vencord > Plugins**, enable **FocusStream**. Open its settings to set quality, audio and shortcuts. Try F15 and F16 if your keyboard can send them. Select and save a monitor before using screen mode.
4. Optional Stream Deck support requires the same Windows build. Install **com.local.focusstream.streamDeckPlugin** using the second link above and drag the desired actions onto keys. The plugin requires Stream Deck 7.1 or later.
5. Join a private voice channel and try the window key with a blank Notepad document. Check the preview, press again to stop, then test the monitor separately with sensitive content hidden.

[Full installation and removal instructions](docs/READ-ME-FIRST.txt) · [Updates and rollback](docs/UPDATES.txt)

## Using the Stream Deck

The window action shows READY in a voice channel and LIVE while streaming. The monitor action is marked SCREEN. If the key and Discord disagree, a press refreshes the status first. Stop an existing stream before switching sources.

| Key display | What to check |
| --- | --- |
| OFFLINE | Is Discord running with FocusStream enabled? |
| NO VOICE | Join a voice channel or private call. |
| NO APP | Focus the app you want to share. Discord, the desktop and Stream Deck are excluded. |
| ERROR | Check streaming permissions, window availability and the saved monitor. |
| STARTING or STOPPING | Wait for Discord to confirm the change. |

## Compatibility and privacy

This is an unofficial Vencord user plugin. It relies on private Discord APIs that can change. It targets standard server voice channels and private calls. Stage channels are excluded. Quality requests range from 480p to 1440p and 15 to 60 fps, subject to Discord account and client support. Quality changes can affect Discord's saved preferences.

The Windows helper uses RegisterHotKey for selected shortcuts. The broker accepts requests on a local named pipe restricted to your Windows account. Other processes under that account can request toggles. Install only on a trusted machine. A last-instant focus change after verification remains possible. An offline key cannot confirm that sharing stopped. Check Discord directly if unsure.

## Build and test

Use Windows x64 with Git, Node.js 24, npm, Windows tar and the .NET Framework 4.8 C# compiler. Use a short writable path. Run these commands from the repository root in PowerShell.

    npm.cmd ci --ignore-scripts
    node build.cjs
    node build.cjs test

The build fetches [Vencord at a pinned revision](https://github.com/Vendicated/Vencord/tree/39263b01c71bc93d0c31dab5df4d28dfc99f29aa), installs locked dependencies, compiles helpers, embeds their hashes, builds and type-checks the client, and packs both installers. It does not install or launch Discord. Edit vencord-plugin, not the generated Vencord directory. The tested ZIP in downloads/ includes its own source and rebuild instructions. For automated builds, use this repository.

Tests exercise key logic, simulated Discord actions, a separate test pipe and a simulated Stream Deck host. They do not guarantee compatibility with the latest Discord client. Before publishing, test both actions on a private call and verify a failed window match never starts a screen share.

## Publish a release

Run the build and tests above. Attach the three files in release/ to a GitHub Release. Include the Windows ZIP even for Stream Deck users. The ZIP contains the required client, helpers, installation guide and corresponding source. Update downloads/ and its checksums together after testing. Keep generated directories and personal Discord data out of Git.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). Built on [Vencord](https://github.com/Vendicated/Vencord). This project is independent of Discord, Elgato and the Vencord team.
