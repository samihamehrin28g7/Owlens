const path = require('path');
const { Worker } = require('worker_threads');
const { splitPageMarkers } = require('./analysisText');

class ExtractionError extends Error {
  constructor(userMessage, cause) {
    super(userMessage);
    this.userMessage = userMessage;
    this.cause = cause;
  }
}

const MIN_TEXT_CHARS = 200; // below this we assume a scanned PDF (OCR comes with FR-11)
const PARSE_TIMEOUT_MS = 60_000;
const UNREADABLE = 'This PDF could not be read. It may be corrupted or password-protected.';

// Parsing runs in a worker thread so that the timeout can really stop it.
// (A plain Promise.race only stops waiting; the parser would keep using CPU and memory.)
function parseInWorker(buffer) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'pdfWorker.js'), { workerData: buffer });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject, new ExtractionError('Reading this PDF took too long. Try a smaller or simpler file.'));
      worker.terminate();
    }, PARSE_TIMEOUT_MS);

    worker.once('message', (msg) => {
      if (msg.ok) finish(resolve, msg.data);
      else finish(reject, new ExtractionError(UNREADABLE, new Error(msg.error)));
    });
    worker.once('error', (err) => finish(reject, new ExtractionError(UNREADABLE, err)));
    worker.once('exit', () => finish(reject, new ExtractionError(UNREADABLE)));
  });
}

async function extractPdfText(buffer) {
  const data = await parseInWorker(buffer);

  const { text: clean, pageStarts } = splitPageMarkers((data.text || '').replace(/\u0000/g, ''));
  const text = clean;
  if (text.trim().length < MIN_TEXT_CHARS) {
    throw new ExtractionError('No readable text found. This looks like a scanned PDF; OCR support is coming soon.');
  }

  const title = typeof data.info?.Title === 'string' ? data.info.Title.trim() : '';
  return { text, pageCount: data.numpages || 0, metaTitle: title, pageStarts };
}

module.exports = { extractPdfText, ExtractionError };
