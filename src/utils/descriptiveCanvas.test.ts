import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTableColumn,
  addTableRow,
  computeColumnSum,
  computeJournalTotals,
  countCanvasWords,
  createHeadingBlock,
  createParagraphBlock,
  createTableBlock,
  insertTextAtCursor,
  removeTableColumn,
  removeTableRow,
  serializeCanvasToText,
  updateTableCell,
} from './descriptiveCanvas.ts';

test('table manipulation, column auto-sum, and journal Dr/Cr balance checking work accurately', () => {
  let journal = createTableBlock('journal', { title: 'Day 1 Journal Entry' });
  journal = updateTableCell(journal, 0, 0, 'Cash A/c Dr.');
  journal = updateTableCell(journal, 0, 2, '90.00');
  journal = updateTableCell(journal, 1, 0, 'ROU Asset A/c Dr.');
  journal = updateTableCell(journal, 1, 2, '42.23');
  journal = addTableRow(journal);
  journal = updateTableCell(journal, 2, 0, 'To Warehouse A/c');
  journal = updateTableCell(journal, 2, 3, '60.00');
  journal = updateTableCell(journal, 3, 0, 'To Lease Liability & Gain');
  journal = updateTableCell(journal, 3, 3, '72.23');

  const totals = computeJournalTotals(journal);
  assert.equal(totals.debitTotal, 132.23);
  assert.equal(totals.creditTotal, 132.23);
  assert.equal(totals.isBalanced, true);

  let tbl = createTableBlock('particulars');
  tbl = updateTableCell(tbl, 0, 2, '₹ 1,000.50');
  tbl = updateTableCell(tbl, 1, 2, '(200.50)');
  assert.equal(computeColumnSum(tbl, 2), 800);

  tbl = addTableColumn(tbl);
  assert.equal(tbl.headers.length, 4);
  tbl = removeTableColumn(tbl, 3);
  assert.equal(tbl.headers.length, 3);
  tbl = removeTableRow(tbl, 0);
  assert.equal(tbl.rows.length, 2);
});

test('insertTextAtCursor and serializeCanvasToText produce clean structured output', () => {
  const inserted = insertTextAtCursor('ROU Asset = lakh', '42.23 ', 12, 12);
  assert.equal(inserted.nextText, 'ROU Asset = 42.23 lakh');

  const blocks = [
    createHeadingBlock('Working Note 1'),
    createParagraphBlock('Lease liability is discounted at 8%.'),
    createTableBlock('particulars', {
      title: 'Summary',
      initialRows: [['ROU Asset', 'WN 1', '42.23']],
    }),
  ];

  const serialized = serializeCanvasToText(blocks);
  assert.ok(serialized.includes('### Working Note 1'));
  assert.ok(serialized.includes('| ROU Asset | WN 1 | 42.23 |'));
  assert.ok(countCanvasWords(blocks) >= 10);
});
