import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, getAll, getById, remove, removeMany, update } from '../dbServices.js';

/* =========================================================
   🔹 GET all locations with state (Active, Waiting, Inactive)
========================================================= */
router.get('/', async (req, res) => {
  try {
    const { id } = req.query;
    const agency_id = Number(id);

    let query = 'SELECT * FROM locations';
    const params = [];

    if (agency_id) {
      query += ' WHERE agency_id = ?';
      params.push(agency_id);
    }

    const [locations] = await pool.query(query, params);
    if (locations.length === 0) return res.json([]);

    const locationIds = locations.map(l => l.id);

    // Fetch all tours linked to these locations
    const [tours] = await pool.query(
      `
      SELECT destination AS location_id, state
      FROM tours
      WHERE destination IN (?)
      `,
      [locationIds]
    );

    // Map: location_id → state priority
    const stateMap = {};
    const linkedMap = {};

    for (const { location_id, state } of tours) {
      const normalized = state.toLowerCase();

      const isInactive = normalized === 'ended' || normalized === 'canceled';
      const isActive = normalized === 'active';
      const isWaiting = normalized === 'waiting';

      const current = stateMap[location_id];
      linkedMap[location_id] = true; // ✅ mark as linked since it appears in tours

      if (!current) {
        if (isActive) stateMap[location_id] = 'Active';
        else if (isWaiting) stateMap[location_id] = 'Waiting';
        else if (isInactive) stateMap[location_id] = 'Inactive';
      } else {
        if (current !== 'Active' && isActive) stateMap[location_id] = 'Active';
        else if (current === 'Inactive' && isWaiting) stateMap[location_id] = 'Waiting';
      }
    }

    // Build final result
    const result = locations.map(loc => ({
      ...loc,
      state: stateMap[loc.id] || 'Inactive',
      linked: !!linkedMap[loc.id], // ✅ true if linked to any tour
    }));

    res.json(result);
  } catch (error) {
    console.error('❌ GET /locations error:', error);
    res.status(500).json({ error: 'Failed to fetch locations' });
  }
});

/* =========================================================
   🔹 GET /locations/search — Search locations by name
========================================================= */
router.get('/search', async (req, res) => {
  try {
    const query = req.query.query?.trim() || "";

    if (!query) {
      return res.status(400).json({ error: "Missing search query" });
    }

    const [locations] = await pool.query(
      `SELECT * FROM locations WHERE location LIKE ? ORDER BY location ASC`,
      [`%${query}%`]
    );

    res.json(locations);
  } catch (error) {
    console.error("❌ SEARCH /locations error:", error);
    res.status(500).json({ error: "Failed to search locations" });
  }
});


router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid location id' });
    }

    const location = req.body;
    await update('locations', id, location);

    res.status(200).json({ id, message: 'Location updated successfully' });

  } catch (error) {
    console.error('PUT /locations/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


export async function addLocation(loc) {
  const locationData = {
    agency_id: loc.agency_id,
    location: loc.location,
    location_type: loc.location_type,
  };

  const insertId = await create('locations', locationData);
  return insertId;
}

/* =========================================================
   🔹 POST – Add one or multiple locations
========================================================= */
/* =========================================================
   🔹 POST – Add one or multiple locations (skip duplicates)
========================================================= */
router.post('/', async (req, res) => {
  try {
    const locations = Array.isArray(req.body) ? req.body : [req.body];

    if (locations.length === 0) {
      return res.status(400).json({ error: 'No locations provided' });
    }

    const insertIds = [];
    const skipped = [];

    for (const loc of locations) {
      const { agency_id, location, location_type } = loc;

      // ✅ Check if location already exists (case-insensitive)
      const [existing] = await pool.query(
        `SELECT id FROM locations 
         WHERE agency_id = ? AND LOWER(location) = LOWER(?)`,
        [agency_id, location.trim()]
      );

      if (existing.length > 0) {
        skipped.push(location);
        continue; // Skip duplicates
      }

      // ✅ Create new location
      const insertId = await create('locations', {
        agency_id,
        location: location.trim(),
        location_type,
      });

      insertIds.push(insertId);
    }

    res.status(201).json({
      message: 'Locations processed successfully',
      added: insertIds.length,
      skipped: skipped.length,
      skippedNames: skipped,
      ids: insertIds,
    });
  } catch (error) {
    console.error('❌ POST /locations error:', error);
    res.status(500).json({ error: 'Failed to add locations' });
  }
});

/* =========================================================
   🔹 GET one location by ID (with state and linked status)
========================================================= */
router.get('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid location id' });
    }

    // Fetch the location
    const [locations] = await pool.query('SELECT * FROM locations WHERE id = ?', [id]);
    if (locations.length === 0) {
      return res.status(404).json({ error: 'Location not found' });
    }

    const location = locations[0];

    // Fetch all tours linked to this location
    const [tours] = await pool.query(
      `SELECT destination AS location_id, state
       FROM tours
       WHERE destination = ?`,
      [id]
    );

    let state = 'Inactive';
    let linked = false;

    for (const { state: tState } of tours) {
      linked = true; // Appears in at least one tour

      const normalized = tState.toLowerCase();
      const isInactive = normalized === 'ended' || normalized === 'canceled';
      const isActive = normalized === 'active';
      const isWaiting = normalized === 'waiting';

      if (isActive) {
        state = 'Active';
        break; // Highest priority
      } else if (isWaiting && state !== 'Active') {
        state = 'Waiting';
      } else if (isInactive && state !== 'Active' && state !== 'Waiting') {
        state = 'Inactive';
      }
    }

    const result = { ...location, state, linked };
    res.json(result);

  } catch (error) {
    console.error('❌ GET /locations/:id error:', error);
    res.status(500).json({ error: 'Failed to fetch location' });
  }
});

export default router;
