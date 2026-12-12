/* Prueba de extremo a extremo: PDF real → pdf.js → líneas → movimientos.
 * Uso: node tests/statement-pdf-test.js <ruta-pdf> <ruta-a-pdfjs-dist/legacy/build/pdf.js>
 * (pdf.js para Node no se incluye en la app; se pasa la ruta del paquete descargado.) */
'use strict';
const fs = require('fs');
const F = require('./harness.js');
const [pdfPath, libPath] = process.argv.slice(2);
(async () => {
  F.utils.setNow('2026-12-12T10:00:00');
  const lib = require(libPath);
  const doc = await lib.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), isEvalSupported: false, disableFontFace: true }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) lines.push(...F.statement.itemsToLines((await (await doc.getPage(p)).getTextContent()).items));
  const parsed = F.statement.parseLines(lines);
  console.log(lines.join('\n'));
  console.log('---');
  for (const r of parsed.rows) console.log(r.date, r.direction.padEnd(3), String(r.amount).padStart(9), r.description);
  const ok = parsed.rows.length === 7 && parsed.signMethod === 'balance' && parsed.rows[0].direction === 'in' && parsed.rows.slice(1).every(r => r.direction === 'out');
  console.log(ok ? '\nPDF de extremo a extremo: correcto' : '\nPDF de extremo a extremo: FALLÓ');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
