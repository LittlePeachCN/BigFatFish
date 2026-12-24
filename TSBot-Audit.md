# 大肥鱼 v0.18.0-alpha.1 接入核查

对照 [NeteaseTSBot 源码](https://github.com/yichen11818/NeteaseTSBot/tree/1476fea123df4c622bf08a7eaed83f2904294bb0)。供应商是否使用同一分支、是否开放 API 尚未确认。

## 本机验证

音乐中心 → TSBot 检查。仅点击后 GET http://127.0.0.1:8080/openapi.json。端口可改，独立后端通常用 8009。不会跟随重定向、携带账号或发送播放请求。超时 3.5 秒，响应上限 2 MiB。401/403 表示文档受限。404 或 HTML 可能是端口或路径不对。多服务器代理前缀不在本次检查范围。

在大肥鱼目录可运行 node tsbot-check.mjs 8080，或 node tsbot-check.mjs --source "上游源码根目录"。离线检查只扫描 backend/main.py 中直接声明的路由。退出码 0 表示方法和路径齐全，2 表示缺项，1 表示检查失败。9/9 不能证明账号可用、已连入 TS 或有声音。

## 源码结果

backend/main.py 第 9858 行起的外部路由与 docs-site/api/external-api.md 示例存在差异。此提交实测静态匹配 9/9。

| 方法 | 路径 | 后续接入用途 |
| --- | --- | --- |
| GET | /external/status | 当前状态及最多十条待播预览 |
| GET | /external/queue | 完整待播队列 |
| POST | /external/queue | 传 source=netease 和字符串 song_id，play_now 默认 false |
| POST | /external/player/action | play、pause、stop、next、previous、skip |
| POST | /external/player/shuffle | 随机播放 |
| POST | /external/player/repeat | 循环模式 |
| PUT | /external/player/volume | 音量 |
| GET | /external/search | 搜索 |
| GET | /external/history | 历史 |

避免照搬示例中的 /external/play 和 /external/control。只传关键词时，上游可能取搜索首项。建议保留大肥鱼选曲结果，按 ID 入队，分别记录已入队和正在播放。写请求超时后先查队列，防止重复点播。

## 依赖与部署判断

- backend/requirements.txt 包含 FastAPI 0.115.6、Uvicorn 0.30.6、SQLAlchemy 2.0.36、gRPC 1.66.2 等。voice-service/Cargo.toml 使用 Rust 2021、Tokio、tonic、audiopus 和本地修订的 tsclientlib、tsproto。单独复制 Rust 子目录不能满足这些路径依赖。
- 按 docs-site/guide/windows-portable.md，Windows x64 full 包含 Python 3.11、FFmpeg、语音服务、Web 控制台、Node 22 及网易云服务，轻量包需另配网易云服务。建议下一阶段先在隔离目录验证 full 包，限制控制台监听范围，配置独立 Token。账号登录与 API 授权分开验证。
- 保留大肥鱼的语音、问答和选曲，用独立播放进程承载音乐。初期预计仍有两个 TS 身份，需排除播放端的语音输入。单身份混音需另行验证。切换时每条请求只交给一个播放端。
- 上游根 LICENSE 为 MIT，后续分发时保留声明并另查各依赖许可。本包未捆绑上游程序。此次未启动上游、登录网易云或连接频道。
