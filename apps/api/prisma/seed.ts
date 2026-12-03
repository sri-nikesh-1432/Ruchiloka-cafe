import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient, StaffStatus, UserRole } from '@prisma/client';
import { seedBaselineDatabase } from '../src/modules/rbac/seedBaseline';
import { ensureRbacCatalogSeeded } from '../src/modules/rbac/rbac.service';

const prisma = new PrismaClient();

async function main() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'true', true)`;

    const seedAdminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
    const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD;
    const seedAdminName = process.env.SEED_ADMIN_NAME?.trim() || 'Ruchiloka Owner';

    let actor: { id: string; email: string } | undefined;

    await seedBaselineDatabase(tx, undefined, { seedRbacCatalog: ensureRbacCatalogSeeded });

    if (seedAdminEmail && seedAdminPassword && seedAdminPassword.length >= 8) {
      const passwordHash = await bcrypt.hash(seedAdminPassword, 12);
      const user = await tx.user.upsert({
        where: { email: seedAdminEmail },
        update: { role: UserRole.ADMIN, emailVerified: true, isActive: true },
        create: {
          email: seedAdminEmail,
          name: seedAdminName,
          passwordHash,
          role: UserRole.ADMIN,
          emailVerified: true,
          isActive: true,
        },
      });
      actor = { id: user.id, email: user.email };

      const ownerRole = await tx.role.findUnique({ where: { slug: 'owner' } });
      if (ownerRole) {
        await tx.staffMember.upsert({
          where: { userId: user.id },
          update: {
            roleId: ownerRole.id,
            fullName: seedAdminName,
            email: seedAdminEmail,
            status: StaffStatus.ACTIVE,
          },
          create: {
            userId: user.id,
            roleId: ownerRole.id,
            fullName: seedAdminName,
            email: seedAdminEmail,
            department: 'Ownership',
            status: StaffStatus.ACTIVE,
          },
        });
      }
      console.log(`Seeded owner account: ${seedAdminEmail}`);
    } else {
      console.log('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; skipping owner user seed.');
    }

    if (actor) {
      await seedBaselineDatabase(tx, actor, { seedRbacCatalog: ensureRbacCatalogSeeded });
    }
  });

  console.log('Ruchiloka Café baseline database seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
