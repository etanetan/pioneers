// usage: node extract.cjs <pdf> <out.txt>  (needs pdf-parse installed somewhere; set PDFPARSE path via env)
const fs = require('fs');
const pdf = require(process.env.PDFPARSE || 'pdf-parse');
pdf(fs.readFileSync(process.argv[2]), {
  pagerender: p => p.getTextContent().then(t => '\n=== PAGE ' + p.pageNumber + ' ===\n' + t.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('')),
}).then(d => { fs.writeFileSync(process.argv[3], d.text); console.log(process.argv[2], d.numpages, 'pages', d.text.length, 'chars'); });
