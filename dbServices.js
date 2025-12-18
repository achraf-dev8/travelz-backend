import pool from './db.js';

// Get all rows from a table
export const getAll = async (table, condition = null) => {
  let query = `SELECT * FROM ??`;
  let params = [table];

  if (condition && Object.keys(condition).length > 0) {
    const whereClause = Object.keys(condition)
      .map(key => `\`${key}\` = ?`)
      .join(' AND ');

    query += ` WHERE ${whereClause}`;
    params.push(...Object.values(condition));
  }

  const [rows] = await pool.query(query, params);
  return rows;
};

// Get one row by ID
export const getById = async (table, id) => {
  const [rows] = await pool.query(`SELECT * FROM ?? WHERE id = ?`, [table, id]);
  return rows[0];
};

// Insert a new row
export const create = async (table, data) => {
  const [result] = await pool.query(`INSERT INTO ?? SET ?`, [table, data]);
  return result.insertId;
};

// Update a row by ID
export const update = async (table, id, data) => {
  const [result] = await pool.query(`UPDATE ?? SET ? WHERE id = ?`, [table, data, id]);
  return result.affectedRows;
};

// Update a rows
export const updateMany = async (table, where = {}, data) => {
  if (!data || Object.keys(data).length === 0) return 0;

  // 🚫 Never update the primary key
  const safeData = { ...data };
  delete safeData.id;

  // If there's nothing left to update, return early
  if (Object.keys(safeData).length === 0) return 0;

  // 🔹 Build SET clause
  const setClause = Object.keys(safeData)
    .map(key => `\`${key}\` = ?`)
    .join(', ');
  const setValues = Object.values(safeData);

  // 🔹 Build WHERE clause (optional)
  let whereClause = '';
  let whereValues = [];
  if (where && Object.keys(where).length > 0) {
    whereClause =
      'WHERE ' +
      Object.keys(where)
        .map(key => `\`${key}\` = ?`)
        .join(' AND ');
    whereValues = Object.values(where);
  }

  const query = `UPDATE ?? SET ${setClause} ${whereClause}`;
  const [result] = await pool.query(query, [table, ...setValues, ...whereValues]);

  return result.affectedRows;
};



// Delete a row by ID
export const remove = async (table, id) => {
  const [result] = await pool.query(`DELETE FROM ?? WHERE id = ?`, [table, id]);
  return result.affectedRows;
};

// Delete Many
export const removeMany = async (table, ids) => {
  const placeholders = ids.map(() => '?').join(', ');
  const query = `DELETE FROM ?? WHERE id IN (${placeholders})`;
  const [result] = await pool.query(query, [table, ...ids]);
  return result.affectedRows;
};
