import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { StaffStatus, UserRole } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { runWithSystemRls } from '../src/lib/rlsContext';
import { ensureRbacCatalogSeeded } from '../src/modules/rbac/rbac.service';

async function main() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD;
  const fullName = process.env.OWNER_NAME?.trim() || 'Ruchiloka Owner';
  const phone = process.env.OWNER_PHONE?.trim() || null;

  if (!email || !password || password.length < 8) {
    console.error(
      'Usage: OWNER_EMAIL=owner@example.com OWNER_PASSWORD=<min-8-chars> OWNER_NAME="Full Name" npm --workspace=@ruchiloka/api run bootstrap:owner'
    );
    process.exit(1);
  }

  await runWithSystemRls(async (tx) => {
    await ensureRbacCatalogSeeded(tx);

    const ownerRole = await tx.role.findUnique({ where: { slug: 'owner' } });
    if (!ownerRole) {
      throw new Error('Owner role was not seeded.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await tx.user.upsert({
      where: { email },
      update: {
        name: fullName,
        phone: phone ?? undefined,
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
        emailVerified: true,
      },
      create: {
        email,
        name: fullName,
        phone,
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
        emailVerified: true,
      },
    });

    await tx.staffMember.upsert({
      where: { userId: user.id },
      update: {
        roleId: ownerRole.id,
        fullName,
        email,
        phone,
        status: StaffStatus.ACTIVE,
      },
      create: {
        userId: user.id,
        roleId: ownerRole.id,
        fullName,
        email,
        phone,
        department: 'Ownership',
        status: StaffStatus.ACTIVE,
      },
    });

    console.log(`Owner / Super Admin account provisioned cleanly for: ${email}`);
  });
}

main()
  .catch((err) => {
    console.error('Owner bootstrap failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
