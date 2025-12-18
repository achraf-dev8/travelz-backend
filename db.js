// db.js
import mysql from 'mysql2/promise';

// Create connection pool
const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',         // your MySQL username
  password: '',         // your MySQL password
  database: 'travelz',  // your database name
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  port : 3307
});

export default pool;
