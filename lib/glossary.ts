export interface GlossaryEntry {
    /** 页面上出现的词，必须和正文写法一致 */
    key: string;
    /** 中文全称 */
    fullName: string;
    /** 一句人话 */
    plain: string;
    /** 本场景的具体例子 */
    example: string;
  }
  
  /**
   * 术语库：面向刚入门的中小商家，一律避免黑话。
   * 正文里出现的专业词，都用 <Term k="词" /> 包起来，点一下就能看到这里的内容。
   */
  export const GLOSSARY: GlossaryEntry[] = [
    {
      key: "GMV",
      fullName: "成交总额（Gross Merchandise Volume）",
      plain: "卖出去的总金额。注意它是「卖出」的金额，不等于「到店核销」的金额。",
      example: "本月卖出 1000 单、平均 120 元，GMV 约 12 万元。",
    },
    {
      key: "核销",
      fullName: "到店核销",
      plain: "客人在抖音买了券，真的到店里用掉了。只买不来，就只能算售出，不算核销。",
      example: "卖出 1000 张券，其中 550 张真的来店里用了。",
    },
    {
      key: "核销率",
      fullName: "团购核销率",
      plain: "买了券的客人里，真正到店用掉的比例。它决定投出去的钱有多少变成真实生意。",
      example: "550 ÷ 1000 = 55%。",
    },
    {
      key: "复购率",
      fullName: "客户复购率",
      plain: "一段时间里，又来消费过的客人占所有客人的比例。反映老客愿不愿意再来。",
      example: "90 天里来过 500 位客人，其中 90 位来过两次以上 → 18%。",
    },
    {
      key: "客单价",
      fullName: "平均客单价",
      plain: "平均每位客人一单花多少钱。",
      example: "一天营业额 12000 元、接待 100 单 → 客单价 120 元。",
    },
    {
      key: "毛利率",
      fullName: "菜品毛利率",
      plain: "每收 100 元，扣掉卖这一单必须先花掉的钱之后，还剩多少。剩下的钱要用来付房租、工资和利润。",
      example: "(120 − 48) ÷ 120 = 60%。",
    },
    {
      key: "变动成本",
      fullName: "每单变动成本（直接成本）",
      plain:
        "卖一单就多花一份的钱。房租、员工工资这类「卖不卖都要付」的钱属于固定成本，不算在这里。",
      example: "食材、炭、打包盒、平台佣金加起来，平均每单 48 元。",
    },
    {
      key: "ROI",
      fullName: "投入产出比（Return On Investment）",
      plain: "每花 1 元广告费，能换回多少元核销成交额。",
      example: "花 1 万元换回 2 万元核销成交额，ROI = 2。",
    },
    {
      key: "CAC",
      fullName: "单次获客成本（Customer Acquisition Cost）",
      plain: "平均花多少钱换来一位到店客人。越低越好。",
      example: "本地推花 600 元带来 20 位到店客人 → CAC = 30 元。",
    },
    {
      key: "CPM",
      fullName: "千次曝光成本（Cost Per Mille）",
      plain: "广告被看到 1000 次要花多少钱。用来判断流量贵不贵，越低越好。",
      example: "花 28 元让广告被看到 1000 次 → CPM = 28 元。",
    },
    {
      key: "行业中位",
      fullName: "行业中位水平（p50）",
      plain: "把同行业门店的数字从小到大排队，站在正中间那家的水平。一半门店比它好，一半比它差。",
      example: "深圳烤肉行业核销率中位是 46%。",
    },
    {
      key: "行业前 25%",
      fullName: "行业前 25% 水平（p75）",
      plain: "同行业里做得比较好的那一批门店达到的水平。做到这个数，就算不错了。",
      example: "行业核销率前 25% 是 62%。",
    },
    {
      key: "数据置信度",
      fullName: "数据置信度",
      plain:
        "这份结论有多大把握。你填的信息越全、来源越可靠，把握越大；缺信息就会下调，并明确告诉你缺什么。",
      example: "三项关键信息没填时，置信度会显示为「中」。",
    },
    {
      key: "加权总分",
      fullName: "加权总分",
      plain:
        "7 个维度各自打分后，按重要性合成一个总分。重要的项份量更大，不是简单平均。",
      example: "目标契合度占 20%、合规风险占 10%，前者对总分影响更大。",
    },
    {
      key: "达人探店",
      fullName: "达人探店合作",
      plain: "请抖音上的探店博主到店拍视频、发内容，帮门店带来曝光和新客。",
      example: "合作 6 位腰部达人，单条内容成本约 1500 元。",
    },
    {
      key: "本地推",
      fullName: "本地推广（付费流量工具）",
      plain: "抖音的本地广告，可以按门店周边范围和人群定向投放，属于付费流量。",
      example: "定向门店 3 公里内的 25-35 岁人群。",
    },
    {
      key: "团购卡",
      fullName: "团购卡 / 搜索卡",
      plain:
        "客人在抖音搜索或逛团购入口时看到的门店卡片。卡片上的头图、套餐名和价格，决定他要不要点进来。",
      example: "把卡片头图换成出品实拍，点击率通常会有变化。",
    },
  ];
  
  export function lookupGlossary(key: string): GlossaryEntry | undefined {
    return GLOSSARY.find((entry) => entry.key === key);
  }
  