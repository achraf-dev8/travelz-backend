import express from 'express';
import cors from 'cors';
import toursRouter from './routes/tours.js';
import travelersRouter from './routes/travelers.js';
import hotelsRouter from './routes/hotels.js';
import familiesRouter from './routes/families.js';
import guidesRouter from './routes/guides.js';
import airportsRouter from './routes/airports.js';
import busesRouter from './routes/buses.js';
import documentsRouter from './routes/documents.js';
import visaRouter from './routes/visa.js';
import locationsRouter from './routes/locations.js';
import notificationsRouter from './routes/notifications.js';
import settingsRouter from './routes/settings.js';
import authRouter from './routes/auth.js';
import { setupFileService } from './fileService.js';
import pool from './db.js';

const app = express();

// JSON parsing
app.use(express.json());

// ✅ CORS setup
const allowedOrigins = [
  'http://localhost:3000/',
  'http://localhost:5173',  // for dev
  'file://'
];

app.use(cors({
  origin: function(origin, callback){
    // allow requests with no origin (like curl, mobile apps)
    if(!origin) return callback(null, true);
    if(allowedOrigins.indexOf(origin) === -1){
      const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
      return callback(new Error(msg), false);
    }
    return callback(null, true);
  },
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  credentials: true // allow cookies/auth headers if needed
}));

// File service
setupFileService(app);

// Routes
app.use('/tours', toursRouter);
app.use('/travelers', travelersRouter);
app.use('/families', familiesRouter);
app.use('/hotels', hotelsRouter);
app.use('/guides', guidesRouter);
app.use('/airports', airportsRouter);
app.use('/buses', busesRouter);
app.use('/documents', documentsRouter);
app.use('/visa', visaRouter);
app.use('/locations', locationsRouter);
app.use('/notifications', notificationsRouter);
app.use('/settings', settingsRouter);
app.use('/auth', authRouter);

// Start server
app.listen(3001, () => {
  console.log("Server running on port 3001 ✅");
});

// DB test
async function testConnection() {
  console.log("⏳ Testing DB connection...");
  try {
    const [rows] = await pool.query("SELECT 1 + 1 AS result");
    console.log("DB connected ✅ =>", rows[0].result);
  } catch (err) {
    console.error("DB full error object =>", JSON.stringify(err, null, 2));
  }
  console.log("✅ Test function executed");
}

testConnection();
