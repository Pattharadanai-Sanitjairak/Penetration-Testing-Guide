/*
 * Builds one Excel workbook per engagement type for the static site:
 *   Category | Test Case ID | Test Case Name | Check | Remark
 * The Check column has a dropdown (✓ / ✗ / N/A) so the sheet works as a
 * per-engagement testing checklist.
 */
import ExcelJS from 'exceljs';

const COLUMNS = [
  { header: 'Category', key: 'category', width: 30 },
  { header: 'Test Case ID', key: 'id', width: 22 },
  { header: 'Test Case Name', key: 'title', width: 58 },
  { header: 'Check', key: 'check', width: 12 },
  { header: 'Remark', key: 'remark', width: 46 }
];

const BORDER = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } }
};

function sheetName(eng) {
  let name = `${eng.code} ${eng.name || ''}`.replace(/[\\/?*\[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) name = eng.code;
  return name.slice(0, 31);
}

export function displayCaseId(eng, cat, tc) {
  return `${eng.code}-${cat.code}-${String(tc.number).padStart(4, '0')}`;
}

export async function buildEngagementWorkbook(eng) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pentest Test Case Library';
  wb.created = new Date();

  const ws = wb.addWorksheet(sheetName(eng), {
    views: [{ state: 'frozen', ySplit: 1 }]
  });
  ws.columns = COLUMNS;

  // Header row
  const header = ws.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = BORDER;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };

  // Data rows grouped by category, cases ordered by running number
  let catIndex = 0;
  for (const cat of eng.categories || []) {
    const cases = (cat.cases || []).slice().sort((a, b) => (a.number || 0) - (b.number || 0));
    const band = catIndex % 2 === 1;
    for (const tc of cases) {
      const row = ws.addRow({
        category: cat.name || '',
        id: displayCaseId(eng, cat, tc),
        title: tc.title || '',
        check: '',
        remark: ''
      });
      row.eachCell((cell) => {
        cell.border = BORDER;
        cell.alignment = { vertical: 'top', wrapText: true };
        if (band) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F6FB' } };
      });
      const checkCell = row.getCell('check');
      checkCell.alignment = { vertical: 'top', horizontal: 'center' };
      checkCell.dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"✓,✗,N/A"'],
        showErrorMessage: true,
        errorTitle: 'Pick a value',
        error: 'Choose ✓, ✗ or N/A.'
      };
      row.getCell('id').font = { name: 'Consolas', size: 10 };
    }
    catIndex++;
  }

  // Overview sheet
  let cases = 0;
  for (const cat of eng.categories || []) cases += (cat.cases || []).length;
  const info = wb.addWorksheet('Overview');
  info.columns = [{ width: 24 }, { width: 80 }];
  info.addRow(['Engagement', eng.name || '']);
  info.addRow(['Code', eng.code]);
  info.addRow(['Categories', (eng.categories || []).length]);
  info.addRow(['Test cases', cases]);
  info.addRow(['Generated', new Date().toISOString().slice(0, 10)]);
  info.addRow([]);
  info.addRow(['How to use', 'Work through each test case and set "Check" to ✓ (done), ✗ (failed/issue) or N/A. Use "Remark" for notes.']);
  info.getColumn(1).font = { bold: true };

  return wb.xlsx.writeBuffer();
}
