export async function getToursByTraveler(
  travelerId,
  exchange_rate,
  primaryCurrency,
  agency_id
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
      WHERE t.agency_id = ? AND tt.traveler_id = ?
    `;

    const params = [agency_id, travelerId];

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
      await addTourNotification(tour);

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
    console.error("❌ Error in getToursByTraveler:", err);
    throw err;
  }
}