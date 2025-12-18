import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { getAll, create, remove, removeMany, update, updateMany, getById } from '../dbServices.js';
import { addDocument, handleDocumentUpdate, updateDocument } from './documents.js';
import multer from 'multer';
import { storage } from '../fileService.js';
import { addVisa, handleVisaUpdate, updateVisa } from './visa.js';
import { calculateTotalWithCurrency } from './price.js';
import { getToursWithTravelers } from './tours.js';
const upload = multer({ storage });

/* =======================
   🔹 GET ALL TRAVELERS
   ======================= */
router.get("/", async (req, res) => {
  try {
    const { exchange_rate, primary_curr, id } = req.query;
    const agency_id = Number(id);

    if (!exchange_rate) {
      return res.status(400).json({ error: "Missing required query parameter: exchange_rate" });
    }

    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || 'DA';

    let query = `
      SELECT
        t.id AS traveler_id,
        t.first_name,
        t.last_name,
        t.age,
        t.birth_date,
        t.address,
        t.creation_date,
        t.phone_number,

        CASE
          WHEN MAX(tr.state) = 'Active' THEN 'Active'
          WHEN MAX(tr.state) = 'Waiting' THEN 'Waiting'
          ELSE 'Inactive'
        END AS state,

        tt.price AS tour_price,
        tt.price_currency AS tour_currency,
        tr.state AS tour_state,
        tr.canceled_revenue AS tour_canceled_revenue,

        v.price AS visa_price,
        v.price_curr AS visa_currency,
        v.tour AS visa_tour,
        tr2.state AS visa_tour_state,
        tr2.canceled_revenue AS visa_tour_canceled_revenue
      FROM travelers t
      LEFT JOIN tour_traveler tt ON tt.traveler_id = t.id
      LEFT JOIN tours tr ON tr.id = tt.tour_id
      LEFT JOIN visa v ON v.traveler = t.id
      LEFT JOIN tours tr2 ON v.tour = tr2.id
    `;

    const params = [];
    if (agency_id) {
      query += `
        WHERE 
          t.agency_id = ? 
          OR tr.agency_id = ? 
          OR tr2.agency_id = ?
      `;
      params.push(agency_id, agency_id, agency_id);
    }

    query += ` GROUP BY t.id, tt.id, v.id`;
    const [rows] = await pool.query(query, params);

    const travelerMap = {};
    for (const row of rows) {
      if (!travelerMap[row.traveler_id]) {
        travelerMap[row.traveler_id] = {
          id: row.traveler_id,
          first_name: row.first_name,
          last_name: row.last_name,
          age: row.age,
          birth_date: row.birth_date,
          address: row.address,
          creation_date: row.creation_date,
          phone_number: row.phone_number,
          state: row.state,
          revenues: [],
        };
      }

      const traveler = travelerMap[row.traveler_id];

      if (row.tour_price != null && !(row.tour_state === "Canceled" && row.tour_canceled_revenue === 0)) {
        traveler.revenues.push({ price: row.tour_price, currency: row.tour_currency });
      }

      if (row.visa_price != null) {
        const isCanceled = row.visa_tour && row.visa_tour_state === "Canceled" && row.visa_tour_canceled_revenue === 0;
        if (!isCanceled) {
          traveler.revenues.push({ price: row.visa_price, currency: row.visa_currency });
        }
      }
    }

    const travelers = Object.values(travelerMap).map(t => {
      const { total, currency } = calculateTotalWithCurrency(t.revenues, rate, primaryCurrency);
      return {
        id: t.id,
        first_name: t.first_name,
        last_name: t.last_name,
        age: t.age,
        birth_date: t.birth_date,
        address: t.address,
        creation_date: t.creation_date,
        phone_number: t.phone_number,
        state: t.state,
        revenue: total,
        revenue_currency: currency,
      };
    });

    res.json(travelers);
  } catch (error) {
    console.error("❌ GET /travelers error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch travelers" });
  }
});

/* =======================
   🔹 SEARCH TRAVELERS
   ======================= */
router.get('/search', async (req, res) => {
  const query = req.query.query || "";
  const tourId = req.query.tourId ? parseInt(req.query.tourId) : null;
  const isTour = req.query.isTour !== undefined ? req.query.isTour === "true" : null;

  try {
    const [travelers] = await pool.query(
      `SELECT * FROM travelers WHERE CONCAT(first_name, ' ', last_name) LIKE ?`,
      [`%${query}%`]
    );

    const travelerIds = travelers.map(t => t.id);

    let documents = [];
    let visas = [];
    if (travelerIds.length > 0) {
      const [docs] = await pool.query(`SELECT * FROM documents WHERE traveler IN (?)`, [travelerIds]);
      const [vs] = await pool.query(`SELECT * FROM visa WHERE traveler IN (?)`, [travelerIds]);
      documents = docs;
      visas = vs;
    }

    const travelerMap = travelers.map(trav => {
      const travDocs = documents.filter(doc => doc.traveler === trav.id);
      let travVisas = visas.filter(v => v.traveler === trav.id);

      if (isTour === true) {
        if (tourId) travVisas = travVisas.filter(v => v.tour === tourId);
        else travVisas = [];
      }

      travVisas = travVisas.map(v => ({ ...v, documents: travDocs.filter(doc => doc.visa === v.id) }));

      return {
        ...trav,
        documents: travDocs.filter(doc => !doc.visa),
        visas: travVisas,
        edit_add: "Add",
        isTour,
        tourId,
      };
    });

    res.json(travelerMap);
  } catch (error) {
    console.error("❌ SEARCH /travelers error:", error);
    res.status(500).json({ error: "Failed to search travelers" });
  }
});

/* =======================
   🔹 GET SINGLE TRAVELER
   ======================= */
router.get("/:id", async (req, res) => {
  try {
    const travelerId = parseInt(req.params.id);
    if (isNaN(travelerId)) return res.status(400).json({ error: "Invalid traveler ID" });

    const { exchange_rate, primary_curr, id } = req.query;
    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || "DA";
    const agency_id = Number(id);

    const traveler = await getTraveler(travelerId);
    if (!traveler || traveler.agency_id !== agency_id) return res.status(404).json({ error: "Traveler not found" });

    const uniqueTours = [];
    const seenTourIds = new Set();
    for (const tour of traveler.tours) {
      if (!seenTourIds.has(tour.id)) {
        seenTourIds.add(tour.id);
        uniqueTours.push(tour);
      }
    }
    traveler.tours = uniqueTours;

    const tourTravelerRows = traveler.tours.flatMap(tour => {
      const relation = tour.travelers?.find(tr => tr.id === travelerId);
      if (!relation) return [];
      return [{ price: relation.price, currency: relation.price_currency || primaryCurrency, tour_state: tour.state, canceled_expenses: tour.canceled_expenses }];
    });

    const visaRows = traveler.visas.map(v => ({ price: v.price, currency: v.price_curr || primaryCurrency, tour_state: v.tour_state || null, canceled_expenses: v.canceled_expenses || 0 }));

    const validItems = [...tourTravelerRows, ...visaRows].filter(row => !(row.tour_state === "Canceled" && row.canceled_expenses === 0)).map(row => ({ price: Number(row.price), currency: row.currency }));

    const { total, currency } = calculateTotalWithCurrency(validItems, rate, primaryCurrency);

    traveler.total_earnings = total;
    traveler.total_earnings_currency = currency;

    res.json(traveler);
  } catch (error) {
    console.error("❌ GET /travelers/:id error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch traveler" });
  }
});

/* =======================
   🔹 CREATE TRAVELER
   ======================= */
router.post('/', upload.any(), async (req, res) => {
  try {
    const agency_id = req.body.agency_id;
    const travelers = JSON.parse(req.body.travelers || "[]");
    const files = req.files || [];

    if (!Array.isArray(travelers) || travelers.length === 0) {
      return res.status(400).json({ error: "No travelers provided" });
    }

    const insertedIds = [];
    for (let tIndex = 0; tIndex < travelers.length; tIndex++) {
      const traveler = travelers[tIndex];
      const [travelerFiles, visaFiles] = initFiles(files);
      const insertId = await addTraveler(traveler, travelerFiles, visaFiles, null, agency_id);
      insertedIds.push(insertId);
    }

    res.status(201).json({ insertedIds, message: `${insertedIds.length} travelers created successfully` });
  } catch (error) {
    console.error('❌ POST /travelers error:', error);
    res.status(500).json({ error: 'Failed to create travelers' });
  }
});

/* =======================
   🔹 DELETE TRAVELER(S)
   ======================= */
router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await remove('travelers', id);
    res.status(200).json({ id });
  } catch (error) {
    console.error('❌ DELETE /travelers/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body;
    const deletedCount = await removeMany('travelers', ids);
    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('❌ DELETE /travelers/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 UPDATE TRAVELER
   ======================= */
router.put('/:id', upload.any(), async (req, res) => {
  try {
    const travelerId = parseInt(req.params.id);
    if (isNaN(travelerId)) return res.status(400).json({ error: "Invalid traveler ID" });

    const traveler = JSON.parse(req.body.traveler || "{}");
    const files = req.files || [];
    if (!traveler || Object.keys(traveler).length === 0) return res.status(400).json({ error: "No traveler data provided" });

    const [travelerFiles, visaFiles] = initFiles(files);
    await updateTraveler(traveler, travelerId, travelerFiles, visaFiles, null, traveler.agency_id);

    const newTraveler = await getTraveler(travelerId);
    res.status(200).json(newTraveler);
  } catch (error) {
    console.error('❌ PUT /travelers/:id error:', error);
    res.status(500).json({ error: 'Failed to update traveler' });
  }
});

/* =======================
   🔹 HELPERS
   ======================= */
export async function addTraveler(traveler, travelerFiles, visaFiles, tourId = null, agencyId) {
  const travelerData = {
    agency_id: agencyId,
    first_name: traveler.firstName,
    last_name: traveler.lastName,
    age: traveler.age,
    birth_date: traveler.birthDate,
    address: traveler.address,
    phone_number: traveler.phoneNumber
  };
  
  const insertId = await create('travelers', travelerData);

  const documents = traveler.documents || [];
  const visas = traveler.visas || [];

  for (let i = 0; i < documents.length; i++) {
    const file = travelerFiles.find(f => f.fieldname.endsWith(`[${i}]`));
    if (file) await addDocument(documents[i], insertId, file, null, agencyId);
  }

  for (let i = 0; i < visas.length; i++) {
    const visa = visas[i];
    const files = visaFiles.filter(f => {
      const match = f.fieldname.match(/^visas\[\d+\]\[(\d+)\]/);
      return match && parseInt(match[1], 10) === i;
    });
    await addVisa(visa, insertId, files, tourId, agencyId);
  }

  return insertId;
}

export async function updateTraveler(traveler, id, travelerFiles, visaFiles, tourId = null, agencyId) {
  const travelerData = {
    first_name: traveler.firstName || traveler.first_name,
    last_name: traveler.lastName || traveler.last_name,
    age: traveler.age,
    birth_date: traveler.birthDate || traveler.birth_date,
    address: traveler.address,
    phone_number: traveler.phoneNumber || traveler.phone_number,
  };

  await update('travelers', id, travelerData);

  const originalDocuments = traveler.originalTraveler?.documents || [];
  const documents = traveler.documents || [];
  const visas = traveler.visas || [];
  const originalVisas = traveler.originalTraveler?.visas || [];

  await handleDocumentUpdate(documents, originalDocuments, travelerFiles, id, agencyId);
  await handleVisaUpdate(visas, originalVisas, visaFiles, id, tourId, agencyId);
}

export async function getTraveler(travelerId) {
  const [travelerRows] = await pool.query(`SELECT * FROM travelers WHERE id = ?`, [travelerId]);
  if (travelerRows.length === 0) throw new Error('Traveler not found');
  const traveler = travelerRows[0];

  const [documents] = await pool.query(`SELECT * FROM documents WHERE traveler = ? AND visa IS NULL`, [travelerId]);
  const [visas] = await pool.query(`SELECT * FROM visa WHERE traveler = ?`, [travelerId]);

  const visaIds = visas.map(v => v.id);
  let visaDocuments = [];
  if (visaIds.length > 0) {
    const [rows] = await pool.query(`SELECT * FROM documents WHERE visa IN (?)`, [visaIds]);
    visaDocuments = rows;
  }

  const documentsByVisaId = {};
  for (const doc of visaDocuments) {
    if (!documentsByVisaId[doc.visa]) documentsByVisaId[doc.visa] = [];
    documentsByVisaId[doc.visa].push(doc);
  }

  const visasWithDocs = visas.map(v => ({ ...v, documents: documentsByVisaId[v.id] || [] }));

  const [tours] = await pool.query(
    `SELECT t.* FROM tours t JOIN tour_traveler tt ON tt.tour_id = t.id WHERE tt.traveler_id = ?`,
    [travelerId]
  );

  const toursWithTravelers = await getToursWithTravelers(tours);

  return {
    ...traveler,
    documents,
    visas: visasWithDocs,
    tours: toursWithTravelers
  };
}

function initFiles(files) {
  const travelerFiles = files.filter(f => f.fieldname.startsWith('files['));
  const visaFiles = files.filter(f => f.fieldname.startsWith('visas['));
  return [travelerFiles, visaFiles];
}

export default router;
