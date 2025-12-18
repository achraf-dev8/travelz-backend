import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, remove, removeMany, update } from '../dbServices.js';
import multer from 'multer';
import path from 'node:path';
import { storage, deleteFile, deleteMultipleFiles } from '../fileService.js';

const upload = multer({ storage });

router.get('/', async (req, res) => {
  try {
    const { id: agency_id } = req.query;
    if (!agency_id) return res.status(400).json({ error: "agency_id is required" });

    // 🧭 Fetch documents for this agency, with linked traveler info
    const [rows] = await pool.query(`
      SELECT 
        d.*, 
        JSON_OBJECT(
          'id', t.id,
          'first_name', t.first_name,
          'last_name', t.last_name
        ) AS traveler
      FROM documents d
      LEFT JOIN travelers t ON t.id = d.traveler
      WHERE d.agency_id = ?
    `, [agency_id]);

    // 🧩 Parse JSON traveler info
    const parsedRows = rows.map(row => ({
      ...row,
      traveler: row.traveler ? JSON.parse(row.traveler) : null
    }));

    res.json(parsedRows);
  } catch (err) {
    console.error("❌ GET /documents error:", err);
    res.status(500).json({ error: err.message });
  }
});


router.post('/', upload.single('document'), async (req, res) => {
  try {
    if (!req.file && !req.body.file_path) {
      return res.status(400).json({ error: 'No file uploaded or file_path provided' });
    }

    const id = await addDocument(req.body, null, req.file);

    res.status(201).json({ message: 'Document uploaded successfully', id });
  } catch (err) {
    console.error('POST /documents error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', upload.single('document'), async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });

  try {
    const updatedData = await updateDocument(req.body, id, req.file);
    res.json({ message: 'Document updated successfully', updated: updatedData });
  } catch (err) {
    console.error('PATCH /documents/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID' });

    const result = await deleteDocument(id);

    res.status(200).json({ message: 'Document deleted', ...result });
  } catch (error) {
    console.error('DELETE /documents/:id error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No IDs provided' });
    }

    // Run deletes in parallel
    const results = await Promise.allSettled(ids.map(id => deleteDocument(id)));

    const deleted = results
      .filter(r => r.status === "fulfilled")
      .map(r => r.value.id);

    const failed = results
      .filter(r => r.status === "rejected")
      .map(r => r.reason.message);

    res.status(200).json({ deletedCount: deleted.length, deleted, failed });
  } catch (error) {
    console.error('DELETE /documents/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/search-types', async (req, res) => {
  const query = req.query.query || "";

  try {
    const [types] = await pool.query(
      `
      SELECT DISTINCT type, agency_id 
      FROM documents
      WHERE type IS NOT NULL 
        AND LOWER(type) LIKE ?
      `,
      [`%${query.toLowerCase()}%`]
    );

    res.json(types);
  } catch (error) {
    console.error('Error searching document types:', error);
    res.status(500).json({ error: 'Failed to search document types' });
  }
});

export async function addDocument(document, travelerId, file, visaId = null, agencyId) {

  const docData = {
    agency_id : agencyId,
    traveler: travelerId,
    type: document.type || null,
    visa: document.visa || visaId,
    file_path: file ? file.filename : document.file_path || null, // store only filename
    file_type: file
      ? path.extname(file.originalname).replace(".", "") || "unknown"
      : document.file_type || null,
    agency_id: document.agency_id || 1,
  };

  console.log("Document:", docData);

  const insertId = await create("documents", docData);
  return insertId;
}

export async function updateDocument(document, id, file) {
  const [[existing]] = await pool.query(
    `SELECT file_path, file_type FROM documents WHERE id = ?`,
    [id]
  );
  if (!existing) throw new Error("Document not found");

  const updateData = {
    file_path: file
      ? file.filename // multer already saved it in uploads/documents
      : document.file_path || existing.file_path,
    file_type: file
      ? path.extname(file.originalname).replace(".", "") || "unknown"
      : document.file_type || existing.file_type,
    type: document.type || null,
    visa: document.visa || null,
  };

  await update("documents", id, updateData);

  // delete old file if replaced
  if (file && existing.file_path && existing.file_path !== updateData.file_path) {
    await deleteFile(existing.file_path);
  }

  return updateData;
}

export async function deleteDocument(id) {
  // 1. Get document info
  const [[doc]] = await pool.query(
    `SELECT file_path FROM documents WHERE id = ?`,
    [id]
  );

  if (!doc) {
    throw new Error("Document not found");
  }

  // 2. Remove DB entry
  await remove("documents", id);

  // 3. Remove file in background (non-blocking)
  if (doc.file_path) {
    deleteFile(doc.file_path).catch(err =>
      console.error(`Failed to delete file: ${doc.file_path}`, err)
    );
  }

  return { id, file_path: doc.file_path };
}

export async function handleDocumentUpdate(documents, originalDocuments, files, travelerId, agencyId){
  
// 🔹 Step 1: Find deleted documents
const newIds = documents.filter(d => d.id).map(d => d.id);
const toDelete = originalDocuments
  .filter(d => !newIds.includes(d.id)) // docs that existed before but not anymore
  .map(d => d.id);

// 🔹 Step 2: Delete removed documents
for (const docId of toDelete) {
  await deleteDocument(docId);
}

// 🔹 Step 3: Handle add/update
for (let i = 0; i < documents.length; i++) {
  const document = documents[i];
  const file = files.find(f => f.fieldname.endsWith(`[${i}]`));

  if (document.id) {
    await updateDocument(document, document.id, file);
  } else {
    await addDocument(document, travelerId, file,  null, agencyId);
  }
}
}



export default router;
