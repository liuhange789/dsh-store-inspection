# 门店巡店报告生成 · dsh-store-inspection

把「巡店检查表 + 拍照要求」搬到本地：店长按检查项上传照片，插件自动归类问题、生成整改任务（责任人 + 截止时间），最后一键输出可打印、可直接转发的巡店报告。

## 它解决什么

连锁门店巡店最常见的三个坑：

- 检查项写在纸上，照片散在微信群，月底汇总靠人翻聊天记录；
- 发现了问题，但「谁改、什么时候改」没人跟；
- 督导要报告时，临时拼图、复制粘贴，格式每次都不一样。

这个插件不做 AI 图片识别，只做三件事：**照片按检查项存档、问题自动列清单、整改任务自动分派**。判断由店长/督导现场做出，工具负责留痕和汇总。

## 四步用法

1. **定义检查表**：`inspect_template_save` 保存门店自己的检查项和拍照要求；也可以 `preset: "standard"` 一键写入内置的六项标准巡店表（冷链、临期、价签、消防、收银台、员工仪容）。
2. **开始巡店**：`inspect_start` 指定门店、巡店人、日期，系统按模板生成待检查项。
3. **上传照片 + 标记结果**：`inspect_upload_photos` 按检查项传照片（本地归档、哈希去重）；`inspect_mark_item` 标记合格 / 有问题 / 不适用。标记有问题时自动生成整改任务，默认责任人为门店负责人，截止日期按整改天数计算。
4. **出报告**：`inspect_report` 输出 Markdown + A4 打印优化 HTML，HTML 默认内嵌照片，单个文件即可转发。

## 检查项模板

```json
{
  "id": "my-store",
  "name": "我的门店巡店表",
  "storeType": "社区生鲜店",
  "items": [
    {
      "id": "cold-storage",
      "name": "冷藏柜温度",
      "category": "冷链管理",
      "requirement": "拍摄温度显示面板，温度应在 0–8℃",
      "photoCount": 1,
      "issuePresets": ["冷藏柜温度显示缺失", "冷藏柜温度超出范围"],
      "defaultOwner": "王店长",
      "defaultDueDays": 2
    }
  ]
}
```

- `photoCount`：该项至少需要的照片数，不足会在报告里单列「照片未达标项」；
- `issuePresets`：常见问题，供现场快速勾选；
- `defaultOwner` / `defaultDueDays`：该检查项的默认整改责任人与天数，未填则用全局配置。

## 问题与整改任务

- 标记 `fail` 时传 `issues`（字符串或 `{ title, severity, owner, dueDate, note }`），每条问题自动生成一个整改任务；
- 临时发现的问题用 `inspect_issue_add` 手动补录；
- 任务用 `inspect_task_update` 更新状态（待整改 / 已完成 / 已取消）、责任人和截止日期；
- 重新标记为合格会清掉该项的自动任务，但保留手动补录的问题，避免误删。

## 照片存档

- 照片复制到数据目录 `photos/<巡店编号>/`，原图不改、不压缩；
- 按 SHA-256 去重，同一个文件重复上传只保留一份；
- 支持 jpg / jpeg / png / webp / bmp / gif，单个检查项默认最多 9 张；
- 报告 HTML 默认把照片转成 base64 内嵌，转发给老板或区域经理不会丢图；数据量大时可配置 `report.embedPhotos=false` 改用相对路径。

## 报告内容

- 门店信息、巡店日期、巡店人、模板、状态；
- 概览：检查项 / 已检查 / 合格 / 问题项 / 照片未达标 / 待整改；
- 问题与整改任务：编号、检查项、问题描述、级别、责任人、截止日期、状态、备注；
- 检查项明细：结果、照片数量、拍照要求、现场备注；
- 照片存档：按检查项分组，附文件名、大小与归档路径。

## 工具

| 工具 | 作用 |
| --- | --- |
| `inspect_template_save` | 保存/更新巡店模板，或写入内置标准模板 |
| `inspect_template_list` | 查看模板清单 |
| `inspect_start` | 开始一次巡店，生成待检查项 |
| `inspect_upload_photos` | 按检查项上传照片，归档并去重 |
| `inspect_mark_item` | 标记检查结果，自动生成整改任务 |
| `inspect_issue_add` | 手动补录问题 |
| `inspect_task_update` | 更新整改任务状态/责任人/截止日期 |
| `inspect_get` | 查看巡店明细或历史列表 |
| `inspect_report` | 导出 Markdown + 可打印 HTML 报告 |
| `inspect_config` | 默认整改天数、责任人、照片上限、报告样式 |

## 安装

```bash
dsh plugin --profile web add dsh-store-inspection
```

数据默认保存在 `$DSH_HOME/storages/dsh-store-inspection/`，可用 `dataDir` 参数或 `DSH_WORKSHOP_DATA_DIR` 环境变量指定。

## 边界

- **不做 AI 图片识别**：照片只做存档与展示，问题由现场人员判断，避免误判带来的执行风险；
- 不做跨门店排行、不做总部审批流，只覆盖「检查 → 问题 → 整改 → 报告」这一段；
- 报告是巡店工作记录，不替代消防、食安等法定检查文书；
- 所有照片和报告都在本机生成，不上传云端。
