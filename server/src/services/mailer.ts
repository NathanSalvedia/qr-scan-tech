import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { Resend } from "resend";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

export interface SendOtpEmailResult {
  success: boolean;
  provider?: "resend" | "gmail";
  messageId?: string;
  error?: string;
}

let cachedResendKey: string | null = null;
let cachedResendClient: Resend | null = null;

function getResendClient(apiKey: string): Resend {
  if (!cachedResendClient || cachedResendKey !== apiKey) {
    cachedResendClient = new Resend(apiKey);
    cachedResendKey = apiKey;
  }
  return cachedResendClient;
}

function createGmailTransporter(emailUser: string, emailPass: string) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: emailUser,
      pass: emailPass,
    },
  });
}

// Send branded 6-digit OTP email: Resend HTTPS API (primary) -> Gmail SMTP (automatic fallback)
export async function sendOtpEmail(
  toEmail: string,
  otpCode: string,
  mode: "verification" | "reset" = "verification",
): Promise<SendOtpEmailResult> {
  const recipient = toEmail.trim();
  const isReset = mode === "reset";
  const subject = isReset
    ? "ScanOps - Password Reset Code"
    : "ScanOps - Email Verification Code";

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; background-color: #f0f3f6; padding: 30px; color: #0f172a;">
      <div style="max-width: 500px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; padding: 30px; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
        
        <!-- Header -->
        <div style="text-align: center; margin-bottom: 25px;">
          <div style="display: inline-block; background-color: #4d6029; color: #ffffff; padding: 8px 18px; border-radius: 12px; font-size: 20px; font-weight: bold; letter-spacing: 0.5px;">
            ScanOps
          </div>
          <h2 style="color: #0f172a; margin-top: 15px; margin-bottom: 5px;">${isReset ? "Reset Your Password" : "Verify Your Email"}</h2>
          <p style="color: #64748b; font-size: 14px; margin: 0;">Use the 6-digit verification code below:</p>
        </div>

        <!-- 6-Digit OTP Code Card -->
        <div style="background-color: #f8fafc; border: 2px dashed #4d6029; border-radius: 12px; text-align: center; padding: 20px; margin: 20px 0;">
          <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #4d6029;">
            ${otpCode}
          </span>
        </div>

        <p style="color: #64748b; font-size: 13px; text-align: center;">
          ⏱️ This code will expire in <strong>10 minutes</strong>.
        </p>

        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 25px 0;" />

        <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">
          If you did not request this code, please ignore this email.
        </p>
      </div>
    </div>
  `;

  // Plain text fallback (reduces spam score)
  const textContent = isReset
    ? `Your ScanOps password reset code is: ${otpCode}\n\nThis code will expire in 10 minutes.\nIf you did not request this, please ignore this email.`
    : `Your ScanOps email verification code is: ${otpCode}\n\nThis code will expire in 10 minutes.\nIf you did not create an account, please ignore this email.`;

  const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
  const resendFromEmail = (
    process.env.RESEND_FROM_EMAIL || "ScanOps <noreply@scanops.multifactors-sales.com>"
  ).trim();
  const emailUser = (process.env.EMAIL_USER || "").trim();
  const emailPass = (process.env.EMAIL_PASS || "").trim();

  let resendError: string | undefined;

  // 1. Primary: Resend HTTPS API
  if (resendApiKey) {
    try {
      const resend = getResendClient(resendApiKey);
      const { data, error } = await resend.emails.send({
        from: resendFromEmail,
        to: [recipient],
        subject,
        html: htmlContent,
        text: textContent,
      });

      if (!error && data?.id) {
        console.log(
          `📧 Email sent successfully to ${recipient} via Resend (ID: ${data.id})`,
        );
        return { success: true, provider: "resend", messageId: data.id };
      }

      resendError = error?.message || "Unknown Resend API error";
      console.warn(
        `⚠️ Resend delivery failed for ${recipient} (${resendError}). Attempting Gmail SMTP fallback...`,
      );
    } catch (err: any) {
      resendError = err?.message || "Resend request failed";
      console.warn(
        `⚠️ Resend exception for ${recipient} (${resendError}). Attempting Gmail SMTP fallback...`,
      );
    }
  }

  // 2. Automatic Fallback: Gmail SMTP (App Password)
  if (emailUser && emailPass) {
    try {
      const transporter = createGmailTransporter(emailUser, emailPass);
      const info = await transporter.sendMail({
        from: `"ScanOps" <${emailUser}>`,
        to: recipient,
        subject,
        text: textContent,
        html: htmlContent,
      });
      console.log(
        `📧 Email sent successfully to ${recipient} via Gmail SMTP fallback (Message ID: ${info.messageId})`,
      );
      return { success: true, provider: "gmail", messageId: info.messageId };
    } catch (error: any) {
      console.error("❌ Failed to send email via Gmail SMTP:", error?.message || error);
      return {
        success: false,
        error: resendError
          ? `Resend failed (${resendError}); Gmail fallback failed (${error?.message || error})`
          : error?.message || "Failed to send email via Gmail SMTP",
      };
    }
  }

  return {
    success: false,
    error:
      resendError ||
      "Email service is not configured. Set RESEND_API_KEY or EMAIL_USER/EMAIL_PASS.",
  };
}
