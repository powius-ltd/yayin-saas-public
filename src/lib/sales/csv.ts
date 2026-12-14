// RFC 4180'e yakın CSV okuyucu: BOM, CRLF, tırnaklı alan ("" kaçış, alan içi satır sonu), ayraç , ; ya da sekme.
// Ayraç başlık satırından seçilir (tırnak dışındaki en sık aday). Boş satırlar atlanır; satır numarası 1 tabanlı korunur.

export type CsvLine = { line: number; cells: string[] };

export function detectDelimiter(text: string): string {
  const head = text.slice(0, text.search(/\r?\n/) === -1 ? text.length : text.search(/\r?\n/));
  let best = ",", bestN = 0, quoted = false;
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of head) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch]++;
  }
  for (const [d, n] of Object.entries(counts)) if (n > bestN) [best, bestN] = [d, n];
  return best;
}

export function parseCsv(input: string): CsvLine[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delim = detectDelimiter(text);
  const out: CsvLine[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const push = () => {
    cells.push(cell);
    cell = "";
  };
  const endRow = () => {
    push();
    if (cells.some((c) => c.trim() !== "")) out.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delim) push();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      start = line;
    } else cell += ch;
  }
  if (cell !== "" || cells.length) endRow();
  return out;
}
