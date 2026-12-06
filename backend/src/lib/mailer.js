import nodemailer from "nodemailer";

// Sends email via Gmail SMTP, using an app password (not the account's
// normal login password — see https://myaccount.google.com/apppasswords).
// Falls back to logging to the console when GMAIL_USER / GMAIL_APP_PASSWORD
// aren't set, so local dev without credentials still works exactly like
// before.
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
