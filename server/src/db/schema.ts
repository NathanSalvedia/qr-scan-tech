import {
  boolean,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// PostgreSQL Enum matching your pgAdmin schema
export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);

// Users Table
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  phoneNumber: varchar('phone_number', { length: 20 }),
  passwordHash: text('password_hash').notNull(),
  role: userRoleEnum('role').default('user').notNull(),
  isActive: boolean('is_active').default(false).notNull(),
  tokenVersion: integer('token_version').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// OTPs Table
export const otps = pgTable(
  'otps',
  {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    otpCode: varchar('otp_code', { length: 6 }).notNull(),
    mode: varchar('mode', { length: 50 }).default('verification').notNull(),
    isUsed: boolean('is_used').default(false).notNull(),
    attempts: integer('attempts').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('otps_email_mode_idx').on(table.email, table.mode, table.isUsed)]
);

// Zones Table
export const zones = pgTable('zones', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  city: varchar('city', { length: 100 }),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

// Distribution Boxes Table
export const distributionBoxes = pgTable(
  'distribution_boxes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 30 }).notNull().unique(),
    category: varchar('category', { length: 20 }).default('SUB_BOX').notNull(),
    parentBoxId: uuid('parent_box_id'),
    createdBy: uuid('created_by'),
    siteName: varchar('site_name', { length: 150 }).notNull(),
    address: text('address').notNull(),
    mountingType: varchar('mounting_type', { length: 40 }).default('Utility Pole').notNull(),
    latitude: numeric('latitude').notNull(),
    longitude: numeric('longitude').notNull(),
    totalPorts: integer('total_ports').default(24).notNull(),
    status: varchar('status', { length: 20 }).default('ACTIVE').notNull(),
    qrToken: varchar('qr_token', { length: 120 }).notNull().unique(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('distribution_boxes_parent_idx').on(table.parentBoxId),
    index('distribution_boxes_status_idx').on(table.status),
  ]
);

// Client Connections Table
export const clientConnections = pgTable(
  'client_connections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    boxId: uuid('box_id').notNull(),
    portNumber: integer('port_number').notNull(),
    accountNumber: varchar('account_number', { length: 100 }).notNull(),
    customerName: varchar('customer_name', { length: 150 }).notNull(),
    clientType: varchar('client_type', { length: 50 }).default('RESIDENTIAL'),
    servicePlan: varchar('service_plan', { length: 100 }),
    signalDbm: varchar('signal_dbm', { length: 50 }),
    provisionedBy: uuid('provisioned_by'),
    status: varchar('status', { length: 50 }).default('CONNECTED').notNull(),
    connectedAt: timestamp('connected_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [
    uniqueIndex('client_connections_box_port_uq').on(table.boxId, table.portNumber),
    index('client_connections_box_idx').on(table.boxId),
    index('client_connections_account_idx').on(table.accountNumber),
  ]
);

// Equipment Catalog Table
export const equipmentCatalog = pgTable('equipment_catalog', {
  id: varchar('id', { length: 50 }).primaryKey(),
  name: varchar('name', { length: 150 }).notNull(),
  category: varchar('category', { length: 50 }),
  equipmentType: varchar('equipment_type', { length: 50 }),
  specifications: text('specifications'),
});

// Box Equipment Table
export const boxEquipment = pgTable(
  'box_equipment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    boxId: uuid('box_id').notNull(),
    catalogId: varchar('catalog_id', { length: 100 }),
    status: varchar('status', { length: 50 }).default('OPERATIONAL'),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [index('box_equipment_box_idx').on(table.boxId)]
);

// QR Dispatches Table
export const qrDispatches = pgTable(
  'qr_dispatches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    boxId: uuid('box_id').notNull(),
    dispatchedBy: uuid('dispatched_by').notNull(),
    batchNumber: varchar('batch_number', { length: 60 }),
    stickerSize: varchar('sticker_size', { length: 30 }).default('50x50mm Door Placard'),
    tagStatus: varchar('tag_status', { length: 20 }).default('PENDING_AFFIX').notNull(),
    printedAt: timestamp('printed_at', { withTimezone: true }).defaultNow().notNull(),
    affixedAt: timestamp('affixed_at', { withTimezone: true }),
  },
  (table) => [index('qr_dispatches_box_printed_idx').on(table.boxId, table.printedAt)]
);

// Scan Audit Logs Table
export const scanAuditLogs = pgTable(
  'scan_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    boxId: uuid('box_id').notNull(),
    technicianId: uuid('technician_id').notNull(),
    scanType: varchar('scan_type', { length: 50 }).default('CAMERA_QR').notNull(),
    padlockVerified: boolean('padlock_verified').default(true).notNull(),
    auditNotes: text('audit_notes'),
    evidencePhoto: text('evidence_photo'),
    boxStatusAtScan: varchar('box_status_at_scan', { length: 50 }).notNull(),
    scanLatitude: numeric('scan_latitude'),
    scanLongitude: numeric('scan_longitude'),
    distanceMeters: integer('distance_meters'),
    locationVerified: boolean('location_verified').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('scan_audit_logs_box_created_idx').on(table.boxId, table.createdAt),
    index('scan_audit_logs_tech_created_idx').on(table.technicianId, table.createdAt),
  ]
);

// System / Organization Settings Table
export const systemSettings = pgTable('system_settings', {
  id: varchar('id', { length: 50 }).primaryKey().default('default'),
  companyName: varchar('company_name', { length: 150 }).default('MultiFactors Network Infrastructure').notNull(),
  branchName: varchar('branch_name', { length: 150 }).default('Iligan City Operations').notNull(),
  officeAddress: text('office_address').default('Aguinaldo St, Poblacion, Iligan City, 9200').notNull(),
  hotline: varchar('hotline', { length: 50 }).default('(063) 221-4400').notNull(),
  mobileDispatch: varchar('mobile_dispatch', { length: 50 }).default('+63 917 800 9000').notNull(),
  placardHeader: varchar('placard_header', { length: 150 }).default('MULTIFACTORS · ILIGAN').notNull(),
  paperFormat: varchar('paper_format', { length: 100 }).default('A4 Bondpaper (2 Placards / Sheet)').notNull(),
  autoFillDuplicate: boolean('auto_fill_duplicate').default(true).notNull(),
  tokenPrefix: varchar('token_prefix', { length: 50 }).default('ScanOps-Box-').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Central Subscribers Directory Table
export const subscribers = pgTable(
  'subscribers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    accountNumber: varchar('account_number', { length: 100 }).notNull().unique(),
    customerName: varchar('customer_name', { length: 150 }).notNull(),
    subscriberType: varchar('subscriber_type', { length: 50 }).default('Residential').notNull(),
    servicePlan: varchar('service_plan', { length: 100 }).notNull(),
    contactNumber: varchar('contact_number', { length: 30 }),
    email: varchar('email', { length: 255 }),
    address: text('address'),
    status: varchar('status', { length: 50 }).default('PENDING_PROVISIONING').notNull(),
    assignedBoxId: uuid('assigned_box_id'),
    assignedPort: varchar('assigned_port', { length: 20 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('subscribers_status_idx').on(table.status)]
);

// Distributed Serverless Rate Limit Buckets Table
export const rateLimits = pgTable('rate_limits', {
  key: varchar('key', { length: 255 }).primaryKey(),
  count: integer('count').default(1).notNull(),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});
