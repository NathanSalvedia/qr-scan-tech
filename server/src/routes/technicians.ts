import { Router, Response } from 'express';
import { requireAuth, requireRole, AuthenticatedRequest } from '../middleware/auth.js';
import { db, withDbRetry } from '../db/index.js';
import { users, distributionBoxes, scanAuditLogs } from '../db/schema.js';
import { eq, ne, desc, and } from 'drizzle-orm';

const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

function getManilaBoundaries(now = new Date()) {
  const manilaNow = new Date(now.getTime() + MANILA_OFFSET_MS);
  const startOfToday =
    Date.UTC(
      manilaNow.getUTCFullYear(),
      manilaNow.getUTCMonth(),
      manilaNow.getUTCDate()
    ) - MANILA_OFFSET_MS;
  const startOfMonth =
    Date.UTC(manilaNow.getUTCFullYear(), manilaNow.getUTCMonth(), 1) -
    MANILA_OFFSET_MS;
  return { startOfToday, startOfMonth };
}

const AVATAR_COLORS = [
  'bg-[#4d6029]',
  'bg-sky-700',
  'bg-emerald-700',
  'bg-indigo-700',
  'bg-teal-700',
  'bg-amber-700',
  'bg-rose-700',
  'bg-slate-700',
];

const AVATAR_HEX_COLORS = [
  '#4d6029',
  '#0284c7',
  '#059669',
  '#4f46e5',
  '#0d9488',
  '#d97706',
  '#e11d48',
  '#475569',
];

function formatScanTime(date: Date): string {
  const now = new Date();
  const dateStr = date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });
  const todayStr = now.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = yesterday.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });

  const timeStr = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila',
  });

  if (dateStr === todayStr) {
    return `Today at ${timeStr}`;
  }

  if (dateStr === yesterdayStr) {
    return `Yesterday at ${timeStr}`;
  }

  return (
    date.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      timeZone: 'Asia/Manila',
    }) + ` · ${timeStr}`
  );
}

function formatMaintenanceDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  });
}

function extractMaintenanceActionTitle(
  notes: string | null | undefined,
  boxStatusAtScan: string
): string {
  if (!notes) {
    return boxStatusAtScan === 'ISSUE'
      ? 'Hardware Fault Reported'
      : 'Hardware Maintenance & Inspection';
  }

  const bracketMatch = notes.match(/^\[(.*?)\]/);
  if (bracketMatch && bracketMatch[1]) {
    const category = bracketMatch[1].trim();
    if (category === 'Defective Port / Splitter') {
      return 'Defective Splitter / Port Servicing';
    }
    if (category === 'Cable Damage / Cut') {
      return 'Fiber Drop Cable Repair';
    }
    if (category === 'Broken Lock / Door') {
      return 'Cabinet Lock & Door Repair';
    }
    if (category === 'Water / Weather Damage') {
      return 'Weatherproofing & Seal Remediation';
    }
    if (category === 'Hardware Maintenance Resolved') {
      return 'Hardware Maintenance Resolved';
    }
    if (category.startsWith('Other:')) {
      return category.replace(/^Other:\s*/i, '').trim() || 'Custom Hardware Fault';
    }
    return category;
  }

  const lower = notes.toLowerCase();
  if (lower.includes('splitter') || lower.includes('port')) {
    return 'Optical Port / Splitter Servicing';
  }
  if (lower.includes('cable') || lower.includes('drop') || lower.includes('fiber')) {
    return 'Fiber Drop Cable Maintenance';
  }
  if (lower.includes('lock') || lower.includes('padlock') || lower.includes('door')) {
    return 'Cabinet Enclosure & Lock Servicing';
  }
  if (lower.includes('water') || lower.includes('weather') || lower.includes('rain')) {
    return 'Weatherproofing & Moisture Remediation';
  }

  return boxStatusAtScan === 'ISSUE'
    ? 'Hardware Fault Reported'
    : 'Hardware Maintenance & Servicing';
}

// =========================================================================
// GET ALL TECHNICIANS (Excludes Admins)
// =========================================================================
router.get('/', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const fetchTechnicianData = async () => {
      const [rawTechs, audits, boxes] = await Promise.all([
        db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            email: users.email,
            phoneNumber: users.phoneNumber,
            role: users.role,
            isActive: users.isActive,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(ne(users.role, 'admin'))
          .orderBy(users.createdAt),
        db
          .select({
            id: scanAuditLogs.id,
            boxId: scanAuditLogs.boxId,
            technicianId: scanAuditLogs.technicianId,
            scanType: scanAuditLogs.scanType,
            padlockVerified: scanAuditLogs.padlockVerified,
            auditNotes: scanAuditLogs.auditNotes,
            boxStatusAtScan: scanAuditLogs.boxStatusAtScan,
            distanceMeters: scanAuditLogs.distanceMeters,
            locationVerified: scanAuditLogs.locationVerified,
            createdAt: scanAuditLogs.createdAt,
          })
          .from(scanAuditLogs)
          .orderBy(desc(scanAuditLogs.createdAt)),
        db
          .select({
            id: distributionBoxes.id,
            code: distributionBoxes.code,
            siteName: distributionBoxes.siteName,
            status: distributionBoxes.status,
          })
          .from(distributionBoxes),
      ]);
      return { rawTechs, audits, boxes };
    };

    const queryResult = await withDbRetry(fetchTechnicianData);

    const { rawTechs: rawTechnicians, audits: allAudits, boxes: allBoxes } = queryResult;
    const boxMap = new Map(allBoxes.map((b) => [b.id, b]));
    const auditsByTech = new Map<string, typeof allAudits>();
    for (const audit of allAudits) {
      const list = auditsByTech.get(audit.technicianId);
      if (list) list.push(audit);
      else auditsByTech.set(audit.technicianId, [audit]);
    }

    const { startOfToday, startOfMonth } = getManilaBoundaries();

    // 3. Map each technician to full frontend schema
    const technicians = rawTechnicians.map((user, index) => {
      const techAudits = auditsByTech.get(user.id) || [];
      const latestAudit = techAudits[0] || null;

      let lastBoxCode = 'None';
      let lastBoxName = 'No boxes scanned yet';
      let lastScanTime = 'No recent activity';

      if (latestAudit) {
        const box = boxMap.get(latestAudit.boxId);
        lastBoxCode = box?.code || 'N/A';
        lastBoxName = box?.siteName || 'Scanned Node';
        lastScanTime = formatScanTime(new Date(latestAudit.createdAt));
      }

      // Count metrics
      const todayScansCount = techAudits.filter(
        (a) => new Date(a.createdAt).getTime() >= startOfToday
      ).length;

      const totalScansThisMonth = techAudits.filter(
        (a) => new Date(a.createdAt).getTime() >= startOfMonth
      ).length;

      const activeAlarmsCount = techAudits.filter(
        (a) => a.boxStatusAtScan === 'ISSUE' || a.boxStatusAtScan === 'WARNING'
      ).length;

      // Scan history logs
      const scanHistory = techAudits.slice(0, 15).map((audit) => {
        const box = boxMap.get(audit.boxId);
        return {
          id: audit.id,
          boxCode: box?.code || 'BOX',
          siteName: box?.siteName || 'Enclosure Node',
          timestamp: formatScanTime(new Date(audit.createdAt)),
          status:
            audit.boxStatusAtScan === 'ISSUE'
              ? ('ALARM' as const)
              : audit.boxStatusAtScan === 'MAINTENANCE'
              ? ('MAINTENANCE_DONE' as const)
              : ('NORMAL' as const),
          notes:
            audit.auditNotes ||
            `Physical inspection performed. Padlock verified: ${
              audit.padlockVerified ? 'Yes' : 'No'
            }.`,
          distanceMeters:
            audit.distanceMeters !== null && audit.distanceMeters !== undefined
              ? Number(audit.distanceMeters)
              : null,
          locationVerified:
            audit.locationVerified !== null
              ? Boolean(audit.locationVerified)
              : true,
        };
      });

      // Extract hardware maintenance actions
      const maintenanceActions = techAudits
        .filter((audit) => {
          const notes = audit.auditNotes || '';
          return (
            audit.boxStatusAtScan === 'ISSUE' ||
            audit.boxStatusAtScan === 'MAINTENANCE' ||
            audit.scanType === 'MAINTENANCE' ||
            notes.includes('[') ||
            notes.toLowerCase().includes('maintenance') ||
            notes.toLowerCase().includes('repair') ||
            notes.toLowerCase().includes('replaced') ||
            notes.toLowerCase().includes('servicing')
          );
        })
        .map((audit) => {
          const box = boxMap.get(audit.boxId);
          const isPending =
            (box?.status === 'ISSUE' || box?.status === 'MAINTENANCE') &&
            audit.boxStatusAtScan === 'ISSUE';

          return {
            id: audit.id,
            boxCode: box?.code || 'BOX',
            action: extractMaintenanceActionTitle(audit.auditNotes, audit.boxStatusAtScan),
            date: formatMaintenanceDate(new Date(audit.createdAt)),
            status: isPending ? ('PENDING' as const) : ('RESOLVED' as const),
          };
        });

      return {
        id: user.id,
        employeeId: `TECH-ILG-${(index + 1).toString().padStart(2, '0')}`,
        name: `${user.firstName} ${user.lastName}`.trim(),
        role: user.role,
        avatarBg: AVATAR_COLORS[index % AVATAR_COLORS.length],
        avatarColor: AVATAR_HEX_COLORS[index % AVATAR_HEX_COLORS.length],
        phone: user.phoneNumber || '+63 917 000 0000',
        email: user.email,
        lastBoxCode,
        lastBoxName,
        lastScanTime,
        todayScansCount,
        totalScansThisMonth,
        activeAlarmsCount,
        appVersion: 'v2.4.0 (Build 58)',
        deviceModel: 'Mobile Scanner',
        lastBatteryLevel: user.isActive ? '88%' : '—',
        scanHistory,
        maintenanceActions,
      };
    });

    return res.json({
      success: true,
      technicians,
      totalCount: technicians.length,
    });
  } catch (error: any) {
    console.error('Error fetching technicians:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch technicians.',
    });
  }
});

// =========================================================================
// GET SINGLE TECHNICIAN BY ID
// =========================================================================
router.get('/:id', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid technician ID format',
      });
    }

    const [user] = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        phoneNumber: users.phoneNumber,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(eq(users.id, id), ne(users.role, 'admin')));

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Technician not found',
      });
    }

    const [techAudits, allBoxes] = await Promise.all([
      db
        .select({
          id: scanAuditLogs.id,
          boxId: scanAuditLogs.boxId,
          scanType: scanAuditLogs.scanType,
          auditNotes: scanAuditLogs.auditNotes,
          boxStatusAtScan: scanAuditLogs.boxStatusAtScan,
          createdAt: scanAuditLogs.createdAt,
        })
        .from(scanAuditLogs)
        .where(eq(scanAuditLogs.technicianId, user.id))
        .orderBy(desc(scanAuditLogs.createdAt)),
      db
        .select({
          id: distributionBoxes.id,
          code: distributionBoxes.code,
          siteName: distributionBoxes.siteName,
          status: distributionBoxes.status,
        })
        .from(distributionBoxes),
    ]);
    const boxMap = new Map(allBoxes.map((b) => [b.id, b]));

    const scanHistory = techAudits.map((audit) => {
      const box = boxMap.get(audit.boxId);
      return {
        id: audit.id,
        boxCode: box?.code || 'BOX',
        siteName: box?.siteName || 'Enclosure Node',
        timestamp: formatScanTime(new Date(audit.createdAt)),
        status:
          audit.boxStatusAtScan === 'ISSUE'
            ? ('ALARM' as const)
            : ('NORMAL' as const),
        notes: audit.auditNotes || 'Routine physical inspection.',
      };
    });

    const maintenanceActions = techAudits
      .filter((audit) => {
        const notes = audit.auditNotes || '';
        return (
          audit.boxStatusAtScan === 'ISSUE' ||
          audit.boxStatusAtScan === 'MAINTENANCE' ||
          audit.scanType === 'MAINTENANCE' ||
          notes.includes('[') ||
          notes.toLowerCase().includes('maintenance') ||
          notes.toLowerCase().includes('repair') ||
          notes.toLowerCase().includes('replaced') ||
          notes.toLowerCase().includes('servicing')
        );
      })
      .map((audit) => {
        const box = boxMap.get(audit.boxId);
        const isPending =
          (box?.status === 'ISSUE' || box?.status === 'MAINTENANCE') &&
          audit.boxStatusAtScan === 'ISSUE';

        return {
          id: audit.id,
          boxCode: box?.code || 'BOX',
          action: extractMaintenanceActionTitle(audit.auditNotes, audit.boxStatusAtScan),
          date: formatMaintenanceDate(new Date(audit.createdAt)),
          status: isPending ? ('PENDING' as const) : ('RESOLVED' as const),
        };
      });

    return res.json({
      success: true,
      technician: {
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        phone: user.phoneNumber || '+63 917 000 0000',
        isActive: user.isActive,
        scanHistory,
        maintenanceActions,
      },
    });
  } catch (error: any) {
    console.error('Error fetching technician detail:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch technician detail.',
    });
  }
});

export default router;
