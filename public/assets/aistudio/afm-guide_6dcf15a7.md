# Paper 2: Advanced Financial Management (AFM) - ICAI Exam Craft Guide

## 1. Question Architecture & Complexity Patterns

- **Part I (MCQs - 30 Marks):** 5 Integrated Case Scenarios of 3 MCQs each (2 marks per MCQ). Each scenario tests a cohesive quantitative or conceptual mini-case (e.g., SGB Real Return & Indexed Capital Gain, Real Options / Risk-Neutral Valuation, M&A Defense Tactics, Portfolio VaR & Diversification Benefit, Forward Contract Early Settlement / Cancellation / MTM).
- **Part II (Descriptive - 70 Marks):**
  - **Q1 (14 Marks - Compulsory):** Split into `6 + 4 + 4` (e.g., International Capital Budgeting with Currency Swap + Equity Valuation H-Model + Sustainable Growth Rate / Credit Analysis theory).
  - **Q2 to Q6 (14 Marks each):** Typically `6 + 4 + 4`, `5 + 7 + 2`, or `7 + 7`. Covers Portfolio Management (APT, Sharpe Single Index), Derivatives (Options ITM/ATM/OTM, Zero-Cost Collar, Black-Scholes), International Finance (IRP, APV), Mutual Funds (Dividend vs. Bonus Plan, Closed-Ended Fund Geometric Mean), Corporate Valuation (Two-Stage FCFE), Risk Management (Bank ALCO Gap/EaR), and M&A (Synergy, Hybrid Cash/Equity/Debt Offer Ranking). Includes one 4-mark theory/conceptual question per main question (e.g., Startup Financing True/False, NPA Securitization, Elliot Wave Theory, Transaction vs. Translation Exposure).

## 2. Formula vs. Table Decision Rule (Critical)

- **Use Direct Formula with Explicit Variable Definitions:**
  - **H-Model, Gordon Growth, CAPM, APT, Sharpe `Z_i`, Black-Scholes (`d_2`, Put-Call Parity):** State the exact formula first, define every variable (`g_n`, `g_c`, `H_1`, `R_f`, `lambda`), substitute values cleanly, and compute.
  - **Zero-Cost Collar / Implied Growth Rate (`g`) / Long-Short Portfolio (`L` and `S`):** Set up explicit algebraic equations (e.g., `Cap Value = Floor Value`, simultaneous linear equations for factor betas) and show step-by-step algebraic reduction.
  - **Normal Curve Interpolation (BSM):** Always show the 4-line linear interpolation table (`N(upper)`, `N(lower)`, `Difference for 0.01`, `Additive value`) rather than jumping straight to `N(d_1)` or `N(d_2)`.
- **Use Structured Step-by-Step Tables:**
  - **DCF / International Capital Budgeting / APV:** Present a columnar table (`Year | Particulars | Foreign Currency | Spot/Forward Rate | INR Cash Flow | PVF | PV`). Use cumulative `PVFA` directly for uniform annual charges (like swap facilitation fees) below the main table.
  - **Mutual Funds / Closed-Ended Funds:** Present a vertical step-by-step table tracking `Initial Investment -> Entry Load -> Applicable NAV -> Units -> Dividend/Bonus -> Revised Units -> Exit Load -> Redemption Value -> Gain -> Effective Return %`.
  - **Options Payoff / Sharpe Selection:** Present a comparative table across all options/securities showing `Status (ITM/ATM/OTM) | Intrinsic Value | Time Value` and `Exercise/Decline | Gross Payoff | Premium | Net P&L per Contract`.

## 3. ICAI Presentation & Alternative Answer Conventions

- **Rounding & Decimal Precision:** Maintain 4 decimal places for exchange rates, PV factors, and `N(d)` values; 2 decimal places for INR crores/lakhs/percentages.
- **Alternative Method Recognition:** ICAI frequently accepts two valid financial conventions (e.g., entry load added to NAV vs. deducted from investment amount; `1/4` vs. `90/365` for quarterly EaR; percentage deviation on intrinsic value vs. market price). When drafting suggested answers, show the primary standard method clearly and, if an ambiguity exists, include a concise `Alternative Answer` or `Or` note.
- **Decision / Interpretation Line:** Every numerical AFM answer must end with an explicit financial decision (e.g., *"Since NPV is positive Rs. 8.25 Million, BIL should accept the project"*, *"Bonus Plan provides higher effective return"*, *"Since EaR of -0.92% is within the 8% limit, no hedging is required"*).

## 4. Question Drafting Checklist (AFM)

- Always provide `PVF`, `PVFA`, `e^(-rt)`, `Z-scores`, or `Cumulative Area under Normal Curve` extracts so calculations are self-contained.
- Explicitly state assumptions: `Ignore taxation`, `Ignore transaction costs`, `Continuous compounding not required`, `Assume IRP holds`.
- For multi-part quantitative problems, design sub-parts that build progressively: (i) intermediate metric/identification, (ii) core valuation/computation, (iii) sensitivity/scenario ranking or conceptual interpretation.
- For theory sub-parts (2 to 4 marks), frame them around a mini-scenario (e.g., a startup evaluating VC vs. Angel, or a company with max D/E ratio seeking a loan) rather than bare textbook definitions, except in the optional `OR` slot.

## 5. Answer Review Rubric (AFM)

- **Formula & Conceptual Setup (20%):** Correct model selection (APV vs. NPV, IRP direction, APT vs. CAPM) and formula statement.
- **Working Notes & Intermediate Rates (30%):** Accurate forward rates, `k_e`, `N(d_1)/N(d_2)` interpolation, or unit holdings.
- **Core Computation & Tables (35%):** Clean tabular math with consistent sign conventions and units (`Rs. in Crores/Lakhs`).
- **Final Recommendation / Interpretation (15%):** Clear managerial decision tied to the computed figure.
