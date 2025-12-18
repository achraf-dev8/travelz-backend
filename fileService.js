import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from  'multer';
import fs from 'fs';
import pool from './db.js';

// Needed because __dirname is not available in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configure Multer
export const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/documents'),
  filename: (req, file, cb) => {
  const randomNum = Math.floor(10000 + Math.random() * 90000);
  const ext = path.extname(file.originalname);
  let basename = path.basename(file.originalname, ext);

  // ✅ sanitize: remove spaces & special chars
  basename = basename.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');

  cb(null, `${randomNum}_${basename}${ext}`);
  }


});


// ✅ Mount static file service
export const setupFileService = (app) => {
  const uploadsPath = path.join(__dirname, './uploads');

app.get('/download/:type/:filename', (req, res) => {
  const { type, filename } = req.params;

  if (!filename || !type) {
    return res.status(400).send('Missing file path');
  }

  const filePath = path.join(uploadsPath, type, filename);

  // Confirm file exists first
  if (!fs.existsSync(filePath)) {
    console.warn('File not found:', filePath);
    return res.status(404).send('File not found');
  }

const ext = path.extname(filename).toLowerCase();
const mimeType = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}[ext] || 'application/octet-stream';

res.setHeader('Content-Type', mimeType);

// Serve inline only for PDFs, otherwise force download
if (ext === '.pdf') {
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
} else {
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
}

res.sendFile(filePath);
});
};

const UPLOADS_DIR = path.join('uploads/documents');
export const getFilePath = (fileName) => {
  return path.join(UPLOADS_DIR, fileName);
};

export const deleteFile = async (filename) => {
  if (!filename) return;

  try {
    // Check if any other document references the same file_path
    const [[count]] = await pool.query(
      `SELECT COUNT(*) AS total FROM documents WHERE file_path = ?`,
      [filename]
    );

    if (count.total > 0) {
      // Someone else is still using it → skip deletion
      return;
    }

    // Safe to delete physically
    const filePath = path.join(UPLOADS_DIR, filename);
    fs.unlink(filePath, (err) => {
      if (err && err.code !== 'ENOENT') {
        console.warn(`⚠️ Failed to delete file: ${filePath}`, err);
      }
    });
  } catch (err) {
    console.error('Error in deleteFile:', err);
  }
};

export const deleteMultipleFiles = (fileNames = []) => {
  fileNames.forEach(deleteFile);
};



