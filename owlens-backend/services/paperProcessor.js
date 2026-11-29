const fs = require('fs/promises');
const { Paper } = require('../models');
const { extractPdfText, ExtractionError } = require('./pdfExtract');
const { splitSections, guessTitle } = require('./sectionSplitter');
const { parseReferences } = require('./referenceParser');

// Use the local temporary copy if it exists; otherwise download the permanent copy from Blob.
async function loadPdfBuffer(paper) {
  try {
    return await fs.readFile(paper.filePath);
  } catch (err) {
    if (!paper.pdfUrl) throw err;
    const res = await fetch(paper.pdfUrl);
    if (!res.ok) throw new Error(`Blob download failed with status ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

// FR-03: runs after the upload response was sent. Status goes processing -> ready | failed.
async function processPaper(paperId) {
  const paper = await Paper.findById(paperId);
  if (!paper) return;

  const progress = (percent, step) =>
    Paper.updateOne({ _id: paper._id }, { $set: { progress: { percent, step } } }).catch(() => { });

  try {
    await progress(10, 'Reading the PDF file');
    const buffer = await loadPdfBuffer(paper);
    await progress(25, 'Extracting text');
    const { text, pageCount, metaTitle, pageStarts } = await extractPdfText(buffer);

    await progress(70, 'Detecting sections');
    const sections = splitSections(text);
    await progress(85, 'Checking references');
    const refSection = [...sections].reverse().find((s) => s.key === 'references');
    const references = refSection ? parseReferences(refSection.content) : [];
    const fallbackTitle = (paper.originalFileName || 'Untitled paper').replace(/\.pdf$/i, '');

    await Paper.updateOne(
      { _id: paper._id },
      {
        $set: {
          title: guessTitle(text, metaTitle, fallbackTitle),
          extractedText: text,
          pageStarts,
          sections,
          references,
          pageCount,
          wordCount: text.trim().split(/\s+/).length,
          referenceCount: references.length,
          status: 'ready',
          progress: { percent: 100, step: 'Ready' },
        },
        $unset: { failureReason: '' },
      }
    );
  } catch (err) {
    const reason = err instanceof ExtractionError ? err.userMessage : 'Something went wrong while reading this PDF. Please try again.';
    console.error(`[processPaper] ${paperId} failed:`, err.cause || err);
    await Paper.updateOne({ _id: paper._id }, { $set: { status: 'failed', failureReason: reason } });
  }
}

// A crash or restart mid-processing would leave papers stuck on "processing" forever.
async function failStaleJobs(maxAgeMs = 10 * 60 * 1000) {
  const res = await Paper.updateMany(
    { status: 'processing', uploadedAt: { $lt: new Date(Date.now() - maxAgeMs) } },
    { $set: { status: 'failed', failureReason: 'Processing was interrupted. Please retry.' } }
  );
  if (res.modifiedCount) console.warn(`[processPaper] marked ${res.modifiedCount} stale paper(s) as failed`);
}

module.exports = { processPaper, failStaleJobs };