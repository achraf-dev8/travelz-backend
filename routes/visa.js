import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { getAll, create, remove, removeMany, update, getById } from '../dbServices.js';
import { addDocument, handleDocumentUpdate } from './documents.js';
import multer from 'multer';
import { storage, deleteFile, deleteMultipleFiles } from '../fileService.js';
const upload = multer({ storage });

router.get('/', async (req, res) => {
  try {
    const { id:agency_id } = req.query;
    if (!agency_id) return res.status(400).json({ error: "agency_id is required" });

    // 🧭 Get visas filtered by agency
    const [visas] = await pool.query(`
      SELECT 
        v.*, 
        t.id AS traveler_id,
        JSON_OBJECT(
          'id', t.id,
          'first_name', t.first_name,
          'last_name', t.last_name
        ) AS traveler,
        tr.state AS tour_state
      FROM visa v
      LEFT JOIN travelers t ON t.id = v.traveler
      LEFT JOIN tours tr ON tr.id = v.tour
      WHERE v.agency_id = ?
    `, [agency_id]);

    // 🧭 Get documents that belong to the same agency and are linked to visas
    const [documents] = await pool.query(`
      SELECT * 
      FROM documents 
      WHERE visa IS NOT NULL AND agency_id = ?
    `, [agency_id]);

    // 📦 Group documents by visa id
    const documentsByVisaId = {};
    for (const doc of documents) {
      const id = doc.visa;
      if (!documentsByVisaId[id]) documentsByVisaId[id] = [];
      documentsByVisaId[id].push(doc);
    }

    // 🧩 Merge all related data
    const parsedVisas = visas.map(visa => ({
      ...visa,
      traveler_id: visa.traveler_id,
      traveler: visa.traveler ? JSON.parse(visa.traveler) : null,
      documents: documentsByVisaId[visa.id] || [],
      state: visa.tour_state || null
    }));

    res.json(parsedVisas);
  } catch (err) {
    console.error("❌ GET /visas error:", err);
    res.status(500).json({ error: err.message });
  }
});



export async function addVisa(visa, travelerId, visaFiles, tourId = null, agencyId) {

  const visaData = {
    agency_id : agencyId,
    traveler: travelerId || visa.traveler || null,
    country: visa.country || null,
    expense: visa.expense || null,
    expense_curr: visa.expense_curr || null,
    price_curr: visa.price_curr || null,
    price: visa.price || null,
    tour : tourId
  };

  const insertId = await create('visa', visaData);

  const documents = visa.documents || []
  
    for (let i = 0; i < documents.length; i++){
      
      const file = visaFiles.find(f => f.fieldname.endsWith(`[${i}]`));

      if(file){
      await addDocument(documents[i], travelerId, file, insertId, agencyId);
    }  
    }
  

  return insertId;
}

export async function updateVisa(visaId, visa, originalVisa, visaFiles, tourId = null, agencyId) {
  
  const visaData = {
    country: visa.country || null,
    expense: visa.expense || null,
    expense_curr: visa.expense_curr || null,
    price_curr: visa.price_curr || null,
    price: visa.price || null,
    tour : tourId || visa.tour || null
  };

  

  await update("visa", visaId, visaData);
  const originalDocuments = originalVisa?.documents || [];
  const documents = visa.documents || [];

  await handleDocumentUpdate(documents, originalDocuments, visaFiles, visa.traveler, agencyId)

  return visaId;
}

export async function deleteVisa(visaId) {
  // First delete documents linked to this visa
  await pool.query(`DELETE FROM documents WHERE visa = ?`, [visaId]);

  // Then delete the visa itself
  await remove('visa', visaId);

  return visaId;
}


export async function handleVisaUpdate(visas = [], originalVisas = [], visaFiles = [], travelerId, tourId = null, agencyId) {
 
  // 🔹 Step 1: Find deleted visas
  const newIds = visas.filter(v => v.id).map(v => Number(v.id));
  const toDelete = originalVisas
  .filter(v => !newIds.includes(Number(v.id)))
  .map(v => v.id);
  
  for (const visaId of toDelete) {
    await deleteVisa(visaId);
  }

  // 🔹 Step 2: Add / update visas
  for (let i = 0; i < visas.length; i++) {
    const visa = visas[i];

    // collect files for this visa index (ignoring traveler index)
    const files = visaFiles.filter(f => {
      const match = f.fieldname.match(/^visas\[\d+\]\[(\d+)\]/);
      return match && parseInt(match[1], 10) === i;
    });
     
    if (visa.id) {
      
      await updateVisa(visa.id, visa, originalVisas.find(v => v.id === visa.id), files, tourId, agencyId);
    } else {
      await addVisa(visa, travelerId, files, tourId, agencyId);
    }
  }
}

router.patch('/:id', upload.any(), async (req, res) => {
  try {
    const visaId = parseInt(req.params.id, 10);
    if (isNaN(visaId)) {
      return res.status(400).json({ error: "Invalid visa ID" });
    }

    const files = req.files || [];
    const visa = JSON.parse(req.body.visa || "{}"); // send updated visa as JSON string
    visa.traveler = visa.traveler_id;
    const originalVisa = JSON.parse(req.body.originalVisa || {});
    originalVisa.traveler = visa.traveler_id;

    await updateVisa(visaId, visa, originalVisa, files, null, visa.agency_id);

    
    // 🔽 Fetch the updated visa (with traveler + documents)
    const [[updatedVisa]] = await pool.query(`
      SELECT 
        v.*, 
        t.id AS traveler_id,
        JSON_OBJECT(
          'first_name', t.first_name,
          'last_name', t.last_name
        ) AS traveler
      FROM visa v
      LEFT JOIN travelers t ON t.id = v.traveler
      WHERE v.id = ?
    `, [visaId]);

    if (!updatedVisa) {
      return res.status(404).json({ error: "Visa not found after update" });
    }

    // Fetch its documents
    const [documents] = await pool.query(
      `SELECT * FROM documents WHERE visa = ?`,
      [visaId]
    );

    // Build final response like in GET /
    const responseVisa = {
      ...updatedVisa,
      traveler_id: updatedVisa.traveler_id,
      traveler: updatedVisa.traveler ? JSON.parse(updatedVisa.traveler) : null,
      documents: documents || []
    };

    res.json(responseVisa);
  } catch (err) {
    console.error("PATCH /visas/:id error:", err);
    res.status(500).json({ error: err.message });
  }
});


router.delete('/:id', async (req, res) => {
  try {
    const visaId = parseInt(req.params.id, 10);
    if (isNaN(visaId)) {
      return res.status(400).json({ error: "Invalid visa ID" });
    }

    await deleteVisa(visaId);

    res.json({ message: "Visa deleted successfully", id: visaId });
  } catch (err) {
    console.error("DELETE /visas/:id error:", err);
    res.status(500).json({ error: err.message });
  }
});


// DELETE /visas -> delete multiple visas
router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body; // expect { ids: [1,2,3] }
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: "No visa IDs provided" });
    }

    const results = await Promise.allSettled(ids.map(id => deleteVisa(id)));

    const deleted = results
      .filter(r => r.status === "fulfilled")
      .map(r => r.value);

    const failed = results
      .filter(r => r.status === "rejected")
      .map(r => r.reason.message);

    res.json({
      deletedCount: deleted.length,
      deleted,
      failed
    });
  } catch (err) {
    console.error("DELETE /visas error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 🔍 GET /visas/search-country?query=fr
router.get('/search-countries', async (req, res) => {
  const query = req.query.query || "";

  try {
    const [countries] = await pool.query(
      `
      SELECT DISTINCT country, agency_id 
      FROM visa
      WHERE country IS NOT NULL
        AND LOWER(country) LIKE ?
      `,
      [`%${query.toLowerCase()}%`]
    );

    res.json(countries);
  } catch (error) {
    console.error('❌ Error searching visa countries:', error);
    res.status(500).json({ error: 'Failed to search visa countries' });
  }
});


export default router;