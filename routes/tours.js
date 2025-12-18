import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { getAll, create, remove, removeMany, update, updateMany, getById } from '../dbServices.js';
import { addHotel, updateHotel } from './hotels.js';
import { addBus, updateBus } from './buses.js';
import { addGuide, updateGuide } from './guides.js';
import { addAirport, updateAirport } from './airports.js';
import { addTraveler, updateTraveler } from './travelers.js';
import multer from 'multer';
import { storage} from '../fileService.js';
import { addLocation } from './locations.js';
import { get } from 'node:http';
import { link } from 'node:fs';
import { type } from 'node:os';
import { calculateExpenses, calculatePrice } from './price.js';

const upload = multer({ storage });

router.get("/", async (req, res) => {
  try {
    const newNotifications = [];
    const  addNewNotifcation = (notification) => {
      newNotifications.push(notification);
    }
    const {exchange_rate, primary_curr, id} = req.query; // Changed from exchange_rate_selling, exchange_rate_buying
    const tours = await getAllTours(null, null, exchange_rate, primary_curr, id, addNewNotifcation);
    res.json({tours, newNotifications});
  } catch (err) {
    console.error("Error fetching tours:", err);
    res.status(500).json({ error: "Failed to fetch tours" });
  }
});

router.get("/dashboard", async (req, res) => {
  try {
    const { from, to, exchange_rate, primary_curr, id} = req.query; // Changed from exchange_rate_selling, exchange_rate_buying
    const tours = await getAllTours(from || null, to || null, exchange_rate, primary_curr, id);
    res.json(tours);
  } catch (err) {
    console.error("Error filtering tours:", err);
    res.status(500).json({ error: "Failed to filter tours" });
  }
})


router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id); // ensure it's a number

    const deletedRows = await remove('tours', id);

    res.status(200).json({ id });
  } catch (error) {
    console.error('DELETE /tours/:id error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/', async (req, res) => {
  try {

    const { ids } = req.body;

    const deletedCount = await removeMany('tours', ids);

    res.status(200).json({ deletedCount, deletedIds: ids });
  } catch (error) {
    console.error('DELETE /tours/ error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

//end

router.patch('/:id/end', async (req, res) => {
updateState("Ended", req, res)
});

router.patch('/end', async (req, res) => {
updateStateMany("Ended", req, res)
});


router.patch('/:id/cancel', async (req, res) => {
updateState("Canceled", req, res)
});

router.patch('/cancel', async (req, res) => {
updateStateMany("Canceled", req, res)
});



//Set state functions
async function updateState(state, req, res){

    try {
    const id = parseInt(req.params.id); 

    if (isNaN(id)) {
      return res.status(400).json({ error: 'Invalid tour ID' });
    }

    const updatedRows = await update('tours', id, {
      state: state,
      return_date: new Date()
    });

    if (updatedRows === 0) {
      return res.status(404).json({ error: 'Tour not found' });
    }

    res.status(200).json({ id, status: state, return_date: new Date() });
  } catch (error) {
    console.error('PATCH /tours/:id/end error:', error);
    res.status(500).json({ error: error });
  }

}

async function updateStateMany(state, req, res){

  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array' });
    }

    const updatedCount = await updateMany('tours', ids, {
      state: state,
      return_date: new Date()
    });

    res.status(200).json({ updatedCount, endedIds: ids, return_date: new Date() });
  } catch (error) {
    console.error('PATCH /tours/end error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }

}



router.post('/', upload.any(), async (req, res) => {

  try {
    const agency_id = req.body.agency_id;
    const user_id = req.body.user_id;
    const tour = JSON.parse(req.body.tour);
    const allFiles = req.files || [];
    // Extract main entities
    const general = tour.general;
    const hotel = tour.hotel;
    const depAirport = tour.departureAirport;
    const retAirport = tour.returnAirport;
    const depBus = tour.departureBus;
    const retBus = tour.returnAirport;
    const guide = tour.guide;
    const travelers = tour.travelers;

    // Items Ids
    let insertedHotelId = hotel?.id || null;
    let insertedDepAirportId = depAirport?.id || null;
    let insertedRetAirportId = retAirport?.id || null;
    let insertedDepBusId = depBus?.id || null;
    let insertedRetBusId = retBus?.id || null;
    let insertedGuideId = guide?.id || null;
    let destId = null

    // Linked IDs
    let linkedHotel = null;
    let linkedDepAirport = null;
    let linkedRetAirport = null;
    let linkedDepBus = null;
    let linkedRetBus = null;
    let linkedGuide = null;

    // Handle hotel
    if (hotel) {
      if (hotel.add_edit === "Add") {
        insertedHotelId = await addHotel(hotel, agency_id);
      } else if (hotel.add_edit === "Edit") {
        await updateHotel(hotel, hotel.id);
      }
      linkedHotel = await create('tour_hotel', {
        hotel: insertedHotelId,
        room_price: hotel.price,
        room_price_curr: hotel.currency
      });
    }

    // Handle departure airport
    if (depAirport) {
      if (depAirport.add_edit === "Add") {
        insertedDepAirportId = await addAirport(depAirport, agency_id);
      } else if (depAirport.add_edit === "Edit") {
        await updateAirport(depAirport, depAirport.id);
      }
      linkedDepAirport = await create('tour_airport', {
        airport: insertedDepAirportId,
        ticket_price: depAirport.price,
        currency: depAirport.currency,
      });
    }

    // Handle return airport
    if (retAirport) {
      if (retAirport.add_edit === "Add") {
        insertedRetAirportId = await addAirport(retAirport, agency_id);
      } else if (retAirport.add_edit === "Edit") {
        await updateAirport(retAirport, retAirport.id);
      }
      linkedRetAirport = await create('tour_airport', {
        airport: insertedRetAirportId,
        ticket_price: retAirport.price,
        currency: retAirport.currency,
      });
    }

    // Handle departure bus
    if (depBus) {
      if (depBus.add_edit === "Add") {
        insertedDepBusId = await addBus(depBus, agency_id);
      } else if (depBus.add_edit === "Edit") {
        await updateBus(depBus, depBus.id);
      }
      linkedDepBus = await create('tour_bus', {
        bus: insertedDepBusId,
        ticket_price: depBus.price,
        currency: depBus.currency,
      });
    }

    // Handle return bus
    if (retBus) {
      if (retBus.add_edit === "Add") {
        insertedRetBusId = await addBus(retBus, agency_id);
      } else if (retBus.add_edit === "Edit") {
        await updateBus(retBus, retBus.id);
      }
      linkedRetBus = await create('tour_bus', {
        bus: insertedRetBusId,
        ticket_price: retBus.price,
        currency: retBus.currency,
      });
    }

    // Handle guide
    if (guide) {
      if (guide.add_edit === "Add") {
        insertedGuideId = await addGuide(guide, agency_id);
      } else if (guide.add_edit === "Edit") {
        await updateGuide(guide, guide.id);
      }
      linkedGuide = await create('tour_guide', {
        guide: insertedGuideId,
        price: guide.price,
        currency: guide.currency
      });
    }

    // Handle destination
    //console.log(tour)
  // نبحث عن الموقع بالاسم
  const [existingLocation] = await getAll(
    'locations',
    { location: general.destination }
  );

  if (existingLocation) {
    // موجود بالفعل → نستعمل id
    destId = existingLocation.id;
  } else {
    // غير موجود → نضيفه
    destId = await addLocation({
      agency_id : agency_id,
      location: general.destination,
      location_type: general.locationType
    });
  }
                             
    // Create tour
    const tourId = await create('tours', {
      agency_id: agency_id,
      user: user_id,
      type : general.type,
      return_date: general.returnDate,
      state: general.state,
      transport : general.transportType,
      departure_date : general.departureDate,
      location : general.locationType,
      departure_airport : linkedDepAirport,
      return_airport : linkedRetAirport,
      departure_bus : linkedDepBus,
      return_bus : linkedRetBus,
      hotel : linkedHotel,
      umrah: general.isUmrah ? "Umrah" : "Not Umrah" ,
      canceled_expenses: general.canceledExpenses ? 1 : 0,
      canceled_revenue: general.canceledRevenue ? 1 : 0,
      guide : linkedGuide,
      note : general.note,
      destination : destId,
      other_expenses : tour.otherExpenses,
      other_expenses_curr : tour.otherExpensesCurr,
      hotel_expenses : tour.hotelExpenses,
      hotel_expenses_curr : tour.hotelExpensesCurr,
      departure_expenses : tour.departureExpenses,
      departure_expenses_curr : tour.departureExpensesCurr,
      return_expenses : tour.returnExpenses,
      return_expenses_curr : tour.returnExpensesCurr,
      guide_expenses : tour.guideExpenses,
      guide_expenses_curr : tour.guideExpensesCurr,
    });

    // Link travelers
    for (let i = 0; i < travelers.length; i++) {
      const traveler = travelers[i];

      // Filter files for this traveler based on a naming convention
      // Example: fieldname = `traveler_${i}_document`
      const travelerFiles = allFiles.filter(file =>
        file.fieldname.startsWith(`files[${i}]`)
      );
      const visaFiles = allFiles.filter(file =>
        file.fieldname.startsWith(`visas[${i}]`)
      );

      let travelerId = traveler.id;
      if (traveler.edit_add === 'Add') {
        travelerId = await addTraveler(traveler, travelerFiles, visaFiles, tourId, agency_id);
      } else if (traveler.edit_add === 'Edit') {
        await updateTraveler(traveler, travelerId, travelerFiles, visaFiles, tourId, agency_id);
      }

      await create('tour_traveler', {
        tour_id: tourId,
        traveler_id: travelerId,
        dep_ticket_price : traveler.depTicketPrice,
        ret_ticket_price : traveler.retTicketPrice,
        price : traveler.price,
        room_price : traveler.roomPrice
      });
    }

    res.status(201).json({ message: "Tour created successfully", tourId });

  } catch (error) {
    console.error('POST /tours error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
  });

  router.get('/:id', async (req, res) => {
    const id = parseInt(req.params.id);
      try {

        const tour = await getById('tours', id);

          const tourHotel = tour.hotel ?  await getById('tour_hotel', tour.hotel) : null;
          const hotel= tourHotel ? await getById('hotels', tourHotel.hotel) : null;
          const completeHotel = hotel ? {...hotel, price: tourHotel.room_price, currency: tourHotel.room_price_curr} : null;

          const tourDepAirport = tour.departure_airport ? await getById('tour_airport', tour.departure_airport) : null;
          const depAirport= tourDepAirport ? await getById('airports', tourDepAirport.airport) : null;
          const completeDepAirport = depAirport ? {...depAirport, price: tourDepAirport.ticket_price, currency: tourDepAirport.currency} : null;

          const tourRetAirport = tour.return_airport ? await getById('tour_airport', tour.return_airport) : null;
          const retAirport= tourRetAirport ? await getById('airports', tourRetAirport.airport) : null;
          const completeRetAirport = retAirport ? {...retAirport, price: tourRetAirport.ticket_price, currency: tourRetAirport.currency} : null;

          const tourDepBus = tour.departure_bus ? await getById('tour_bus', tour.departure_bus) : null;
          const depBus= tourDepBus ? await getById('buses', tourDepBus.bus) : null;
          const completeDepBus = depBus ? {...depBus, price: tourDepBus.ticket_price, currency: tourDepBus.currency} : null;

          const tourRetBus = tour.return_bus ?  await getById('tour_bus', tour.return_bus) : null;
          const retBus= tourRetBus ? await getById('buses', tourRetBus.bus) : null;
          const completeRetBus = retBus ? {...retBus, price: tourRetBus.ticket_price, currency: tourRetBus.currency} : null;

          const tourGuide = tour.guide ? await getById('tour_guide', tour.guide) : null;
          const guide= tourGuide ? await getById('guides', tourGuide.guide) : null;
          const completeGuide = guide ? {...guide, price: tourGuide.price, currency: tourGuide.currency} : null;

        const destination = await getById('locations', tour.destination);

        const travelers = await getAll('tour_traveler', { tour_id: id });
        
        // Travelers
        for (let i = 0; i < travelers.length; i++) {
          
          const traveler = travelers[i];
          const travelerData = await getById('travelers', traveler.traveler_id);

          // Fetch all documents once
          const allDocs = await getAll('documents', { traveler: travelerData.id });

          // (1) Normal documents (not linked to visa)
          const normalDocs = allDocs.filter(doc => !doc.visa);

          // (2) Visas
          const visas = await getAll('visa', { traveler: travelerData.id, tour : id });
          for (let j = 0; j < visas.length; j++) {
            const visa = visas[j];
            
            // attach only docs that belong to this visa
            const visaDocs = allDocs.filter(doc => doc.visa === visa.id);
            
            visas[j] = { ...visa, documents: visaDocs };
          }
          
          travelers[i] = {
            ...travelerData,
            depTicketPrice: traveler.dep_ticket_price,
            depTicketPriceCurr: traveler.dep_ticket_currency,
            retTicketPrice: traveler.ret_ticket_price,
            retTicketPriceCurr: traveler.ret_ticket_currency,
            price: traveler.price,
            priceCurr: traveler.price_currency,
            roomPrice: traveler.room_price,
            roomPriceCurr: traveler.room_currency,
            documents: normalDocs,
            visas: visas
          };
          
        }
          
        const completeTour = {
          ...tour,
          destination: destination.location,
          hotel: completeHotel,
          departureAirport: completeDepAirport,
          returnAirport: completeRetAirport,
          departureBus: completeDepBus,
          returnBus: completeRetBus,
          guide: completeGuide,
          travelers: travelers
        }
      
    res.json(completeTour);

  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch tours' });
  }
});

router.put('/', upload.any(), async (req, res) => {

  try {
    const agency_id = req.body.agency_id;
    const user_id = req.body.user_id;
    const tour = JSON.parse(req.body.tour);
    const tourId = tour.id;
    const originalTour = await getById('tours', tourId);
    
    const allFiles = req.files || [];
    const general = tour.general;
    const hotel = tour.hotel;
    const depAirport = tour.departureAirport;
    const retAirport = tour.returnAirport;
    const depBus = tour.departureBus;
    const retBus = tour.returnAirport;
    const guide = tour.guide;
    const travelers = tour.travelers;
    // Items Ids
    let insertedHotelId = hotel?.id || null;
    let insertedDepAirportId = depAirport?.id || null;
    let insertedRetAirportId = retAirport?.id || null;
    let insertedDepBusId = depBus?.id || null;
    let insertedRetBusId = retBus?.id || null;
    let insertedGuideId = guide?.id || null;
    let destId = null
    // Linked IDs
    let linkedHotel = null;
    let linkedDepAirport = null;
    let linkedRetAirport = null;
    let linkedDepBus = null;
    let linkedRetBus = null;
    let linkedGuide = null;

    // Original Linked IDs
    const originalLinkedHotel = originalTour.hotel
    const originalLinkedDepAirport = originalTour.departure_airport
    const originalLinkedRetAirport = originalTour.return_airport
    const originalLinkedDepBus = originalTour.departure_bus
    const originalLinkedRetBus = originalTour.return_bus
    const originalLinkedGuide = originalTour.guide

    //Tour traveler
    const tourTravelers = await getAll('tour_traveler', { tour_id: tourId });
    console.log(tourTravelers.length)

    // Handle hotel
    if (!hotel) {
      if(originalLinkedHotel){
       await  remove('tour_hotel', originalLinkedHotel);
      }
    }else{
      if (hotel.add_edit === "Add") {
        insertedHotelId = await addHotel(hotel, agency_id);
      } else if (hotel.add_edit === "Edit") {
        await updateHotel(hotel, hotel.id);
      }
      if(originalLinkedHotel){
        await update('tour_hotel', originalLinkedHotel, {
          hotel: insertedHotelId,
          room_price: hotel.price,
          room_price_curr: hotel.currency
        });
        linkedHotel = originalLinkedHotel
      }else{
        linkedHotel = await create('tour_hotel', {
          hotel: insertedHotelId,
          room_price: hotel.price,
          room_price_curr: hotel.currency
        });
      }
  }

  // Departure Airport
if (!depAirport) {
  if (originalLinkedDepAirport) {
    await remove('tour_airport', originalLinkedDepAirport);
  }
} else {
  if (depAirport.add_edit === "Add") {
    insertedDepAirportId = await addAirport(depAirport, agency_id);
  } else if (depAirport.add_edit === "Edit") {
    await updateAirport(depAirport, depAirport.id);
  }
  if (originalLinkedDepAirport) {
    await update('tour_airport', originalLinkedDepAirport, {
      airport: insertedDepAirportId,
      ticket_price: depAirport.price,
      currency: depAirport.currency
    });
    linkedDepAirport = originalLinkedDepAirport;
  } else {
    linkedDepAirport = await create('tour_airport', {
      airport: insertedDepAirportId,
      ticket_price: depAirport.price,
      currency: depAirport.currency
    });
  }
}

// Return Airport
if (!retAirport) {
  if (originalLinkedRetAirport) {
    await remove('tour_airport', originalLinkedRetAirport);
  }
} else {
  if (retAirport.add_edit === "Add") {
    insertedRetAirportId = await addAirport(retAirport, agency_id);
  } else if (retAirport.add_edit === "Edit") {
    await updateAirport(retAirport, retAirport.id);
  }
  if (originalLinkedRetAirport) {
    await update('tour_airport', originalLinkedRetAirport, {
      airport: insertedRetAirportId,
      ticket_price: retAirport.price,
      currency: retAirport.currency
    });
    linkedRetAirport = originalLinkedRetAirport;
  } else {
    linkedRetAirport = await create('tour_airport', {
      airport: insertedRetAirportId,
      ticket_price: retAirport.price,
      currency: retAirport.currency
    });
  }
}

// Bus
if (!depBus) {
  if (originalLinkedDepBus) {
    await remove('tour_bus', originalLinkedDepBus);
  }
} else {
  if (depBus.add_edit === "Add") {
    insertedDepBusId = await addBus(depBus, agency_id);
  } else if (depBus.add_edit === "Edit") {
    await updateBus(depBus, depBus.id);
  }
  if (originalLinkedDepBus) {
    await update('tour_bus', originalLinkedDepBus, {
      bus: insertedDepBusId,
      ticket_price: depBus.price,
      currency: depBus.currency
    });
    linkedDepBus = originalLinkedDepBus;
  } else {
    linkedDepBus = await create('tour_bus', {
      bus: insertedDepBusId,
      ticket_price: depBus.price,
      currency: depBus.currency
    });
  }
}

// Return Bus
if (!retBus) {
  if (originalLinkedRetBus) {
    await remove('tour_bus', originalLinkedRetBus);
  }
} else {
  if (retBus.add_edit === "Add") {
    insertedRetBusId = await addBus(retBus, agency_id);
  } else if (retBus.add_edit === "Edit") {
    await updateBus(retBus, retBus.id);
  }
  if (originalLinkedRetBus) {
    await update('tour_bus', originalLinkedRetBus, {
      bus: insertedRetBusId,
      ticket_price: retBus.price,
      currency: retBus.currency
    });
    linkedRetBus = originalLinkedRetBus;
  } else {
    linkedRetBus = await create('tour_bus', {
      bus: insertedRetBusId,
      ticket_price: retBus.price,
      currency: retBus.currency
    });
  }
}

// Guide
if (!guide) {
  if (originalLinkedGuide) {
    await remove('tour_guide', originalLinkedGuide);
  }
} else {
  if (guide.add_edit === "Add") {
    insertedGuideId = await addGuide(guide, agency_id);
  } else if (guide.add_edit === "Edit") {
    await updateGuide(guide, guide.id);
  }
  if (originalLinkedGuide) {
    await update('tour_guide', originalLinkedGuide, {
      guide: insertedGuideId,
      price: guide.price,
      currency: guide.currency
    });
    linkedGuide = originalLinkedGuide;
  } else {
    linkedGuide = await create('tour_guide', {
      guide: insertedGuideId,
      price: guide.price,
      currency: guide.currency
    });
  }
}




    // Handle destination
    //console.log(tour)
  // نبحث عن الموقع بالاسم
  const [existingLocation] = await getAll(
    'locations',
    { location: general.destination }
  );

  if (existingLocation) {
    // موجود بالفعل → نستعمل id
    destId = existingLocation.id;
  } else {
    // غير موجود → نضيفه
    destId = await addLocation({
      agency_id : agency_id,
      location: general.destination,
      location_type: general.locationType
    });
  }

    // Link travelers
    for (let i = 0; i < travelers.length; i++) {
      const traveler = travelers[i];

      // Filter files for this traveler based on a naming convention
      // Example: fieldname = `traveler_${i}_document`
      const travelerFiles = allFiles.filter(file =>
        file.fieldname.startsWith(`files[${i}]`)
      );

      const visaFiles = allFiles.filter(file =>
        file.fieldname.startsWith(`visa[${i}]`)
      );

      let travelerId = traveler.id;
      console.log(traveler.id)
      if (traveler.edit_add === 'Add') {
        travelerId = await addTraveler(traveler, travelerFiles, visaFiles, tourId, agency_id);
      } else if (traveler.edit_add === 'Edit') {
        await updateTraveler(traveler, travelerId, travelerFiles, visaFiles, tourId, agency_id);
      }

      
      const tourTravelerIndex = tourTravelers.findIndex(t => t.traveler_id === travelerId);
      const tourTraveler = tourTravelerIndex != -1 ? tourTravelers[tourTravelerIndex] : null;

      if(tourTraveler){
        await update('tour_traveler', tourTraveler.id, {
          dep_ticket_price : traveler.depTicketPrice,
          ret_ticket_price : traveler.retTicketPrice,
          price : traveler.price,
          room_price : traveler.roomPrice
        });
        tourTravelers.splice(tourTravelerIndex, 1);
      }else{
        await create('tour_traveler', {
          tour_id: tourId,
          traveler_id: travelerId,
          dep_ticket_price : traveler.depTicketPrice,
          ret_ticket_price : traveler.retTicketPrice,
          price : traveler.price,
          room_price : traveler.roomPrice
        });
      }  
    }

    for (let i = 0; i < tourTravelers.length; i++) {
      const traveler = tourTravelers[i];
      await remove('tour_traveler', traveler.id);
    }

    await update('tours', tourId, {
      type : general.type,
      return_date: general.returnDate,
      state: general.state,
      transport : general.transportType,
      departure_date : general.departureDate,
      location : general.locationType,
      departure_airport : linkedDepAirport,
      return_airport : linkedRetAirport,
      departure_bus : linkedDepBus,
      return_bus : linkedRetBus,
      hotel : linkedHotel,
      umrah: general.isUmrah ? "Umrah" : "Not Umrah" ,
      canceled_expenses: general.canceledExpenses ? 1 : 0,
      canceled_revenue: general.canceledRevenue ? 1 : 0,
      guide : linkedGuide,
      note : general.note,
      destination : destId,
      other_expenses : tour.otherExpenses,
      other_expenses_curr : tour.otherExpensesCurr,
      hotel_expenses : tour.hotelExpenses,
      hotel_expenses_curr : tour.hotelExpensesCurr,
      departure_expenses : tour.departureExpenses,
      departure_expenses_curr : tour.departureExpensesCurr,
      return_expenses : tour.returnExpenses,
      return_expenses_curr : tour.returnExpensesCurr,
      guide_expenses : tour.guideExpenses,
      guide_expenses_curr : tour.guideExpensesCurr,
    });


    res.status(201).json({ message: "Tour edited successfully", tourId });

  } catch (error) {
    console.error('PATCH /tours error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


export async function getToursWithTravelers(tours) {
  if (tours.length === 0) return [];

  const tourIds = tours.map(t => t.id);
  let travelersByTourId = {};

  const [tourTravelers] = await pool.query(
    `SELECT tt.tour_id, tr.* 
     FROM tour_traveler tt
     JOIN travelers tr ON tr.id = tt.traveler_id
     WHERE tt.tour_id IN (?)`,
    [tourIds]
  );

  // Group travelers by tour_id
  for (const row of tourTravelers) {
    if (!travelersByTourId[row.tour_id]) {
      travelersByTourId[row.tour_id] = [];
    }
    travelersByTourId[row.tour_id].push({
      id: row.id,
      first_name: row.first_name,
      last_name: row.last_name,
      phone_number: row.phone_number,
      birth_date: row.birth_date,
      age: row.age,
      address: row.address,
      creation_date: row.creation_date
    });
  }

  // Attach travelers to tours
  return tours.map(t => ({
    ...t,
    travelers: travelersByTourId[t.id] || []
  }));
}


export async function getAllTours(
  from,
  to,
  exchange_rate,
  primaryCurrency,
  agency_id, addNewNotifcation = null
) {
  try {
    let query = `
      SELECT 
        t.id AS tour_id,
        t.*,
        d.location AS destination,
        tr.first_name,
        tr.last_name,
        tr.id AS traveler_id
      FROM tours t
      LEFT JOIN locations d ON t.destination = d.id
      LEFT JOIN tour_traveler tt ON t.id = tt.tour_id
      LEFT JOIN travelers tr ON tr.id = tt.traveler_id
      WHERE t.agency_id = ?
    `;

    const params = [agency_id];

    if (from && to) {
      query += `
        AND (
          (t.departure_date BETWEEN ? AND ?)
          OR (t.return_date BETWEEN ? AND ?)
        )
      `;
      params.push(from, to, from, to);
    }

    const [rows] = await pool.query(query, params);

    // ✅ Group tours by ID
    const tours = {};
    for (const row of rows) {
      const {
        tour_id,
        destination,
        first_name,
        last_name,
        traveler_id,
        ...tourData
      } = row;

      if (!tours[tour_id]) {
        tours[tour_id] = {
          ...tourData,
          tour_id,
          destination,
          travelers: [],
        };
      }

      if (traveler_id) {
        tours[tour_id].travelers.push({
          id: traveler_id,
          first_name,
          last_name,
        });
      }
    }

    // ✅ Enrich each tour with revenue & expenses
    const enrichedTours = [];
    for (const tour of Object.values(tours)) {
      if(addNewNotifcation){
        await addTourNotification(tour, addNewNotifcation, agency_id);
       }
      const revenue = await calculatePrice(
        tour,
        exchange_rate,
        primaryCurrency
      );

      const expenses = await calculateExpenses(
        tour,
        exchange_rate,
        primaryCurrency
      );

      enrichedTours.push({
        ...tour,
        revenue: revenue.value,
        revenue_currency: revenue.currency,
        expenses: expenses.value,
        expenses_currency: expenses.currency,
      });
    }

    return enrichedTours;
  } catch (err) {
    console.error("❌ Error in getAllTours:", err);
    throw err;
  }
}


export async function addTourNotification(tour, addNewNotifcation, agency_id) {
  try {
    const now = new Date();
    const departure = new Date(tour.departure_date);
    const ret = new Date(tour.return_date);

    let notification = null
    if (departure <= now && ret >= now && tour.state != 'Active') {
      await update('tours', tour.id, {state : 'Active'})
      notification = `The tour #${tour.id} became active`
    } 

    else if (ret < now && tour.state != 'Ended' && tour.state != 'Canceled') {
      await update('tours', tour.id, {state : 'Ended'})
      notification = `The tour #${tour.id} ended`
    }

    if(notification)  {
      const fullNotification = { notification: notification, tour_id : tour.id, agency_id }
      await create('notifications', fullNotification)
      await addNewNotifcation(fullNotification)
    }

  } catch (err) {
    console.error("Error in addTourNotification:", err);
    return tour; // fallback
  }
}


export default router;