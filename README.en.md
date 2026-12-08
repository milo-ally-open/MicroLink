# MicroLink

<p align="center"><img src="src/renderer/src/assets/app-icon-rounded.png" alt="MicroLink logo" width="112"></p>
<p align="center"><strong>A desktop workspace for the ACP Harnesses and Agents you choose.</strong></p>
<p align="center"><a href="README.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.en.md">English</a></p>
<p align="center"><a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-blue.svg" alt="Apache License 2.0"></a> <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-informational" alt="Windows, macOS, Linux"></p>

MicroLink is a local Electron desktop application for organizing workspaces, chats, and configurable Agents. It acts as an ACP client and connects to external Harness services. Codex and DeepSeek Harness are included as connection profiles; install and configure their ACP services separately. The interface supports Simplified Chinese, Japanese, and English.

## Features

- Organize local project folders and multiple chats in workspaces.
- Configure Agent instances under each Harness, including models, instructions, avatars, Tools, MCP, Skills, and Plugins.
- Select workspace members for a chat and address a specific Agent with `@`.
- Send and receive directed Agent collaboration messages through local MCP tools.
- Attach images and files, preview supported formats, and pass workspace paths to Agents.
- Browse Harness capability inventories and distinguish read-only capabilities from configurable ones.
- Review live account usage where supported by a Harness adapter.
- Keep workspace, chat, profile, language, and Agent configuration in a local SQLite database.

## Development

Requirements: Node.js 24.22.3+, 26.13.1+, or a later supported major version. Install dependencies and start the development app on the target operating system:

```sh
npm ci
npm run dev
```

Common checks:

```sh
npm run typecheck
npm run test:architecture
npm run build
```

Windows PowerShell 5.1 users can use `npm.cmd` if script execution blocks `npm.ps1`.

## Build installers

Build on a native host for each target platform:

```sh
npm run package:win    # Windows x64 NSIS installer → release/win/
npm run package:mac    # macOS DMG → release/mac/
npm run package:linux  # Linux AppImage and DEB → release/linux/
```

The Windows packaging script pins and verifies its build Node runtime and runs packaging smoke checks. macOS signing/notarization depends on certificates configured on the build host. See [the runbook](docs/RUNBOOK.md), [platform compatibility](docs/PLATFORM-COMPATIBILITY.md), and [architecture](docs/ARCHITECTURE.md).

## Local data and privacy

Development state defaults to `.dev-microlink-data/`; packaged data is stored under the operating system's user data directory in `MicroLink/`. Harnesses and their credentials remain under their configured local application homes. Chat attachments are copied to `.microlink/attachments/` within a linked workspace and are not removed when the application database is reset. Do not commit credentials, real chat history, workspace attachments, local databases, or machine-specific paths.

## License and marks

MicroLink source code is licensed under the [Apache License 2.0](LICENSE). The license does not grant rights to use the MicroLink name or logo as a trademark. Third-party provider marks and dependencies remain subject to their respective terms; provider mark sources are listed in [`provider-brand-sources.md`](src/renderer/src/assets/provider-brand-sources.md).

## Security

Do not include API keys, authentication data, real conversations, workspace attachments, or personal filesystem paths in issues or screenshots. Report security issues privately to the repository maintainers.
