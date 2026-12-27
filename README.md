# CityScope 十城三维地图

十座中国城市的三维地图：北京、天津、南京、上海、杭州、广州、武汉、重庆、成都、西安。

- 首页：中国地形图与十城入口
- 城市模型：十城总览与单城三维视图（建筑、道路、绿地、水体、地标）
- 数据看板：一页式统计看板（建筑、道路、隧道、绿地与高度分布）

全项目共 656,438 栋建筑、395 条已核实高度、道路总长约 275,057 公里。统计数字全部由分片数据自动生成，单一数据源，不手工计数。

在线访问
👉 https://wenfeng-tech.github.io/cityscope/

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `index.html` | 页面入口 |
| `assets/` | 程序与静态资源：主程序 `cityscope-app.js`、地标数据 `landmarks.js`、日志 `logger.js`、总览渲染 `sand-mini.js`、三维库 `three.min.js`、地形图与城市图片、200 米以上建筑表 |
| `data/` | 十城分片 `city-0.bin`…`city-9.bin`、十城高程 `base-0-elev.bin`…`base-9-elev.bin`、版本清单 `manifest.json` |
| `docs/` | 定稿清单 v3 与定稿报告（水体、海面、层间、地标 v3 两步） |

## 运行方式

- 在线：GitHub Pages 打开即用，`https://wenfeng-tech.github.io/cityscope/`
- 单文件：到 Releases 下载 `CityScope-GitHub.html`，双击打开（需联网拉取数据）
- 本地整包：把仓库克隆或下载下来，用任意静态服务器打开根目录（如 `python3 -m http.server`）

## 数据与版本

数据按版本打 Release 标记（当前 `v20251225-5`）。页面取数顺序：jsDelivr CDN（按版本标记）→ GitHub Pages → 仓库内 `data/` 相对路径；取回的字节按 `manifest.json` 与内置字节表核对后落盘缓存。数据更新时只替换变化的分片、更新清单并打新标记，旧标记保持不变。

分片口径：以各城中心为圆心，只保留 35 公里圆盘内的数据；高程为 SRTM 2048×2048 网格，全精度，真实垂直比例；水体与绿地重叠处让绿地，整幅被绿地包住的湖面整幅保留为水，上海海面按海岸线补全。

## 数据来源

地形为 SRTM；建筑、道路、绿地、水体轮廓来自 OpenStreetMap（Geofabrik 快照）；地标位置与高度经逐条核实。
