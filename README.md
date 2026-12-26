# DeepSpeak（原大肥鱼 / formerly BigFatFish）

## 测试版本 / Pre-release — v1.1.0 Beta.1 R1

**紧急唤醒修复 / Wake-word hotfix**：默认唤醒词仍为「大肥鱼」，现在可在「连接与唤醒 → 语音检测」自定义 2–5 个普通话汉字；保存后停止并重启助手。首页显示当前唤醒词，正式连接时默认在频道提示一次（可关闭），仅测唤醒模式不会发送提示。保留 15 秒指令窗口和提示音。

R1 adds a configurable Mandarin wake word (2–5 Chinese characters), defaulting to “大肥鱼”. Save and restart the assistant to apply it. The home screen shows the current phrase, and live connection announces it once by default (optional). Wake-only testing does not announce it. The existing 15-second window and chime remain.

- Windows x64 完整回归 390/390 通过，WPF 自检及隔离覆盖升级通过；真实麦克风与 TeamSpeak 频道联调待测。 / 390/390 regression tests, WPF self-check and isolated upgrade passed; live microphone and channel testing pending.
- QQ 音乐与酷狗仍仅支持授权本地清单，不支持在线曲库、在线登录或在线歌单。 / QQ Music and Kugou remain authorized local-file imports only.
- [R1 预发行 / Pre-release](https://github.com/LittlePeachCN/DeepSpeak/releases/tag/v1.1.0-beta.1-r1) · [原版 Beta.1](https://github.com/LittlePeachCN/DeepSpeak/releases/tag/v1.1.0-beta.1) · [稳定版本 / Stable v1.0.4](https://github.com/LittlePeachCN/DeepSpeak/releases/tag/v1.0.4)

## v1.1.0 Beta.1 — 多音源基础 / Multi-source Foundation

**DeepSpeak** 正式更名，继续内置 TSBot。本阶段是多音源基础架构，网易云在线播放保留；QQ 音乐与酷狗音乐仅支持用户已获授权的本地音频清单，**尚无在线曲库、在线登录或在线歌单支持**。

DeepSpeak introduces a source-aware playback foundation with integrated TSBot. NetEase playback remains supported; QQ Music and Kugou are local authorized-file imports only, not online catalogs or login integrations.

- 统一音源 ID、音源优先级、指定音源点歌和混合队列 / Provider-qualified IDs, priorities, explicit source requests and mixed queues.
- 保留原有多模型 TTS、语音唤醒词“大肥鱼”及用户数据路径；频道支持 @DeepSpeak 和旧称 / Existing TTS, wake word and data compatibility retained.
- Windows x64 封装回归 385/385 通过，WPF 自检通过；实际频道与在线接口仍需联调 / Packaging regression: 385/385, WPF self-check passed; live integration pending.
- [Beta.1 预发行 / Pre-release](https://github.com/LittlePeachCN/DeepSpeak/releases/tag/v1.1.0-beta.1) · [音源配置 / Music source setup](MUSIC-SOURCES.md) · [稳定版本 / Stable v1.0.4](https://github.com/LittlePeachCN/DeepSpeak/releases/tag/v1.0.4)

## 稳定版本 / Stable release — v1.0.4

本次更新聚焦 **独立语音合成与多成员自定义音色**。大肥鱼自己的语音仍可使用 DeepSeek Stella / Tide，指定 TeamSpeak UID 的频道代读则可分别绑定千问、火山引擎或 DeepSeek 音色。

This release introduces independent assistant and per-member text-to-speech voices. Keep the assistant on DeepSeek Stella / Tide while assigning Qwen, Volcengine or DeepSeek voices to individual TeamSpeak UIDs.

- **多音色档案 / Voice profiles** — 最多 100 个，每个独立选择模型和音色 ID，同一平台共用账户凭据。 Up to 100 named profiles with separate model and voice IDs and shared provider credentials.
- **千问 / Qwen** — 预置 qwen-audio-3.0-tts-plus、qwen-audio-3.1-tts-plus、qwen-audio-3.1-tts-flash，允许输入兼容模型 ID。 Preset 3.0 Plus, 3.1 Plus and 3.1 Flash; compatible model IDs can be entered manually.
- **火山引擎 / Volcengine** — 支持 seed-icl-2.0、seed-tts-2.0、doubao-seed-tts-3.0。
- **配置与试听 / Configuration and preview** — 管理 → 语音合成创建档案并试听，再通过管理 → 语音代读给每个 UID 绑定音色。 Create and preview profiles under speech synthesis, then assign them by UID in the channel reader.
- **兼容与回退 / Compatibility and fallback** — 保留旧 UID 绑定和 !voice 1 / !voice 2；故障时仅当前合成回退 DeepSeek。 Credentials are stored locally with Windows encryption; existing UID bindings are retained and failed utterances fall back to DeepSeek.

请先征得成员同意并使用获授权的定制音色。自定义音色需匹配创建时的模型、地域及账户；正式运行仍需 DeepSeek Key。合成可能产生 API 费用。 / Obtain consent and use authorized voices. Custom voices must match their original model, region and account. A DeepSeek key remains required. API usage charges may apply.

[发行版下载 / Releases](https://github.com/LittlePeachCN/DeepSpeak/releases) · [完整更新日志 / Changelog](CHANGELOG.md)

完整构建请下载专用发行源码包，内含依赖和唤醒模型。 / For a full build, download the dedicated source package with bundled dependencies and wake-word models.

**内置 TSBot 的 TeamSpeak AI 语音点歌与频道助手。**  
**An AI-powered voice jukebox and channel assistant for TeamSpeak with integrated TSBot.**

[简体中文](#简体中文) · [English](#english) · [Releases](https://github.com/LittlePeachCN/DeepSpeak/releases)

## 简体中文

DeepSpeak 让你在 TeamSpeak 频道里用自然语言点歌、控制播放和与 AI 聊天。喊出默认唤醒词「大肥鱼」（R1 支持自定义），直接说出想听的歌曲或问题，无需切出游戏。

DeepSpeak 集成了 **TSBot**，将 TeamSpeak 机器人、语音交互和音乐播放整合到同一个应用中，而不只是向外部歌姬发送点歌指令。

### 主要功能

- **内置 TSBot** — 集成 TeamSpeak 机器人能力，配合独立的助手与音乐客户端。
- **语音点歌** — 本地唤醒结合 DeepSeek 自然语言理解。
- **智能选曲** — 匹配原唱、指定歌手和版本，参考歌曲热度与版本偏好。
- **内置网易云音乐播放器** — 单曲、歌单、队列、暂停、继续、切歌、插队与换版。
- **歌单管理** — 新歌单覆盖原播放列表，可语音指定歌单内歌曲优先播放。
- **AI 问答** — 频道语音回复、联网查询及共享对话上下文。
- **双客户端音频架构** — 音乐与助手语音分别输出，问答时无需主动暂停音乐。
- **稳定性与诊断** — 音频缓冲、播放状态、断线恢复与分类错误日志。

### 快速开始

1. 从 [Releases](https://github.com/LittlePeachCN/DeepSpeak/releases) 获取 Windows 发布包，按照包内说明安装或解压并启动。
2. 配置 TeamSpeak 服务器、目标频道及必要权限。
3. 填写自己的 DeepSeek API Key，使用内置音乐功能时按程序提示登录音乐服务。
4. 启动助手，在同一频道内使用唤醒词。

示例指令：

- 大肥鱼，帮我播放周杰伦的《晴天》。
- 大肥鱼，下一首。
- 大肥鱼，帮我播放歌单中的《海愿》。
- 大肥鱼，查一下明天的天气。

面向 Windows x64 和中文语音场景。独立音乐客户端需要额外频道席位及权限。云端功能需要网络和自己的 DeepSeek 凭据，调用可能产生费用。音乐播放受音源、账号权限和服务条款限制。请仅在有权使用的频道和音源上使用。

## English

DeepSpeak brings hands-free music requests and AI conversations to TeamSpeak. Say the default wake word “大肥鱼” (Dà féi yú; customizable in R1), then request a song, control playback or ask a question without leaving your game.

DeepSpeak integrates **TSBot**, bringing TeamSpeak bot functionality, voice interaction, and music playback together in one application rather than merely sending requests to an external music bot.

### Features

- **Integrated TSBot** — built-in TeamSpeak bot functionality with separate assistant and music clients.
- **Voice-controlled requests** with local wake-word detection and DeepSeek-powered language understanding.
- **Intelligent song matching** with artist, version, popularity and saved preference signals.
- **Built-in NetEase Cloud Music playback** supporting songs, playlists, queues, pause, resume, skip, play-next and version switching.
- **Playlist controls** to replace the current queue and prioritize a song from a playlist.
- **AI Q&A** with spoken channel replies, web-assisted answers and shared conversation context.
- **Separate TeamSpeak audio clients** for music and assistant speech without intentionally interrupting playback.
- **Playback diagnostics and resilience** with buffering, status monitoring, reconnect attempts and categorized errors.

### Getting started

1. Obtain the Windows package from [Releases](https://github.com/LittlePeachCN/DeepSpeak/releases). Follow the included instructions to install or extract and launch it.
2. Configure your TeamSpeak server, target channel and required permissions.
3. Enter your own DeepSeek API key. Sign in to the music service if using built-in playback.
4. Start the assistant and use the wake word in the same channel.

Designed for Windows x64, with Chinese as the primary voice interaction language. Separate music playback requires another channel slot and suitable permissions. Cloud features require network access and your own DeepSeek credentials; API charges may apply. Music availability depends on the provider, account permissions and applicable terms. Use the application only with authorized channels and audio.

## Feedback / 反馈

通过 [Issues](https://github.com/LittlePeachCN/DeepSpeak/issues) 报告问题，附上版本、复现步骤和脱敏日志。请勿公开 API Key、账号凭据、TS 密码、Cookie 或身份文件。

Report issues with the version, reproduction steps and redacted logs. Never publish API keys, login credentials, TeamSpeak passwords, cookies or identity files.

本项目与 TeamSpeak、DeepSeek、网易云音乐无官方关联。TSBot 等第三方组件以各自许可为准。  
This independent project is unaffiliated with TeamSpeak, DeepSeek or NetEase Cloud Music. Third-party components, including TSBot, remain subject to their respective licenses.


