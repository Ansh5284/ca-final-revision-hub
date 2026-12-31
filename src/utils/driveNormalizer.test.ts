import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyArtifact,
  extractStandards,
  normalizeDriveTreeToChapters,
  stripLeadingOrderPrefix,
} from './driveNormalizer';
import type { DriveRawItem } from '../types/archive';

test('extractStandards extracts Ind AS, SA, SQC, CARO, and Section tags without duplicates', () => {
  const tags = extractStandards(
    'Ch 1 - Ind AS 115 Revenue & ind as 115 slides, SA 315, SQC 1, CARO 2020, Sec 115BAA',
  );
  assert.deepEqual(tags, ['Ind AS 115', 'SQC 1', 'SA 315', 'CARO 2020', 'Sec 115BAA']);
});

test('stripLeadingOrderPrefix removes numeric/alpha ordering prefixes without breaking Chapter or Date names', () => {
  assert.equal(stripLeadingOrderPrefix('1. Modules'), 'Modules');
  assert.equal(stripLeadingOrderPrefix('2. ICAI Suggested Answers'), 'ICAI Suggested Answers');
  assert.equal(stripLeadingOrderPrefix('3. Revisions'), 'Revisions');
  assert.equal(stripLeadingOrderPrefix('4. Practice Questions'), 'Practice Questions');
  assert.equal(stripLeadingOrderPrefix('z. Practice Questions'), 'Practice Questions');
  assert.equal(stripLeadingOrderPrefix('0. Modules Part A'), 'Modules Part A');
  assert.equal(stripLeadingOrderPrefix('Chapter 1. Quality Control'), 'Chapter 1. Quality Control');
  assert.equal(stripLeadingOrderPrefix('04-10-2026'), '04-10-2026');
});

test('FR real layout: unifies 1. Modules Ind AS PDFs with 3. Revisions topic folders, sorts Ind AS numerically, and isolates Suggested Answers & dated Practice Questions', () => {
  const rawItems: DriveRawItem[] = [
    // Modules (Ind AS prefix)
    {
      id: 'fr-mod-103',
      name: 'Ind AS 103 Business Combinations.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['1. Modules'],
    },
    {
      id: 'fr-mod-21',
      name: 'Ind AS 21 The Effects of Changes in Foreign Exchange Rates.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['1. Modules'],
    },
    {
      id: 'fr-mod-105',
      name: 'Ind AS 105 Non Current Assets held for Sale and Discontinued Operations.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['1. Modules'],
    },
    {
      id: 'fr-mod-19',
      name: 'Ind AS 19 Employee Benefits.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['1. Modules'],
    },
    // Revisions (topic folders WITHOUT Ind AS numbers + spelling/abbreviation variations)
    {
      id: 'fr-rev-bc-slide',
      name: 'Business Combinations Deck.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['3. Revisions', 'Business Combinations'],
    },
    {
      id: 'fr-rev-bc-inf',
      name: 'Acquisition Method Infographic.png',
      mimeType: 'image/png',
      pathSegments: ['3. Revisions', 'Business Combinations'],
    },
    {
      id: 'fr-rev-forex',
      name: 'Forex Rates Quick Slides.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['3. Revisions', 'The Effect of Changes in Forex Rates'],
    },
    {
      id: 'fr-rev-ahfs',
      name: 'Held for Sale Visual.png',
      mimeType: 'image/png',
      pathSegments: ['3. Revisions', 'Assets held for Sale'],
    },
    {
      id: 'fr-rev-emp',
      name: 'Employee Benefit Summary.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['3. Revisions', 'Employee Benefit Expenses'],
    },
    // Suggested Answers
    {
      id: 'fr-sa-1',
      name: 'Jan 2026 Suggested Answers.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['2. ICAI Suggested Answers'],
    },
    // Dated Practice Questions (MUST NOT become Chapter 04 or Chapter 09!)
    {
      id: 'fr-pq-1',
      name: 'CA Final FR Practice Test.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['4. Practice Questions', '04-10-2026'],
    },
    {
      id: 'fr-pq-2',
      name: 'Evaluation Report.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['4. Practice Questions', '09-09-2026'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('fr', rawItems, 'drive_public');

  // 4 unified Ind AS chapters + 1 Suggested Answers + 1 Practice Questions = 6 clean sections (NOT 12 scattered!)
  assert.equal(chapters.length, 6);

  // True numerical Ind AS ordering: 19, 21, 103, 105
  assert.ok(chapters[0].title.startsWith('Ind AS 19'));
  assert.equal(chapters[0].modules.length, 1);
  assert.equal(chapters[0].slides.length, 1);

  assert.ok(chapters[1].title.startsWith('Ind AS 21'));
  assert.equal(chapters[1].modules.length, 1);
  assert.equal(chapters[1].slides.length, 1);

  assert.ok(chapters[2].title.startsWith('Ind AS 103'));
  assert.equal(chapters[2].modules.length, 1);
  assert.equal(chapters[2].slides.length, 1);
  assert.equal(chapters[2].infographics.length, 1);

  assert.ok(chapters[3].title.startsWith('Ind AS 105'));
  assert.equal(chapters[3].modules.length, 1);
  assert.equal(chapters[3].infographics.length, 1);

  // Dedicated non-chapter sections at bottom
  assert.equal(chapters[4].sectionKind, 'suggested_answers');
  assert.equal(chapters[4].allArtifacts.length, 1);

  assert.equal(chapters[5].sectionKind, 'practice_questions');
  assert.equal(chapters[5].allArtifacts.length, 2);
  assert.equal(chapters[5].practiceQa.length, 2);
  assert.equal(chapters[5].allArtifacts[0].subTopic, '04-10-2026');
});

test('Audit real layout: anchors nested SA 240 / Bare Standards / Notes subfolders into parent Chapter instead of splitting chapters', () => {
  const rawItems: DriveRawItem[] = [
    {
      id: 'aud-mod-2',
      name: "Chapter 2 General Auditing Principles and Auditor's Responsibilities.pdf",
      mimeType: 'application/pdf',
      pathSegments: ['0. Modules'],
    },
    {
      id: 'aud-sa240',
      name: 'SA 240 Fraud Deck.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      pathSegments: [
        "Chapter 2. General Auditing Principles and Auditor's Responsibilities",
        'SA 240',
      ],
    },
    {
      id: 'aud-sa250',
      name: 'SA 250 Laws Chart.png',
      mimeType: 'image/png',
      pathSegments: [
        "Chapter 2. General Auditing Principles and Auditor's Responsibilities",
        'SA 250',
      ],
    },
    {
      id: 'aud-mod-5',
      name: 'Chapter 5 Audit Evidence.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['0. Modules'],
    },
    {
      id: 'aud-bare-500',
      name: 'SA 500 Audit Evidence.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['Chapter 5 Audit Evidence', 'Bare Standards'],
    },
    {
      id: 'aud-pq',
      name: 'Audit Test 1.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['z. Practice Questions', '15-10-2026'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('audit', rawItems, 'drive_public');

  // Chapter 2 + Chapter 5 + Practice Questions = 3 clean sections!
  assert.equal(chapters.length, 3);

  assert.equal(chapters[0].chapterNumber, 2);
  assert.equal(chapters[0].allArtifacts.length, 3);
  assert.equal(chapters[0].modules.length, 1);
  assert.equal(chapters[0].slides.length, 1);
  assert.equal(chapters[0].infographics.length, 1);
  assert.equal(chapters[0].slides[0].subTopic, 'SA 240');

  assert.equal(chapters[1].chapterNumber, 5);
  assert.equal(chapters[1].allArtifacts.length, 2);
  assert.equal(chapters[1].modules.length, 2); // Module + Bare Standards PDF both under Modules & notes

  assert.equal(chapters[2].sectionKind, 'practice_questions');
  assert.equal(chapters[2].practiceQa.length, 1);
});

test('IDT real layout: separates Part A (GST) Ch 1 from Part B (Customs) Ch 1 and merges ECO/Payments revisions into Part A modules', () => {
  const rawItems: DriveRawItem[] = [
    {
      id: 'idt-a-1',
      name: 'Chapter 1 Supply Under GST.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['0. Modules Part A'],
    },
    {
      id: 'idt-a-12',
      name: 'Chapter 12 Electronic Commerce Transactions.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['0. Modules Part A'],
    },
    {
      id: 'idt-rev-eco',
      name: 'ECO Slides.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['Revisions', 'ECO'],
    },
    {
      id: 'idt-b-1',
      name: 'Chapter 1 Levy of and Exemptions from Customs Duty.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['0. Modules Part B'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('idt', rawItems, 'drive_public');

  // Part A Ch 1, Part A Ch 12 (with ECO merged!), Part B Ch 1 = 3 distinct chapters!
  assert.equal(chapters.length, 3);
  assert.equal(chapters[0].partLabel, 'Part A · GST');
  assert.equal(chapters[0].chapterNumber, 1);

  assert.equal(chapters[1].partLabel, 'Part A · GST');
  assert.equal(chapters[1].chapterNumber, 12);
  assert.equal(chapters[1].modules.length, 1);
  assert.equal(chapters[1].slides.length, 1);

  assert.equal(chapters[2].partLabel, 'Part B · Customs');
  assert.equal(chapters[2].chapterNumber, 1);
});

test('DT real layout: merges Clubbing of Income & Other Sources revisions into matching numbered module chapters', () => {
  const rawItems: DriveRawItem[] = [
    {
      id: 'dt-mod-5',
      name: 'Chapter 5 Income from Other Sources.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['Modules'],
    },
    {
      id: 'dt-mod-6',
      name: "Chapter 6 Income of other persons included in Assessee's Total Income.pdf",
      mimeType: 'application/pdf',
      pathSegments: ['Modules'],
    },
    {
      id: 'dt-rev-5',
      name: 'Other Sources Summary.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['Revisions', 'Other Sources'],
    },
    {
      id: 'dt-rev-6',
      name: 'Clubbing Chart.png',
      mimeType: 'image/png',
      pathSegments: ['Revisions', 'Clubbing of Income'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('dt', rawItems, 'drive_public');
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].chapterNumber, 5);
  assert.equal(chapters[0].allArtifacts.length, 2);
  assert.equal(chapters[1].chapterNumber, 6);
  assert.equal(chapters[1].allArtifacts.length, 2);
});

test('handles daily JSON quizzes & descriptive tests safely and never crashes on empty or unstructured files', () => {
  assert.deepEqual(normalizeDriveTreeToChapters('dt', [], 'drive_public'), {
    chapters: [],
    quizFiles: [],
    descriptiveFiles: [],
  });

  const weird: DriveRawItem[] = [
    {
      id: 'odd-1',
      name: 'misc_unstructured_file',
      mimeType: 'application/octet-stream',
      pathSegments: [],
    },
    {
      id: 'q-json',
      name: '2026-11-24-daily-quiz.json',
      mimeType: 'application/json',
      pathSegments: ['Quizzes'],
    },
    {
      id: 'd-json',
      name: '2026-12-21_FR_Descriptive_Test.json',
      mimeType: 'application/json',
      pathSegments: ['Descriptive'],
    },
  ];
  const result = normalizeDriveTreeToChapters('dt', weird, 'drive_public');
  assert.equal(result.chapters.length, 1);
  assert.equal(result.chapters[0].sectionKind, 'general');
  assert.equal(result.quizFiles.length, 1);
  assert.equal(result.descriptiveFiles.length, 1);
  assert.equal(classifyArtifact(weird[0]), 'other');
  assert.equal(classifyArtifact(weird[2]), 'descriptive_json');
});

test('discovers Audio Overviews, Video Overviews, and media playback files inside chapter revision folders without splitting chapters', () => {
  const rawItems: DriveRawItem[] = [
    {
      id: 'fr-mod-103',
      name: 'Ind AS 103 Business Combinations.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['1. Modules'],
    },
    {
      id: 'fr-bc-slides',
      name: 'Business Combinations Slides.pdf',
      mimeType: 'application/pdf',
      pathSegments: ['3. Revisions', 'Business Combinations'],
    },
    {
      id: 'fr-bc-audio-1',
      name: 'Business Combinations Audio Overview.m4a',
      mimeType: 'audio/mp4',
      pathSegments: ['3. Revisions', 'Business Combinations', 'Audio Overviews'],
    },
    {
      id: 'fr-bc-video-1',
      name: 'Acquisition Method Walkthrough.mp4',
      mimeType: 'video/mp4',
      pathSegments: ['3. Revisions', 'Business Combinations', 'Video Overviews'],
    },
    {
      id: 'fr-bc-audio-2',
      name: 'Quick Podcast Recap.mp3',
      mimeType: 'audio/mpeg',
      pathSegments: ['3. Revisions', 'Business Combinations'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('fr', rawItems, 'drive_public');
  assert.equal(chapters.length, 1);
  assert.ok(chapters[0].title.startsWith('Ind AS 103'));
  assert.equal(chapters[0].modules.length, 1);
  assert.equal(chapters[0].slides.length, 1);
  assert.equal(chapters[0].audioOverviews.length, 2);
  assert.equal(chapters[0].videoOverviews.length, 1);
  assert.equal(chapters[0].allArtifacts.length, 5);
  assert.equal(classifyArtifact(rawItems[2]), 'audio');
  assert.equal(classifyArtifact(rawItems[3]), 'video');
});

test('marks all module PDFs as unhostable with subject-specific official ICAI redirect URLs while preserving chapter and companion folder parsing', () => {
  const expectedUrls = {
    fr: 'https://www.icai.org/post/sm-final-p1-may2027',
    afm: 'https://www.icai.org/post/sm-final-p2-may2026',
    audit: 'https://www.icai.org/post/sm-final-p3-may2027',
    dt: 'https://www.icai.org/post/sm-final-p4-may-nov2027',
    idt: 'https://www.icai.org/post/sm-final-p5-may-nov-2027',
  } as const;

  (Object.keys(expectedUrls) as Array<keyof typeof expectedUrls>).forEach((subjectId) => {
    const rawItems: DriveRawItem[] = [
      {
        id: `${subjectId}-mod-1`,
        name: 'Chapter 1 Core Concepts Module.pdf',
        mimeType: 'application/pdf',
        size: '4500000',
        pathSegments: ['1. Modules'],
      },
      {
        id: `${subjectId}-notes-1`,
        name: 'Chapter 1 Core Concepts Notes.pdf',
        mimeType: 'application/pdf',
        size: '1500000',
        pathSegments: ['3. Revisions', 'Chapter 1 Core Concepts', 'Notes'],
      },
      {
        id: `${subjectId}-bare-1`,
        name: 'Chapter 1 Bare Standard Text.pdf',
        mimeType: 'application/pdf',
        size: '1800000',
        pathSegments: ['3. Revisions', 'Chapter 1 Core Concepts', 'Bare Standards'],
      },
      {
        id: `${subjectId}-slides-1`,
        name: 'Chapter 1 Core Concepts Slides.pdf',
        mimeType: 'application/pdf',
        size: '1200000',
        pathSegments: ['3. Revisions', 'Chapter 1 Core Concepts'],
      },
      {
        id: `${subjectId}-info-1`,
        name: 'Chapter 1 Core Concepts Infographic.png',
        mimeType: 'image/png',
        size: '600000',
        pathSegments: ['3. Revisions', 'Chapter 1 Core Concepts'],
      },
    ];

    const { chapters } = normalizeDriveTreeToChapters(subjectId, rawItems, 'drive_public');
    assert.equal(chapters.length, 1);
    assert.equal(chapters[0].chapterNumber, 1);
    assert.equal(chapters[0].modules.length, 3);
    assert.equal(chapters[0].slides.length, 1);
    assert.equal(chapters[0].infographics.length, 1);

    const mod = chapters[0].modules.find((a) => a.id === `${subjectId}-mod-1`);
    const notes = chapters[0].modules.find((a) => a.id === `${subjectId}-notes-1`);
    const bare = chapters[0].modules.find((a) => a.id === `${subjectId}-bare-1`);

    assert.ok(mod);
    assert.equal(mod.drivePreviewUrl, null, `${subjectId} module must never expose a Drive preview URL`);
    assert.equal(mod.sizeBytes, null);
    assert.equal(mod.externalRedirectUrl, expectedUrls[subjectId]);

    // Notes inside Revisions MUST stay directly previewable from Drive across all subjects
    assert.ok(notes);
    assert.ok(notes.drivePreviewUrl?.includes(`${subjectId}-notes-1`));
    assert.equal(notes.externalRedirectUrl, null);
    assert.equal(notes.sizeBytes, 1500000);

    // Bare Standards PDFs in Audit redirect to official ICAI Standards page; other subjects stay Drive-previewable
    assert.ok(bare);
    if (subjectId === 'audit') {
      assert.equal(bare.drivePreviewUrl, null);
      assert.equal(bare.sizeBytes, null);
      assert.equal(bare.externalRedirectUrl, 'https://www.icai.org/post/_id?id=24688');
    } else {
      assert.ok(bare.drivePreviewUrl?.includes(`${subjectId}-bare-1`));
      assert.equal(bare.externalRedirectUrl, null);
      assert.equal(bare.sizeBytes, 1800000);
    }

    // Companion slides and infographics remain hostable/previewable
    assert.ok(chapters[0].slides[0].drivePreviewUrl?.includes(`${subjectId}-slides-1`));
    assert.equal(chapters[0].slides[0].externalRedirectUrl, null);
    assert.ok(chapters[0].infographics[0].drivePreviewUrl?.includes(`${subjectId}-info-1`));
    assert.equal(chapters[0].infographics[0].externalRedirectUrl, null);
  });
});

test('redirects top-level and nested Audit Bare Standards PDFs to https://www.icai.org/post/_id?id=24688 without affecting non-PDFs or modules', () => {
  const rawItems: DriveRawItem[] = [
    {
      id: 'audit-mod-ch1',
      name: 'Chapter 1 Quality Control.pdf',
      mimeType: 'application/pdf',
      size: '3200000',
      pathSegments: ['1. Modules'],
    },
    {
      id: 'audit-bare-top',
      name: 'SA 220 Quality Control.pdf',
      mimeType: 'application/pdf',
      size: '1400000',
      pathSegments: ['2. Bare Standards', 'Chapter 1 Quality Control'],
    },
    {
      id: 'audit-bare-audio',
      name: 'SA 220 Quick Audio.mp3',
      mimeType: 'audio/mpeg',
      size: '900000',
      pathSegments: ['2. Bare Standards', 'Chapter 1 Quality Control'],
    },
  ];

  const { chapters } = normalizeDriveTreeToChapters('audit', rawItems, 'drive_public');
  const all = chapters.flatMap((c) => c.allArtifacts);

  const mod = all.find((a) => a.id === 'audit-mod-ch1');
  const barePdf = all.find((a) => a.id === 'audit-bare-top');
  const bareAudio = all.find((a) => a.id === 'audit-bare-audio');

  assert.equal(mod?.externalRedirectUrl, 'https://www.icai.org/post/sm-final-p3-may2027');
  assert.equal(mod?.drivePreviewUrl, null);

  assert.equal(barePdf?.externalRedirectUrl, 'https://www.icai.org/post/_id?id=24688');
  assert.equal(barePdf?.drivePreviewUrl, null);
  assert.equal(barePdf?.sizeBytes, null);

  // Non-PDF files in Bare Standards remain directly playable
  assert.equal(bareAudio?.externalRedirectUrl, null);
  assert.ok(bareAudio?.drivePreviewUrl?.includes('audit-bare-audio'));
});




