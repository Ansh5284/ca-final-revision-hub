import type { DescriptiveQuestion, DescriptiveTestPaper } from '../types/archive';
import { parseDescriptiveTestJson, STANDARD_MINUTES_PER_MARK } from '../utils/descriptiveEngine';

export const BUNDLED_SAMPLE_DESCRIPTIVE_URL =
  'assets/aistudio/2026-12-21_FR_Descriptive_Test_759e983b.json';

export async function loadBundledSampleDescriptiveTest(): Promise<DescriptiveTestPaper | null> {
  try {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const res = await fetch(`${normalizedBase}${BUNDLED_SAMPLE_DESCRIPTIVE_URL}`);
    if (!res.ok) return null;
    const text = await res.text();
    return parseDescriptiveTestJson(
      text,
      'Sample Weekly Descriptive Test · 2026-12-21_FR_Descriptive_Test.json',
      {
        subjectId: 'fr',
        fileName: '2026-12-21_FR_Descriptive_Test.json',
        fileId: 'fr_desc_2026_12_21_sample',
      },
    );
  } catch {
    return null;
  }
}

export const SEED_DESCRIPTIVE_QUESTIONS: DescriptiveQuestion[] = [
  {
    id: 'desc-fr-116',
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    chapter: 'Chapter 2: Leases & Right-of-Use Accounting',
    standardRef: 'Ind AS 116',
    standardsTested: ['Ind AS 116'],
    questionNo: 'Q1',
    questionRef: 'Q1(a)',
    marks: 8,
    recommendedMinutes: Math.round(8 * STANDARD_MINUTES_PER_MARK),
    title: 'Sale & Leaseback Below Fair Value — ROU & Gain Computation',
    sourceTestDate: '2026-12-14',
    sourceTestTitle: 'FR Focused Drill — Leases (Ind AS 116)',
    prompt:
      'Zenith Manufacturing Ltd. sells a warehouse (carrying amount ₹60 lakh, fair value ₹100 lakh) to Horizon Capital for ₹90 lakh and immediately leases it back for 10 years at an annual lease payment of ₹9 lakh payable at year-end. The interest rate implicit in the lease is 8% p.a. Assuming the transfer satisfies revenue recognition sale requirements, explain the accounting treatment for the below-market sale price, compute the Right-of-Use Asset and Gain on Rights Transferred, and pass the Day-1 journal entry.',
    expectedKeyPoints: [
      'Identify ₹10 lakh below-market terms (FV ₹100L − Sale Price ₹90L) as prepayment of lease payments.',
      'PVAF (8%, 10 years, year-end) = 6.7101; PV of lease payments = 9 × 6.7101 = ₹60.39 lakh; total retained consideration = 60.39 + 10 = ₹70.39 lakh.',
      'ROU Asset = Carrying Amount (60) × (70.39 / 100) = ₹42.23 lakh.',
      'Total economic gain = 100 − 60 = ₹40 lakh; Gain recognized on rights transferred = 40 × ((100 − 70.39) / 100) = ₹11.84 lakh.',
      'Balanced Day-1 Journal Entry: Dr Cash 90, Dr ROU Asset 42.23; Cr Warehouse 60, Cr Lease Liability 60.39, Cr Gain on Sale & Leaseback 11.84.',
    ],
  },
  {
    id: 'desc-afm-forex',
    subjectId: 'afm',
    subjectName: 'Advanced Financial Management',
    chapter: 'Foreign Exchange Exposure & Risk Management',
    standardRef: 'Forex Hedging',
    standardsTested: ['Foreign Exchange Exposure & Risk Management'],
    questionNo: 'Q1',
    questionRef: 'Q1(a)',
    marks: 8,
    recommendedMinutes: Math.round(8 * STANDARD_MINUTES_PER_MARK),
    title: 'Exporter Hedging Evaluation: Forward Cover vs Money Market Hedge',
    sourceTestDate: '2026-12-18',
    sourceTestTitle: 'AFM Weekly Descriptive Practice — Forex',
    prompt:
      'An Indian IT exporter expects to receive USD 500,000 in 3 months. Spot USD/INR is 84.10 / 84.20 and 3-month forward is 84.65 / 84.80. Annualized 3-month interest rates are USD 4.80% / 5.20% and INR 7.20% / 8.00%. Advise the exporter on whether to lock a Forward Cover or execute a Money Market Hedge, presenting a step-by-step comparison table.',
    expectedKeyPoints: [
      'Forward Cover uses Forward Bid rate (84.65): Assured INR inflow = USD 500,000 × 84.65 = ₹4,23,25,000.',
      'Money Market Hedge Step 1: Borrow PV of USD 500,000 at USD borrowing rate 5.20% p.a. (1.30% for 3 months) = 500,000 / 1.013 = USD 493,583.42.',
      'Step 2: Convert USD 493,583.42 at Spot Bid (84.10) = ₹4,15,10,365.24.',
      'Step 3: Invest in INR at deposit rate 7.20% p.a. (1.80% for 3 months) = 4,15,10,365.24 × 1.018 = ₹4,22,57,551.82.',
      'Recommendation: Choose Forward Cover as it yields ₹67,448.18 higher net INR inflow.',
    ],
  },
  {
    id: 'desc-aud-570',
    subjectId: 'audit',
    subjectName: 'Advanced Audit',
    chapter: 'Audit Reporting, KAM & CARO 2020',
    standardRef: 'SA 570',
    standardsTested: ['SA 570', 'SA 705'],
    questionNo: 'Q1',
    questionRef: 'Q1(a)',
    marks: 6,
    recommendedMinutes: Math.round(6 * STANDARD_MINUTES_PER_MARK),
    title: 'Material Uncertainty Related to Going Concern — Inadequate Disclosure',
    sourceTestDate: '2026-12-17',
    sourceTestTitle: 'Audit Weekly Descriptive Practice — Reporting',
    prompt:
      'During the statutory audit of Apex Textiles Ltd., you discover that the company has defaulted on principal repayments to consortium lenders and its net worth has eroded by 75%. Management prepares the financial statements on a going concern basis and refuses to add any footnote disclosure regarding the material uncertainty. Draft your audit reporting conclusion and explain the exact changes required in the Independent Auditor’s Report.',
    expectedKeyPoints: [
      'Identify that use of the going concern basis may be appropriate, but a material uncertainty exists and adequate disclosure is NOT made in the financial statements.',
      'Conclude that the auditor must express either a Qualified Opinion or an Adverse Opinion depending on pervasiveness (not an unmodified opinion with MURGC paragraph).',
      'In the Basis for Qualified/Adverse Opinion section, state explicitly that a material uncertainty exists that may cast significant doubt on the entity’s ability to continue as a going concern and that the financial statements do not adequately disclose this matter.',
    ],
  },
  {
    id: 'desc-dt-capital-gains',
    subjectId: 'dt',
    subjectName: 'Direct Tax Laws & International Taxation',
    chapter: 'Capital Gains & Business Restructuring',
    standardRef: 'Sec 50B Slump Sale',
    standardsTested: ['Capital Gains', 'Sec 50B'],
    questionNo: 'Q1',
    questionRef: 'Q1(a)',
    marks: 8,
    recommendedMinutes: Math.round(8 * STANDARD_MINUTES_PER_MARK),
    title: 'Slump Sale Capital Gains & Net Worth Computation',
    sourceTestDate: '2026-12-16',
    sourceTestTitle: 'DT Weekly Descriptive Practice — Capital Gains',
    prompt:
      'Omega Industries Ltd. transfers its Packaging Division as a going concern on 15th October for a lump-sum consideration of ₹480 lakh (Fair Market Value computed under the prescribed valuation rules is ₹510 lakh). The division was operated for 6 years. Book assets transferred: Land ₹120 lakh (revalued upwards by ₹30 lakh two years ago), Plant & Machinery WDV as per tax block ₹145 lakh, Inventory & Debtors ₹95 lakh. Liabilities transferred: Trade Payables ₹70 lakh, Term Loan ₹50 lakh. Compute the Capital Gains chargeable to tax, clearly showing the working note for Net Worth.',
    expectedKeyPoints: [
      'Full Value of Consideration = Higher of actual consideration (₹480L) or FMV under Rule 11UAE (₹510L) = ₹510 lakh.',
      'Net Worth excludes revaluation reserve on Land: Cost of Land = 120 − 30 = ₹90 lakh.',
      'Aggregate value of assets = Depreciable WDV (₹145L) + Land excluding revaluation (₹90L) + Other assets book value (₹95L) = ₹330 lakh.',
      'Less: Liabilities of undertaking = 70 + 50 = ₹120 lakh → Net Worth = ₹210 lakh (no indexation benefit allowed).',
      'Since undertaking held > 36 months, LTCG = 510 − 210 = ₹300 lakh.',
    ],
  },
  {
    id: 'desc-idt-itc',
    subjectId: 'idt',
    subjectName: 'Indirect Tax Laws (GST & Customs)',
    chapter: 'Input Tax Credit & Common Credit Reversal',
    standardRef: 'Rule 42 ITC Reversal',
    standardsTested: ['Input Tax Credit', 'Rule 42'],
    questionNo: 'Q1',
    questionRef: 'Q1(a)',
    marks: 6,
    recommendedMinutes: Math.round(6 * STANDARD_MINUTES_PER_MARK),
    title: 'Monthly Common Input Tax Credit Reversal Computation',
    sourceTestDate: '2026-12-15',
    sourceTestTitle: 'IDT Weekly Descriptive Practice — Input Tax Credit',
    prompt:
      'Vertex Pharma Pvt. Ltd. (registered in Maharashtra) provides both taxable and exempt supplies. For March, total input tax on inputs & input services is ₹18,00,000, which includes: (i) ₹2,40,000 exclusively for exempt supplies, (ii) ₹4,60,000 exclusively for taxable supplies, (iii) ₹1,00,000 blocked credit on employee health insurance not mandated by law, and (iv) ₹1,50,000 exclusively for non-business use. Aggregate turnover for the month is ₹1,20,00,000, of which exempt turnover is ₹30,00,000. Compute the eligible net ITC and the common credit reversal amount in a structured table.',
    expectedKeyPoints: [
      'Compute T1 (non-business) = ₹1,50,000, T2 (exclusively exempt) = ₹2,40,000, T3 (blocked credit) = ₹1,00,000; C1 = T − (T1 + T2 + T3) = 18,00,000 − 4,90,000 = ₹13,10,000.',
      'Compute Common Credit C2 = C1 − T4 (exclusively taxable ₹4,60,000) = ₹8,50,000.',
      'Compute D1 (credit attributable to exempt supplies) = C2 × (E / F) = 8,50,000 × (30L / 120L) = ₹2,12,500.',
      'Compute D2 (non-business portion where common inputs used partly for non-business; if none/stated separately, state assumption clearly—0% if no common non-business use or 5% if assumed).',
      'Net eligible ITC = T4 (4,60,000) + C3 (8,50,000 − 2,12,500 = 6,37,500) = ₹10,97,500; Reversal to output tax = ₹2,12,500.',
    ],
  },
];

export const SEED_DESCRIPTIVE_TESTS: DescriptiveTestPaper[] = SEED_DESCRIPTIVE_QUESTIONS.map(
  (q) => ({
    testId: `seed_paper_${q.id}`,
    title: q.sourceTestTitle || q.title,
    subjectId: q.subjectId,
    subjectName: q.subjectName,
    publishedDate: q.sourceTestDate || '2026-12-14',
    totalMarks: q.marks,
    timeAllowedMinutes: Math.round(q.marks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: 1,
    sourceLabel: 'Sample Practice Paper',
    mode: 'date',
    questions: [q],
  }),
);
