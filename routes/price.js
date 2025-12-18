// routes/price.js
import { getAll } from "../dbServices.js";

/* =======================
   🔹 Calculate Tour Revenue
   ======================= */
export async function calculatePrice(tour, exchange_rate, primaryCurrency) {
  try {
    if (!tour) return { value: 0, currency: primaryCurrency };

    const tourId = tour.id;

    // 1️⃣ Get travelers linked to this tour
    const travelers = await getAll("tour_traveler", { tour_id: tourId });

    // 2️⃣ Get visas linked to this tour
    const visas = await getAll("visa", { tour: tourId });

    // 3️⃣ Collect all amounts
    const amounts = [
      ...travelers.map(t => ({
        value: Number(t.price) || 0,
        currency: t.price_currency || primaryCurrency,
      })),
      ...visas.map(v => ({
        value: Number(v.price) || 0,
        currency: v.price_curr || primaryCurrency,
      })),
    ];

    // 4️⃣ Convert & sum all amounts
    const { value, currency } = convertAndSum(amounts, primaryCurrency, exchange_rate);

    return { value, currency };
  } catch (err) {
    console.error("Error calculating tour revenue:", err);
    throw err;
  }
};

/* =======================
   🔹 Calculate Tour Expenses
   ======================= */
export async function calculateExpenses(tour, exchange_rate, primaryCurrency) {
  try {
    if (!tour) return { value: 0, currency: primaryCurrency };

    const tourId = tour.id;

    // 1️⃣ Base expenses from tour
    const baseAmounts = [
      { value: Number(tour.hotel_expenses) || 0, currency: tour.hotel_curr || primaryCurrency },
      { value: Number(tour.departure_expenses) || 0, currency: tour.departure_curr || primaryCurrency },
      { value: Number(tour.return_expenses) || 0, currency: tour.return_curr || primaryCurrency },
      { value: Number(tour.other_expenses) || 0, currency: tour.other_curr || primaryCurrency },
    ];

    // 2️⃣ Visa-related expenses
    const visas = await getAll("visa", { tour: tourId });
    const visaAmounts = visas.map(v => ({
      value: Number(v.expense) || 0,
      currency: v.expense_curr || primaryCurrency,
    }));

    const amounts = [...baseAmounts, ...visaAmounts];

    const { value, currency } = convertAndSum(amounts, primaryCurrency, exchange_rate);

    return { value, currency };
  } catch (err) {
    console.error("Error calculating tour expenses:", err);
    throw err;
  }
};

/* =======================
   🔹 Convert and Sum
   ======================= */
export function convertAndSum(amounts, primaryCurrency, exchange_rate) {
  if (!Array.isArray(amounts) || amounts.length === 0) {
    return { value: 0, currency: primaryCurrency };
  }

  let total = 0;

  for (const { value, currency } of amounts) {
    const amount = Number(value) || 0;

    if (currency === primaryCurrency) total += amount;
    else if (currency === '€' && primaryCurrency === 'DA') total += amount * exchange_rate;
    else if (currency === 'DA' && primaryCurrency === '€') total += amount / exchange_rate;
    else total += amount; // fallback for unknown currencies
  }

  return { value: Number(total.toFixed(2)), currency: primaryCurrency };
};

/* =======================
   🔹 Calculate Total From Prices Array
   ======================= */
export function calculateTotalWithCurrency(prices, exchange_rate, primaryCurrency) {
  // ✅ Step 1: Guard clause — handle missing or empty input
  if (!Array.isArray(prices) || prices.length === 0) {
    return { total: 0, currency: primaryCurrency };
  }

  // ✅ Step 2: Normalize input — make sure all prices are numbers
  const amounts = prices.map(p => ({
    value: Number(p?.price) || 0,
    currency: p?.currency || primaryCurrency,
  }));

  // ✅ Step 3: Check if all currencies are the same
  const uniqueCurrencies = [...new Set(amounts.map(a => a.currency))];
  const unifiedCurrency = uniqueCurrencies.length === 1 ? uniqueCurrencies[0] : primaryCurrency;

  // ✅ Step 4: Compute total
  let total = 0;

  for (const { value, currency } of amounts) {
    if (currency === unifiedCurrency) {
      total += value;
    } else {
      // Convert to unified currency (only if different)
      if (unifiedCurrency === primaryCurrency) {
        // Convert everything into primary currency
        total += convertValue(value, currency, primaryCurrency, exchange_rate);
      } else {
        // Convert from other currency into the unified one
        total += convertValue(value, currency, unifiedCurrency, exchange_rate);
      }
    }
  }

  return { total, currency: unifiedCurrency };
}

// 🔹 Helper conversion function
function convertValue(value, fromCurrency, toCurrency, rate) {
  if (fromCurrency === toCurrency) return value;

  // Example conversion rules (you can expand this)
  // Assuming: 1 EUR = rate DA
  if (fromCurrency === 'EUR' && toCurrency === 'DA') return value * rate;
  if (fromCurrency === 'DA' && toCurrency === 'EUR') return value / rate;

  // Add other currencies if needed (e.g. USD, GBP)
  return value; // fallback — no conversion
}

