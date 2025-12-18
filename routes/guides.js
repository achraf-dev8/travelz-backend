import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { remove, removeMany, create, update } from '../dbServices.js';
import { getToursWithTravelers } from './tours.js';
import { calculateTotalWithCurrency } from './price.js';

/* =======================
   🔹 GET ALL GUIDES
   ======================= */
router.get('/', async (req, res) => {
  try {
    const { exchange_rate, primary_curr, id: agency_id } = req.query;
    if (!agency_id) return res.status(400).json({ error: 'Missing agency id' });

    const rate = Number(exchange_rate) || 200; // 1 EUR = rate DA
    const primaryCurrency = primary_curr || 'DA';

    const [rows] = await pool.query(`
      SELECT 
        g.id AS guide_id,
        g.name,
        g.phone_number,
        g.creation_date,
        g.agency_id,
        t.id AS tour_id,
        t.state AS tour_state,
        t.canceled_expenses AS tour_canceled_expenses,
        t.guide_expenses,
        t.guide_expenses_curr
      FROM guides g
      LEFT JOIN tours t ON t.guide = g.id
      WHERE g.agency_id = ?
    `, [agency_id]);

    const guideMap = {};
    for (const row of rows) {
      if (!guideMap[row.guide_id]) {
        guideMap[row.guide_id] = {
          id: row.guide_id,
          name: row.name,
          phone_number: row.phone_number,
          creation_date: row.creation_date,
          state: 'Inactive',
          expensesItems: [],
          maxState: 1
        };
      }

      const guide = guideMap[row.guide_id];

      if (row.tour_state === 'Active') guide.maxState = Math.max(guide.maxState, 3);
      else if (row.tour_state === 'Waiting') guide.maxState = Math.max(guide.maxState, 2);

      if (row.guide_expenses != null && !(row.tour_state === 'Canceled' && row.tour_canceled_expenses === 0)) {
        guide.expensesItems.push({ price: Number(row.guide_expenses), currency: row.guide_expenses_curr });
      }
    }

    const guides = Object.values(guideMap).map(g => {
      const { total: expenses, currency: expenses_currency } = calculateTotalWithCurrency(
        g.expensesItems, rate, primaryCurrency
      );

      let state = 'Inactive';
      if (g.maxState === 3) state = 'Active';
      else if (g.maxState === 2) state = 'Waiting';

      return {
        id: g.id,
        name: g.name,
        phone_number: g.phone_number,
        creation_date: g.creation_date,
        state,
        expenses,
        expenses_currency
      };
    });

    res.json(guides);
  } catch (error) {
    console.error('❌ GET /guides error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch guides' });
  }
});

/* =======================
   🔹 CREATE GUIDES
   ======================= */
router.post('/', async (req, res) => {
  try {
    const guides = req.body;
    const insertedIds = [];
    for (const guide of guides) {
      const insertId = await addGuide(guide);
      insertedIds.push(insertId);
    }
    res.status(201).json({ ids: insertedIds, message: `${insertedIds.length} guides created successfully` });
  } catch (error) {
    console.error('❌ POST /guides error:', error);
    res.status(500).json({ error: 'Failed to add guides' });
  }
});

/* =======================
   🔹 GET SINGLE GUIDE
   ======================= */
router.get('/:id', async (req, res) => {
  try {
    const guideId = parseInt(req.params.id, 10);
    const { exchange_rate, primary_curr } = req.query;
    if (isNaN(guideId)) return res.status(400).json({ error: 'Invalid guide id' });

    const guide = await getGuide(guideId);
    if (!guide) return res.status(404).json({ error: 'Guide not found' });

    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || 'DA';

    const activeTours = (guide.tours || []).filter(
      tour => tour.state !== 'Canceled' || (tour.state === 'Canceled' && tour.canceled_expenses > 0)
    );

    const allExpenses = [];
    activeTours.forEach(tour => {
      if (tour.guide_expenses != null) {
        allExpenses.push({ price: Number(tour.guide_expenses), currency: tour.guide_expenses_curr });
      }
    });

    const totalExpenses = calculateTotalWithCurrency(allExpenses, rate, primaryCurrency);

    guide.tours = activeTours;
    guide.total_expense = totalExpenses.total;
    guide.total_expenses_currency = totalExpenses.currency;

    res.json(guide);
  } catch (error) {
    console.error('❌ GET /guides/:id error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch guide' });
  }
});

/* =======================
   🔹 UPDATE GUIDE
   ======================= */
router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid guide id' });

    const guideData = req.body;
    const affectedRows = await updateGuide(guideData, id, true);

    if (affectedRows === 0) return res.status(404).json({ error: 'Guide not found' });

    res.status(200).json({ id, message: 'Guide updated successfully' });
  } catch (error) {
    console.error('❌ PUT /guides/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 HELPER FUNCTIONS
   ======================= */
export async function addGuide(guide) {
  const guideData = {
    agency_id: guide.agency_id || 1,
    name: guide.name,
    phone_number: guide.phoneNumber || guide.phone_number,
    price: guide.price,
    currency: guide.currency
  };
  return await create('guides', guideData);
}

export async function updateGuide(guide, id, updatePrice = false) {
  const guideData = {
    name: guide.name,
    phone_number: guide.phone_number || guide.phoneNumber
  };
  if (updatePrice) {
    guideData.price = guide.price;
    guideData.currency = guide.currency;
  }
  return await update('guides', id, guideData);
}

export async function getGuide(guideId) {
  const [guideRows] = await pool.query(`SELECT * FROM guides WHERE id = ?`, [guideId]);
  if (guideRows.length === 0) throw new Error('Guide not found');
  const guide = guideRows[0];

  const [tours] = await pool.query(
    `SELECT t.* FROM tours t WHERE t.guide = ?`,
    [guideId]
  );

  const toursWithTravelers = await getToursWithTravelers(tours);
  return { ...guide, tours: toursWithTravelers };
}

router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body;

    const deletedCount = await removeMany('guides', ids);

    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('DELETE /guides/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await remove('guides', id);
    res.status(200).json({ id });
  } catch (error) {
    console.error('❌ DELETE /v/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
