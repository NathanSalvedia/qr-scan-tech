import { Router, Response } from 'express';
import crypto from 'crypto';
import { db } from '../db/index.js';
import { users, otps } from '../db/schema.js';
import { eq, and, gt, desc, or } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { sendOtpEmail } from '../services/mailer.js';
import { requireAuth, getJwtSecret, AuthenticatedRequest } from '../middleware/auth.js';
import {
  createRateLimiter,
  recordFailedOtpAttempt,
  clearOtpAttempts,
} from '../middleware/rate-limit.js';
import { firebaseAdminAuth } from '../services/firebase-admin.js';

const router = Router();
const isProductionEnv =
  process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

const loginIpLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 30,
  keyPrefix: 'auth_login_ip',
  message: 'Too many login attempts from this network. Please wait 15 minutes and try again.',
});

const loginAccountLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 10,
  keyPrefix: 'auth_login_acct',
  keyByEmail: true,
  message: 'Too many failed login attempts for this account. Please wait 15 minutes and try again.',
});

const registerLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 10,
  keyPrefix: 'auth_register',
  message: 'Too many registration attempts. Please try again later.',
});

const otpSendLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 5,
  keyPrefix: 'auth_otp_send',
  keyByEmail: true,
  message: 'Too many verification code requests. Please wait a few minutes before requesting another code.',
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 15,
  keyPrefix: 'auth_otp_verify',
  keyByEmail: true,
  message: 'Too many verification attempts. Please wait a few minutes and request a new code.',
});

const resetPasswordLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 5,
  keyPrefix: 'auth_reset_pwd',
  keyByEmail: true,
  message: 'Too many password reset attempts. Please wait 15 minutes and try again.',
});

const availabilityLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 30,
  keyPrefix: 'auth_availability',
  message: 'Too many availability checks. Please slow down and try again.',
});

interface PasswordResetTokenPayload {
  id: string;
  email: string;
  purpose: 'password_reset';
  pwdSig: string;
}

// Helper: Normalize Philippine and international phone numbers for consistent deduplication
function normalizePhone(rawPhone?: string | null): { standard: string; e164: string } | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return null;

  let standard = digits;
  let e164 = digits;

  if (digits.startsWith('63') && digits.length === 12) {
    standard = '0' + digits.slice(2);
    e164 = '+' + digits;
  } else if (digits.startsWith('09') && digits.length === 11) {
    standard = digits;
    e164 = '+63' + digits.slice(1);
  } else if (digits.startsWith('9') && digits.length === 10) {
    standard = '0' + digits;
    e164 = '+63' + digits;
  }

  return { standard, e164 };
}

// Helper: Generate a cryptographically secure random 6-digit OTP string
const generate6DigitCode = () => crypto.randomInt(100000, 1000000).toString();

// =================================================================
// 1. REGISTER (Sign Up)
// =================================================================
router.post('/register', registerLimiter, async (req, res) => {
  try {
    const { firstName, lastName, email, phone, password } = req.body;

    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'First name, last name, email, and password are required.',
      });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 64) {
      return res.status(400).json({
        success: false,
        message: 'Password must be between 8 and 64 characters long.',
      });
    }

    const cleanEmail = email.toLowerCase().trim();

    // 1. Check if email already exists
    const existing = await db.query.users.findFirst({
      where: eq(users.email, cleanEmail),
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    // 2. Check if phone number already exists (enforce unique phone numbers)
    const normalized = normalizePhone(phone);
    if (normalized) {
      const existingPhone = await db.query.users.findFirst({
        where: or(
          eq(users.phoneNumber, normalized.standard),
          eq(users.phoneNumber, normalized.e164),
          eq(users.phoneNumber, String(phone).trim())
        ),
      });

      if (existingPhone) {
        return res.status(400).json({
          success: false,
          message: 'This mobile phone number is already registered to another account.',
        });
      }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user with 'pending' status and default 'user' role
    const [newUser] = await db.insert(users).values({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: cleanEmail,
      phoneNumber: normalized ? normalized.standard : (phone ? phone.trim() : null),
      passwordHash: hashedPassword,
      role: 'user',        
      isActive: false,     
    }).returning();

    // Generate 6-digit OTP (Expires in 10 minutes)
    const otpCode = generate6DigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const [insertedOtp] = await db.insert(otps).values({
      email: cleanEmail,
      otpCode,
      mode: 'verification',
      expiresAt,
    }).returning();

    if (!isProductionEnv) {
      console.log(`🔑 [OTP GENERATED] Code for ${cleanEmail}: ${otpCode}`);
    }

    // Send verification email (Resend primary, Gmail SMTP fallback)
    const emailResult = await sendOtpEmail(cleanEmail, otpCode, 'verification');
    if (!emailResult.success) {
      // Roll back unverified user & OTP so the user is not stranded with a duplicate-email lock
      await db.delete(otps).where(eq(otps.id, insertedOtp.id)).catch(() => {});
      await db.delete(users).where(eq(users.id, newUser.id)).catch(() => {});
      return res.status(503).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send the verification email right now. Please try again in a moment.',
      });
    }

    res.status(201).json({
      success: true,
      message: 'Account created. A 6-digit verification code has been sent to your email.',
      email: cleanEmail,
    });
  } catch (err: any) {
    console.error('Registration error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 2. VERIFY OTP (Email verification & Account activation)
// =================================================================
router.post('/verify-otp', otpVerifyLimiter, async (req, res) => {
  try {
    const { email, otpCode, mode } = req.body;

    if (!email || !otpCode) {
      return res.status(400).json({
        success: false,
        message: 'Email and 6-digit OTP code are required.',
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const targetMode = mode || 'verification';

    // Find valid, unused, unexpired OTP record
    const otpRecord = await db.query.otps.findFirst({
      where: and(
        eq(otps.email, cleanEmail),
        eq(otps.otpCode, String(otpCode).trim()),
        eq(otps.mode, targetMode),
        eq(otps.isUsed, false),
        gt(otps.expiresAt, new Date())
      ),
      orderBy: [desc(otps.createdAt)],
    });

    if (!otpRecord) {
      const attempt = recordFailedOtpAttempt(cleanEmail, targetMode, 5);
      if (attempt.locked) {
        // Invalidate any active unused OTPs for this email & mode to prevent brute force
        await db.update(otps)
          .set({ isUsed: true })
          .where(and(eq(otps.email, cleanEmail), eq(otps.mode, targetMode), eq(otps.isUsed, false)));
        return res.status(429).json({
          success: false,
          code: 'OTP_LOCKED',
          message: 'Too many invalid verification attempts. Your code has been invalidated — please request a new code.',
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Please try again or request a new code.',
      });
    }

    // Clear failed attempts and mark OTP as used
    clearOtpAttempts(cleanEmail, targetMode);
    await db.update(otps).set({ isUsed: true }).where(eq(otps.id, otpRecord.id));

    if (targetMode === 'reset') {
      const resetUser = await db.query.users.findFirst({
        where: eq(users.email, cleanEmail),
      });

      if (!resetUser) {
        return res.status(404).json({
          success: false,
          message: 'No account found with this email address.',
        });
      }

      // Issue short-lived, single-use reset token bound to current password hash prefix
      const resetToken = jwt.sign(
        {
          id: resetUser.id,
          email: resetUser.email,
          purpose: 'password_reset',
          pwdSig: resetUser.passwordHash.slice(0, 16),
        } satisfies PasswordResetTokenPayload,
        getJwtSecret(),
        { expiresIn: '10m' }
      );

      return res.json({
        success: true,
        message: 'Verification code confirmed. You can now set your new password.',
        email: cleanEmail,
        resetToken,
      });
    }

    // Activate user account for registration verification
    const [updatedUser] = await db.update(users)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(users.email, cleanEmail))
      .returning();

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // Generate JWT Token
    const token = jwt.sign(
      { id: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      message: 'Email verified successfully!',
      user: {
        id: updatedUser.id,
        firstName: updatedUser.firstName,
        lastName: updatedUser.lastName,
        name: `${updatedUser.firstName} ${updatedUser.lastName}`,
        email: updatedUser.email,
        role: updatedUser.role,
        isActive: updatedUser.isActive,
      },
      token,
    });
  } catch (err: any) {
    console.error('OTP verification error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 3. RESEND OTP
// =================================================================
router.post('/resend-otp', otpSendLimiter, async (req, res) => {
  try {
    const { email, mode } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const targetMode = mode || 'verification';

    // Invalidate previous unused codes
    await db.update(otps)
      .set({ isUsed: true })
      .where(and(eq(otps.email, cleanEmail), eq(otps.mode, targetMode), eq(otps.isUsed, false)));

    // Generate new OTP
    const otpCode = generate6DigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const [insertedOtp] = await db.insert(otps).values({
      email: cleanEmail,
      otpCode,
      mode: targetMode,
      expiresAt,
    }).returning();

    clearOtpAttempts(cleanEmail, targetMode);
    if (!isProductionEnv) {
      console.log(`🔑 [OTP RESENT] New code for ${cleanEmail}: ${otpCode}`);
    }

    // Send email (Resend primary, Gmail SMTP fallback)
    const emailResult = await sendOtpEmail(cleanEmail, otpCode, targetMode as any);
    if (!emailResult.success) {
      await db.update(otps).set({ isUsed: true }).where(eq(otps.id, insertedOtp.id)).catch(() => {});
      return res.status(503).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send the verification email right now. Please try again in a moment.',
      });
    }

    res.json({
      success: true,
      message: 'A new 6-digit verification code has been sent to your email.',
    });
  } catch (err: any) {
    console.error('Resend OTP error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 4. LOGIN (Sign In)
// =================================================================
router.post('/login', loginIpLimiter, loginAccountLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const cleanEmail = email.toLowerCase().trim();

    const user = await db.query.users.findFirst({
      where: eq(users.email, cleanEmail),
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Your account is not active yet. Please verify your account or contact an administrator.',
      });
    }

    const clientPlatform = String(
      req.body?.platform || req.headers['x-client-platform'] || ''
    )
      .toLowerCase()
      .trim();

    const isMobileClient =
      clientPlatform === 'android' || clientPlatform === 'ios';
    const isWebClient = clientPlatform === 'web';

    if (user.role === 'admin' && isMobileClient) {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_MOBILE_RESTRICTED',
        message:
          'Administrator accounts cannot sign in through the mobile app. Please use the Web Management Console.',
      });
    }

    if (user.role === 'user' && isWebClient) {
      return res.status(403).json({
        success: false,
        code: 'USER_WEB_RESTRICTED',
        message:
          'Technician/User accounts cannot sign in through the web portal. Please use the ScanOps Mobile App.',
      });
    }

    // Generate JWT Token
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      message: 'Login successful!',
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        name: `${user.firstName} ${user.lastName}`,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
      token,
    });
  } catch (err: any) {
    console.error('Login error:', err);
    res.status(500).json({
      success: false,
      error: err.message,
      detail: err.cause?.message || err.detail,
    });
  }
});

// =================================================================
// 5. FORGOT PASSWORD (Request Reset OTP)
// =================================================================
router.post('/forgot-password', otpSendLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }

    const cleanEmail = email.toLowerCase().trim();

    const user = await db.query.users.findFirst({
      where: eq(users.email, cleanEmail),
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'No account found with this email.' });
    }

    // Invalidate older unused reset codes
    await db.update(otps)
      .set({ isUsed: true })
      .where(and(eq(otps.email, cleanEmail), eq(otps.mode, 'reset'), eq(otps.isUsed, false)));

    // Generate new OTP
    const otpCode = generate6DigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const [insertedOtp] = await db.insert(otps).values({
      email: cleanEmail,
      otpCode,
      mode: 'reset',
      expiresAt,
    }).returning();

    clearOtpAttempts(cleanEmail, 'reset');
    if (!isProductionEnv) {
      console.log(`🔑 [PASSWORD RESET OTP] Code for ${cleanEmail}: ${otpCode}`);
    }

    // Send email (Resend primary, Gmail SMTP fallback)
    const emailResult = await sendOtpEmail(cleanEmail, otpCode, 'reset');
    if (!emailResult.success) {
      await db.update(otps).set({ isUsed: true }).where(eq(otps.id, insertedOtp.id)).catch(() => {});
      return res.status(503).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Could not send the password reset email right now. Please try again in a moment.',
      });
    }

    res.json({
      success: true,
      message: 'A 6-digit password reset code has been sent to your email.',
      email: cleanEmail,
    });
  } catch (err: any) {
    console.error('Forgot password error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 6. RESET PASSWORD (Set New Password — requires signed resetToken)
// =================================================================
router.post('/reset-password', resetPasswordLimiter, async (req, res) => {
  try {
    const { email, resetToken, newPassword } = req.body;

    if (!email || !newPassword || !resetToken) {
      return res.status(400).json({
        success: false,
        message: 'Email, verified reset token, and new password are required.',
      });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 64) {
      return res.status(400).json({
        success: false,
        message: 'New password must be between 8 and 64 characters long.',
      });
    }

    const cleanEmail = String(email).toLowerCase().trim();

    let decoded: PasswordResetTokenPayload;
    try {
      decoded = jwt.verify(String(resetToken), getJwtSecret()) as PasswordResetTokenPayload;
    } catch {
      return res.status(401).json({
        success: false,
        code: 'INVALID_RESET_TOKEN',
        message: 'Your password reset session is invalid or has expired. Please request a new reset code.',
      });
    }

    if (
      decoded.purpose !== 'password_reset' ||
      !decoded.id ||
      !decoded.email ||
      decoded.email.toLowerCase() !== cleanEmail
    ) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_RESET_TOKEN',
        message: 'Invalid password reset token for this account.',
      });
    }

    const user = await db.query.users.findFirst({
      where: eq(users.id, decoded.id),
    });

    if (!user || user.email.toLowerCase() !== cleanEmail) {
      return res.status(404).json({
        success: false,
        message: 'No account found with this email address.',
      });
    }

    // Enforce single-use reset token: once password changes, pwdSig no longer matches
    if (user.passwordHash.slice(0, 16) !== decoded.pwdSig) {
      return res.status(401).json({
        success: false,
        code: 'RESET_TOKEN_USED',
        message: 'This password reset session has already been used. Please request a new reset code.',
      });
    }

    // Hash new password and update user
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db.update(users)
      .set({ passwordHash: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    res.json({
      success: true,
      message: 'Password reset successfully! You can now sign in with your new password.',
    });
  } catch (err: any) {
    console.error('Reset password error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 7. CHANGE PASSWORD (Authenticated Session)
// =================================================================
router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { currentPassword, newPassword } = req.body;

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 64) {
      return res.status(400).json({
        success: false,
        message: 'New password must be between 8 and 64 characters long.',
      });
    }

    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect. Please try again.',
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db.update(users)
      .set({ passwordHash: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, userId));

    return res.json({
      success: true,
      message: 'Password successfully updated!',
    });
  } catch (err: any) {
    console.error('Change password error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 8. UPDATE PROFILE (Name, Email, and optional Password)
// =================================================================
router.put('/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const { name, firstName, lastName, email, currentPassword, newPassword } = req.body;

    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    // Determine first and last name
    let newFirst = user.firstName;
    let newLast = user.lastName;

    if (firstName !== undefined && firstName !== null) {
      newFirst = String(firstName).trim();
    }
    if (lastName !== undefined && lastName !== null) {
      newLast = String(lastName).trim();
    }
    if (name && (!firstName && !lastName)) {
      const parts = String(name).trim().split(' ').filter(Boolean);
      newFirst = parts[0] || user.firstName;
      newLast = parts.slice(1).join(' ') || '';
    }

    // Determine email
    let newEmail = user.email;
    if (email && String(email).trim()) {
      const cleanEmail = String(email).toLowerCase().trim();
      if (cleanEmail !== user.email) {
        const existing = await db.query.users.findFirst({
          where: eq(users.email, cleanEmail),
        });
        if (existing && existing.id !== userId) {
          return res.status(400).json({
            success: false,
            message: 'This email is already in use by another account.',
          });
        }
        newEmail = cleanEmail;
      }
    }

    // Check and update password if provided
    let newPasswordHash = user.passwordHash;
    if (newPassword && String(newPassword).trim()) {
      if (!currentPassword) {
        return res.status(400).json({
          success: false,
          message: 'Current password is required to set a new password.',
        });
      }
      const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isMatch) {
        return res.status(400).json({
          success: false,
          message: 'Current password is incorrect.',
        });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({
          success: false,
          message: 'New password must be at least 6 characters long.',
        });
      }
      newPasswordHash = await bcrypt.hash(newPassword, 10);
    }

    await db.update(users)
      .set({
        firstName: newFirst,
        lastName: newLast,
        email: newEmail,
        passwordHash: newPasswordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    const updatedUser = {
      id: user.id,
      firstName: newFirst,
      lastName: newLast,
      name: `${newFirst} ${newLast}`.trim(),
      email: newEmail,
      role: user.role,
      isActive: user.isActive,
    };

    const token = jwt.sign(
      { id: user.id, email: newEmail, role: user.role },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    return res.json({
      success: true,
      message: 'Profile updated successfully!',
      user: updatedUser,
      token,
    });
  } catch (err: any) {
    console.error('Update profile error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 8b. CHECK ACCOUNT AVAILABILITY (Pre-registration check)
// =================================================================
router.post('/check-availability', availabilityLimiter, async (req, res: Response) => {
  try {
    const { email, phone } = req.body;
    if (!email && !phone) {
      return res.status(400).json({ success: false, message: 'Email or phone number is required.' });
    }

    if (email) {
      const cleanEmail = String(email).toLowerCase().trim();
      const existing = await db.query.users.findFirst({
        where: eq(users.email, cleanEmail),
      });

      if (existing) {
        return res.status(400).json({
          success: false,
          field: 'email',
          message: 'An account with this email already exists.',
        });
      }
    }

    if (phone) {
      const normalized = normalizePhone(phone);
      if (normalized) {
        const existingPhone = await db.query.users.findFirst({
          where: or(
            eq(users.phoneNumber, normalized.standard),
            eq(users.phoneNumber, normalized.e164),
            eq(users.phoneNumber, String(phone).trim())
          ),
        });

        if (existingPhone) {
          return res.status(400).json({
            success: false,
            field: 'phone',
            message: 'This mobile phone number is already registered to another account.',
          });
        }
      }
    }

    return res.json({ success: true, message: 'Details are available.' });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err.message,
      detail: err.cause?.message || err.detail,
    });
  }
});

// =================================================================
// 9. REGISTER WITH VERIFIED FIREBASE PHONE TOKEN
// =================================================================
router.post('/register-with-phone', registerLimiter, async (req, res: Response) => {
  try {
    const { firstName, lastName, email, phone, password, idToken } = req.body;

    if (!firstName || !lastName || !email || !password || !idToken) {
      return res.status(400).json({
        success: false,
        message: 'All fields (First name, Last name, Email, Password, and Phone Token) are required.',
      });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 64) {
      return res.status(400).json({
        success: false,
        message: 'Password must be between 8 and 64 characters long.',
      });
    }

    const cleanEmail = String(email).toLowerCase().trim();

    // 1. Verify Firebase Phone Token
    const authAdmin = firebaseAdminAuth();
    if (!authAdmin) {
      return res.status(500).json({
        success: false,
        message: 'Firebase Admin authentication is not configured on the server.',
      });
    }

    let verifiedPhoneNumber: string | undefined;
    try {
      const decoded = await authAdmin.verifyIdToken(idToken);
      verifiedPhoneNumber = decoded.phone_number;
    } catch (tokenErr: any) {
      console.error('Firebase ID token verification failed:', tokenErr.message);
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired phone verification code. Please try again.',
      });
    }

    // 2. Check if email already registered
    const existing = await db.query.users.findFirst({
      where: eq(users.email, cleanEmail),
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    // 3. Check if phone number already registered
    const targetPhone = verifiedPhoneNumber || (phone ? String(phone).trim() : '');
    const normalizedTarget = normalizePhone(targetPhone);
    if (normalizedTarget) {
      const existingPhone = await db.query.users.findFirst({
        where: or(
          eq(users.phoneNumber, normalizedTarget.standard),
          eq(users.phoneNumber, normalizedTarget.e164),
          eq(users.phoneNumber, targetPhone)
        ),
      });

      if (existingPhone) {
        return res.status(400).json({
          success: false,
          message: 'This mobile phone number is already registered to another account.',
        });
      }
    }

    // 4. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 5. Create active user immediately (Phone is already verified via SMS!)
    const [newUser] = await db
      .insert(users)
      .values({
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: cleanEmail,
        phoneNumber: normalizedTarget ? normalizedTarget.standard : (targetPhone || null),
        passwordHash: hashedPassword,
        role: 'user',
        isActive: true,
      })
      .returning();

    // 5. Issue JWT token
    const token = jwt.sign(
      { id: newUser.id, email: newUser.email, role: newUser.role },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    return res.status(201).json({
      success: true,
      message: 'Account created and phone verified successfully!',
      user: {
        id: newUser.id,
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        name: `${newUser.firstName} ${newUser.lastName}`.trim(),
        email: newUser.email,
        phoneNumber: newUser.phoneNumber,
        role: newUser.role,
        isActive: newUser.isActive,
      },
      token,
    });
  } catch (err: any) {
    console.error('Register with phone error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// 10. LOGOUT
// Accepts JWT Bearer token OR body: { userId, email } so logout always succeeds
// =================================================================
router.post('/logout', async (req, res: Response) => {
  try {
    let targetUserId: string | undefined;
    let targetEmail: string | undefined;

    // 1. Try resolving user from JWT Authorization header if present
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      try {
        const decoded = jwt.verify(
          token,
          getJwtSecret()
        ) as { id: string; email: string };
        targetUserId = decoded.id;
        targetEmail = decoded.email;
      } catch {
        // Token might be expired, proceed to check body fallback
      }
    }

    // 2. Fall back to body parameters
    if (!targetUserId && req.body?.userId) {
      targetUserId = String(req.body.userId);
    }
    if (!targetEmail && req.body?.email) {
      targetEmail = String(req.body.email).toLowerCase().trim();
    }

    // 3. Update database
    if (targetUserId) {
      await db.update(users)
        .set({ updatedAt: new Date() })
        .where(eq(users.id, targetUserId));
    } else if (targetEmail) {
      await db.update(users)
        .set({ updatedAt: new Date() })
        .where(eq(users.email, targetEmail));
    }

    return res.json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch (err: any) {
    console.error('Logout error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

export default router;