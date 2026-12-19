export const currentReleaseNotes = {
  date: "2026-12-19",
  highlights: {
    zh: [
      "修复批量导出漏行和独立实物导入覆盖，预演显示金额和币种，统一证书查重。",
      "修复千张卡库的制图和分享加载问题。合影按需加载，批量补图可限量，人工换图保留原任务。",
      "备份支持复检，图片可完整检查。同一天有多份备份时可选定恢复来源。",
      "汇率修改会检查冲突，估值过期提醒统一。桌面与应用内使用同一标志。"
    ],
    en: [
      "Large exports retain selected cards. Separate copies get new IDs. Import previews show prices and currencies and use the same certificate matching as card entry.",
      "Studio and sharing work with large collections. Group photos load on demand. Set a batch limit and retain job history after manual replacements.",
      "Verify a backup, check image contents and choose which copy to restore when several were made on the same day.",
      "Exchange rate edits detect conflicts. Valuation reminders use one rule. The desktop and app share the same logo."
    ]
  }
};
