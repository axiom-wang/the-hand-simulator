// 改这里的内容即可更新 PPT（保持 JSON 格式，改完刷新浏览器）
window.__XYNOVA_DATA__=window.__XYNOVA_DATA__||{};
window.__XYNOVA_DATA__["/deck/competitors.json"]={
  "_说明": "竞品对比数据。竞品参数更新时只改这个文件。口径以《曦诺与舞肌及Sharpa竞品对比》（2026-12-02）和《参数口径表》第一部分为准。",
  "asOf": "2026-12",
  "footnote": "数据截至 2026-12，Wuji 为 2.2 Beta 非触觉样机，完整对比与来源见附录（按 A 键）",
  "columns": [
    { "id": "flex2", "name": "Flex 2", "maker": "曦诺", "ours": true },
    { "id": "prima1", "name": "Prima 1", "maker": "曦诺", "ours": true },
    { "id": "wuji", "name": "Wuji Hand 2.2 Beta", "maker": "舞肌" },
    { "id": "w01", "name": "Sharpa Wave W01", "maker": "Sharpa" },
    { "id": "w02", "name": "Sharpa Wave W02", "maker": "Sharpa" }
  ],
  "rows": [
    { "id": "drive", "label": "驱动 / 主动轴", "main": true, "values": ["腱绳 + 直驱，19（含腕 2）", "全直驱，22", "直驱，20", "22", "21"] },
    { "id": "weight", "label": "手部重量", "main": true, "values": ["手掌 400g（含小臂 ≤2kg）", "850g", "裸手 650g", "1.3kg", "<750g"] },
    { "id": "touch", "label": "触觉", "main": true, "values": ["全掌压阻 + ToF + 可选腕部相机", "五指视触觉，三维力", "本样机无触觉", "指尖动态触觉阵列", "指尖 + 掌面电子皮肤"] },
    { "id": "grip", "label": "最小抓握直径", "main": true, "values": ["6mm", "10mm", "0mm", "10mm", "0mm"] },
    { "id": "ip", "label": "防护", "main": true, "values": ["IP30", "未做防水设计", "待确认", "IP20", "裸手 IP54"] },
    { "id": "load", "label": "负载（含测试口径）", "main": false, "values": ["单手额定抓取 4kg，短时 12kg，均不借助手臂", "垂直腕屈指提拉 20kg，平举 10kg；额定抓握负载 ≥1.5kg", "公开规格未给额定负载，按配置确认", "40 / 24kg（Wave / Wave SE），官网未注明姿态与持续时间", "公开规格页未列，按配置确认"] },
    { "id": "io", "label": "通信与供电", "main": false, "values": ["48V；CAN FD / EtherCAT；深度相机走 USB Type-C", "24V；CAN FD / EtherCAT", "12V；RJ45 100BASE-TX", "18–28V；1000BASE-T", "公开规格页未列，按配置确认"] },
    { "id": "dev", "label": "开发与仿真工具", "main": false, "values": ["SDK、上位机、ROS 1/2、URDF、MuJoCo / Isaac Lab", "手控制 SDK、独立视触觉 SDK、ROS 1/2、URDF、MuJoCo / Isaac Lab", "Python / C SDK；URDF / MJCF / USD", "Wave SDK（Linux x86_64 / ARM64）；ROS 示例；URDF / XML / USD", "接口、SDK 与模型按交付配置确认"] }
  ],
  "bestFor": {
    "label": "最适合",
    "values": [
      "已有机械臂，要把腕部视觉、接近觉和接触感知接进同一任务",
      "多关节独立控制、低反驱力下的指尖接触研究",
      "快速搭示教链路：配套手套、动作映射与录制工具",
      "依赖指尖六维力 / 力矩或原始触觉图像",
      "需要手指与掌面触觉覆盖，或现场要防飞溅"
    ]
  },
  "conclusion": "按场景选，而不是按单项参数选",
  "sources": [
    { "product": "Flex 2", "items": [
      { "label": "Flex 2 用户手册 V2.6（2026-11-16）", "url": "本地手册：01_产品/手册/Flex 2 用户手册 V2.6.pdf" },
      { "label": "Flex 2 产品手册 V1.3", "url": "本地手册：01_产品/手册/Flex 2 产品手册 V1.3.pdf" },
      { "label": "官网 · 手掌重量", "url": "https://www.xynova.com.cn/xynova-flex-2" },
      { "label": "关节模型 URDF V1.1.0", "url": "https://github.com/xynova-tech/Flex2/releases/tag/Urdf-V1.1.0" }
    ] },
    { "product": "Prima 1", "items": [
      { "label": "Prima 1 产品手册 V1.5", "url": "本地手册：01_产品/手册/Prima 1 产品手册 V1.5.pdf" },
      { "label": "Prima 1 用户手册 V1.5（2026-10-23）", "url": "本地手册：01_产品/手册/Prima 1 用户手册 V1.5.pdf" },
      { "label": "官方仓库", "url": "https://github.com/xynova-tech/Prima1" }
    ] },
    { "product": "Synca XFS", "items": [
      { "label": "Synca XFS 混驱臂手一体用户手册 V1.3", "url": "本地手册：01_产品/手册/Synca XFS 混驱臂手一体用户手册 V1.3.pdf" },
      { "label": "上位机、SDK 与 URDF", "url": "https://github.com/xynova-tech/Synca-XFS#downloads" }
    ] },
    { "product": "Wuji Hand 2.2 Beta", "items": [
      { "label": "2.2 Beta 产品介绍", "url": "https://docs.wuji.tech/docs/zh/wuji-hand/latest/overview" },
      { "label": "用户须知", "url": "https://docs.wuji.tech/docs/zh/wuji-hand/latest/user-notice" },
      { "label": "SDK 安装", "url": "https://docs.wuji.tech/docs/zh/wuji-sdk/latest/quick-start" }
    ] },
    { "product": "Sharpa Wave W01", "items": [
      { "label": "W01 规格", "url": "https://www.sharpa.com/pages/w01" },
      { "label": "Wave SE 配置", "url": "https://www.nvidia.com/en-us/on-demand/session/aidaysg26-ad11016/" },
      { "label": "W01 防护（用户手册）", "url": "https://sharpa-robotics.github.io/sharpa-docs/?lang=en#6-environmental-reliability" },
      { "label": "Wave SDK", "url": "https://github.com/sharpa-robotics/sharpa-wave-sdk" }
    ] },
    { "product": "Sharpa Wave W02", "items": [
      { "label": "W02 规格", "url": "https://www.sharpa.com/pages/w02" }
    ] },
    { "product": "Sharpa Droid D01", "items": [
      { "label": "D01 规格", "url": "https://www.sharpa.com/pages/d01" },
      { "label": "D01 用户手册", "url": "https://sharpa-robotics.github.io/sharpa-docs/?lang=en#doxcnJYK2QL7jL6etrVSkQDIQqb" }
    ] }
  ],
  "sourcesRetrieved": "2026-12-02",
  "synca": {
    "columns": ["Synca XFS", "Sharpa Droid D01"],
    "rows": [
      { "label": "集成范围", "values": ["单侧臂、腕、手，臂腕合计 7 轴", "双臂整机，每臂 7 轴，集成 Wave W01、机身电子皮肤与原生遥操作"] },
      { "label": "本体质量与负载", "values": ["单臂手本体 ≤11kg，最大负载 3kg", "约 40kg（不含底盘），每臂额定负载 5kg"] },
      { "label": "工作空间口径", "values": ["臂展 686.5mm（J2 中心至腕轴中心）", "含手双臂展 1,900mm"] },
      { "label": "适合先验证", "values": ["已有工作台，或已有整机平台要集成单侧上肢", "要做双臂协作、全身接触感知或整机遥操作"] }
    ]
  }
};
