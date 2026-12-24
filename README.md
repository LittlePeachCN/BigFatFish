# 大肥鱼 · BigFatFish

## 最新版本 / Latest release — v1.0.3

在 **管理 → 语音代读** 选择在线成员或填写 TeamSpeak UID，大肥鱼就能把他们的频道消息读给大家听。每人可以用 `!voice 1` 选择 Stella 女声，或用 `!voice 2` 选择 Tide 男声。代读支持独立音量、0.5–2 倍语速和本机试听，自动跳过私聊、@、常见网址和指令。

Select a member or enter a TeamSpeak UID under **管理 → 语音代读** to read their channel messages aloud. Members can switch voices with `!voice 1` (Stella) or `!voice 2` (Tide). Reading has separate volume, 0.5–2× speed and local preview. Private messages, mentions, common links and commands are skipped.

默认关闭。请先征得成员同意，代读文本会提交给 DeepSeek TTS 并产生 API 用量。  
Off by default. Get consent first. Eligible text is sent to DeepSeek TTS and incurs API usage.

[查看完整更新日志及下载 / Changelog and downloads](https://github.com/LittlePeachCN/BigFatFish/releases/tag/v1.0.3) · [完整源码 / Full release source](https://github.com/LittlePeachCN/BigFatFish/releases/download/v1.0.3/BigFatFish-1.0.3-source.zip)

完整构建请下载专用发行源码包，内含依赖和唤醒模型。 / For a full build, download the dedicated source package with bundled dependencies and wake-word models.

**内置 TSBot 的 TeamSpeak AI 语音点歌与频道助手。**  
**An AI-powered voice jukebox and channel assistant for TeamSpeak with integrated TSBot.**

[简体中文](#简体中文) · [English](#english) · [Releases](https://github.com/LittlePeachCN/BigFatFish/releases)

## 简体中文

大肥鱼让你在 TeamSpeak 频道里用自然语言点歌、控制播放和与 AI 聊天。喊出唤醒词「大肥鱼」，直接说出想听的歌曲或问题，无需切出游戏。

大肥鱼集成了 **TSBot**，将 TeamSpeak 机器人、语音交互和音乐播放整合到同一个应用中，而不只是向外部歌姬发送点歌指令。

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

1. 从 [Releases](https://github.com/LittlePeachCN/BigFatFish/releases) 获取 Windows 发布包，按照包内说明安装或解压并启动。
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

BigFatFish brings hands-free music requests and AI conversations to TeamSpeak. Say the wake word “大肥鱼” (Dà féi yú), then request a song, control playback or ask a question without leaving your game.

BigFatFish integrates **TSBot**, bringing TeamSpeak bot functionality, voice interaction, and music playback together in one application rather than merely sending requests to an external music bot.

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

1. Obtain the Windows package from [Releases](https://github.com/LittlePeachCN/BigFatFish/releases). Follow the included instructions to install or extract and launch it.
2. Configure your TeamSpeak server, target channel and required permissions.
3. Enter your own DeepSeek API key. Sign in to the music service if using built-in playback.
4. Start the assistant and use the wake word in the same channel.

Designed for Windows x64, with Chinese as the primary voice interaction language. Separate music playback requires another channel slot and suitable permissions. Cloud features require network access and your own DeepSeek credentials; API charges may apply. Music availability depends on the provider, account permissions and applicable terms. Use the application only with authorized channels and audio.

## Feedback / 反馈

通过 [Issues](https://github.com/LittlePeachCN/BigFatFish/issues) 报告问题，附上版本、复现步骤和脱敏日志。请勿公开 API Key、账号凭据、TS 密码、Cookie 或身份文件。

Report issues with the version, reproduction steps and redacted logs. Never publish API keys, login credentials, TeamSpeak passwords, cookies or identity files.

本项目与 TeamSpeak、DeepSeek、网易云音乐无官方关联。TSBot 等第三方组件以各自许可为准。  
This independent project is unaffiliated with TeamSpeak, DeepSeek or NetEase Cloud Music. Third-party components, including TSBot, remain subject to their respective licenses.

