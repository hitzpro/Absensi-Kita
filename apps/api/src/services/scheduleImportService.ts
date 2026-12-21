import ExcelJS from 'exceljs';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export const DAY_LABEL_MAP: Record<DayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
};

const HEADER_TO_DAY: Record<string, DayKey> = {
  SENIN: 'mon',
  SELASA: 'tue',
  RABU: 'wed',
  KAMIS: 'thu',
  JUMAT: 'fri',
  SABTU: 'sat',
};

export const SHIFT_DEFAULT_TIMES: Record<number, { timeRange: string; startMin: number; endMin: number }> = {
  1: { timeRange: '07.30-09.30', startMin: 7 * 60 + 30, endMin: 9 * 60 + 30 },
  2: { timeRange: '09.30-11.30', startMin: 9 * 60 + 30, endMin: 11 * 60 + 30 },
  3: { timeRange: '11.30-13.30', startMin: 11 * 60 + 30, endMin: 13 * 60 + 30 },
  4: { timeRange: '13.30-15.30', startMin: 13 * 60 + 30, endMin: 15 * 60 + 30 },
  5: { timeRange: '15.30-17.30', startMin: 15 * 60 + 30, endMin: 17 * 60 + 30 },
};

export type ScheduleRole = 'PJ' | 'PJL' | 'PENILAI';

export interface ParsedScheduleSlot {
  assistantName: string;
  normalizedKey: string;
  suggestedUsername: string;
  dayKey: DayKey;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
  defaultRole?: ScheduleRole;
}

export interface ParsedAssistantSummary {
  normalizedKey: string;
  displayName: string;
  suggestedUsername: string;
  slotCount: number;
  days: DayKey[];
  shifts: Array<{ dayKey: DayKey; shiftNumber: number; labName: string; courseInfo: string }>;
}

export interface ScheduleImportPreviewResult {
  fileName: string;
  fileType: 'xlsx' | 'csv';
  sheetNames: string[];
  selectedSheetIndex: number;
  selectedSheetName: string;
  offlineLabsFound: string[];
  onlineLabsSkipped: string[];
  assistants: ParsedAssistantSummary[];
  slots: ParsedScheduleSlot[];
  warnings: string[];
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function toTitleCaseName(raw: string): string {
  const cleaned = normalizeWhitespace(raw);
  return cleaned
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word.length === 1) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

export function buildSuggestedUsername(displayName: string): string {
  const base = displayName
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 32);
  return base || 'asisten';
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part) => String((part as { text?: unknown }).text || '')).join('');
    }
    if (obj.result !== undefined && obj.result !== null) {
      return String(obj.result);
    }
  }
  return '';
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const text = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const IGNORED_NAME_TOKENS = new Set([
  '-',
  '—',
  '--',
  'PJ',
  'PJL',
  'PENILAI',
  'ASISTEN',
  'KOSONG',
  'LIBUR',
  'OFFLINE',
  'ONLINE',
  'SHIFT',
  'WAKTU',
  'TOTAL',
]);

function looksLikeCourseCell(raw: string): boolean {
  const clean = normalizeWhitespace(raw);
  if (!clean) return false;
  // Starts with (I) / (II) / (III) or contains course/class digits like 3IA20, 2IA15, 1ID07, 4IA24
  if (/^\(?\s*(I|II|III|IV)\s*\)/i.test(clean)) return true;
  if (/\d/.test(clean)) return true;
  if (/berlaku mulai/i.test(clean)) return true;
  if (/^(PAP|IMK|DKP|RPL|PAA|PTKI|OSK|PSD|SBD|SM|TK|SD|JK|GK|PW|AP|MI|KA)\b/i.test(clean)) {
    return true;
  }
  return false;
}

function extractNamesFromCell(raw: string): string[] {
  const clean = raw.trim();
  if (!clean) return [];
  if (looksLikeCourseCell(clean)) return [];

  // Strip optional leading labels like "PJ:" or "Penilai:"
  const stripped = clean.replace(/^(PJ|PJL|ASISTEN|PENILAI)\s*[:=-]\s*/i, '');

  const parts = stripped
    .split(/[\n\/,&;+|]+/)
    .map((p) => normalizeWhitespace(p.replace(/^\d+[\.\)]\s*/, '')))
    .filter(Boolean);

  const valid: string[] = [];
  for (const part of parts) {
    const upper = part.toUpperCase();
    if (IGNORED_NAME_TOKENS.has(upper)) continue;
    if (looksLikeCourseCell(part)) continue;
    // Names should be letters/spaces/apostrophe/dot/hyphen and at least 2 chars
    if (part.length < 2 || part.length > 48) continue;
    if (!/^[a-zA-ZÀ-ÿ.'\- ]+$/.test(part)) continue;
    valid.push(toTitleCaseName(part));
  }
  return valid;
}

function isLabHeaderLine(text: string): boolean {
  const upper = normalizeWhitespace(text).toUpperCase();
  if (!upper) return false;
  return (
    (upper.startsWith('LAB ') || upper.startsWith('LABORATORIUM ')) &&
    upper.length <= 80 &&
    !upper.includes('UNIVERSITAS') &&
    !upper.includes('SEMESTER')
  );
}

function detectLabState(labTitle: string): 'offline' | 'online' | 'unknown' {
  const upper = labTitle.toUpperCase();
  if (upper.includes('OFFLINE') || upper.includes('LURING') || upper.includes('TATAP MUKA')) {
    return 'offline';
  }
  if (upper.includes('ONLINE') || upper.includes('DARING')) {
    return 'online';
  }
  return 'unknown';
}

function parseGridToSchedule(rows: string[][]): {
  offlineLabsFound: string[];
  onlineLabsSkipped: string[];
  slots: ParsedScheduleSlot[];
  assistants: ParsedAssistantSummary[];
  warnings: string[];
} {
  const offlineLabsFound: string[] = [];
  const onlineLabsSkipped: string[] = [];
  const warnings: string[] = [];
  const slots: ParsedScheduleSlot[] = [];

  let currentLabName = '';
  let currentLabState: 'offline' | 'online' | 'unknown' = 'unknown';
  let dayCols: Array<{ dayKey: DayKey; colIndex: number }> = [];
  let inTable = false;

  // Group rows belonging to a shift inside the current lab table
  let activeShift: {
    shiftNumber: number;
    timeRange: string;
    blockRows: string[][];
  } | null = null;

  const flushShift = () => {
    if (!activeShift || !inTable || dayCols.length === 0) {
      activeShift = null;
      return;
    }

    if (currentLabState !== 'offline') {
      activeShift = null;
      return;
    }

    const { shiftNumber, timeRange, blockRows } = activeShift;
    for (const { dayKey, colIndex } of dayCols) {
      const cellValues = blockRows.map((r) => normalizeWhitespace(r[colIndex] || '')).filter(Boolean);
      if (cellValues.length === 0) continue;

      const courses: string[] = [];
      const rawEntries: Array<{ name: string; role: ScheduleRole }> = [];

      for (const val of cellValues) {
        if (looksLikeCourseCell(val)) {
          courses.push(val);
        } else {
          let detectedRole: ScheduleRole = 'PENILAI';
          if (/^PJL\s*[:=-]\s*/i.test(val)) detectedRole = 'PJL';
          else if (/^PJ\s*[:=-]\s*/i.test(val)) detectedRole = 'PJ';
          const extracted = extractNamesFromCell(val);
          for (const name of extracted) {
            rawEntries.push({ name, role: detectedRole });
          }
        }
      }

      const courseInfo = courses.join(' / ');
      const uniqueSlotNames = new Set<string>();
      for (const entry of rawEntries) {
        const key = entry.name.toLowerCase();
        if (uniqueSlotNames.has(key)) continue;
        uniqueSlotNames.add(key);

        slots.push({
          assistantName: entry.name,
          normalizedKey: key,
          suggestedUsername: buildSuggestedUsername(entry.name),
          dayKey,
          shiftNumber,
          timeRange: timeRange || SHIFT_DEFAULT_TIMES[shiftNumber]?.timeRange || '',
          labName: currentLabName,
          courseInfo,
          defaultRole: entry.role,
        });
      }
    }

    activeShift = null;
  };

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx] || [];
    const nonEmptyCells = row
      .map((cell, idx) => ({ text: normalizeWhitespace(cell || ''), idx }))
      .filter((c) => c.text.length > 0);

    if (nonEmptyCells.length === 0) {
      if (activeShift) {
        activeShift.blockRows.push(row);
      }
      continue;
    }

    // Check footer notes ("(I) ... Berlaku mulai ...") -> ends active table block
    const firstText = nonEmptyCells[0].text;
    if (/berlaku mulai/i.test(firstText)) {
      flushShift();
      inTable = false;
      continue;
    }

    // Check lab title header (e.g., "LAB J322 (OFFLINE)", "LAB J1 (ONLINE)", "LAB ONLINE")
    // Merged Excel banner rows repeat the same value across all merged columns.
    const uniqueNonEmptyTexts = new Set(nonEmptyCells.map((c) => c.text));
    if ((nonEmptyCells.length <= 2 || uniqueNonEmptyTexts.size === 1) && isLabHeaderLine(firstText)) {
      flushShift();
      inTable = false;
      currentLabName = firstText;
      currentLabState = detectLabState(firstText);
      if (currentLabState === 'offline') {
        if (!offlineLabsFound.includes(currentLabName)) offlineLabsFound.push(currentLabName);
      } else if (currentLabState === 'online') {
        if (!onlineLabsSkipped.includes(currentLabName)) onlineLabsSkipped.push(currentLabName);
      } else {
        warnings.push(`Blok "${currentLabName}" tidak memiliki keterangan OFFLINE/ONLINE sehingga dilewati.`);
      }
      continue;
    }

    // Detect table header row containing Shift + day names (SENIN..SABTU)
    const foundDays: Array<{ dayKey: DayKey; colIndex: number }> = [];
    let shiftColIdx = -1;
    let timeColIdx = -1;

    for (const c of nonEmptyCells) {
      const upper = c.text.toUpperCase();
      if (upper === 'SHIFT') shiftColIdx = c.idx;
      else if (upper === 'WAKTU' || upper === 'JAM') timeColIdx = c.idx;
      else if (HEADER_TO_DAY[upper]) {
        foundDays.push({ dayKey: HEADER_TO_DAY[upper], colIndex: c.idx });
      }
    }

    if (shiftColIdx >= 0 && foundDays.length >= 2) {
      flushShift();
      inTable = true;
      dayCols = foundDays;
      // Store shift/time indices in row-parsing closures via variables on row scan
      (rows as unknown as { __shiftCol?: number; __timeCol?: number }).__shiftCol = shiftColIdx;
      (rows as unknown as { __shiftCol?: number; __timeCol?: number }).__timeCol = timeColIdx;
      continue;
    }

    if (!inTable) continue;

    const shiftCol = (rows as unknown as { __shiftCol?: number }).__shiftCol ?? 1;
    const timeCol = (rows as unknown as { __timeCol?: number }).__timeCol ?? 2;
    const shiftRaw = normalizeWhitespace(row[shiftCol] || '');
    const timeRaw = normalizeWhitespace(row[timeCol] || '');

    if (/^[1-5]$/.test(shiftRaw)) {
      const shiftNum = Number(shiftRaw);
      if (activeShift && activeShift.shiftNumber === shiftNum) {
        // Vertically merged Shift cell in Excel repeats the shift number across sub-rows
        activeShift.blockRows.push(row);
      } else {
        flushShift();
        activeShift = {
          shiftNumber: shiftNum,
          timeRange: timeRaw || SHIFT_DEFAULT_TIMES[shiftNum]?.timeRange || '',
          blockRows: [row],
        };
      }
    } else if (activeShift) {
      activeShift.blockRows.push(row);
    }
  }

  flushShift();

  // Deduplicate assistants across all OFFLINE slots
  const assistantMap = new Map<string, ParsedAssistantSummary>();
  for (const slot of slots) {
    let entry = assistantMap.get(slot.normalizedKey);
    if (!entry) {
      entry = {
        normalizedKey: slot.normalizedKey,
        displayName: slot.assistantName,
        suggestedUsername: slot.suggestedUsername,
        slotCount: 0,
        days: [],
        shifts: [],
      };
      assistantMap.set(slot.normalizedKey, entry);
    }
    entry.slotCount += 1;
    if (!entry.days.includes(slot.dayKey)) {
      entry.days.push(slot.dayKey);
    }
    entry.shifts.push({
      dayKey: slot.dayKey,
      shiftNumber: slot.shiftNumber,
      labName: slot.labName,
      courseInfo: slot.courseInfo,
    });
  }

  const dayOrder: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const assistants = Array.from(assistantMap.values())
    .map((a) => ({
      ...a,
      days: a.days.sort((x, y) => dayOrder.indexOf(x) - dayOrder.indexOf(y)),
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));

  if (offlineLabsFound.length === 0) {
    warnings.push('Tidak ditemukan blok lab dengan keterangan (OFFLINE) pada sheet ini.');
  }

  return { offlineLabsFound, onlineLabsSkipped, slots, assistants, warnings };
}

export async function parseScheduleFileBuffer(params: {
  fileName: string;
  buffer: Buffer;
  requestedSheetIndex?: number;
}): Promise<ScheduleImportPreviewResult> {
  const lower = params.fileName.toLowerCase();
  const isCsv = lower.endsWith('.csv');

  if (isCsv) {
    const csvText = params.buffer.toString('utf8');
    const rows = parseCsvRows(csvText);
    const parsed = parseGridToSchedule(rows);
    return {
      fileName: params.fileName,
      fileType: 'csv',
      sheetNames: ['CSV'],
      selectedSheetIndex: 0,
      selectedSheetName: 'CSV',
      ...parsed,
    };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(params.buffer as unknown as ArrayBuffer);

  const sheetNames = workbook.worksheets.map((ws) => ws.name);
  if (sheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki sheet yang dapat dibaca.');
  }

  // Default to Sheet 2 (index 1) whenever workbook has >= 2 sheets, per user workflow
  let selectedIndex =
    typeof params.requestedSheetIndex === 'number' &&
    params.requestedSheetIndex >= 0 &&
    params.requestedSheetIndex < sheetNames.length
      ? params.requestedSheetIndex
      : sheetNames.length >= 2
        ? 1
        : 0;

  const worksheet = workbook.worksheets[selectedIndex];
  const rows: string[][] = [];

  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const rowArr: string[] = [];
    const maxCol = Math.max(row.cellCount, 12);
    for (let col = 1; col <= maxCol; col += 1) {
      const cell = row.getCell(col);
      rowArr.push(cellToString(cell.value));
    }
    while (rows.length < rowNumber - 1) {
      rows.push([]);
    }
    rows.push(rowArr);
  });

  const parsed = parseGridToSchedule(rows);

  return {
    fileName: params.fileName,
    fileType: 'xlsx',
    sheetNames,
    selectedSheetIndex: selectedIndex,
    selectedSheetName: sheetNames[selectedIndex],
    ...parsed,
  };
}

/**
 * Generates a 3-sheet Excel (.xlsx) template matching the Lab schedule layout.
 * Sheet 2 ("Jadwal & Penilai") is automatically selected on import and parsed for OFFLINE blocks.
 */
export async function buildScheduleTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'OpenAttendance';
  workbook.created = new Date();

  const days = ['SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  const labFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const buildScheduleSheet = (sheetName: string, includePenilaiSample: boolean) => {
    const ws = workbook.addWorksheet(sheetName);
    ws.columns = [
      { width: 4 },
      { width: 8 },
      { width: 15 },
      ...days.map(() => ({ width: 22 })),
    ];

    ws.getCell('B1').value = includePenilaiSample
      ? 'JADWAL PRAKTIKUM & ASISTEN PENILAI (SHEET 2 - DIGUNAKAN SISTEM)'
      : 'JADWAL PRAKTIKUM & PJ (SHEET 1 - REFERENSI)';
    ws.getCell('B1').font = { bold: true, size: 12 };

    ws.getCell('B2').value =
      'Petunjuk: Hanya blok dengan keterangan (OFFLINE) yang diimpor. Gunakan awalan "PJ:", "PJL:", atau nama langsung untuk Penilai.';
    ws.getCell('B2').font = { italic: true, size: 10, color: { argb: 'FF475569' } };

    // OFFLINE block
    ws.mergeCells('B4:I4');
    const labTitle = ws.getCell('B4');
    labTitle.value = 'LAB J322 (OFFLINE)';
    labTitle.font = { bold: true, size: 11 };
    labTitle.fill = labFill;
    labTitle.alignment = { vertical: 'middle', horizontal: 'left' };
    labTitle.border = thinBorder;

    const headerRow = ws.getRow(5);
    ['', 'Shift', 'Waktu', ...days].forEach((text, i) => {
      if (i === 0) return;
      const cell = headerRow.getCell(i + 1);
      cell.value = text;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = headerFill;
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = thinBorder;
    });
    headerRow.height = 22;

    let currentRow = 6;
    const sampleSchedule: Record<number, Record<number, string[]>> = {
      1: {
        0: ['(I) PW 3IA01', 'PJ: Budi Santoso', includePenilaiSample ? 'Siti Aminah' : ''],
        1: ['(II) RPL 3IA02', 'PJ: Andi Wijaya', includePenilaiSample ? 'Rina Putri' : ''],
      },
      2: {
        0: ['(I) SBD 2IA03', 'PJ: Budi Santoso', includePenilaiSample ? 'PJL: Dimas Pratama' : ''],
      },
    };

    for (let shift = 1; shift <= 5; shift += 1) {
      const startRow = currentRow;
      const rowsPerShift = 3;
      const timeRange = SHIFT_DEFAULT_TIMES[shift]?.timeRange || '';

      for (let r = 0; r < rowsPerShift; r += 1) {
        const row = ws.getRow(startRow + r);
        if (r === 0) {
          row.getCell(2).value = shift;
          row.getCell(3).value = timeRange;
        }
        for (let col = 2; col <= 9; col += 1) {
          const cell = row.getCell(col);
          cell.border = thinBorder;
          cell.alignment = { vertical: 'middle', horizontal: col <= 3 ? 'center' : 'left' };
          if (col >= 4) {
            const dayIdx = col - 4;
            const sample = sampleSchedule[shift]?.[dayIdx]?.[r];
            if (sample) {
              cell.value = sample;
            }
          }
        }
      }

      ws.mergeCells(startRow, 2, startRow + rowsPerShift - 1, 2);
      ws.mergeCells(startRow, 3, startRow + rowsPerShift - 1, 3);
      currentRow += rowsPerShift;
    }

    currentRow += 1;
    ws.getCell(`B${currentRow}`).value = 'Berlaku mulai semester berjalan';
    ws.getCell(`B${currentRow}`).font = { italic: true, size: 10, color: { argb: 'FF64748B' } };

    // Example ONLINE block (ignored automatically on import)
    if (includePenilaiSample) {
      currentRow += 2;
      ws.mergeCells(`B${currentRow}:I${currentRow}`);
      const onlineLab = ws.getCell(`B${currentRow}`);
      onlineLab.value = 'LAB ONLINE (CONTOH - DILEWATI OTOMATIS)';
      onlineLab.font = { bold: true, size: 10, color: { argb: 'FF64748B' } };
      onlineLab.fill = labFill;
      onlineLab.border = thinBorder;

      const onlineHeader = ws.getRow(currentRow + 1);
      ['', 'Shift', 'Waktu', ...days].forEach((text, i) => {
        if (i === 0) return;
        const cell = onlineHeader.getCell(i + 1);
        cell.value = text;
        cell.font = { bold: true };
        cell.border = thinBorder;
        cell.alignment = { horizontal: 'center' };
      });
      const sampleOnline = ws.getRow(currentRow + 2);
      sampleOnline.getCell(2).value = 1;
      sampleOnline.getCell(3).value = SHIFT_DEFAULT_TIMES[1].timeRange;
      sampleOnline.getCell(4).value = 'Contoh Nama Online';
      for (let col = 2; col <= 9; col += 1) {
        sampleOnline.getCell(col).border = thinBorder;
      }
    }
  };

  buildScheduleSheet('Jadwal & PJ', false);
  buildScheduleSheet('Jadwal & Penilai', true);

  const listSheet = workbook.addWorksheet('List Praktikum');
  listSheet.columns = [{ width: 6 }, { width: 28 }, { width: 16 }, { width: 20 }];
  const lHead = listSheet.getRow(1);
  ['No', 'Nama Praktikum', 'Tingkat', 'Keterangan'].forEach((t, i) => {
    const c = lHead.getCell(i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = headerFill;
    c.border = thinBorder;
  });
  const sampleRow = listSheet.getRow(2);
  [1, 'Pemrograman Web', '3IA', 'OFFLINE'].forEach((v, i) => {
    const c = sampleRow.getCell(i + 1);
    c.value = v;
    c.border = thinBorder;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
