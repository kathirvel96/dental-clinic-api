import type { Pool } from 'pg';
import { loadDatabaseUrl } from '../config/env';
import { createPool } from './pool';

export interface SeedServiceInput {
  slug: string;
  name: string;
  description: string;
  priceInr: string;
  isActive?: boolean;
}

export const DEFAULT_SERVICES: SeedServiceInput[] = [
  {
    slug: 'dental-consultation',
    name: 'Dental Consultation & Oral Exam',
    description: 'Comprehensive dental check-up, oral examination, and treatment planning.',
    priceInr: '500.00',
  },
  {
    slug: 'scaling-polishing',
    name: 'Scaling & Polishing',
    description: 'Ultrasonic plaque and tartar removal followed by enamel polishing.',
    priceInr: '1200.00',
  },
  {
    slug: 'composite-filling',
    name: 'Composite Tooth Filling',
    description: 'Tooth-coloured resin restoration for cavities and minor chips.',
    priceInr: '1500.00',
  },
  {
    slug: 'root-canal-treatment',
    name: 'Root Canal Treatment',
    description: 'Endodontic therapy to treat infected tooth pulp and preserve the natural tooth.',
    priceInr: '4500.00',
  },
  {
    slug: 'tooth-extraction',
    name: 'Simple Tooth Extraction',
    description: 'Painless removal of a damaged or non-restorable tooth under local anaesthesia.',
    priceInr: '1000.00',
  },
  {
    slug: 'teeth-whitening',
    name: 'In-Clinic Teeth Whitening',
    description: 'Professional chairside shade brightening treatment.',
    priceInr: '6000.00',
  },
  {
    slug: 'zirconia-crown',
    name: 'Zirconia Dental Crown',
    description: 'Durable metal-free ceramic crown for restored or root-canal-treated teeth.',
    priceInr: '8500.00',
  },
  {
    slug: 'digital-xray',
    name: 'Digital Dental X-Ray (RVG)',
    description: 'Low-radiation digital intraoral radiograph for diagnostic imaging.',
    priceInr: '400.00',
  },
];

export async function seedServices(
  pool: Pool,
  services: readonly SeedServiceInput[] = DEFAULT_SERVICES,
): Promise<number> {
  let count = 0;
  for (const svc of services) {
    await pool.query(
      `
      INSERT INTO services (slug, name, description, price_inr, is_active)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        price_inr = EXCLUDED.price_inr,
        is_active = EXCLUDED.is_active
      `,
      [svc.slug, svc.name, svc.description, svc.priceInr, svc.isActive ?? true],
    );
    count += 1;
  }
  return count;
}

async function main(): Promise<void> {
  const databaseUrl = loadDatabaseUrl();
  const pool = createPool(databaseUrl);
  try {
    const count = await seedServices(pool);
    console.log(`Seeded ${count} dental clinic services.`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
