import * as XLSX from 'xlsx';

export function downloadExcel(
  filename: string,
  sheetName: string,
  rows: Array<Record<string, string | number>>,
  fallbackHeaders: string[] = [],
) {
  const safeRows = rows.length > 0 ? rows : [];
  const headers = safeRows.length > 0 ? Object.keys(safeRows[0]) : fallbackHeaders;

  const worksheet = safeRows.length > 0
    ? XLSX.utils.json_to_sheet(safeRows)
    : XLSX.utils.aoa_to_sheet(headers.length > 0 ? [headers] : [['Sin datos']]);

  if (headers.length > 0) {
    worksheet['!cols'] = headers.map((header) => {
      const maxCellLength = safeRows.reduce((max, row) => {
        const len = String(row[header] ?? '').length;
        return len > max ? len : max;
      }, header.length);
      return { wch: Math.min(Math.max(maxCellLength + 4, 14), 44) };
    });
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || 'Reporte');

  const finalName = filename.toLowerCase().endsWith('.xlsx')
    ? filename
    : `${filename}.xlsx`;

  XLSX.writeFile(workbook, finalName);
}
