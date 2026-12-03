"""复算示例店的 7 维评分 / 预算分配 / 模拟区间，与 lib/engine/*.ts 的算法逐行对应。
只为核对 PRD 里要引用的数字，不产出业务产物。"""

P50 = dict(avgTicket=95, redemptionRate=0.46, repeatRate=0.13, roi=1.6, cac=32,
           creatorCostPerPost=1500, contentWeeklyPosts=3, localPushCpm=28)
P75 = dict(avgTicket=135, redemptionRate=0.62, repeatRate=0.24, roi=2.4, cac=21,
           creatorCostPerPost=2600, contentWeeklyPosts=6, localPushCpm=19)

profile = dict(avgTicket=120, costPerOrder=48, monthlyBudget=20000,
               soldOrders=1000, redeemedOrders=550, visitedCustomers=500, repeatCustomers=90,
               creatorHistory="ongoing", livestreamFreq="monthly", weeklyContentCount=3,
               storeCount=1, targetLift=0.20)
channels = {"creator": 9000, "content": 5000, "livestream": 4000, "search": 2000, "localpush": 0}

redemption = profile["redeemedOrders"] / profile["soldOrders"]
repeat = profile["repeatCustomers"] / profile["visitedCustomers"]
margin = (profile["avgTicket"] - profile["costPerOrder"]) / profile["avgTicket"]
total_spend = sum(channels.values())
creator_share = channels["creator"] / total_spend
budget = profile["monthlyBudget"]

clamp = lambda v, lo=1, hi=5: min(hi, max(lo, round(v * 10) / 10))
pct = lambda v: f"{round(v*1000)/10}%"

# ---- 1 目标契合度 ----
goal, lift = 5.0, profile["targetLift"]
goal_ded = []
if lift > 0.3:
    goal = 2.2
elif lift > 0.2:
    goal = 2.8
elif lift > 0.15:
    goal = 3.5
elif lift > 0.1:
    goal = 4.2
if budget < 12000:
    goal -= 0.5
    goal_ded.append("预算偏低")
goal = clamp(goal)

# ---- 2 预算可行性 ----
MIN = {"content": 3000, "creator": 4000, "livestream": 4000, "search": 1500, "localpush": 1500}
MIN_TOTAL = sum(MIN.values())
coverage = budget / MIN_TOTAL
bs = 5 if coverage >= 2 else 4.5 if coverage >= 1.5 else 4 if coverage >= 1.2 else 3.5 if coverage >= 1 else 2.8 if coverage >= 0.7 else 2
bud_ded = []
if coverage < 1:
    bud_ded.append("低于最小投放额合计")
elif coverage < 1.5:
    bud_ded.append("刚覆盖最小投放额，没有测试与迭代空间")
if budget > 40000:
    bs -= 0.5
    bud_ded.append("预算高于 4 万")
budget_score = clamp(bs)

# ---- 3 预期 ROI ----
def per(v, p50, p75):
    if v is None:
        return 2.5
    if v >= p75:
        return 4.6
    if v >= p50:
        return 3.6
    return 2.6

roi = clamp(0.6 * per(redemption, P50["redemptionRate"], P75["redemptionRate"])
            + 0.4 * per(repeat, P50["repeatRate"], P75["repeatRate"]))
roi_ded = []
if redemption < P75["redemptionRate"]:
    roi_ded.append("核销率未达行业前 25%")
if repeat < P50["repeatRate"]:
    roi_ded.append("复购率低于行业中位")
if budget > 40000:
    roi -= 0.4
if budget < 8000:
    roi -= 0.3
roi = clamp(roi)

# ---- 4 竞争差异化 ----
max_ticket = 138
diff, diff_ded = 3.0, []
if creator_share < 0.35:
    diff += 0.5
else:
    diff_ded.append("达人占预算 45%，打法同质")
if channels["localpush"] == 0:
    diff += 0.5
if profile["avgTicket"] >= max_ticket:
    diff += 0.3
if profile["creatorHistory"] == "ongoing":
    diff += 0.3
if profile["creatorHistory"] == "none":
    diff -= 0.5
if profile["livestreamFreq"] != "weekly":
    diff -= 0.6
    diff_ded.append("直播频次低于竞品")
diff = clamp(diff)

# ---- 5 执行难度 ----
exe, exe_ded = 3.8, []
if profile["storeCount"] == 1:
    exe += 0.4
if profile["weeklyContentCount"] is None:
    exe -= 0.5
elif profile["weeklyContentCount"] < 3:
    exe -= 0.8
if profile["livestreamFreq"] != "weekly":
    exe -= 0.8
    exe_ded.append("直播经验不足")
if budget < 12000:
    exe -= 0.4
exe = clamp(exe)

# ---- 6 数据置信度 ----
conf, conf_ded = 5.0, []
for f in ("creatorHistory", "livestreamFreq", "weeklyContentCount"):
    if profile[f] is None:
        conf -= 0.6
if redemption is None:
    conf -= 0.8
if repeat is None:
    conf -= 0.8
conf -= 0.3; conf_ded.append("商家自报口径，未经平台校验")
conf -= 0.2; conf_ded.append("竞品数据基于公开可见内容，存在滞后")
conf -= 0.2; conf_ded.append("行业基准为模拟数据")
conf = clamp(conf)

# ---- 7 合规风险 ----
comp = 5.0
if lift >= 0.2:
    comp -= 0.5
comp = clamp(comp)

W = dict(goal=0.20, budget=0.15, roi=0.20, diff=0.15, exe=0.10, conf=0.10, comp=0.10)
items = [("目标契合度", W["goal"], goal), ("预算可行性", W["budget"], budget_score),
         ("预期投入产出比", W["roi"], roi), ("竞争差异化", W["diff"], diff),
         ("执行难度", W["exe"], exe), ("数据置信度", W["conf"], conf), ("合规风险", W["comp"], comp)]
total = round(sum(s * w for _, w, s in items) * 10) / 10
grade = "优秀" if total >= 4.2 else "良好" if total >= 3.5 else "一般" if total >= 2.8 else "偏弱"
level = "high" if conf >= 4 else "medium" if conf >= 2.8 else "low"

print("=== 派生 ===")
print(f"核销率 {pct(redemption)} / 复购率 {pct(repeat)} / 毛利率 {pct(margin)} / 达人占比 {pct(creator_share)}")
print(f"MINIMUM_TOTAL {MIN_TOTAL} / coverage {round(coverage,3)}")
print("\n=== 7 维（权重 × 分数）===")
for label, w, s in items:
    print(f"  {label:<14} {w:.2f} × {s:.1f} = {w*s:.3f}")
print(f"  加权总分 {total} / 5 → {grade}；置信度 {level} {round(conf/5*100)}%")
print("  扣分：" , "; ".join(goal_ded + bud_ded + roi_ded + diff_ded + exe_ded + conf_ded))

# ---- 预算分配 ----
BASE = {"content": 0.20, "creator": 0.30, "livestream": 0.25, "search": 0.15, "localpush": 0.10}
w = dict(BASE)
if profile["creatorHistory"] == "none":
    w["creator"] -= 0.08; w["content"] += 0.05; w["livestream"] += 0.03
if profile["livestreamFreq"] == "none":
    w["livestream"] += 0.05; w["creator"] -= 0.05
if redemption < P75["redemptionRate"]:
    w["livestream"] += 0.03; w["search"] += 0.02; w["creator"] -= 0.05
if channels["localpush"] == 0:
    w["localpush"] = 0.08
if budget < 12000:
    w["creator"] *= 0.8; w["search"] *= 0.8; w["localpush"] *= 0.7
tw = sum(w.values())
raw = {k: budget * v / tw for k, v in w.items()}
rounded = {k: round(v / 100) * 100 for k, v in raw.items()}
drift = budget - sum(rounded.values())
mx = max(rounded, key=lambda k: rounded[k])
rounded[mx] += drift
print("\n=== 预算分配（权重归一化 → 取整到 100 元 → 尾差补最大项）===")
print("  权重:", {k: round(v, 3) for k, v in w.items()}, "合计", round(tw, 3))
for k in BASE:
    print(f"  {k:<10} 权重 {w[k]/tw:6.2%}  金额 ¥{rounded[k]:>5}  当前 ¥{channels[k]:>5}  差 {rounded[k]-channels[k]:+}")
print("  合计", sum(rounded.values()))

# ---- 模拟 ----
factor = 1.0
if redemption >= P75["redemptionRate"]:
    factor += 0.08
elif redemption >= P50["redemptionRate"]:
    factor += 0.03
else:
    factor -= 0.05
if repeat >= P50["repeatRate"]:
    factor += 0.03
if budget < 12000:
    factor -= 0.12
if budget > 40000:
    factor -= 0.05
factor = max(0.8, min(1.15, factor))
cur = budget * P50["roi"]
low = round(cur * factor / 500) * 500
high = round(budget * P75["roi"] * factor / 500) * 500
print("\n=== 模拟区间 ===")
print(f"  factor {factor:.2f}; currentGmv {cur:.0f}; 区间 {low} ~ {high}; "
      f"提升 {pct(low/cur-1)} ~ {pct(high/cur-1)}；目标 {pct(lift)} 落在区间内={lift<=high/cur-1}")
