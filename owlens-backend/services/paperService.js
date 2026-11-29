const fs = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const { del } = require('@vercel/blob');
const { UPLOAD_DIR } = require('../config/env');
const {
  Paper, Summary, ResearchGap, Citation, AccuracyScore,
  ExtractedElement, ChatMessage, Feedback, SharedLink, PaperAi,
} = require('../models');

// NFR-S2: every paper lookup checks ownership.
// options.withText -> also load extractedText; options.withSections -> also load sections.
async function findOwnedPaper(paperId, userId, { withText = false, withSections = false } = {}) {
  if (!mongoose.isValidObjectId(paperId)) return null;

  const query = Paper.findOne({ _id: paperId, user: userId });
  const extra = [];
  if (withText) extra.push('+extractedText +pageStarts');
  if (withSections) extra.push('+sections');
  if (extra.length) query.select(extra.join(' '));
  return query.exec();
}

const CHILD_MODELS = [Summary, ResearchGap, Citation, AccuracyScore, ExtractedElement, ChatMessage, Feedback, SharedLink, PaperAi];

// MongoDB only supports transactions on a replica set (Atlas always is one).
// A plain standalone mongod rejects them, so we detect that and fall back.
function transactionsUnsupported(err) {
  const msg = String((err && err.message) || '');
  return (
    err && (err.code === 20 || err.codeName === 'IllegalOperation') ||
    /replica set|Transaction numbers are only allowed/i.test(msg)
  );
}

async function deleteRecordsAtomically(paperId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const Model of CHILD_MODELS) await Model.deleteMany({ paper: paperId }, { session });
      await Paper.deleteOne({ _id: paperId }, { session });
    });
  } finally {
    await session.endSession();
  }
}

// Fallback: children first, paper last. If it fails midway the paper still exists,
// so the user can simply retry the delete (deleteMany/deleteOne are idempotent).
async function deleteRecordsSequentially(paperId) {
  for (const Model of CHILD_MODELS) await Model.deleteMany({ paper: paperId });
  await Paper.deleteOne({ _id: paperId });
}

// Only ever unlink files that live inside the upload directory.
function isInsideUploadDir(filePath) {
  const rel = path.relative(UPLOAD_DIR, path.resolve(filePath));
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// FR-09, NFR-S3: remove a paper and all of its related records
async function deletePaperCascade(paperId, userId) {
  const paper = await findOwnedPaper(paperId, userId);
  if (!paper) return { deleted: false, reason: 'not_found_or_not_owner' };

  try {
    await deleteRecordsAtomically(paper._id);
  } catch (err) {
    if (!transactionsUnsupported(err)) throw err;
    console.warn('[paperService] transactions unavailable (standalone MongoDB); using sequential delete');
    await deleteRecordsSequentially(paper._id);
  }

  // Remove the permanent copy from Vercel Blob
  if (paper.pdfUrl) {
    await del(paper.pdfUrl).catch((e) => console.warn('[paperService] Blob delete failed:', e.message));
  }

  // Remove the temporary local copy, only if it lives inside the upload directory
  if (paper.filePath && isInsideUploadDir(paper.filePath)) {
    await fs.unlink(paper.filePath).catch(() => { });
  }
  return { deleted: true };
}

module.exports = { findOwnedPaper, deletePaperCascade };