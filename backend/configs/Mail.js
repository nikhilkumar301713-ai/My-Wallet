import nodemailer from "nodemailer";

export const mailConfigured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);

export const sendMail = async ({ to, subject, html }) => {
  if (!mailConfigured()) throw new Error("Mail is not configured");
  const transport = nodemailer.createTransport({ service: "gmail",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
  try {
    await transport.sendMail({ from: process.env.EMAIL_USER, to, subject, html });
  } finally { transport.close(); }
};

export const otpMailTemplate = (otp) => "<p>Your My Wallet password reset code is <strong>" + otp +
  "</strong>. It expires in 10 minutes.</p>";
