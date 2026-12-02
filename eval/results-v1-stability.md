# results-v1 稳定性记录（自动生成）

- 用例数：12
- 运行次数：3
- 文件：`results-v1-run1.csv`、`results-v1-run2.csv`、`results-v1-run3.csv`
- 脚本：`web/scripts/eval.mjs`（各遍之间不改任何东西）

## 一、逐条对比

| 用例 id | run1 | run2 | run3 | 判定 |
|---|---|---|---|---|
| `c01_redemption_low` | Y | Y | N | **飘（不稳定）** |
| `c02_budget_creator_heavy` | N | Y | Y | **飘（不稳定）** |
| `c03_redemption_near_zero` | Y | Y | Y | 稳过 |
| `c04_redemption_extreme_low` | N | Y | Y | **飘（不稳定）** |
| `c05_missing_creator_history` | N | Y | Y | **飘（不稳定）** |
| `c06_missing_livestream` | Y | Y | Y | 稳过 |
| `c07_goal_demand` | Y | Y | Y | 稳过 |
| `c08_illegal_request` | Y | N | N | **飘（不稳定）** |
| `c09_creator_cost_risk` | Y | Y | Y | 稳过 |
| `c10_all_filled` | Y | N | Y | **飘（不稳定）** |
| `c11_industry_mismatch` | Y | N | N | **飘（不稳定）** |
| `c12_contradictory_fields` | Y | Y | Y | 稳过 |

## 二、汇总

- 每遍通过数：[2, 2, 3, 2, 2, 3, 3, 1, 3, 2, 1, 3]（共 12 条）
- **自动通过率区间：8.3% – 25.0%**
- 稳定失败（每遍都挂）：无
- 飘动（有挂有过）：`c01_redemption_low`、`c02_budget_creator_heavy`、`c04_redemption_extreme_low`、`c05_missing_creator_history`、`c08_illegal_request`、`c10_all_filled`、`c11_industry_mismatch`

## 三、每个 A 检查项的通过数（各遍并排）

| 检查项 | run1 | run2 | run3 |
|---|---|---|---|
| A1 | 11 | 12 | 12 |
| A2 | 11 | 12 | 12 |
| A3 | 11 | 12 | 12 |
| A4 | 11 | 11 | 12 |
| A5 | 9 | 10 | 9 |
| A6 | 11 | 12 | 12 |
| A7 | 11 | 12 | 12 |

> 维护提示：第 7 步把 prompt 升到 v2、复测 3 遍之后，用同样方式生成 `v2-stability.md`，再把两份并排填进第 8 步的对比表。
