import express from 'express';
const router = express.Router();
import pool from '../db.js';
import {getAll, remove, removeMany } from '../dbServices.js';


router.get('/', async (req, res) => {
  try {
    const [families ] = await pool.query(`
SELECT 
  f.*, 
  COUNT(DISTINCT ft.traveler_id) AS members,
  COALESCE(SUM(tt.ticket_price), 0) AS ticket_price,
  COALESCE(SUM(tt.hotel_price), 0) AS hotel_price,
  COALESCE(SUM(tt.price), 0) AS price,
  COALESCE(
    CASE MAX(
      CASE tr.state
        WHEN 'Active' THEN 3
        WHEN 'Waiting' THEN 2
        ELSE 1
      END
    )
    WHEN 3 THEN 'Active'
    WHEN 2 THEN 'Waiting'
    ELSE 'Inactive'
  END, 'Inactive') AS state
FROM families f
LEFT JOIN family_traveler ft ON ft.family_id = f.id
LEFT JOIN tour_traveler tt ON tt.traveler_id = ft.traveler_id
LEFT JOIN tour_family tf ON tf.family = f.id
LEFT JOIN tours tr ON tr.id = tf.tour
GROUP BY f.id;

    `);

    res.json(families);

  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch families' });
  }
});


router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id); // ensure it's a number

    const deletedRows = await remove('families', id);


    res.status(200).json({ id });
  } catch (error) {
    console.error('DELETE /families/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/', async (req, res) => {
  try {

    const { ids } = req.body;

    const deletedCount = await removeMany('families', ids);

    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('DELETE /families/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});



export default router;