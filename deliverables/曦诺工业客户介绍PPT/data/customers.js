// 第 11 页「您的场景」的客户数据。
// 换客户：把下一行的名字改成下面某个客户（_default 为中性示例）；新增客户：照样复制一段，改名字和内容。
window.__XYNOVA_CUSTOMER__="云尖信息";
window.__XYNOVA_DATA__=window.__XYNOVA_DATA__||{};

// ── _default ──
window.__XYNOVA_DATA__["/deck/customers/_default.json"]={
  "customer": "",
  "kicker": "您的场景",
  "title": "建议先从一个工位开始",
  "stations": [
    { "module": "sort", "label": "分拣", "lit": true, "at": [0, 0] },
    { "module": "load", "label": "上下料", "tag": "待评估", "at": [1, 0] },
    { "module": "assemble", "label": "装配", "tag": "下一步", "at": [2, 0] }
  ],
  "source": "场景由模块重建 · 工位排布为示意",
  "_note": "没有选客户时用的中性示例。换客户：复制本文件，改 title、stations（module 取 sort/load/insert/press/assemble/pack；lit 为 true 的是建议先做的那个；tag 写“下一步”或“待评估”）。需要厂区块时加 site：{ baseLabel, label, areaRatio, at }，没有 areaRatio 就不画。"
};

// ── 云尖信息 ──
window.__XYNOVA_DATA__["/deck/customers/%E4%BA%91%E5%B0%96%E4%BF%A1%E6%81%AF.json"]={
  "customer": "云尖信息",
  "kicker": "您的场景",
  "title": "建议先从分料开始",
  "stations": [
    { "module": "sort", "label": "分料", "lit": true, "at": [0, 0] },
    { "module": "insert", "label": "插件", "tag": "待评估", "at": [1, 0] },
    { "module": "press", "label": "成型", "tag": "待评估", "at": [2, 0] }
  ],
  "site": { "baseLabel": "现有厂区", "label": "新基地", "areaRatio": 2.5, "at": [1, -1] },
  "source": "场景由模块重建，不对应现场照片 · 工位排布与大小为示意",
  "_note": "依据 02_客户/云尖信息/工业版PPT_专属页.md。2.5 倍和约 170 亩是 12-04 电话里李总说的，待看现场时核实，屏幕上不写数字。看现场后更新分料工位的选择。"
};
