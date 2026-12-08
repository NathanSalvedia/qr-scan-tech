import { Router, Response } from 'express';
import { sql } from 'drizzle-orm';
import { requireAuth, requireRole, AuthenticatedRequest } from '../middleware/auth.js';
import { db, withDbRetry } from '../db/index.js';
import { distributionBoxes, clientConnections } from '../db/schema.js';

const router = Router();

router.get('/stats', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [boxAggRows, clientAggRows] = await withDbRetry(() =>
      Promise.all([
        db
          .select({
            totalBoxes: sql<number>`count(*)::int`,
            mainBoxes: sql<number>`count(*) filter (where ${distributionBoxes.category} = 'MAIN_BOX')::int`,
            subBoxes: sql<number>`count(*) filter (where ${distributionBoxes.category} = 'SUB_BOX')::int`,
            activeCount: sql<number>`count(*) filter (where ${distributionBoxes.status} = 'ACTIVE')::int`,
            needsTagCount: sql<number>`count(*) filter (where ${distributionBoxes.status} = 'NEEDS_TAG')::int`,
            issuesCount: sql<number>`count(*) filter (where ${distributionBoxes.status} = 'ISSUE')::int`,
            totalPortsCapacity: sql<number>`coalesce(sum(${distributionBoxes.totalPorts}), 0)::int`,
          })
          .from(distributionBoxes),
        db
          .select({
            totalClients: sql<number>`count(*)::int`,
            totalPortsUsed: sql<number>`count(*) filter (where ${clientConnections.status} in ('CONNECTED', 'ACTIVE'))::int`,
          })
          .from(clientConnections),
      ])
    );

    const b = boxAggRows[0] || {
      totalBoxes: 0,
      mainBoxes: 0,
      subBoxes: 0,
      activeCount: 0,
      needsTagCount: 0,
      issuesCount: 0,
      totalPortsCapacity: 0,
    };
    const c = clientAggRows[0] || {
      totalClients: 0,
      totalPortsUsed: 0,
    };

    const verifiedPercentage =
      b.totalBoxes > 0 ? ((b.activeCount / b.totalBoxes) * 100).toFixed(1) : '0.0';

    return res.json({
      success: true,
      stats: {
        totalBoxes: Number(b.totalBoxes),
        mainBoxes: Number(b.mainBoxes),
        subBoxes: Number(b.subBoxes),
        activeCount: Number(b.activeCount),
        needsTagCount: Number(b.needsTagCount),
        issuesCount: Number(b.issuesCount),
        verifiedPercentage,
        totalClients: Number(c.totalClients),
        totalPortsUsed: Number(c.totalPortsUsed),
        totalPortsCapacity: Number(b.totalPortsCapacity),
        highTempAlerts: 0,
        portDegraded: 0,
      },
    });
  } catch (error: any) {
    console.error('Error fetching stats:', error);
    return res.status(500).json({ success: false, message: 'Failed to load dashboard statistics.' });
  }
});

export default router;
