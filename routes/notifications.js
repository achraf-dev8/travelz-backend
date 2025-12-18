import express from 'express';
const router = express.Router();
import { getAll, updateMany } from '../dbServices.js';
import pool from '../db.js';

router.get("/", async (req, res) => {
  try {
    // Query params: ?page=1&limit=20
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    // 🔹 Get paginated notifications
    const [notifications] = await pool.query(
      `SELECT * FROM notifications 
       ORDER BY creation_date DESC 
       LIMIT ? OFFSET ?`,
      [limit, offset]
    );


    // 🔹 Get total (with getAll, no limit)
    const totalList = await getAll("notifications");
    const total = totalList.length;

    // 🔹 Get unread list
    const unread = await getAll("notifications", { read: 0 });

    // 🔹 Mark all unread as read
    if (unread.length > 0) {
      await updateMany("notifications", {}, { read: 1 });
    }

    res.json({
      notifications,
      unread, // full list of unread notifications
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    console.error("Error fetching notifications:", err);
    res.status(500).json({ error: "Failed to fetch notifications" });
  }
});

export default router;
