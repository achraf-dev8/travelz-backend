import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, remove, removeMany, update } from '../dbServices.js';
import { getToursWithTravelers } from './tours.js';

// Single-exchange-rate helper
export function calculateTotalWithCurrency(prices, exchange_rate, primaryCurrency) {
  if (!prices || prices.length === 0) return { total: 0, currency: primaryCurrency };

  let total = 0;
  for (const { price, currency } of prices) {
    total += currency === primaryCurrency ? price : price * exchange_rate;
  }

  return { total: Number(total.toFixed(2)), currency: primaryCurrency };
}

/* =======================
   🔹 GET ALL BUSES
   ======================= */
router.get('/', async (req, res) => {
  try {
    const { exchange_rate, primary_curr, id } = req.query;
    const agency_id = Number(id);
    if (!agency_id) return res.status(400).json({ error: "Missing agency_id" });

    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || "DA";

    const [rows] = await pool.query(`
      SELECT 
        b.id AS bus_id,
        b.name,
        b.phone_number,
        b.creation_date,
        t.state AS tour_state,
        t.canceled_expenses AS tour_canceled_expenses,
        tb.type AS tour_bus_type,
        CASE 
          WHEN tb.type = 'dep' THEN t.departure_expenses 
          WHEN tb.type = 'ret' THEN t.return_expenses 
          ELSE NULL 
        END AS bus_expenses,
        CASE 
          WHEN tb.type = 'dep' THEN t.departure_expenses_curr 
          WHEN tb.type = 'ret' THEN t.return_expenses_curr 
          ELSE NULL 
        END AS bus_expenses_curr
      FROM buses b
      LEFT JOIN tour_bus tb ON tb.bus = b.id
      LEFT JOIN tours t 
        ON (t.departure_bus = tb.id OR t.return_bus = tb.id)
      WHERE b.agency_id = ?
    `, [agency_id]);

    const busMap = {};

    for (const row of rows) {
      if (!busMap[row.bus_id]) {
        busMap[row.bus_id] = {
          id: row.bus_id,
          name: row.name,
          phone_number: row.phone_number,
          creation_date: row.creation_date,
          state: "Inactive",
          maxState: 1,
          prices: []
        };
      }

      const bus = busMap[row.bus_id];

      if (row.tour_state === "Canceled" && row.tour_canceled_expenses === 0) continue;

      if (row.tour_state === "Active") bus.maxState = Math.max(bus.maxState, 3);
      else if (row.tour_state === "Waiting") bus.maxState = Math.max(bus.maxState, 2);

      if (row.bus_expenses != null) {
        bus.prices.push({ price: Number(row.bus_expenses), currency: row.bus_expenses_curr });
      }
    }

    const buses = Object.values(busMap).map(b => {
  const { total, currency } = calculateTotalWithCurrency(b.prices, rate, primaryCurrency);

  let state = "Inactive";
  if (b.maxState === 3) state = "Active";
  else if (b.maxState === 2) state = "Waiting";

      return {
        id: b.id,
        name: b.name,
        phone_number: b.phone_number,   // ✅ FIX HERE
        creation_date: b.creation_date,
        state,
        expenses: total,
        expenses_currency: currency
      };
    });

    res.json(buses);
  } catch (error) {
    console.error("❌ GET /buses error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch buses" });
  }
});

/* =======================
   🔹 SEARCH
   ======================= */
router.get('/search', async (req, res) => {
  const query = req.query.query || "";
  try {
    const [buses] = await pool.query(
      `SELECT id, name, phone_number, creation_date FROM buses WHERE name LIKE ?`,
      [`%${query}%`]
    );
    res.json(buses);
  } catch (error) {
    console.error('❌ Error fetching buses by search:', error);
    res.status(500).json({ error: 'Failed to search buses' });
  }
});

/* =======================
   🔹 GET SINGLE BUS
   ======================= */
router.get('/:id', async (req, res) => {
  try {
    const busId = parseInt(req.params.id, 10);
    const { exchange_rate, primary_curr } = req.query;
    if (isNaN(busId)) return res.status(400).json({ error: 'Invalid bus id' });

    const bus = await getBus(busId);
    if (!bus) return res.status(404).json({ error: 'Bus not found' });

    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || 'DA';

    const [tours] = await pool.query(`
      SELECT t.*, tb.type AS tour_bus_type
      FROM tours t
      LEFT JOIN tour_bus tb 
        ON (tb.id = t.departure_bus OR tb.id = t.return_bus)
      WHERE tb.bus = ?
    `, [busId]);

    const activeTours = tours.filter(
      t => t.state !== 'Canceled' || (t.state === 'Canceled' && t.canceled_expenses > 0)
    );

    const allExpenses = [];
    activeTours.forEach(t => {
      if (t.tour_bus_type === 'dep' && t.departure_expenses != null) {
        allExpenses.push({ price: Number(t.departure_expenses), currency: t.departure_expenses_curr });
      }
      if (t.tour_bus_type === 'ret' && t.return_expenses != null) {
        allExpenses.push({ price: Number(t.return_expenses), currency: t.return_expenses_curr });
      }
    });

    const totalExpenses = calculateTotalWithCurrency(allExpenses, rate, primaryCurrency);
    const toursWithTravelers = await getToursWithTravelers(activeTours);

    bus.tours = toursWithTravelers;
    bus.total_expenses = totalExpenses.total;
    bus.total_expenses_currency = totalExpenses.currency;

    res.json(bus);
  } catch (error) {
    console.error('❌ GET /buses/:id error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch bus' });
  }
});

/* =======================
   🔹 DELETE SINGLE BUS
   ======================= */
router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await remove('buses', id);
    res.status(200).json({ id });
  } catch (error) {
    console.error('❌ DELETE /buses/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 DELETE MULTIPLE
   ======================= */
router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body;
    const deletedCount = await removeMany('buses', ids);
    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('❌ DELETE /buses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 CREATE
   ======================= */
router.post('/', async (req, res) => {
  try {
    const buses = req.body;
    const insertedIds = [];
    for (const bus of buses) {
      const insertId = await addBus(bus);
      insertedIds.push(insertId);
    }
    res.status(201).json({
      ids: insertedIds,
      message: `${insertedIds.length} buses created successfully`
    });
  } catch (error) {
    console.error('❌ POST /buses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 UPDATE
   ======================= */
router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid bus id' });

    const busData = req.body;
    const affectedRows = await updateBus(busData, id);
    if (affectedRows === 0) return res.status(404).json({ error: 'Bus not found' });

    res.status(200).json({ id, message: 'Bus updated successfully' });
  } catch (error) {
    console.error('❌ PUT /buses/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* =======================
   🔹 Helper Functions
   ======================= */
export async function addBus(bus) {
  const busData = {
    agency_id: bus.agency_id || 1,
    name: bus.name,
    phone_number: bus.phoneNumber,
    ticket_price: bus.price,
    currency: bus.currency
  };
  const insertId = await create('buses', busData);
  return insertId;
}

export async function updateBus(bus, id) {
  const busData = {
    name: bus.name,
    phone_number: bus.phone_number,
    ticket_price: bus.ticket_price,
    currency: bus.currency
  };
  const affectedRows = await update('buses', id, busData);
  return affectedRows;
}

export async function getBus(busId) {
  const [busRows] = await pool.query(
    `SELECT id, name, phone_number, ticket_price, currency, creation_date FROM buses WHERE id = ?`,
    [busId]
  );
  if (busRows.length === 0) throw new Error('Bus not found');
  return busRows[0];
}

export default router;
