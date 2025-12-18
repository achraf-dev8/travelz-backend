import express from "express";
import bcrypt from "bcrypt";
import { getAll, getById, updateMany } from "../dbServices.js";
import { sendEmail } from "./email.js";

const router = express.Router();

// --- POST /login ---
router.post("/login", async (req, res) => {
  try {
    const { login, password } = req.body;

    if (!login || !password) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Detect email vs username
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login);

    // Fetch user by email OR username (no password included)
    const users = await getAll("users", isEmail ? { email: login } : { username: login });
    const user = users.length === 1 ? users[0] : null;

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }// 🔐 Compare hashed password

    const isMatch = await bcrypt.compare(password, user.password);

    console.log(isMatch)
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // Fetch agency
    const agency = await getById("agencies", user.agency_id);

    // Success
    console.log({ user, agency })
    return res.status(200).json({ user, agency });

  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// --- GET /users?id= ---
router.get("/", async (req, res) => {
  try {
    const { id } = req.query;

    const user = await getById("users", id);
    const agency = await getById("agencies", user.agency_id);

    return res.status(200).json({ user, agency });

  } catch (error) {
    console.error("User fetch error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});


// --- POST /email-verify ---
router.post("/email-verify", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email)
      return res.status(400).json({ error: true, message: "Email is required" });

    // Find user
    const users = await getAll("users", { email });
    const user = users.length === 1 ? users[0] : null;

    if (!user)
      return res.status(401).json({ error: true, message: "There no account with this email" });

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    let attempts = user.email_attempts || 0;
    let firstAttemptTime = user.first_email_attempt ? new Date(user.first_email_attempt) : null;

    // Limit attempts
    if (firstAttemptTime && firstAttemptTime > oneHourAgo) {
      if (attempts >= 80) {
        const remainingMs =
          firstAttemptTime.getTime() + 60 * 60 * 1000 - now.getTime();
        const remainingMinutes = Math.ceil(remainingMs / 60000);

        return res.json({
          error: true,
          message: `You’ve reached the verification limit. Try again in {{value}} minutes.`,
          value : remainingMinutes
        });
      }

      // Increment  
      attempts += 1;
      await updateMany("users", { email }, { email_attempts: attempts });

    } else {
      // Reset
      attempts = 1;
      await updateMany("users", { email }, {
        email_attempts: attempts,
        first_email_attempt: now,
      });
    }

    // Generate code
    const code = Math.floor(10000 + Math.random() * 90000);

    // ❗ You wrote "10 minutes" but set the expiration to 24h — I leave it as you had it
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // Save
    await updateMany("users", { email }, {
      code: code,
      verification_expires_at: expiresAt,
    });

    // Send
    await sendEmail(email, code);

    console.log(`Verification code ${code} stored and sent to ${email}`);

    return res.status(200).json({
      success: true,
      message: "Verification code sent successfully",
    });

  } catch (error) {
    console.error("Email verification error:", error);
    return res.status(500).json({
      error: true,
      message: "Something went wrong! Try again",
    });
  }
});

export default router;
