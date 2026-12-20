import type { McqQuiz } from '../types/archive';
import { parseQuizJson } from '../utils/quizEngine';

export const BUNDLED_SAMPLE_QUIZ_URL = 'assets/aistudio/2026-12-10_IndAS_Quiz_b6fb4659.json';

export async function loadBundledSampleQuiz(): Promise<McqQuiz | null> {
  try {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const res = await fetch(`${normalizedBase}${BUNDLED_SAMPLE_QUIZ_URL}`);
    if (!res.ok) return null;
    const text = await res.text();
    return parseQuizJson(text, 'Sample Weekly Quiz · 2026-12-10_IndAS_Quiz.json', {
      subjectId: 'fr',
      fileName: '2026-12-10_IndAS_Quiz.json',
      fileId: 'fr_2026_12_10_sample',
    });
  } catch {
    return null;
  }
}

export const SEED_QUIZZES: McqQuiz[] = [
  {
    quizId: 'fr_2026-12-03_sample',
    title: 'Financial Reporting — Ind AS 115, 116 & 103 Conceptual Diagnostic',
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    publishedDate: '2026-12-03',
    frequency: 'weekly',
    totalMarks: 10,
    durationMinutes: 15,
    sourceLabel: 'Sample Preview Quiz',
    mode: 'date',
    structureSummary: {
      caseStudies: 0,
      caseStudyMcqs: 0,
      standaloneMcqs: 5,
    },
    questions: [
      {
        id: 'fr-q1',
        questionNo: 'Q1',
        marks: 2,
        chapter: 'Ind AS 115',
        standardRef: 'Ind AS 115',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-03',
        question:
          'A construction entity enters a fixed-price contract of Rs. 50 crore with an early-completion bonus of Rs. 5 crore if finished within 18 months. Due to monsoon uncertainty and pending municipal clearances, management estimates only a 55% probability of achieving the deadline. How should the bonus be treated at contract inception?',
        options: [
          'Include Rs. 2.75 crore using the Expected Value method immediately',
          'Include the full Rs. 5 crore because probability exceeds 50%',
          'Exclude the Rs. 5 crore bonus until it becomes highly probable that no significant revenue reversal will occur',
          'Recognize Rs. 5 crore in Other Comprehensive Income until completion',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 2,
        explanation:
          'Under Ind AS 115 Para 56, variable consideration is included in the transaction price ONLY to the extent that it is highly probable that a significant reversal in cumulative revenue recognized will not occur when the uncertainty is resolved. A 55% likelihood is not "highly probable", and because the outcome is binary, Most Likely Amount is evaluated subject to the constraint—resulting in Rs. 0 included at inception.',
      },
      {
        id: 'fr-q2',
        questionNo: 'Q2',
        marks: 2,
        chapter: 'Ind AS 115',
        standardRef: 'Ind AS 115',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-03',
        question:
          'An entity modifies an existing supply contract to add 500 additional distinct units at a price that reflects a 35% standalone discount unrelated to cost savings. How must this modification be accounted for?',
        options: [
          'As a separate contract prospectively',
          'As a termination of the existing contract and creation of a new contract prospectively',
          'As a cumulative catch-up adjustment on the modification date',
          'As a retrospective restatement of prior period revenue',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'Although the additional 500 units are distinct, the price does not reflect their standalone selling price (SSP). Per Ind AS 115 Para 21(a), when remaining goods are distinct from those already transferred but the price does not reflect SSP, the modification is accounted for as a termination of the existing contract and creation of a new contract, reallocating remaining unrecognized consideration plus new consideration prospectively.',
      },
      {
        id: 'fr-q3',
        questionNo: 'Q3',
        marks: 2,
        chapter: 'Ind AS 116',
        standardRef: 'Ind AS 116',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-03',
        question:
          'During Year 3 of a 10-year office lease, rent increases automatically because the contract is linked to the Consumer Price Index (CPI). Which discount rate must the lessee apply when remeasuring the Lease Liability?',
        options: [
          'The unchanged original discount rate determined at lease commencement',
          'A revised incremental borrowing rate as of the Year 3 reset date',
          'The risk-free government bond yield on the reset date',
          'No remeasurement is required; expense the CPI increase directly in P&L',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 0,
        explanation:
          'Per Ind AS 116 Para 42–43, a remeasurement arising from a change in an index or rate (other than a change in floating interest rates) uses the UNCHANGED original discount rate. A revised discount rate is required only when the lease term changes, a purchase option assessment changes, or lease payments change due to floating interest rates.',
      },
      {
        id: 'fr-q4',
        questionNo: 'Q4',
        marks: 2,
        chapter: 'Ind AS 103',
        standardRef: 'Ind AS 103',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-03',
        question:
          'In acquiring 80% of Target Ltd., Acquirer Ltd. incurs Rs. 40 lakh in investment banking advisory fees and Rs. 15 lakh in share-issue stamp duty to issue equity consideration. How are these costs recognized under Ind AS 103?',
        options: [
          'Capitalize Rs. 55 lakh into Goodwill',
          'Expense Rs. 40 lakh to P&L immediately and deduct Rs. 15 lakh from Equity (Share Premium)',
          'Expense the entire Rs. 55 lakh to P&L immediately',
          'Deduct Rs. 55 lakh from Non-Controlling Interest',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'Under Ind AS 103 Para 53, acquisition-related advisory/legal/valuation costs (Rs. 40 lakh) are expensed in profit or loss as incurred. Costs to issue equity securities (Rs. 15 lakh) are accounted for under Ind AS 32 as a direct deduction from equity.',
      },
      {
        id: 'fr-q5',
        questionNo: 'Q5',
        marks: 2,
        chapter: 'Ind AS 109',
        standardRef: 'Ind AS 109',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-03',
        question:
          'A corporate bond measured at Amortised Cost experiences a significant increase in credit risk since initial recognition, though no default event has occurred yet. How should impairment and interest revenue be computed?',
        options: [
          '12-month ECL; interest on gross carrying amount',
          'Lifetime ECL; interest on gross carrying amount',
          'Lifetime ECL; interest on net carrying amount (gross minus loss allowance)',
          'No impairment until an actual default occurs',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'This bond has moved to Stage 2 under the 3-Stage ECL model of Ind AS 109. Stage 2 requires recognizing Lifetime Expected Credit Losses, while interest revenue continues to be calculated on the GROSS carrying amount (net carrying amount applies only in Stage 3 when credit-impaired).',
      },
    ],
  },
  {
    quizId: 'audit_2026-12-06_sample',
    title: 'Advanced Audit — SQC 1, SA 330, SA 705 & CARO 2020 Deep Check',
    subjectId: 'audit',
    subjectName: 'Advanced Audit',
    publishedDate: '2026-12-06',
    frequency: 'weekly',
    totalMarks: 8,
    durationMinutes: 15,
    sourceLabel: 'Sample Preview Quiz',
    mode: 'date',
    structureSummary: {
      caseStudies: 0,
      caseStudyMcqs: 0,
      standaloneMcqs: 4,
    },
    questions: [
      {
        id: 'aud-q1',
        questionNo: 'Q1',
        marks: 2,
        chapter: 'SQC 1 & SA 230',
        standardRef: 'SQC 1 & SA 230',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-06',
        question:
          'An audit report for FY 2025-26 is signed on 28 May 2026. Within how many days must the engagement team ordinarily complete assembly of the final audit file, and for what minimum period must it be retained under SQC 1?',
        options: [
          '30 days assembly; 5 years retention',
          '60 days assembly; 7 years retention',
          '90 days assembly; 8 years retention',
          '60 days assembly; 10 years retention',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'SQC 1 and SA 230 specify that an appropriate time limit to complete assembly of the final audit file is ordinarily NOT more than 60 days after the date of the auditor’s report, and the retention period for audit engagements is ordinarily no shorter than 7 years from the date of the auditor’s report.',
      },
      {
        id: 'aud-q2',
        questionNo: 'Q2',
        marks: 2,
        chapter: 'SA 330',
        standardRef: 'SA 330',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-06',
        question:
          'A digital brokerage processes 1.2 million daily trades entirely through automated IT interfaces with no paper trail. Even if the auditor initially prefers a substantive-only approach, what does SA 330 mandate?',
        options: [
          'Increase sample size of substantive vouching and skip IT controls',
          'Design and perform tests of controls because substantive procedures alone cannot provide sufficient appropriate audit evidence',
          'Issue an automatic Disclaimer of Opinion',
          'Rely solely on management written representation under SA 580',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'Under SA 330 Para 8(b), the auditor MUST design and perform tests of controls when substantive procedures alone cannot provide sufficient appropriate audit evidence at the assertion level—commonly encountered in highly automated transaction initiation and recording environments.',
      },
      {
        id: 'aud-q3',
        questionNo: 'Q3',
        marks: 2,
        chapter: 'SA 705 & SA 701',
        standardRef: 'SA 705 & SA 701',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-06',
        question:
          'When an auditor expresses a Disclaimer of Opinion on the financial statements of a listed entity, how should the Key Audit Matters (KAM) section be handled?',
        options: [
          'Include a full KAM section highlighting the scope limitation',
          'Do NOT include a Key Audit Matters section unless required by law or regulation',
          'Replace KAM with an Emphasis of Matter paragraph',
          'Move KAM into the Management Responsibility section',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'Per SA 705 Para 29 and SA 701 Para 5, an auditor is PROHIBITED from communicating Key Audit Matters when expressing a Disclaimer of Opinion, unless such reporting is explicitly required by law or regulation, because presenting KAM might imply the financial statements are more credible than a disclaimer permits.',
      },
      {
        id: 'aud-q4',
        questionNo: 'Q4',
        marks: 2,
        chapter: 'CARO 2020',
        standardRef: 'CARO 2020',
        questionType: 'standalone',
        sourceQuizDate: '2026-12-06',
        question:
          'Under CARO 2020 Clause 3(ii)(b), reporting on quarterly returns/statements filed with banks or financial institutions is triggered when sanctioned working capital limits in aggregate exceed which threshold?',
        options: [
          'Rs. 1 crore at year end',
          'Rs. 5 crore at any point of time during the year',
          'Rs. 10 crore on average during the year',
          'Rs. 25 crore from public sector banks only',
        ],
        optionLabels: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        explanation:
          'Clause 3(ii)(b) of CARO 2020 applies if, at ANY point of time during the year, the company has been sanctioned working capital limits in excess of Rs. 5 crore, in aggregate, from banks or financial institutions on the basis of security of current assets.',
      },
    ],
  },
];

export const GEMINI_QUIZ_JSON_TEMPLATE = `{
  "metadata": {
    "Date": "2026-12-10",
    "Subject": "CA Final - Financial Reporting (Indian Accounting Standards - Ind AS)",
    "Quiz_Title": "CA Final FR Deep Analysis Quiz #1 — Integrated Case Studies",
    "Total_Questions": 40,
    "Structure": {
      "Case_Studies": 6,
      "Case_Study_MCQs": 36,
      "Standalone_MCQs": 4
    },
    "Ind_AS_Focus": {
      "Ind AS 115": ["Q1", "Q2"]
    },
    "Carve_Outs_And_Carve_Ins_Tested": [
      "Ind AS 32 vs IAS 32: FCCB conversion option equity classification (Q13)"
    ]
  },
  "questions": [
    {
      "type": "case_study",
      "case_study_id": "CS1",
      "title": "Multi-Element Tech Contracts & Modifications",
      "ind_as_covered": ["Ind AS 115", "Ind AS 37"],
      "case_scenario": "Detailed multi-paragraph case study facts...",
      "sub_questions": [
        {
          "question_no": "Q1",
          "ind_as_tested": "Ind AS 115",
          "question": "Question stem referencing the case scenario...",
          "options": {
            "A": "Option A text",
            "B": "Option B text",
            "C": "Option C text",
            "D": "Option D text"
          },
          "correct_answer": "B",
          "reason": "Detailed ICAI standard citation and step-by-step calculation."
        }
      ]
    },
    {
      "type": "standalone",
      "question_no": "Q37",
      "ind_as_tested": "Ind AS 105",
      "question": "Standalone conceptual MCQ stem...",
      "options": {
        "A": "Option A text",
        "B": "Option B text",
        "C": "Option C text",
        "D": "Option D text"
      },
      "correct_answer": "B",
      "reason": "Standard citation and reasoning."
    }
  ]
}`;
