# 維港 · 体素数字沙盘

以真实地理数据生成的香港维多利亚港体素世界：约 7 × 7 公里精细范围，两岸 1.5 万栋楼宇、手工建模地标、昼夜与天气、第一人称漫游和数字孪生图层。

**在线体验：<https://luoyue-cn.github.io/ai-victoria-harbour/>**（首次载入约 8 MB；建议电脑 + 独立显卡）

线上版的城市数据和 three.js 优先从 jsDelivr 镜像节点下载（启动时自动挑最快的，按提交号引用并校验 SHA-256），都不可用时退回 GitHub Pages。本地运行不访问任何外部服务。

本项目由 AI（Claude Sonnet 5.6）生成。

![尖沙咀对望中环](docs/skyline.jpg)

| 幻彩咏香江 | 庙街夜市 | 数字孪生图层 |
|---|---|---|
| ![](docs/lightshow.jpg) | ![](docs/market.jpg) | ![](docs/twin.jpg) |

## 运行

需要 Node 18+ 和支持 WebGL2 的浏览器（建议独立显卡）。城市数据和 three.js 已随仓库提供，运行不需要 `npm install`，也无需联网。

```bash
npm start            # 仅本机：http://127.0.0.1:8123
npm run lan          # 对局域网开放，启动时打印访问地址
```

局域网开放后，同一网络内的任何设备都能访问（只读静态文件，无登录）。经局域网 HTTP 访问时浏览器不提供 SharedArrayBuffer，内存占用更高。

`?quality=low|medium|high|ultra` 可指定画质；默认按显卡自动选择。

## 操作

| 场景 | 按键 |
|---|---|
| 沙盘 | 左键旋转 · 右键平移 · 滚轮缩放 · 双击飞近 · `WASD` 移动 · `Q` `E` 旋转 · 点击楼宇查看属性 |
| 步行 | 点击画面锁定鼠标 · `WASD` · `Shift` 快跑 · `空格` 跳 · `F` 飞行 · `E` 登船 / 上岸 / 乘升降机 |
| 飞行 | `空格` 上升 · `C` 下降 · `Shift` 加速 |
| 通用 | `1` 沙盘 · `2` 步行 · `3` 电影巡游 · `G` 数字孪生 · `T` 时间 +1h · `M` 声音 · `H` 隐藏界面 |

## 内容

- **城市**：海岸线、道路、高架、天桥、码头、公园来自 OpenStreetMap；地形来自高程瓦片。
- **手工地标**：IFC 一二期、中银、汇丰、长江中心、中环中心、中环广场、怡和、力宝、合和、会展、金紫荆、政府总部、凌霄阁、ICC、钟楼、文化中心、太空馆、半岛、瑰丽、星光大道、M+、故宫博物馆、戏曲中心、西九龙站、红馆、两个天星码头、摩天轮。
- **动态**：车流（含的士、双层巴士、叮叮车）、行人、天星小轮（可乘坐）、帆船与货轮、飞鸟、幻彩咏香江、烟花。
- **环境**：昼夜循环、晴 / 多云 / 薄雾 / 骤雨 / 八号风球、湿滑路面、程序化环境声。

## 目录

```
public/js/world/    体素生成（地形、建筑、地标），在 Worker 中按区块流式生成
public/js/render/   阴影级联、水面倒影、HDR、AO、泛光、调色
public/js/entities/ 车流、船舶、行人、招牌、特效
public/data/        编译后的城市数据（约 8 MB）
tools/              数据下载与编译、截图与输入测试脚本
```

重新生成数据：先 `npm install`，再 `npm run data`（需联网和 Python 3；原始下载缓存在 `data/raw/`，删除后才会重新拉取）。

推送到 `claude-sonnet-5-6` 分支后，GitHub Actions 会把 `public/` 发布到 Pages。

回归测试（需先 `npm start`，且本机有 Playwright 的 Chromium）：

```bash
node tools/shoot.mjs tools/scripts/input.mjs   # 键鼠操作
node tools/shoot.mjs tools/scripts/audit.mjs   # 巡游镜头与步行落点
```

## 精度说明

这是艺术化还原，不是测绘级模型：

- 楼宇**轮廓与位置**来自 OSM。高度只有约 4% 有实测标注，约 58% 按楼层数推算，其余按区域估算；另有少量补建楼宇填补数据空白。
- 立面材质、招牌文字、店铺室内、车辆与行人均为程序生成；招牌店名是虚构或通用字样，与任何实际商户无关。
- 高程源数据含楼体噪声，已做过滤和填海区压平，局部坡度与实际有出入。
- 范围之外的远景（山体与市镇）是低精度示意。
- 室内不可进入。

## 许可与数据来源

- 代码：[MIT](LICENSE)。
- `public/data/*.bin`：地图数据 © OpenStreetMap contributors，按 [ODbL](https://opendatacommons.org/licenses/odbl/) 发布；高程来自 AWS Terrain Tiles。详见 [public/data/LICENSE.md](public/data/LICENSE.md)。
- 渲染基于 [three.js](https://threejs.org/)（MIT，见 [public/vendor/LICENSE](public/vendor/LICENSE)）。
