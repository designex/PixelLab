<img src="app/logo.png" width="64" alt="PixelLab">

# PixelLab · Windows 本地 AI 图像工作台

[下载 v0.0.28 Windows x64 完整包](https://github.com/designex/PixelLab/releases/download/v0.0.28/PixelLab-v0.0.28-Windows-x64.zip) · [版本与校验文件](https://github.com/designex/PixelLab/releases) · [详细使用说明](使用说明.txt)

PixelLab 把文生图、参考图编辑、扩图、高清放大、抠图和资产管理放在同一个桌面窗口中。模型在本机运行，无需另装 ComfyUI 或配置云端推理 API。首次下载模型及可选组件需要联网。

[![提示词模板库中选中「山中小屋 · 水粉画」，右侧显示封面和可编辑的提示词](docs/screenshots/templates.webp)](docs/screenshots/templates.webp)

**文生图 · 从模板开始**　打开「提示词模板」，选择「Krea2演示 → 插画」，点选「山中小屋 · 水粉画」。在右侧查看提示词和适用模型，点击「使用模板」带回文生图。

## 操作演示

点击任意截图可查看大图。以下画面截自 PixelLab v0.0.28，展示操作步骤和参数设置。画布中载入的是演示素材。

| 多图参考 | 等比缩放 |
|---|---|
| [![图生图中分别引用沙丘和暮色盐滩两张参考图](docs/screenshots/edit.webp)](docs/screenshots/edit.webp) | [![缩放图片窗口中的建议尺寸和宽高百分比设置](docs/screenshots/scale.webp)](docs/screenshots/scale.webp) |
| 上传两张图，用 `@图1` 指定要保留的沙丘轮廓，再用 `@图2` 指定要借鉴的暮色。 | 点画布右上角「缩放图片」，可采用建议尺寸，也可输入宽度、高度或百分比等比缩放。 |

| 图片扩展 | 高清放大 |
|---|---|
| [![拖动扩图边框，山中小屋四周的棋盘格为待扩展区域](docs/screenshots/expand.webp)](docs/screenshots/expand.webp) | [![在雨夜街景上选定两倍放大并检查输出尺寸](docs/screenshots/sr.webp)](docs/screenshots/sr.webp) |
| 拖动橙色手柄调整边界，棋盘格标出待补画区域。示例左右各扩 304 px，上下各扩 64 px。 | 选择 2×，确认 1024 × 1024 的原图将输出为 2048 × 2048，再点「立即放大」。 |

| 图片抠图 | 资产管理 |
|---|---|
| [![载入逆光赤狐照片，在右侧选择 BiRefNet v2 抠图模式](docs/screenshots/matte.webp)](docs/screenshots/matte.webp) | [![资产网格按分类展示作品，右侧显示文件名、提示词与参数](docs/screenshots/assets.webp)](docs/screenshots/assets.webp) |
| 载入照片后选择抠图模式，确认输出为透明 PNG，再点「立即抠图」。 | 选中作品后，可在右侧重命名、修改分类或查看提示词。使用缩略图上的星标收藏作品。 |

截图中的示例图来自 [sjh9714 的 Krea2 Wildcards](https://sjh9714.github.io/krea2-wildcards/)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权，在界面中缩放展示。

## 第一次生成图片

1. 在 Releases 的 Assets 中下载 **PixelLab-v0.0.28-Windows-x64.zip**。GitHub 自动生成的 Source code 仅供开发。
2. 解压整个文件夹到可写的 SSD 目录，例如 `D:\PixelLab`。保留目录结构，双击 **PixelLab.exe**。
3. 在「设置 → 模型管理」选择 Qwen-Image-2.1 Turbo，按提示装好主模型、文本编码器和 VAE。已有兼容权重可通过「浏览外部模型」添加。
4. 进入「文生图」，点击「填入示例提示词」，从 1M、单张、默认采样开始。首次加载时间较长，请等进度提示。
5. 结果自动进入对应历史。点击「添加资产」可分类归档，也可以直接导出 PNG。

## 最低配置建议

以下为选配和排障参考，尚未完成不同 Windows 显卡的实机基准测试。每一档都受模型精度、参考图数量、输出像素和可用显存影响。

| 使用场景 | 处理器 | 内存 | 显卡与显存 | SSD 可用空间 |
|---|---|---|---|---|
| 资产管理、轻量 CPU 抠图 | 现代 x64 四核，建议支持 AVX2 | 16 GB | 可使用核显显示 | 10 GB |
| 本地生图入门，量化模型、约 1M | x64 六核，建议支持 AVX2 | 32 GB | 支持 Vulkan 的独显，建议至少 12 GB | 40 GB |
| 常用生图、编辑与扩图 | x64 八核 | 32–64 GB | 16 GB，如 RTX 4070 Ti SUPER | 100 GB |
| 多参考图、高分辨率或高精度模型 | x64 八核及以上 | 64 GB 以上 | 24 GB 以上 | 150 GB 以上 |

建议 Windows 11 x64、最新版 Edge 或 Chrome 和显卡驱动。默认使用 Vulkan 进行生图。遇到运行库缺失可安装 [Microsoft Visual C++ x64 运行库](https://aka.ms/vs/17/release/vc_redist.x64.exe)。模型权重单独下载，多个版本、提示词增强模型及历史记录会增加磁盘占用。

**显存不足时**，先释放已加载的模型并关闭其他占用显存的程序。图生图同时检查参考图和输出尺寸，优先等比缩小到约 1M 并减少参考图。强行继续大图处理仍可能失败。

## 功能速览

| 模块 | 用法 |
|---|---|
| 文生图 | Qwen-Image-2.1、Turbo 与 Krea 2 Turbo。可选择本地模型版本、搭配 LoRA、锁定种子。Krea 二次采样默认重绘幅度 0.12 |
| 提示词模板 | 23 个创作模板和 514 个 Krea2 演示。可搜索、分类、编辑、删除并设置适用模型 |
| 图生图 | 上传参考图，通过 @ 指定对象，支持等比缩放 |
| 图片扩展 | 使用 Qwen-Image-2.1 标准版和 P-Q-Image-2.1 Outpaint Base LoRA。拖动画布边界设置范围，可裁剪、连续扩展和撤销 |
| 高清放大 | 选择放大模型与倍率，通过滑块比较处理前后效果 |
| 图片抠图 | 使用 BiRefNet v2，按素材选择极速、精细或高清模式 |
| 资产管理 | 分类、收藏、重命名、批量操作和查看生成参数 |

## 升级和备份

退出程序，先备份下列目录。建议将完整包解压到新目录，再迁移备份。不要用空目录覆盖旧数据。外部模型仍在原路径，需单独备份。

| 程序目录 | 内容 |
|---|---|
| `History/` | 各模块自动保存的历史 |
| `Assets/` | 手动归档的作品和自定义分类 |
| `data/` | 设置、索引及自建提示词模板 |
| `models/` | 默认模型目录 |

## 从源码构建

`app/` 包含界面、本地服务、推理流程和模型目录定义，`source/` 包含 Windows 启动器、系统交互和推理进程源码。构建脚本下载并校验运行组件与演示封面，不会下载生图权重。

在 Ubuntu 24.04 x64 上准备 Node.js、curl、Python 3.12 和 python3-venv，执行以下命令。

```bash
python3 tools/check.py
python3 -m venv .venv
.venv/bin/python -m pip install ziglang==0.14.1 Pillow==11.3.0
.venv/bin/python tools/package.py
cd dist && sha256sum -c SHA256SUMS.txt
```

检查覆盖脚本语法、服务启动、目录初始化和模板完整性。打包时交叉编译 Windows x64 程序并验证 ZIP。以上检查不包含 GPU 实机推理。

Windows 用户可在下载目录用 PowerShell 执行 `Get-FileHash .\PixelLab-v0.0.28-Windows-x64.zip -Algorithm SHA256`，将结果与同版本 SHA256SUMS.txt 比对。

## 第三方资源

运行组件相关声明见 [notices](notices/)。Krea2 演示来自 [sjh9714/krea2-wildcards](https://github.com/sjh9714/krea2-wildcards)，详见 [演示内容许可和署名](app/Krea2-Wildcards-LICENSE.txt)。模型及第三方资源各自适用原作者许可。
