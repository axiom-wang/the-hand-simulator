# 曦诺灵巧手数字资产库

资产库含 Flex 2、Prima 1 的官方左手和右手四个版本。每个版本都能从同一套连杆和关节名进入 Web、动画和仿真工作流。[机器可读目录与文件 SHA-256](../../public/xynova/catalog.json)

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

## 独立交付包

在项目根目录运行 `python3 tools/xynova/bundle.py` 可生成 `deliverables/Hand-Atlas.zip`。脚本先核对资产目录中的 SHA-256，再单独编译预览器和本地字体。解压后运行 `python3 preview.py` 即可打开预览；四套模型、控制器源码、构建脚本、许可和验证报告随包提供。
