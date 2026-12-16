# Komari Receipt

木桌背景与热敏小票风格的 Komari 节点看板。小票显示在线状态、运行时长、地区、系统、负载、网速、流量和资源用量。点击小票可以查看详情，也可以按 Komari 分组筛选。

节点详情包含实例信息、资源趋势和网络探测。历史时段有 1、3、6、24 小时，资源趋势也可查看实时记录。网络探测在同一张图中用不同颜色显示各目标，下方列出延迟统计和丢包率。小票默认竖直，鼠标悬停时带动透视与光源，移开后复位。

## 安装

登录 Komari 后台，打开「主题」（/admin/themes），上传最新的 komari-receipt.zip，启用「Komari 热敏小票」后返回首页。 [下载主题](https://github.com/paneii/komari-theme-receipt/releases/latest)

按 Komari 1.6.2 的接口编写。页面通过 /api/nodes 与 /api/rpc2 读取节点及状态，约每 5 秒刷新，站点标题读取 /api/public。

## 构建

需要 Node.js 20。生成安装包需要 zip 命令。

    npm run build
    npm run pack:theme

构建输出到 dist/。CSS、JavaScript、木纹和字体使用由内容决定的资源路径，文件变更后首页会请求新地址。预览图由模拟 Komari 数据渲染。

木纹背景取样自用户提供的参考图，按原始木纹方向和比例拼接成 2560 × 1440 的横版 WebP。字体使用 IBM Plex Mono（SIL Open Font License），许可文本位于 src/OFL-IBM-Plex-Mono.txt。 [字体项目](https://github.com/IBM/plex)

详情中的系统图标来自 Purcarte，随包保留 MIT 许可。 [Purcarte](https://github.com/Montia37/Komari-theme-purcarte)

## GitHub 发布与更新

源代码推送到 main 后，GitHub Actions 会打包主题并发布带有 komari-receipt.zip 的 Release。安装包记录仓库地址和发布版本。

已上传本地 ZIP 的 Komari 实例可以在「主题」中打开热敏小票主题的更新对话框，填入 GitHub 仓库地址进行首次更新。以后可以从同一对话框按来源更新，Komari 会下载 GitHub 最新 Release 的主题 ZIP。 [GitHub 仓库](https://github.com/paneii/komari-theme-receipt)

[Komari 主题文档](https://komari-monitor.github.io/komari-document/dev/theme)
