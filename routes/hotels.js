import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, remove, removeMany, update } from '../dbServices.js';
import { getToursWithTravelers } from './tours.js';
import { calculateTotalWithCurrency } from './price.js';

router.get('/', async (req, res) => {
  try {
    const { 
      exchange_rate, 
      primary_curr, 
      id 
    } = req.query; // Changed from exchange_rate_selling, exchange_rate_buying

    const agency_id = Number(id);
    if (!agency_id) {
      return res.status(400).json({ error: "Missing agency_id" });
    }

    const exchangeRate = Number(exchange_rate) || 200; // Single exchange rate
    const primaryCurrency = primary_curr || "DA";

    const [rows] = await pool.query(
  `
  SELECT
    h.id AS hotel_id,
    h.name,
    h.phone_number,
    h.creation_date,
    l.location AS location,
    t.state AS tour_state,
    t.canceled_expenses AS tour_canceled_expenses,
    t.hotel_expenses AS price,
    t.hotel_expenses_curr AS currency
  FROM hotels h
  LEFT JOIN tour_hotel th ON th.hotel = h.id
  LEFT JOIN tours t ON t.hotel = th.id
  LEFT JOIN locations l ON l.id = h.location
  WHERE h.agency_id = ?
  `,
  [agency_id]
);


    const hotelMap = {};

    for (const row of rows) {
      if (!hotelMap[row.hotel_id]) {
        hotelMap[row.hotel_id] = {
          id: row.hotel_id,
          name: row.name,
          address: row.address,
          phone_number: row.phone_number,
          location: row.location,
          creation_date: row.creation_date,
          state: "Inactive",
          maxState: 1,
          prices: [] // ← store all expenses here
        };
      }

      const hotel = hotelMap[row.hotel_id];

      // Track state
      if (row.tour_state === "Active") hotel.maxState = Math.max(hotel.maxState, 3);
      else if (row.tour_state === "Waiting") hotel.maxState = Math.max(hotel.maxState, 2);

      // Add expense only if not canceled
      if (row.price != null && !(row.tour_state === "Canceled" && row.tour_canceled_expenses === 0)) {
        hotel.prices.push({
          price: Number(row.price),
          currency: row.currency
        });
      }
    }

    // Finalize: calculate total with your helper
    const hotels = Object.values(hotelMap).map(h => {
      const { total, currency } = calculateTotalWithCurrency(
        h.prices,
        exchangeRate, // Updated parameter
        primaryCurrency
      );

      let state = "Inactive";
      if (h.maxState === 3) state = "Active";
      else if (h.maxState === 2) state = "Waiting";

      return {
        id: h.id,
        name: h.name,
        address: h.address,
        phone_number: h.phone_number,
        location: h.location,
        creation_date: h.creation_date,
        state,
        expenses: total,
        expenses_currency: currency
      };
    });

    res.json(hotels);
  } catch (error) {
    console.error("❌ GET /hotels error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch hotels" });
  }
});



router.get('/search', async (req, res) => {
  const query = req.query.query || "";

  try {
    const [hotels] = await pool.query(
      `
      SELECT 
        hotels.*, 
        locations.location AS locationName 
      FROM hotels
      LEFT JOIN locations ON hotels.location = locations.id
      WHERE hotels.name LIKE ?
      `,
      [`%${query}%`]
    );

    res.json(hotels);
  } catch (error) {
    console.error('Error fetching hotels by search:', error);
    res.status(500).json({ error: 'Failed to search hotels' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const hotelId = parseInt(req.params.id, 10);
    const { 
      exchange_rate, 
      primary_curr 
    } = req.query; // Changed from exchange_rate_selling, exchange_rate_buying

    if (isNaN(hotelId)) {
      return res.status(400).json({ error: 'Invalid hotel id' });
    }

    // Fetch hotel + tours
    const hotel = await getHotel(hotelId);

    // Parse and fallback defaults
    const exchangeRate = Number(exchange_rate) || 200; // Single exchange rate
    const primaryCurrency = primary_curr || 'DA';

    // Calculate total expenses from non-canceled tours
    if (hotel && hotel.tours) {
      const activeTours = hotel.tours.filter(
        tour => tour.state !== 'Canceled' || tour.canceled_expenses !== 0
      );

      // Collect all hotel expenses from active tours
      const allExpenses = [];
      activeTours.forEach(tour => {
        if (tour.hotel_expenses != null) {
          allExpenses.push({
            price: Number(tour.hotel_expenses),
            currency: tour.hotel_expenses_curr
          });
        }
      });

      // Convert and sum up
      const { total, currency } = calculateTotalWithCurrency(
        allExpenses,
        exchangeRate, // Updated parameter
        primaryCurrency
      );

      hotel.total_expenses = total;
      hotel.total_expenses_currency = currency;
    } else {
      hotel.total_expenses = 0;
      hotel.total_expenses_currency = primary_curr || 'DA';
    }

    res.json(hotel);

  } catch (error) {
    console.error('❌ GET /hotels/:id error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch hotel' });
  }
});


router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id); // ensure it's a number

    const deletedRows = await remove('hotels', id);

    res.status(200).json({ id });
    
  } catch (error) {
    console.error('DELETE /hotels/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/', async (req, res) => {
  try {

    const { ids } = req.body;

    const deletedCount = await removeMany('hotels', ids);

    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('DELETE /hotels/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


router.post('/', async (req, res) => {
  try {

    const hotels = req.body;

    const insertedIds = [];
    for (const hotel of hotels) {
      const agency_id = hotel.agency_id;
      const insertId = await addHotel(hotel, agency_id);
      insertedIds.push(insertId);
    }

    res.status(201).json({
      ids: insertedIds,
      message: `${insertedIds.length} hotels created successfully`
    });
  } catch (error) {
    console.error('POST /hotels error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export async function addHotel(hotel){
  const hotelData = {
  agency_id : 1,
  name: hotel.name,
  location: hotel.location,
  phone_number: hotel.phoneNumber,
  room_price : hotel.price,
  currency : hotel.currency
};

  const insertId = await create('hotels', hotelData);
  
    return insertId;
}

export async function updateHotel(hotel, id, updatePrice = false) {
  const hotelData = {
    name: hotel.name,
    location: hotel.location,
    phone_number: hotel.phone_number,
  };

  if (updatePrice) {
    hotelData.room_price = hotel.room_price;
    hotelData.currency = hotel.currency;
  }

  console.log("hotel", hotelData);

  const affectedRows = await update('hotels', id, hotelData);

  return affectedRows;
}

router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid hotel id' });
    }

    const hotelData = req.body;

    const affectedRows = await updateHotel(hotelData, id, true);

    if (affectedRows === 0) {
      return res.status(404).json({ error: 'Hotel not found' });
    }

    res.status(200).json({ id, message: 'Hotel updated successfully' });

  } catch (error) {
    console.error('PUT /hotels/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export async function getHotel(hotelId) {
  // 1) Hotel info
  const [hotelRows] = await pool.query(
    `SELECT * FROM hotels WHERE id = ?`,
    [hotelId]
  );

  if (hotelRows.length === 0) {
    throw new Error('Hotel not found');
  }

  const hotel = hotelRows[0];

  // 2) Get tours linked to this hotel through tour_hotel table
  const [tours] = await pool.query(
    `SELECT t.* 
     FROM tours t
     WHERE t.hotel IN (
       SELECT id FROM tour_hotel WHERE hotel = ?
     )`,
    [hotelId]
  );

  // 3) Attach travelers using helper
  const toursWithTravelers = await getToursWithTravelers(tours);

  return {
    ...hotel,
    tours: toursWithTravelers
  };
}

export default router;