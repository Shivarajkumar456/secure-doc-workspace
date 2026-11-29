const express = require('express');
const cors = require('cors');
const multer = require('multer');

const app = express();
const PORT = process.env.CSV_SERVICE_PORT || 7000;

app.use(cors());
app.use(express.json());

// Multer: store file in memory (we only need to read it, not persist it)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/**
 * Parse a CSV buffer into rows/columns (handles quoted fields, commas inside quotes)
 */
function parseCSV(buffer) {
  const text = buffer.toString('utf-8');
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
  if (lines.length === 0) return { rowCount: 0, columnCount: 0, columns: [] };

  // Simple RFC 4180-compatible split
  function parseLine(line) {
    const fields = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        fields.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    fields.push(current.trim());
    return fields;
  }

  const headers = parseLine(lines[0]);
  const dataRows = lines.slice(1);
  return {
    rowCount: dataRows.length,
    columnCount: headers.length,
    columns: headers,
  };
}

// POST /analyze — accept a CSV file and return metadata
app.post('/analyze', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }
  try {
    const result = parseCSV(req.file.buffer);
    res.json(result);
  } catch (err) {
    res.status(422).json({ error: 'Failed to parse CSV: ' + err.message });
  }
});

// Health check
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`CSV analysis service running on port ${PORT}`);
});
