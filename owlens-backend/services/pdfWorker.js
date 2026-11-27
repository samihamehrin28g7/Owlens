// Runs inside a worker thread (see pdfExtract.js). Kept separate so a slow parse can be terminated on timeout.
// pdf-parse's package index runs a debug routine in some setups, so the library file is required directly.
const { parentPort, workerData } = require('worker_threads');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

// Keeps line breaks (a new line starts when the text's vertical position changes).
// Without this, pdf-parse glues a whole page into one line and headings cannot be detected.
let pageCounter = 0;
function renderPage(pageData) {
  // A marker before each page lets the main thread work out page numbers (removed again in pdfExtract.js).
  const pageNumber = pageData.pageNumber || ++pageCounter;
  return pageData
    .getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
    .then((content) => {
      let lastY;
      let text = '';
      for (const item of content.items) {
        const y = item.transform[5];
        if (lastY === undefined || lastY === y) text += item.str;
        else text += '\n' + item.str;
        lastY = y;
      }
      return `\n@@PAGE:${pageNumber}@@\n` + text;
    });
}

pdfParse(Buffer.from(workerData), { pagerender: renderPage })
  .then((data) =>
    parentPort.postMessage({
      ok: true,
      data: {
        text: data.text || '',
        numpages: data.numpages || 0,
        info: { Title: data.info && typeof data.info.Title === 'string' ? data.info.Title : '' },
      },
    })
  )
  .catch((err) => parentPort.postMessage({ ok: false, error: String((err && err.message) || err) }));
