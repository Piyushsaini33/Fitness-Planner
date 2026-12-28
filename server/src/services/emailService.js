const nodemailer = require("nodemailer");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  if (!process.env.SMTP_HOST) {
    if (process.env.NODE_ENV === "production") {
      throw new AppError("Email service is not configured", 500, { code: "EMAIL_NOT_CONFIGURED" });
    }

    transporter = {
      async sendMail(message) {
        logger.info({ to: message.to, subject: message.subject }, "Password reset email skipped because SMTP is not configured");
      }
    };
    return transporter;
  }

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER
      ? {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      : undefined
  });

  return transporter;
}

async function sendPasswordResetEmail({ to, token }) {
  const clientUrl = (process.env.CLIENT_URL || "https://fitness-planner-ai.netlify.app")
  .split(",")[0].trim().replace(/\/+$/, ""); // a comma-separated value would break the link
  const resetUrl = `${clientUrl}/reset-password?token=${encodeURIComponent(token)}`;

  await getTransporter().sendMail({
    to,
    from: process.env.MAIL_FROM || "Fitness AI <no-reply@fitness-ai.local>",
    subject: "Reset your Fitness AI password",
    text: [
      "Use the link below to reset your Fitness AI password.",
      "",
      resetUrl,
      "",
      "This link expires in 15 minutes and can only be used once."
    ].join("\n")
  });
}

function setTransporterForTest(nextTransporter) {
  transporter = nextTransporter;
}

module.exports = {
  sendPasswordResetEmail,
  setTransporterForTest
};

