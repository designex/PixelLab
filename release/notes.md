# PixelLab v0.0.36 界面与模型管理

- 顶部六个功能模块使用 18px 粗体文字和 20px 图标。窗口不足以排成一行时自动换行。
- Qwen Image 2.1 Turbo 直接使用输入的提示词。保留提示词模板、常规文本编码器、图片编辑视觉投影、LoRA 和抠图加速设置。
- 升级不删除已下载的权重、历史记录和资产。

## 从 v0.0.28 升级
- 新版使用 WebView2 桌面窗口。图片编辑支持参考图与历史拖入画布，图片扩展新增目标像素设置，资产可右键发送至编辑、扩展或放大。
- 下载 PixelLab-v0.0.36-Windows-x64.zip 并完整解压。需 Windows x64、WebView2 Runtime 和 .NET Framework 4.8。模型权重另行下载。
- 升级前退出应用，备份 History、Assets、data、models。建议解压到新目录后迁移个人数据。
