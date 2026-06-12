// CSV (RFC 4180) and Excel-clipboard parsing helpers.

// Generic delimited-text parser handling quoted fields with embedded
// newlines/delimiters. Returns an array of rows (arrays of strings).
export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += c;
        i += 1;
      }
    } else if (c === '"' && field === '') {
      inQuotes = true;
      i += 1;
    } else if (c === delimiter) {
      pushField();
      i += 1;
    } else if (c === '\r') {
      i += 1; // handled with the following \n (or alone)
      if (text[i] !== '\n') pushRow();
    } else if (c === '\n') {
      pushRow();
      i += 1;
    } else {
      field += c;
      i += 1;
    }
  }
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}

// Parses a CSV file expected to contain an `answer` column (extra columns are
// ignored). Without a recognizable header, the first column of every row is used.
export function parseAnswersCsv(text) {
  const rows = parseDelimited(text, ',').filter((r) => r.some((f) => f.trim() !== ''));
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const answerCol = header.indexOf('answer');
  const dataRows = answerCol >= 0 ? rows.slice(1) : rows;
  const col = Math.max(answerCol, 0);
  return dataRows.map((r) => (r[col] ?? '').trim()).filter(Boolean);
}

// Parses text pasted from Excel/Sheets (tab-delimited, quoted multi-line cells)
// or plain text (one answer per line). Returns the first column as answers.
export function parsePastedAnswers(text) {
  if (text.includes('\t') || /"[^"]*\n/.test(text)) {
    return parseDelimited(text, '\t')
      .map((r) => (r[0] ?? '').trim())
      .filter(Boolean);
  }
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export function toCsvField(s) {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
