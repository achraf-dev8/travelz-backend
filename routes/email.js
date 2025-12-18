"use strict";
import nodemailer from "nodemailer";

export async function sendEmail(email, code) {
  try {
    // 1️⃣ Create reusable transporter (Gmail)
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 587,
      secure: false, // use TLS
      auth: {
        user: "thegiveawaysman@gmail.com",
        pass: "ulksyamnawgklsfx", // your 16-char App Password (no spaces)
      },
    });

    // 2️⃣ Compose the email
    const info = await transporter.sendMail({
      from: '"The Giveaways Man" <thegiveawaysman@gmail.com>', // sender name + email
      to: email, // recipient
      subject: "🔐Email Verification Code",
      text: `Email Verification Code: ${code}`, // plain text fallback
      html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
          <h2>Verify your email address</h2>
          <p></p>
          <p>Your verification code is:</p>
          <div style="font-size: 24px; font-weight: bold; color: #42abfe; margin: 10px 0;">
            ${code}
          </div>
          <p>This code will expire in 24 hours.</p>
          <br/>
        </div>
      `,
    });

    // 3️⃣ Log success
    console.log("✅ Email sent to:", email);
    console.log("📨 Message ID:", info.messageId);
  } catch (err) {
    console.error("❌ Failed to send email:", err);
  }
}