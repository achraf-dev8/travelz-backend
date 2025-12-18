import express from 'express';
const router = express.Router();
import pool from '../db.js';
import { create, getAll, getById, update, updateMany } from '../dbServices.js';
import { sendEmail } from './email.js';
import bcrypt from "bcrypt";

// -------------------------
// VERIFY USERNAME
// -------------------------
router.post('/verify_username', async (req, res) => {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({ success: false, message: "Username is required" });
    }

    const rows = await getAll("users", { username });

    if (rows.length > 0) {
      return res.json({ success: false, message: "Username already taken" });
    }

    return res.json({ success: true, message: "Username is available" });

  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// -------------------------
// VERIFY EMAIL
// -------------------------
router.post('/verify_email', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    const rows = await getAll("users", { email });

    if (rows.length > 0) {
      return res.json({ success: false, message: "Email already taken" });
    }

    return res.json({ success: true, message: "Email is available" });

  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// -------------------------
// VERIFY PASSWORD (HASHED)
// -------------------------
  router.post('/verify_password', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.json({
        success: false,
        message: "Username and password are required"
      });
    }

    const users = await getAll("users", { username });

    if (users.length === 0) {
      return res.json({
        success: false,
        message: "Invalid username or password"
      });
    }

    const user = users[0];

    // Compare hashed password
    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.json({
        success: false,
        message: "Invalid username or password"
      });
    }

    return res.json({
      success: true,
      message: "Password verified"
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
});

// -------------------------
// CHANGE PASSWORD (HASHED)
// -------------------------
router.post("/change_password", async (req, res) => {
  try {
    const { username, newPassword, email } = req.body;
    const isEmail = email != null;

    const users = await getAll("users", isEmail ? { email } : { username });
    if (users.length === 0) {
      return res.status(404).json({
        error: true,
        message: "User not found",
      });
    }

    const hashed = await bcrypt.hash(newPassword, 10);

    const affectedRows = await updateMany(
      "users",
      isEmail ? { email } : { username },
      { password: hashed }
    );

    if (affectedRows === 0) {
      return res.status(500).json({
        error: true,
        message: "Failed to update password",
      });
    }

    return res.json({
      error: false,
      data: { success: true },
      message: "Password changed successfully",
    });

  } catch (err) {
    console.error("Error changing password:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while changing password",
    });
  }
});

// -------------------------
// EDIT USER INFORMATION
// -------------------------
router.put("/edit_information", async (req, res) => {
  try {
    const user = req.body.user;
    const username = req.body.username;

    if (!user.username) {
      return res.status(400).json({
        error: true,
        message: "Username is required",
      });
    }

    // Prevent accidental password override
    if (user.password) delete user.password;

    const affectedLines = await updateMany("users", { username }, user);

    return res.json({
      success: true,
      message: "User information updated successfully",
    });

  } catch (err) {
    console.error("Error editing user information:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while updating user information",
    });
  }
});

// -------------------------
// SEND EMAIL CODE
// -------------------------

router.post("/verify_email_code", async (req, res) => {
  try {
    const { email, username } = req.body;

    if (!email || !username)
      return res.status(400).json({ error: true, message: "Email and username are required" });

    const users = await getAll("users", { username });
    const user = users.length === 1 ? users[0] : null;

    if (!user)
      return res.status(404).json({ error: true, message: "User not found" });

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    let attempts = user.email_attempts || 0;
    let firstAttemptTime = user.first_email_attempt ? new Date(user.first_email_attempt) : null;

    if (firstAttemptTime && firstAttemptTime > oneHourAgo) {
      if (attempts >= 80) {
        const remainingMs = firstAttemptTime.getTime() + 60 * 60 * 1000 - now.getTime();
        const remainingMinutes = Math.ceil(remainingMs / 60000);

        return res.status(429).json({
          error: true,
          message: `You’ve reached the verification limit. Try again in ${remainingMinutes} minutes.`,
        });
      }

      attempts += 1;
      await updateMany("users", { username }, { email_attempts: attempts });
    } else {
      attempts = 1;
      await updateMany("users", { username }, {
        email_attempts: attempts,
        first_email_attempt: now,
      });
    }

    const code = Math.floor(10000 + Math.random() * 90000);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await updateMany("users", { username }, {
      code,
      verification_expires_at: expiresAt,
    });

    await sendEmail(email, code);

    return res.status(200).json({
      success: true,
      message: "Verification code sent successfully",
    });

  } catch (error) {
    console.error("❌ Error while sending verification email:", error);
    return res.status(500).json({
      error: true,
      message: "Server error while sending verification email",
    });
  }
});

// -------------------------
// UPDATE USER + AGENCY SETTINGS
// -------------------------
router.put("/update_settings", async (req, res) => {
  try {
    const { user_id, theme, language, ...agency } = req.body;
    const user = { theme, language, id: user_id };

    await update("agencies", agency.id, agency);
    await update("users", user.id, user);

    return res.json({
      success: true,
      message: "Settings updated successfully",
    });

  } catch (err) {
    console.error("Error updating agency settings:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while updating agency settings",
    });
  }
});

// -------------------------
// GET AGENCY + USER
// -------------------------

router.get('/agency', async (req, res) => {
  try {
    const {agency_id} = req.query;
    const users = await getAll("users");
    const agency = await getById("agencies", agency_id);

    if (!users || users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No users found",
        data: [],
      });
    }

    return res.json({ users, agency });

  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// -------------------------
// DELETE SINGLE USER
// -------------------------
router.delete("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await pool.query("DELETE FROM users WHERE id = ?", [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: true, message: "User not found" });
    }

    return res.json({
      error: false,
      data: { deleted: 1 },
      message: "User deleted successfully",
    });

  } catch (err) {
    console.error("❌ Error deleting user:", err);
    return res.status(500).json({ error: true, message: "Server error" });
  }
});

// -------------------------
// TOGGLE ADMIN
// -------------------------
router.patch("/users/toggle_admin", async (req, res) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        error: true,
        message: "User IDs are required",
      });
    }

    const updatedUsers = [];

    for (const id of ids) {
      const users = await getAll("users", { id });
      if (!users.length) continue;

      const user = users[0];
      const newRole = user.role === "Admin" ? "User" : "Admin";

      await updateMany("users", { id }, { role: newRole });
      updatedUsers.push({ id, role: newRole });
    }

    if (!updatedUsers.length) {
      return res.status(404).json({
        error: true,
        message: "No valid users found to update",
      });
    }

    return res.json({
      success: true,
      message: `Toggled admin role for ${updatedUsers.length} user(s)`,
      data: updatedUsers,
    });

  } catch (err) {
    console.error("Error toggling admin:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while toggling admin role",
    });
  }
});

// -------------------------
// DELETE MULTIPLE USERS
// -------------------------
router.delete("/users", async (req, res) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: true, message: "No user IDs provided" });
    }

    const placeholders = ids.map(() => "?").join(",");
    const [result] = await pool.query(
      `DELETE FROM users WHERE id IN (${placeholders})`,
      ids
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: true, message: "No users found" });
    }

    return res.json({
      error: false,
      data: { deleted: result.affectedRows },
      message: `Deleted ${result.affectedRows} user(s)`,
    });

  } catch (err) {
    console.error("❌ Error deleting multiple users:", err);
    return res.status(500).json({ error: true, message: "Server error" });
  }
});

// -------------------------
// UPDATE AGENCY INFO
// -------------------------
router.put("/update_agency", async (req, res) => {
  try {
    const agency = req.body;

    await update("agencies", agency.id, agency);

    return res.json({
      success: true,
      message: "Agency information updated successfully",
      data: { updated: true },
    });

  } catch (err) {
    console.error("❌ Error updating agency:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while updating agency information",
    });
  }
});

// -------------------------
// USER CONNECTION STATUS
// -------------------------
router.post('/user_connection', async (req, res) => {
  try {
    const { username, active } = req.body;

    if (!username || typeof active !== "boolean")
      return res.status(400).json({ error: true, message: "Invalid input" });

    const updateData = active
      ? { state: 1 }
      : { state: 0, last_connected: new Date() };

    await updateMany("users", { username }, updateData);

    return res.json({ success: true });

  } catch (err) {
    console.error("Error updating user connection:", err);
    return res.status(500).json({ error: true, message: "Server error" });
  }
});

// -------------------------
// CHECK VALID USERNAME + EMAIL
// -------------------------
router.post("/check_valid", async (req, res) => {
  try {
    const { username, email } = req.body;

    if (!username || !email) {
      return res.status(400).json({
        error: true,
        message: "username and email are required",
      });
    }

    const existingUsername = await getAll("users", { username });
    const existingEmail = await getAll("users", { email });

    if (existingUsername.length > 0 && existingEmail.length > 0) {
      return res.json({ email: false, username: false });
    }
    if (existingUsername.length > 0) {
      return res.json({ email: true, username: false });
    }
    if (existingEmail.length > 0) {
      return res.json({ email: false, username: true });
    }

    return res.json({
      email: true,
      username: true,
    });

  } catch (err) {
    console.error("Error Checking info:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while creating user",
    });
  }
});

// -------------------------
// ADD NEW USER (HASHED)
// -------------------------
router.post("/add_user", async (req, res) => {
  try {
    const { name, username, password, email, phone_number, agency_id } = req.body;

    const [existingUsername, existingEmail] = await Promise.all([
      getAll("users", { username }),
      getAll("users", { email }),
    ]);

    if (existingUsername.length > 0)
      return res.json({ error: true, message: "Username already taken" });

    if (existingEmail.length > 0)
      return res.json({ error: true, message: "Email already taken" });

    // hash password
    const hashed = await bcrypt.hash(password, 10);

    const insertId = await create("users", {
      agency_id,
      name,
      username,
      password: hashed,
      email,
      phone_number,
    });

    return res.json({
      error: false,
      message: "User added successfully",
      data: { id: insertId },
    });

  } catch (err) {
    console.error("❌ Error adding user:", err);
    return res.status(500).json({
      error: true,
      message: "Server error while adding user",
    });
  }
});

// -------------------------
// VERIFY CODE
// -------------------------
router.post("/check-code", async (req, res) => {
  try {
    const { email, code, id } = req.body;
    const isId = email == null;
    let user;

    if (!isId) {
      const users = await getAll("users", { email });
      user = users.length === 1 ? users[0] : null;
    } else {
      user = await getById('users', id);
    }

    if (!user)
      return res.status(404).json({ error: true, message: "User not found" });

    const { code: storedCode, verification_expires_at } = user;

    if (!storedCode)
      return res.status(400).json({ error: true, message: "No code found" });

    if (new Date() > new Date(verification_expires_at))
      return res.status(400).json({ error: true, message: "This Code is expired" });

    if (String(storedCode) !== String(code))
      return res.status(400).json({ error: true, message: "Invalid code" });

    await updateMany("users", { email }, {
      code: null,
      verification_expires_at: null,
    });

    return res.status(200).json({
      success: true,
      message: "Code verified successfully",
    });

  } catch (error) {
    console.error("❌ Code verification error:", error);
    return res.status(500).json({
      error: true,
      message: "Something went wrong! Try again",
    });
  }
});

export default router;
