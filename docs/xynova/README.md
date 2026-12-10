# 曦诺灵巧手数字资产库

资产库包含 Flex 2、Prima 1 的左右手基线，以及 Synca XFS 官方右臂右手总成。客户演示使用三个右手版本。启动项目后，从 `/xynova.html` 点击「右手演示舞台」，也可直接进入 `/xynova.html?studio`。三款模型常驻同一个 three.js 场景，切换型号时镜头平滑移动。[资产目录与 SHA-256](../../public/xynova/catalog.json)

## 客户演示舞台

| Flex 2 白色针织 | Prima 1 石墨黑 |
|---|---|
| [![白色手套与封面局部对照](flex2-cover-comparison.jpg)](flex2-cover-comparison.jpg) | [![石墨黑手背与封面局部对照](prima1-cover-comparison.jpg)](prima1-cover-comparison.jpg) |

左栏为本地《Flex 2 产品手册 V1.3》和《Prima 1 产品手册 V1.5》第 1 页的原图局部。右栏为 Blender Cycles 渲染，为对齐两侧指向，仅对成片作水平镜像。实时舞台使用原右手坐标。两幅插图用独立静态姿态构图。Prima 1 的官方单手模型止于掌根，封面照片还拍到了腕部安装件。手套裁片、面板曲线与手册的对应关系供视觉审阅。

舞台下半部与地面为浅灰 `#DCDCDA`，上方渐变至暖白 `#F3F2EF`，后侧轮廓灯勾出指节和面板边缘。全景可查看三机相对尺寸。选择型号后，可播放片段或拖动时间轴。Prima 1 的「钩握提起」有「向下钩提」和「原朝向」两种展示方式。两种朝向沿用同一套关节角、提手轴线与掌部挂点。加密后的圆盘和提手均采用 128 段圆周。

| 右手控制清单 | 展示片段 |
|---|---|
| [Flex 2](../../public/xynova/studio/flex2.json) | `open_sequence`、`gestures`、`grasp_power`、`grasp_hook`、`grasp_palm_up`、`grasp_egg`、`idle_breath`（`tendon_drive` 仅留在数据中，舞台菜单不再列出） |
| [Prima 1](../../public/xynova/studio/prima1.json) | `fast_fist`、`fingertip_yield`、`lift_heavy`、`idle_breath` |
| [Synca XFS](../../public/xynova/studio/synca.json) | `reach_grasp_place`、`workspace_sweep` |

**PPT 接入。** 用 `StudioRig.load('flex2' | 'prima1' | 'synca')` 加载模型，向现有场景添加其 `mount`，用 `choose(片段名)` 选段、`play(秒)` 采样。片段中的 `q` 只含主动关节，单位为弧度，从动值由控制器求出。播放时长是展示节奏。掌心托举的整体朝向和提起时的展示台位移由舞台控制。道具 `placement` 使用父连杆的 glTF 局部坐标，平移为米，四元数顺序为 xyzw。Synca 方块在接近和松手撤回期间固定在各自台位。另把 `overlay` 加到场景并与 `mount` 同位，每帧调用 `animate(秒, 帧间隔)`；`display(透视, 核心件, 触觉, 视锥)` 切换显示模式，`showJoints(布尔)` 切换关节标记。相机、材质状态及道具挂接可参照预览实现。[加载与采样](../../src/xynova/studio-rig.ts) · [连续舞台](../../src/xynova/studio.ts)

**外观与内部件。** 两款手的外观参照上述手册封面。Flex 2 与 Synca 共用白色外皮。针织表面使用可平铺的纱线颜色贴图、切线空间法线贴图和纤维掠射光泽。手套从指尖延伸至前臂壳内，腕段以现有前臂、WR1 与 WR2 连杆驱动，手背硬板、掌垫和甲盖随手套运动。Prima 1 从官方全分辨率网格重建法线，在锐边处分开法线，并在相邻光滑面间按三角形角度加权。手背配独立亮面细条和空的标识 UV 槽。上述颜色和纹理为视觉制作参数。基线模型与旧版棚拍保留供回查。[白色外皮 GLB](../../public/xynova/studio/flex2-cover.glb) · [石墨黑表面 GLB](../../public/xynova/studio/prima1-cover.glb)

磨砂透视、拆解和独立触觉面可在右手演示舞台切换。Flex 2 指尖和掌部标为三维触觉，指腹标为一维，Prima 1 的五块指尖面标为视触觉。Flex 2 可叠加相机和 ToF 网格。感知视锥的绘制参数可配置。内部件均为原理示意，使用 `illustrative_` 前缀，分组、拆解方向及顺序沿用第一轮清单。

**第三轮：外观收尾与抽象示意（2026-12-07）。**

| Flex 2 · PPT 开场姿态 | 腕部特写（WR1 −0.75、WR2 0.45） | Synca XFS 戴手套 |
|---|---|---|
| [![Flex 2 舞台棚拍](flex2-right-white-studio.jpg)](flex2-right-white-studio.jpg) | [![腕部无缝特写](flex2-wrist-closeup.jpg)](flex2-wrist-closeup.jpg) | [![Synca 舞台棚拍](synca-right-white-studio.jpg)](synca-right-white-studio.jpg) |

- 手套：手指改为按各指节外壳取样的渐细椭圆管，再与手掌体素场合并，并对体素外形做保体积平滑；蒙皮距离场在铰链处截平，指节圆头不再滞留在上一节。减面改用低激进度，大于 40° 的折面由 388 处降至 30 余处。甲盖改为带内壁和侧沿的薄壳，远端针织与甲盖同为远节刚性绑定，指节弯曲时边缘不再撕裂或露底。指管限定在连杆凸包内 0.4 mm，因此第一轮道具对位不变，复验仍为零穿插，腕部检查仍为零外露。
- 内部件：产品部认为小臂电缸数量与布局不宜公开，舞台不再显示任何 `illustrative_` 内部件，也不再列出 `tendon_drive`，数据保留。「磨砂透视」改为显示**一整块小臂动力区和一条通到掌心的光路**，光点沿路径流动；两者都不分件，也不对应走线。「核心件展示」把五类自研件各以一个通用造型错落悬浮在手旁，不进入手内，也不排成一条轴线，以免读成装配关系。「关节标记」按公开 URDF 在每个转动关节放一个点：Flex 2 共 23 个，其中 4 个被动关节为灰色；Prima 1 共 22 个，作为 P8 的「关节光点」画法。[抽象示意 GLB](../../public/xynova/studio/abstract.glb) · [清单与关节标记](../../public/xynova/studio/abstract.json) · [生成脚本](../../tools/xynova/studio/abstract.py)
- 棚拍：三张 `*-right-white-studio.jpg` 和腕部特写改用交付外观（白色针织、石墨黑、Synca 臂上的手套），并合成到舞台背景 `#DCDCDA → #F3F2EF` 上，后侧有两盏轮廓灯。重做命令为 `python3 tools/xynova/studio/stage_plates.py`，镜头见 `stage_shots.json`。手册对照图已按新手套重渲。

**Synca 来源。** 采用 V1.0.4 的完整 `right_arm_hand.urdf`，保留其中的五个臂轴、两个腕轴和 `arm_hand_connect_joint` 固定法兰。独立压缩包收录右手 URDF 及其引用的 visual、collision 网格。仿真目录内 LICENSE / NOTICE 指明 Apache 2.0，包清单另标 MIT；交付保留两份原始声明及版权。此次使用的仅为仿真发布包。[官方发布](https://github.com/xynova-tech/Synca-XFS/releases/tag/URDF-V1.0.4) · [来源记录](../../public/xynova/synca/PROVENANCE.json) · [LICENSE](../../public/xynova/synca/LICENSE) · [NOTICE](../../public/xynova/synca/NOTICE)

**复验。** 三款右手及原有左右手的基线 FK 结果逐项一致。Synca 在 59 组姿态比较 39 个连杆，最大原点偏差约 0.00049 mm。14 个动作按 120 Hz 加全部关键帧检查限位、mimic 与实际节点旋转。演示及 Synca 目录中的 14 个 GLB（含第三轮的 `abstract.glb`）通过 Khronos Validator，错误和警告均为零。七种道具以第一轮的碰撞包络复验，并在 60 Hz 和全部关键帧检查新增可见表面与道具。腕部检查覆盖两个指定片段及两轴限位的 25 × 21 组合，记录腕架和掌根支架采样点是否穿出手套，以及袖口是否位于前臂硬壳内。[动作、接触、腕部与 FK 报告](../../public/xynova/validation.json) · [Chrome 三机同屏实测](performance.json)

**本轮外观重建。** 在项目根目录执行。Python 依赖为 NumPy、SciPy、trimesh、scikit-image、fast-simplification、rtree、python-fcl 和 Pillow。以下命令沿用已交付的动作与挂点。原始资产和装配重建入口仍为 `tools/xynova/prepare.py`、`prepare_synca.py`。

```sh
python3 tools/xynova/studio/appearance.py
for model in flex2 prima1 synca; do
  python3 tools/xynova/studio/contact.py "$model"
  python3 tools/xynova/studio/validate_cover.py "$model"
done
python3 tools/xynova/studio/validate_cover.py wrist
blender -b --factory-startup --python-exit-code 1 -P tools/xynova/validate.py
node tools/xynova/validate-studio.mjs
python3 tools/xynova/catalog.py
npm test && npm run build
# 在生产预览运行时测三机同屏帧率
node tools/xynova/studio-preview.mjs 'http://127.0.0.1:4173/xynova.html?studio' --record
```

**复现两张对照图。** 以下命令使用手册首页、独立静态摆姿和同一份展示 GLB。镜头与封面裁切数据位于 `tools/xynova/studio/cover_shots.json`。

```sh
plates=$(mktemp -d)
manuals="/Users/axiom/曦诺未来/01_产品/手册"
pdftoppm -f 1 -l 1 -singlefile -scale-to 1800 -png "$manuals/Flex 2 产品手册 V1.3.pdf" "$plates/flex2"
pdftoppm -f 1 -l 1 -singlefile -scale-to 1800 -png "$manuals/Prima 1 产品手册 V1.5.pdf" "$plates/prima1"
for model in flex2 prima1; do
  python3 tools/xynova/studio/cover_pose.py "$model" "$plates/$model-still.glb"
  blender -b --factory-startup --python-exit-code 1 -P tools/xynova/studio/cover_render.py -- "$model" "$plates/$model-still.glb" "$plates/$model-plate.png"
done
python3 tools/xynova/studio/cover_compare.py "$plates"
```

## 原始左右手资产

| Flex 2 · 右手半握 | Prima 1 · 右手指向 |
|---|---|
| ![Flex 2 右手 Blender 棚拍](flex2-studio.jpg) | ![Prima 1 右手 Blender 棚拍](prima1-studio.jpg) |

两张图分别从交付的 Blender 工程渲染，单独取景。实物外观可对照曦诺的产品摄影。两款 URDF 主要使用白色视觉网格，Flex 2 的传感器以简单几何体表示。棚拍版的色泽、金属度、粗糙度和黑银分区属于视觉制作参数。实物涂层测量、外皮形变、商标贴图和传感器读数均未在本次建模中推定。[Flex 2 官方产品图](https://www.xynova.com.cn/xynova-flex-2) · [Prima 1 官方产品图](https://www.xynova.com.cn/xynova-prima-1)

## 打开模型

执行 `npm install` 和 `npm run dev`，从游戏首页右上角进入「灵巧手资产库」，或在开发服务器打开 `/xynova.html`。生产构建使用 `npm run build`，可通过 `npm run preview` 检查。

| 型号与来源 | 手别 | 实时 GLB | Blender 工程 | 关节与姿态 | URDF 包 |
|---|---|---|---|---|---|
| [Flex 2 V1.1.0](https://github.com/xynova-tech/Flex2/releases/tag/Urdf-V1.1.0) | 右 | [下载](../../public/xynova/flex2/flex2-right.glb) | [下载](../../public/xynova/flex2/flex2-right.blend) | [JSON](../../public/xynova/flex2/flex2-right.json) | [双手及配套网格](../../public/xynova/flex2/urdf.zip) |
| Flex 2 V1.1.0 | 左 | [下载](../../public/xynova/flex2/flex2-left.glb) | [下载](../../public/xynova/flex2/flex2-left.blend) | [JSON](../../public/xynova/flex2/flex2-left.json) | 同上 |
| [Prima 1 V1.0.2](https://github.com/xynova-tech/Prima1/releases/tag/URDF-V1.0.2) | 右 | [下载](../../public/xynova/prima1/prima1-right.glb) | [下载](../../public/xynova/prima1/prima1-right.blend) | [JSON](../../public/xynova/prima1/prima1-right.json) | [双手及配套网格](../../public/xynova/prima1/urdf.zip) |
| Prima 1 V1.0.2 | 左 | [下载](../../public/xynova/prima1/prima1-left.glb) | [下载](../../public/xynova/prima1/prima1-left.blend) | [JSON](../../public/xynova/prima1/prima1-left.json) | 同上 |

**预览检查。** 在同一视角下切换「源网格」与实时网格，检查轮廓、接缝和小零件。表面可以切换棚拍、URDF 原色或线框。选择关节并点「关节轴」可看到橙色的正轴。拖动滑块可读取实际角度、限位及父子连杆。从动轴在面板中只读。转台、自由旋转、缩放和复位均可与姿态控制组合使用。右栏实时统计整场景 FPS、三角面和绘制调用。

**ROS 与仿真。** 将对应的 `urdf.zip` 解压到 ROS 2 工作区的 `src` 目录，保留顶层包名与文件大小写。包内的 `package.xml`、CMake、launch、config、visual、collision、惯量和 URDF 来自同一发布。其他支持 package URI 的工具也可将 `package://xynova_flex2/` 或 `package://xynova_prima1/` 解析到解压后的包根目录。资产目录中独立存放的 URDF 便于审阅 XML。文件解析和全部网格引用已检查；ROS 2、MuJoCo、Isaac 及实物控制未做运行验收。

**Blender。** 以 Blender 5.2.2 制作。打开工程即可使用已设置的相机与三盏面光源。播放 1–121 帧查看零位、半握、指向和复位；时间线上有姿态标记。选中 `base_link`，在物体自定义属性中设置按官方短名命名的关节值并插入关键帧。要持续手动设姿，可以在动作编辑器中取消关联 `Studio poses`。驱动器执行关节限位及 mimic。各网格保留可关闭的减面修改器，可在近景渲染中恢复源细节。

**游戏与创作。** GLB 以米为单位、Y 向上，包含 PBR 材质、刚性连杆节点和两个可直接播放的动画片段 `curl`、`point`。每段从零位过渡到目标，停留后返回。引擎导入器应保留空节点与节点名称。实时控制和动画播放器均能写入关节旋转，使用时应为同一关节选择一个驱动来源。

## 关节与手势接口

| 单手 | 连杆 | 转动关节 | 独立指令 | mimic | 固定关节 |
|---|---:|---:|---:|---:|---:|
| Flex 2 | 32 | 23 | 19 | 4 | 8 |
| Prima 1 | 28 | 22 | 22 | 0 | 5 |

控制 JSON 含每个关节的 `parent`、`child`、URDF 的 `origin.xyz/rpy`、原始轴、GLB 局部轴、角度上下限、速度和力矩上限，以及源文件声明的 mimic。长度用米，角度用弧度，旋转速度为 rad/s，转动力矩为 N·m。固定关节、指尖参考帧和 Flex 2 的腕部、TCP、传感器连杆均保留。左右手分别解析，Prima 1 左右手的微小限位差异也随配置保留。

每个 GLB 铰链的静态位姿在 `origin__关节名` 节点，运动旋转施加到其下的原名子连杆。URDF 轴从 Z-up 转至 glTF 时按 `(x, y, z) → (x, z, −y)` 变换。单轴旋转须在本地坐标内施加。Flex 2 的 FF1、MF1、RF1、LF1 各自跟随同指的第二关节，比例 1，偏移 0。

以下示例在本项目的 TypeScript 模块中运行。每帧传入秒数，控制器按各自速度上限趋近目标。传入的多关节指令会先整体验证，再写入有效范围。手势通道从零位插值到本库编制的半握姿态；也可直接以弧度驱动独立关节。[控制器实现](../../src/xynova/controller.ts)

```ts
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandController } from './xynova/controller';

const stem = './xynova/flex2/flex2-right';
const [asset, config] = await Promise.all([
  new GLTFLoader().loadAsync(stem + '.glb'),
  fetch(stem + '.json').then(response => response.json()),
]);
scene.add(asset.scene);
const hand = new HandController(asset.scene, config);
hand.setPose({ WR1: 0.1, TH2: 0.25 });
hand.setFingerCurl('FF', 0.6);
// 在渲染循环内调用 hand.update(deltaSeconds)。
```

Flex 2 用户手册说明腕部两轴联动时的实际行程受耦合影响。发布的 URDF 给出各轴独立上下限，预览器据此显示单轴行程，组合姿态的实物可达性仍需标定。[Flex 2 用户手册 §1.2.3](https://docs.xynova.com.cn/legacy.html?path=%2Fdocs%2Fflex2%2Fmanual%2F)

五指通道使用 TH、FF、MF、RF、LF。配置中的 `tips` 可用于后续手势标定或逆运动学目标。当前预设供展示与行程检查，尚未通过抓取接触、碰撞或实物标定。

## 来源与修复

构建脚本锁定两个官方发布 ZIP 的 SHA-256。包内 `LICENSE` 和 `NOTICE` 明示 Apache 2.0 及曦诺版权，随各型号和 ROS 包保存；仓库根目录另有软件许可。此交付使用上述两个仿真包。官方 ZIP 的内容校验通过后，仍发现三个 STL 中有连续异常面。以同版、同手别 USD 的相同面序逐面核对，保留所有相符记录，仅恢复下表的记录。URDF XML 逐字节保留。[Flex 2 制作记录](../../public/xynova/flex2/PROVENANCE.json) · [Prima 1 制作记录](../../public/xynova/prima1/PROVENANCE.json)

| 型号与手别 | STL | 修复面数 |
|---|---|---:|
| Flex 2 左 | base_Link.STL | 83 |
| Prima 1 右 | RF3_Link.STL | 83 |
| Prima 1 左 | LF1_Link_collision.STL | 82 |

## 验证结果

对每套交付的 GLB 与重新打开的 Blender 工程，使用独立 URDF 前向运动学计算每个连杆的世界位姿。覆盖三个预设、逐个主动轴的上下限及八组固定随机种子的混合姿态。四个 URDF 均通过 urdf-parser-py 解析，八个 GLB 均通过 Khronos glTF Validator，结果为零错误、零警告。[逐模型数值报告](../../public/xynova/validation.json)

| 资产 | 优化前三角面 | 实时三角面 | 验证姿态 | 最大顶点到表面距离 |
|---|---:|---:|---:|---:|
| Flex 2 右 | 379,963 | 202,889 | 49 | 0.098 mm |
| Flex 2 左 | 382,449 | 215,859 | 49 | 0.089 mm |
| Prima 1 右 | 77,475 | 54,210 | 55 | 0.041 mm |
| Prima 1 左 | 79,372 | 55,547 | 55 | 0.042 mm |

网格距离检查覆盖每个 STL 视觉网格的全部源顶点到优化表面、以及全部优化顶点到源表面。它度量离散网格之间的差异。位姿检查中最大的连杆原点偏差约为 0.000134 mm，旋转矩阵元素的最大绝对差约为 1.47 × 10⁻⁶。实物制造公差和定位精度需另行测量。

在 Apple M5、桌面 Chrome 158、1360 × 850 窗口、像素比 1 下，四套实时模型分别进行转台测试，每套预热后连续采样 120 帧。平均约 60 FPS，P95 帧间隔 18.1–18.6 ms。Flex 2 场景为 29 次绘制调用，Prima 1 为 25 次，包含地面和阴影。帧间隔计入浏览器调度与显示同步。[原始性能记录](performance.json)

## 重建与复验

需要 Python 3.11+、uv、Blender 5.2.2 和项目 Node 依赖。第一个命令将发布 ZIP 缓存在指定目录，生成全部模型、控制表和 ROS 包。后两条命令从磁盘重新检查产物并刷新目录哈希。

```sh
uv run --with usd-core==26.11 python tools/xynova/prepare.py /tmp/xynova-source-cache
blender -b --factory-startup --python-exit-code 1 -P tools/xynova/validate.py
python3 tools/xynova/catalog.py
npm test
npm run build
```

启动生产预览后，可用 `node tools/xynova/preview-check.mjs http://127.0.0.1:4173/xynova.html --headed` 复验四套资源的加载、角度控制、联动、显示切换、源网格、下载和窄屏布局，并采集当前设备的转台帧间隔。

## 工业客户版 PPT 资产（2026-12-10）

工业版网页 PPT 打开方式为 `deck.html?v=industrial`。设计方案和资产需求见销售工作区《工业客户介绍PPT_3D设计方案》《工业客户介绍PPT_3D资产需求》。全部文件放在 [`public/xynova/industrial/`](../../public/xynova/industrial/)。逐个文件的节点、用途和对应页面见 [catalog.json](../../public/xynova/industrial/catalog.json)。页面通过 [`src/deck/industrial/assets.ts`](../../src/deck/industrial/assets.ts) 加载。任何一个文件缺失或读不出来时，页面改用代码生成的占位件，整份 PPT 照常运行。

| 预览 | |
|---|---|
| [![厂房](industrial-factory.png)](industrial-factory.png) | [![工位模块](industrial-stations.png)](industrial-stations.png) |
| [![展厅人形](industrial-visitors.png)](industrial-visitors.png) | [![实验台](industrial-lab.png)](industrial-lab.png) |

**工件与动作（P0）。**
- **工件。** `workpieces.glb` 含 8 种中性工件，原点在底面中心，每件 96–884 个三角面。每件带凸包碰撞代理 `*_col`，L 形件的代理按两块板分开。
- **Flex 2。** `flex2-industrial.json` 含两类片段：
  - `grasp_wp_*` 每种工件一段，算法是逐指合拢到首次接触（间隙 0.38 mm，与第一轮 contact.py 相同）。
  - `grasp_miss` 和 `grasp_retry` 用圆柱演示空抓再抓。工件位姿随时间给在 `propKeys` 里。
- **Synca XFS。** `synca-industrial.json` 的 `bin_sort_wp_*` 是从上往下抓取、在两个料盒之间搬运的动作。6 秒一个循环，首尾姿态相同。
- **料盒和支柱的定法。**
  - **料盒位置。** 料盒位置按手臂和小臂扫过的空间来定：在离 Synca 0.46–0.54 m、比底座高 0.20–0.44 m 的范围里搜索，料盒底面最终放在比 Synca 底座高 0.20 m 处。
  - **料盒形状。** 料盒做成斜口零件盒，每面墙取不被扫到的最大高度，写在 `bins.tote.wallHeightMm` 里。
  - **支柱。** 手指会绕到部分工件下面，所以支柱的位置是在工件底面网格中找出整个合拢过程都不被经过的空位，写在每段的 `support.posts` 里。
- **工作台。** 工作台按全部分料片段的扫掠空间生成：Synca 装在下层台面上，每个料盒各有一个支座。两个支座之间留空，因为肘部从这里经过。

**复验。** 结果写在 [validation.json](../../public/xynova/industrial/validation.json)。
- **限位与运动学。** 所有新片段逐帧在关节限位内，mimic 关节由控制器求出。与现有 GLB 的节点链对比 FK：Flex 2 最大偏差约 0.0001 mm，Synca 约 0.0003 mm。
- **穿插。** 手和工件、工件和料盒、手和支柱逐帧检查，全部片段的最大穿插都不超过 0.005 mm，验收线是 1 mm。
- **模型文件。** 10 个 GLB 全部通过 Khronos glTF Validator，0 错误、0 警告。
- **帧率。** 实测见 [performance.json](performance.json) 的 `industrialDeck`。设备是 Intel Arc 130T 集成显卡的笔记本，开阴影、1920 × 1080。最重的 P9、P10、P12 三页平均都是 60 fps。

**重建。** 在项目根目录执行。`P0_CACHE=1` 会复用 `%TEMP%/xynova_synca_fits.pkl` 里的 Synca 手部拟合结果。公司 DLP 会加密 Blender 写出的 `.glb`，重建后要先解密，再跑校验。

```sh
blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/build_p0.py -- wp flex synca
for a in bins workbench cabinet machine fixtures factory visitors lab stations; do
  blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_$a.py
done
```

## 独立交付包

在项目根目录运行 `python3 tools/xynova/bundle.py` 可生成 `deliverables/Hand-Atlas.zip`。脚本先核对资产目录中的 SHA-256，再单独编译预览器和本地字体。解压后运行 `python3 preview.py` 即可打开预览；四套模型、控制器源码、构建脚本、许可和验证报告随包提供。
