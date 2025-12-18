import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, getAll, remove, removeMany, update } from '../dbServices.js';
import { getToursWithTravelers } from './tours.js';
import { calculateTotalWithCurrency } from './price.js';

router.get("/", async (req, res) => {

  try {
    const { exchange_rate, primary_curr, id } = req.query;

    const agency_id = Number(id);
    if (!agency_id) {
      return res.status(400).json({ error: "Missing agency_id" });
    }

    const rate = Number(exchange_rate) || 200; // single exchange rate
    const primaryCurrency = primary_curr || "DA";

    const [rows] = await pool.query(`
      SELECT 
        a.id AS airport_id,
        a.name AS airport_name,
        a.creation_date,
        a.phone_number,
        l.location AS location,
        t.id AS tour_id,
        t.state AS tour_state,
        t.canceled_expenses AS tour_canceled_expenses,
        ta.type AS tour_airport_type,
        CASE WHEN ta.type = 'dep' THEN t.departure_expenses END AS departure_expenses,
        CASE WHEN ta.type = 'dep' THEN t.departure_expenses_curr END AS departure_expenses_curr,
        CASE WHEN ta.type = 'ret' THEN t.return_expenses END AS return_expenses,
        CASE WHEN ta.type = 'ret' THEN t.return_expenses_curr END AS return_expenses_curr
      FROM airports a
      LEFT JOIN tour_airport ta ON ta.airport = a.id
      LEFT JOIN tours t 
        ON t.departure_airport = ta.id
        OR t.return_airport = ta.id
      LEFT JOIN locations l ON l.id = a.location
      WHERE a.agency_id = ?
    `, [agency_id]);

    const airportMap = {};

    for (const row of rows) {
      if (!airportMap[row.airport_id]) {
        airportMap[row.airport_id] = {
          id: row.airport_id,
          name: row.airport_name,
          location: row.location,
          creation_date: row.creation_date,
          phone_number: row.phone_number,
          maxState: 1,
          prices: []
        };
      }

      const airport = airportMap[row.airport_id];

      if (!row.tour_id || (row.tour_state === "Canceled" && row.tour_canceled_expenses === 0)) {
        continue;
      }

      if (row.tour_state === "Active") airport.maxState = Math.max(airport.maxState, 3);
      else if (row.tour_state === "Waiting") airport.maxState = Math.max(airport.maxState, 2);

      if (row.tour_airport_type === "dep" && row.departure_expenses != null) {
        airport.prices.push({
          price: Number(row.departure_expenses),
          currency: row.departure_expenses_curr
        });
      } else if (row.tour_airport_type === "ret" && row.return_expenses != null) {
        airport.prices.push({
          price: Number(row.return_expenses),
          currency: row.return_expenses_curr
        });
      }
    }

    const airports = Object.values(airportMap).map(a => {
      console.log(a)
      const { total, currency } = calculateTotalWithCurrency(
        a.prices,
        rate,         // use single exchange rate
        primaryCurrency
      );

      let state = "Inactive";
      if (a.maxState === 3) state = "Active";
      else if (a.maxState === 2) state = "Waiting";

      return {
        id: a.id,
        name: a.name,
        location: a.location,
        creation_date: a.creation_date,
        phone_number : a.phone_number,
        state,
        expenses: total,
        expenses_currency: currency
      };
    });
    
    res.json(airports);

  } catch (error) {
    console.error("❌ GET /airports error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch airports" });
  }
});


router.get('/search', async (req, res) => {
  const query = req.query.query || "";

  try {
    const [airports] = await pool.query(
      `
      SELECT 
        airports.*, 
        locations.location AS locationName 
      FROM airports
      LEFT JOIN locations ON airports.location = locations.id
      WHERE airports.name LIKE ?
      `,
      [`%${query}%`]
    );

    res.json(airports);
  } catch (error) {
    console.error('Error fetching airports by search:', error);
    res.status(500).json({ error: 'Failed to search airports' });
  }
});

// GET single airport by ID
router.get('/:id', async (req, res) => {
  try {
    const airportId = parseInt(req.params.id, 10);
    const { exchange_rate, primary_curr } = req.query;

    if (isNaN(airportId)) return res.status(400).json({ error: 'Invalid airport id' });

    const airport = await getAirport(airportId);
    if (!airport) return res.status(404).json({ error: 'Airport not found' });

    const rate = Number(exchange_rate) || 200;
    const primaryCurrency = primary_curr || 'DA';

    const [tours] = await pool.query(`
      SELECT 
        t.id,
        t.state,
        t.canceled_expenses,
        t.departure_airport,
        t.return_airport,
        t.departure_expenses,
        t.departure_expenses_curr,
        t.return_expenses,
        t.return_expenses_curr,
        ta.type AS tour_airport_type
      FROM tours t
      LEFT JOIN tour_airport ta 
        ON (ta.id = t.departure_airport OR ta.id = t.return_airport)
      WHERE ta.airport = ?
    `, [airportId]);

    const activeTours = tours.filter(
      t => t.state !== 'Canceled' || t.canceled_expenses > 0
    );

    const allExpenses = [];
    activeTours.forEach(t => {
      if (t.tour_airport_type === 'dep' && t.departure_expenses != null) {
        allExpenses.push({ price: Number(t.departure_expenses), currency: t.departure_expenses_curr });
      }
      if (t.tour_airport_type === 'ret' && t.return_expenses != null) {
        allExpenses.push({ price: Number(t.return_expenses), currency: t.return_expenses_curr });
      }
    });

    const { total, currency } = calculateTotalWithCurrency(allExpenses, rate, primaryCurrency);

    airport.tours = activeTours;
    airport.total_expenses = total;
    airport.total_expenses_currency = currency;

    res.json(airport);

  } catch (error) {
    console.error('❌ GET /airports/:id error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch airport' });
  }
});


router.delete('/', async (req, res) => {
  try {
    const { ids } = req.body;

    const deletedCount = await removeMany('airports', ids);

    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('DELETE /airports/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    await remove('airports', id);
    res.status(200).json({ id });
  } catch (error) {
    console.error('❌ DELETE /v/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


router.post('/', async (req, res) => {
  try {
    const airports = req.body; // always an array
    const insertedIds = [];

    for (const airport of airports) {
      const insertId = await addAirport(airport);
      insertedIds.push(insertId);
    }

    res.status(201).json({
      ids: insertedIds,
      message: `${insertedIds.length} airports created successfully`
    });
  } catch (error) {
    console.error('POST /airports error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT update airport by ID
router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid airport id' });
    }

    const airportData = req.body;

    const affectedRows = await updateAirport(airportData, id);

    if (affectedRows === 0) {
      return res.status(404).json({ error: 'Airport not found' });
    }

    res.status(200).json({ id, message: 'Airport updated successfully' });

  } catch (error) {
    console.error('PUT /airports/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export async function addAirport(airport) {
  console.log("airports", airport)
  const airportData = {
    agency_id: 1,
    name: airport.name,
    location: airport.location,
    phone_number: airport.phoneNumber,
    ticket_price: airport.price,
    currency: airport.currency
  };

  const insertId = await create('airports', airportData);
  return insertId;
}

export async function updateAirport(airport, id) {
  const airportData = {
    name: airport.name,
    location: airport.location,
    phone_number: airport.phone_number,
    ticket_price: airport.ticket_price,
    currency: airport.currency
  };

  const affectedRows = await update('airports', id, airportData);
  return affectedRows;
}

export async function getAirport(airportId) {
  // 1) Airport info
  const [airportRows] = await pool.query(
    `SELECT * FROM airports WHERE id = ?`,
    [airportId]
  );

  if (airportRows.length === 0) {
    throw new Error('Airport not found');
  }

  const airport = airportRows[0];

  // 2) Get tours linked to this airport through tour_airport table
  const [tours] = await pool.query(
    `SELECT t.* 
     FROM tours t
     WHERE t.departure_airport IN (
       SELECT id FROM tour_airport WHERE airport = ?
     )
     OR t.return_airport IN (
       SELECT id FROM tour_airport WHERE airport = ?
     )`,
    [airportId, airportId]
  );

  // 3) Attach travelers using helper
  const toursWithTravelers = await getToursWithTravelers(tours);

  return {
    ...airport,
    tours: toursWithTravelers
  };
}

export default router;