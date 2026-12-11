<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <a href="README.ru.md">Русский</a> &nbsp;·&nbsp; <b>简体中文</b>
</p>

<h1 align="center">Ledge</h1>

<p align="center">
  <b>在 Windows 桌面上镜像并完整控制你的 iPhone 与 iPad —— 常驻屏幕边缘的实时 3D 桌面小组件。</b><br>
  无线版 <i>“iOS 的 scrcpy”</i> 与微软“手机连接 (Phone Link)”替代方案：鼠标点击触控、电脑键盘打字、音频实时回传 PC、3D 自由旋转、推入屏幕边缘自动收纳。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-555555" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/iOS%20%2F%20iPadOS-27%2B-555555" alt="iOS / iPadOS 27+">
  <a href="https://github.com/mansory66/ledge/releases/latest"><img src="https://img.shields.io/github/v/release/mansory66/ledge?color=2457e6&label=download" alt="Latest release"></a>
  <a href="https://github.com/mansory66/ledge/stargazers"><img src="https://img.shields.io/github/stars/mansory66/ledge?style=flat&color=e3b341" alt="GitHub Stars"></a>
  <img src="https://img.shields.io/badge/license-GPL--3.0-555555" alt="GPL-3.0">
</p>

<p align="center">
  <img src="docs/ledge.gif" width="420" alt="Ledge：Windows 11 桌面上的实时 3D iPhone 镜像与控制小组件">
</p>

<p align="center">
  <a href="https://github.com/mansory66/ledge/releases/latest/download/Ledge-Setup.exe"><b>下载 Windows 安装包 (Ledge-Setup.exe)</b></a>
  &nbsp;·&nbsp; 一键安装向导，首次有线配对后即可通过 Wi‑Fi 无线连接（无需 Mac、无需越狱、手机端零安装）
</p>

> **Ledge 基于 [teyboxv1](https://github.com/teyboxv1) 开发的开源项目 [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) 构建。**
> Pane 完成了最核心的底层工作：通过 `pymobiledevice3` 在 USB 或 Wi‑Fi 下实现免越狱、免 Mac、手机端免安装 App 的实时 HEVC 画面传输与触控/键盘/按键控制。
> Ledge 在此基础上带来了无边框 3D 桌面悬浮机身、Windows 原生 `AAC-ELD` 音频解码、GPU 多重采样缩放着色器以及一键式安装配对向导。如果你喜欢 Ledge，也请给 [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) 点一颗 ⭐！

---

## 核心特性

- **桌面上的真实 3D iPhone / iPad：** 无标题栏、无窗口边框，透明置顶并自动采集桌面壁纸色调进行环境光渲染。轮廓以外的鼠标点击直接穿透到桌面；支持随意拖拽、3D 旋转，并在你横置真机时自动同步旋转。
- **靠近自动滑出：** Ledge 会在局域网 Wi‑Fi 中自动发现已配对设备——手机靠近时从屏幕边缘滑出，离开网络后自动隐藏。
- **推入屏幕边缘收纳（释放相机与麦克风）：** 将机身推向屏幕边缘即可折叠成一条窄边，点击窄边随时滑出。收纳状态下会自动断开视频流隧道，确保手机正常锁屏、接听视频通话或使用相机。
- **Windows 原生同步声音（无需配置 AirPlay）：** 基于 FFmpeg / PyAV 在 Windows 本地直接解码隧道内的 `AAC-ELD` 48 kHz 立体声音频，音画同步，右键菜单可一键静音。
- **高帧率 GPU 渲染与 Wi‑Fi 帧平滑队列：** 解码后的 `VideoFrame` 直接上传为 GPU 纹理并通过自定义着色器降采样（解决了 Chromium 2D Canvas 在 500 万像素 iPad 画面下帧率腰斩的问题），配合低延迟队列平滑 Wi‑Fi 突发帧包。
- **完整鼠键与 3D 实体侧键：** 鼠标点击/滑动/滚轮等同手指操作，PC 键盘直接输入（`Ctrl+C/V/X/A/Z` 自动映射为 iOS 的 `Cmd` 快捷键），3D 机身侧面的音量、静音与锁屏键均可真实点击触发。
- **保姆级首次配对向导：** `Ledge-Setup.exe` 自动检测并补齐 Apple USB 驱动、配置局域网 mDNS 防火墙规则，并逐步引导完成“信任此电脑”、“开发者模式”与 Wi‑Fi 无线配对。

---

## 方案对比

| 功能特性 | **Ledge** | 原版 [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) | 微软 手机连接 (Phone Link) | AirPlay + 蓝牙 HID 方案 | WebDriverAgent (WDA) 方案 |
| --- | :---: | :---: | :---: | :---: | :---: |
| Windows 实时显示 iPhone / iPad 屏幕 | **支持 (HEVC)** | 支持 (HEVC) | 不支持 | 支持 (AirPlay) | 支持 (MJPEG / WDA) |
| 完整鼠标触控与电脑键盘输入 | **支持 (原生 HID)** | 支持 (原生 HID) | 不支持（仅通话/短信） | 需 BLE 外设支持 + 辅助触控圆点 | XCUITest 延迟较高 |
| 手机免装 App / 免每 7 天重签 IPA | **是** | 是 | 需安装连接至 Windows | 是 | 需侧载并定期重签 WDA |
| 免 AirPlay 电脑同步播放设备声音 | **支持 (AAC-ELD)** | 可选 Shairport4w | 蓝牙通话协议 | 通过 AirPlay 接收端 | 不支持 |
| 无边框 3D 边缘悬浮与自动收纳 | **支持** | 传统 2D 窗口 | 普通窗口 | 普通窗口 | 普通窗口 |
| 首次配对后支持 Wi‑Fi 无线连接 | **支持** | 支持 | 仅蓝牙 | Wi‑Fi + 蓝牙 | 通常需 USB / 隧道 |
| 最低 iOS / iPadOS 版本要求 | **27+** | 27+ | 16+ | 14+ | 15+ |

---

## 快捷键与操作

| Windows 电脑操作 | iPhone / iPad 响应 |
| --- | --- |
| 左键点击 / 拖拽屏幕 | 点按 / 滑动 / 长按 |
| 鼠标滚轮 | 上下滚动 |
| 右键点击机身 | 弹出菜单（静音、收纳、切换设备、设置） |
| 电脑键盘输入 | 在当前聚焦的 iOS 输入框中打字 |
| `Ctrl+C` / `V` / `X` / `A` / `Z` | 复制 / 粘贴 / 剪切 / 全选 / 撤销 (`Cmd` 快捷键) |
| 点击 3D 机身侧边按键 | 锁屏、音量加/减、静音拨片 |
| 将机身推向屏幕边缘 | 收纳隐藏（自动停止推流并释放手机摄像头） |

---

## 下载与安装

前往 [**Releases**](https://github.com/mansory66/ledge/releases/latest) 下载 **`Ledge-Setup.exe`** 并运行：

1. 安装程序会自动部署 Ledge、放行局域网 UDP 5353 (Bonjour) 发现规则，并在缺少驱动时自动安装 Apple 移动设备 USB 驱动。
2. 首次启动会打开 **Ledge Setup** 配对向导：用数据线连接一次手机 → 点击手机上的 **“信任”** → 开启 **开发者模式**（*设置 → 隐私与安全性 → 开发者模式*）→ 完成 Wi‑Fi 配对。
3. 拔掉数据线 —— 此后只要在同一局域网 Wi‑Fi 下即可无线使用。

> **提示：** 由于可执行文件暂未购买商业代码签名证书，Windows SmartScreen 可能会弹出提示，点击 **“更多信息 → 仍要运行”** 即可，或参考下方直接从源码运行。

---

## 系统要求

- **Windows 10 或 Windows 11**（64 位）
- 运行 **iOS / iPadOS 27 或更高版本** 且已开启 **开发者模式** 的 iPhone 或 iPad *（iOS 26 及更早版本虽可连接，但 Apple 底层显示服务不会发送视频帧，画面会保持黑屏）*
- 首次配对时需要联网（用于获取 Apple 开发者镜像元数据）
- 从源码运行需安装 Python 3.11+ 与 Node.js 20+

---

## 从源码运行

```powershell
git clone https://github.com/mansory66/ledge.git
cd ledge
py -3 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
cd shell; npm install; cd ..
widget-setup\setup-widget.ps1
```

## 隐私与开源协议

无云端中转、无需注册账号、零遥测上报：所有音视频与输入事件均在手机与本机 `127.0.0.1` 之间通过 Apple 加密隧道直接传输。本项目与 [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) 同样采用 [GNU GPL v3.0](LICENSE) 协议开源，欢迎参阅 [CONTRIBUTING.md](CONTRIBUTING.md) 提交 PR！
