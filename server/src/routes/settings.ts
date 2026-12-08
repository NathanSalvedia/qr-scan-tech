import { Router, Response } from 'express';
import { db } from '../db/index.js';
import { systemSettings } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { requireAuth, requireRole, AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

export const DEFAULT_SYSTEM_SETTINGS = {
  id: 'default',
  companyName: 'MultiFactors Network Infrastructure',
  branchName: 'Iligan City Operations',
  officeAddress: 'Aguinaldo St, Poblacion, Iligan City, 9200',
  hotline: '(063) 221-4400',
  mobileDispatch: '+63 917 800 9000',
  placardHeader: 'MULTIFACTORS · ILIGAN',
  paperFormat: 'A4 Bondpaper (2 Placards / Sheet)',
  autoFillDuplicate: true,
  tokenPrefix: 'ScanOps-Box-',
};

// =================================================================
// 1. GET SYSTEM SETTINGS (Authenticated Session)
// =================================================================
router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    let settings = await db.query.systemSettings.findFirst({
      where: eq(systemSettings.id, 'default'),
    });

    if (!settings) {
      await db
        .insert(systemSettings)
        .values(DEFAULT_SYSTEM_SETTINGS)
        .onConflictDoNothing({ target: systemSettings.id });
      settings = await db.query.systemSettings.findFirst({
        where: eq(systemSettings.id, 'default'),
      });
    }

    const resolved = settings || { ...DEFAULT_SYSTEM_SETTINGS, updatedAt: new Date() };

    return res.json({
      success: true,
      settings: {
        id: resolved.id,
        companyName: resolved.companyName,
        branchName: resolved.branchName,
        officeAddress: resolved.officeAddress,
        hotline: resolved.hotline,
        mobileDispatch: resolved.mobileDispatch,
        placardHeader: resolved.placardHeader,
        paperFormat: resolved.paperFormat,
        autoFillDuplicate: resolved.autoFillDuplicate,
        tokenPrefix: resolved.tokenPrefix,
        updatedAt: resolved.updatedAt,
      },
    });
  } catch (err: any) {
    console.error('Get settings error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch system settings.',
      settings: DEFAULT_SYSTEM_SETTINGS,
    });
  }
});

// =================================================================
// 2. UPDATE SYSTEM SETTINGS (Admin Only)
// =================================================================
router.put('/', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      companyName,
      branchName,
      officeAddress,
      hotline,
      mobileDispatch,
      placardHeader,
      paperFormat,
      autoFillDuplicate,
      tokenPrefix,
    } = req.body;

    const existing = await db.query.systemSettings.findFirst({
      where: eq(systemSettings.id, 'default'),
    });

    const updateData = {
      companyName:
        companyName !== undefined
          ? String(companyName).trim()
          : existing?.companyName ?? DEFAULT_SYSTEM_SETTINGS.companyName,
      branchName:
        branchName !== undefined
          ? String(branchName).trim()
          : existing?.branchName ?? DEFAULT_SYSTEM_SETTINGS.branchName,
      officeAddress:
        officeAddress !== undefined
          ? String(officeAddress).trim()
          : existing?.officeAddress ?? DEFAULT_SYSTEM_SETTINGS.officeAddress,
      hotline:
        hotline !== undefined
          ? String(hotline).trim()
          : existing?.hotline ?? DEFAULT_SYSTEM_SETTINGS.hotline,
      mobileDispatch:
        mobileDispatch !== undefined
          ? String(mobileDispatch).trim()
          : existing?.mobileDispatch ?? DEFAULT_SYSTEM_SETTINGS.mobileDispatch,
      placardHeader:
        placardHeader !== undefined
          ? String(placardHeader).trim()
          : existing?.placardHeader ?? DEFAULT_SYSTEM_SETTINGS.placardHeader,
      paperFormat:
        paperFormat !== undefined
          ? String(paperFormat).trim()
          : existing?.paperFormat ?? DEFAULT_SYSTEM_SETTINGS.paperFormat,
      autoFillDuplicate:
        autoFillDuplicate !== undefined
          ? Boolean(autoFillDuplicate)
          : existing?.autoFillDuplicate ?? DEFAULT_SYSTEM_SETTINGS.autoFillDuplicate,
      tokenPrefix:
        tokenPrefix !== undefined
          ? String(tokenPrefix).trim()
          : existing?.tokenPrefix ?? DEFAULT_SYSTEM_SETTINGS.tokenPrefix,
      updatedAt: new Date(),
    };

    const [saved] = await db
      .insert(systemSettings)
      .values({ id: 'default', ...updateData })
      .onConflictDoUpdate({
        target: systemSettings.id,
        set: updateData,
      })
      .returning();

    return res.json({
      success: true,
      message: 'System settings updated successfully!',
      settings: saved || { id: 'default', ...updateData },
    });
  } catch (err: any) {
    console.error('Update settings error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update system settings.' });
  }
});

// =================================================================
// 3. RESET SYSTEM SETTINGS (Admin Only)
// =================================================================
router.post('/reset', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const resetData = {
      ...DEFAULT_SYSTEM_SETTINGS,
      updatedAt: new Date(),
    };

    const [saved] = await db
      .insert(systemSettings)
      .values(resetData)
      .onConflictDoUpdate({
        target: systemSettings.id,
        set: {
          companyName: resetData.companyName,
          branchName: resetData.branchName,
          officeAddress: resetData.officeAddress,
          hotline: resetData.hotline,
          mobileDispatch: resetData.mobileDispatch,
          placardHeader: resetData.placardHeader,
          paperFormat: resetData.paperFormat,
          autoFillDuplicate: resetData.autoFillDuplicate,
          tokenPrefix: resetData.tokenPrefix,
          updatedAt: resetData.updatedAt,
        },
      })
      .returning();

    return res.json({
      success: true,
      message: 'Settings have been reset to factory defaults.',
      settings: saved || resetData,
    });
  } catch (err: any) {
    console.error('Reset settings error:', err);
    return res.status(500).json({ success: false, message: 'Failed to reset system settings.' });
  }
});

export default router;
