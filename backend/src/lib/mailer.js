import nodemailer from "nodemailer";

// Sends email via Gmail SMTP, using an app password (not the account's
// normal login password — see https://myaccount.google.com/apppasswords).
//
// In dev/test (NODE_ENV !== "production"), falls back to logging to the
// console when GMAIL_USER / GMAIL_APP_PASSWORD aren't set, so local dev
// without credentials still works exactly like before.
//
// In production, the same missing config throws instead of logging: the
// console/log fallback exists for convenience, but those logs can contain
// one-time login/activation links, which must never be the de facto
// delivery mechanism for a real deployment. Failing loudly here forces
// email to actually be configured rather than silently "working" by
// leaking tokens to `flyctl logs`.
let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD,
      },
    });
  }
  return transporter;
}

export async function sendMail(to, subject, body) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email is not configured (GMAIL_USER/GMAIL_APP_PASSWORD) — refusing to log a real message, which may contain a one-time link, in production.");
    }
    console.log("\n--- MOCK EMAIL (no GMAIL_USER/GMAIL_APP_PASSWORD set) ---");
    console.log("To:", to);
    console.log("Subject:", subject);
    console.log(body);
    console.log("--- END MOCK EMAIL ---\n");
    return;
  }

  await getTransporter().sendMail({
    from: process.env.MAIL_FROM || process.env.GMAIL_USER,
    to,
    subject,
    text: body,
  });
}
