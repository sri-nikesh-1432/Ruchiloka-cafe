import { StockMovementType, type Prisma, type PrismaClient } from '@prisma/client';
import {
  AUTHENTIC_GALLERY_ITEMS,
  BUSINESS_INFO,
  CANONICAL_BRANCHES,
  DEFAULT_OPERATING_WINDOWS,
  KUKATPALLY_BRANCH_ID,
  VERIFIED_LINKS,
} from '@ruchiloka/shared';
import { ensureCanonicalBranchesSeeded } from '../branches/branches.service';

type DbLike = PrismaClient | Prisma.TransactionClient;

function hasModel(db: DbLike, key: string, method = 'upsert'): boolean {
  const rec = db as unknown as Record<string, Record<string, unknown> | undefined>;
  return Boolean(rec[key] && typeof rec[key]?.[method] === 'function');
}

/**
 * Idempotently seeds Ruchiloka Café's baseline public settings, menu categories,
 * external platforms, gallery items, RBAC roles/permissions, units/categories,
 * and initial 6 starter stock items (only if product catalog is empty).
 * Safe to invoke on partial Vitest mocks (checks model availability first).
 */
export async function seedBaselineDatabase(
  db: DbLike,
  actor?: { id: string; email: string },
  options?: {
    seedRbacCatalog?: (db: DbLike) => Promise<void>;
  }
): Promise<void> {
  // 0. Ensure canonical multi-branch records (Kukatpally & Miyapur)
  await ensureCanonicalBranchesSeeded(db);

  // 1. Seed 4 authoritative Menu Categories
  if (hasModel(db, 'menuCategory')) {
    const categories = [
      {
        slug: 'tiffins',
        name: 'Tiffins',
        description: 'Traditional South Indian morning breakfast served 6:30 AM – 11:30 AM IST.',
        serviceWindowKey: 'tiffins',
        displayOrder: 1,
      },
      {
        slug: 'beverages',
        name: 'Tea and Coffee',
        description:
          'Freshly brewed filter coffee, espresso classics, and aromatic chai (6:30 AM – 11:00 PM IST).',
        serviceWindowKey: 'beverages',
        displayOrder: 2,
      },
      {
        slug: 'continental',
        name: 'Continental',
        description: 'Warm artisanal sandwiches, pastas, and café plates served 3:00 PM – 11:00 PM IST.',
        serviceWindowKey: 'continental_snacks',
        displayOrder: 3,
      },
      {
        slug: 'snacks',
        name: 'Snacks',
        description: 'Crisp savouries, bakes, and evening bites served 3:00 PM – 11:00 PM IST.',
        serviceWindowKey: 'continental_snacks',
        displayOrder: 4,
      },
    ];

    for (const cat of categories) {
      await db.menuCategory.upsert({
        where: { slug: cat.slug },
        update: {
          name: cat.name,
          description: cat.description,
          serviceWindowKey: cat.serviceWindowKey,
          displayOrder: cat.displayOrder,
        },
        create: cat,
      });
    }
  }

  // 2. Singleton Admin Setting
  if (hasModel(db, 'adminSetting')) {
    const adminEmailsFromEnv = Array.from(
      new Set(
        [BUSINESS_INFO.email, ...(process.env.ADMIN_NOTIFICATION_EMAIL ?? '').split(',')]
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      )
    );

    await db.adminSetting.upsert({
      where: { key: 'default' },
      update: {},
      create: {
        key: 'default',
        cafeName: BUSINESS_INFO.name,
        cafePhone: BUSINESS_INFO.phone,
        cafeAddress: BUSINESS_INFO.address.full,
        notificationEmails: adminEmailsFromEnv,
        operatingHoursJson: DEFAULT_OPERATING_WINDOWS as unknown as object,
        reservationSlotMinutes: 30,
        maxGuestsPerSlot: 24,
        maxTablesPerSlot: 8,
        autoConfirmReservations: false,
        swiggyRestaurantId: process.env.SWIGGY_RESTAURANT_ID || null,
        swiggyListingUrl: process.env.SWIGGY_LISTING_URL || null,
        zomatoRestaurantId: process.env.ZOMATO_RESTAURANT_ID || null,
        zomatoListingUrl: process.env.ZOMATO_LISTING_URL || null,
        instagramUrl: VERIFIED_LINKS.instagramProfileUrl,
      },
    });
  }

  // 3. External Ordering Platforms
  if (hasModel(db, 'externalPlatform')) {
    await db.externalPlatform.upsert({
      where: { code: 'SWIGGY' },
      update: { apiEnabled: process.env.ENABLE_SWIGGY_API_HANDOFF === 'true' },
      create: {
        code: 'SWIGGY',
        displayName: 'Swiggy',
        apiEnabled: process.env.ENABLE_SWIGGY_API_HANDOFF === 'true',
      },
    });

    await db.externalPlatform.upsert({
      where: { code: 'ZOMATO' },
      update: { apiEnabled: process.env.ENABLE_ZOMATO_API_HANDOFF === 'true' },
      create: {
        code: 'ZOMATO',
        displayName: 'Zomato',
        apiEnabled: process.env.ENABLE_ZOMATO_API_HANDOFF === 'true',
      },
    });
  }

  // 4. Authentic Gallery Manifest
  if (hasModel(db, 'galleryPhoto')) {
    for (const item of AUTHENTIC_GALLERY_ITEMS) {
      await db.galleryPhoto.upsert({
        where: { slug: item.slug },
        update: {
          title: item.title,
          categorySlug: item.categorySlug,
          imageUrl: item.imageUrl,
          width: item.width,
          height: item.height,
          caption: item.caption,
          altText: item.altText,
          sourcePlatform: item.sourcePlatform,
          sourceUrl: item.sourceUrl,
          attribution: item.attribution,
          isCustomerOrCreator: item.isCustomerOrCreator,
          permissionNote: item.permissionNote,
          isFeaturedOnHome: item.isFeaturedOnHome,
          showInInstagramPreview: item.showInInstagramPreview,
          displayOrder: item.displayOrder,
        },
        create: {
          slug: item.slug,
          title: item.title,
          categorySlug: item.categorySlug,
          imageUrl: item.imageUrl,
          width: item.width,
          height: item.height,
          caption: item.caption,
          altText: item.altText,
          sourcePlatform: item.sourcePlatform,
          sourceUrl: item.sourceUrl,
          attribution: item.attribution,
          isCustomerOrCreator: item.isCustomerOrCreator,
          permissionNote: item.permissionNote,
          isFeaturedOnHome: item.isFeaturedOnHome,
          showInInstagramPreview: item.showInInstagramPreview,
          isPublished: true,
          displayOrder: item.displayOrder,
        },
      });
    }
  }

  // 5. RBAC Roles, Permissions, Inventory Units/Categories/Settings
  if (options?.seedRbacCatalog) {
    await options.seedRbacCatalog(db);
  }

  // 6. Seed starter café stock items only when inventory catalog is completely empty
  if (hasModel(db, 'inventoryProduct', 'count') && hasModel(db, 'inventorySupplier', 'create')) {
    const existingCount = await db.inventoryProduct.count();
    if (existingCount === 0) {
      const anyActor =
        actor ??
        (hasModel(db, 'user', 'findFirst')
          ? await db.user.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true, email: true } })
          : null);
      const catFood = await db.inventoryCategory.findUnique({ where: { slug: 'food-beverages' } });
      const catNonFood = await db.inventoryCategory.findUnique({ where: { slug: 'non-food' } });
      const subDesserts = await db.inventoryCategory.findUnique({ where: { slug: 'desserts' } });
      const subBeverages = await db.inventoryCategory.findUnique({ where: { slug: 'beverages' } });
      const subDairy = await db.inventoryCategory.findUnique({ where: { slug: 'dairy' } });
      const subBakery = await db.inventoryCategory.findUnique({ where: { slug: 'bakery' } });
      const subPack = await db.inventoryCategory.findUnique({ where: { slug: 'packaging-disposables' } });
      const unitPcs = await db.inventoryUnit.findUnique({ where: { code: 'pieces' } });
      const unitKg = await db.inventoryUnit.findUnique({ where: { code: 'kg' } });
      const unitLitres = await db.inventoryUnit.findUnique({ where: { code: 'litres' } });
      const unitPkts = await db.inventoryUnit.findUnique({ where: { code: 'packets' } });

      if (
        catFood &&
        catNonFood &&
        unitPcs &&
        unitKg &&
        unitLitres &&
        unitPkts
      ) {
        const supplier = await db.inventorySupplier.create({
          data: {
            branchId: KUKATPALLY_BRANCH_ID,
            name: 'Deccan Fine Kitchen Supplies',
            company: 'Deccan Hospitality Distributors Pvt Ltd',
            contactPerson: 'Suresh Reddy',
            phone: '+91 98490 11223',
            email: 'orders@deccansupplies.example.com',
            address: 'Kukatpally Industrial Estate, Hyderabad 500072',
            gstin: '36AAACD1234F1Z5',
            notes: 'Primary morning dairy, artisan dessert, and filter coffee supplier',
          },
        });

        const starterItems = [
          {
            name: 'Sitafal Delight',
            sku: 'RLK-0001',
            categoryId: catFood.id,
            subcategoryId: subDesserts?.id ?? null,
            subcategory: subDesserts?.name ?? 'Desserts',
            productType: 'Signature Dessert',
            companyName: 'Ruchiloka Artisanal Kitchen',
            brandName: 'Ruchiloka Artisanal Kitchen',
            purchaseCost: 85.0,
            sellingPrice: 165.0,
            openingQuantity: 10,
            currentQuantity: 10,
            minimumStock: 5,
            criticalStock: 2,
            restockTarget: 15,
            reorderQuantity: 12,
            unitId: unitPcs.id,
            imageUrl: null,
            storageLocation: 'Display Chiller A1',
          },
          {
            name: 'Coorg Arabica Filter Roast',
            sku: 'RLK-0002',
            categoryId: catFood.id,
            subcategoryId: subBeverages?.id ?? null,
            subcategory: subBeverages?.name ?? 'Beverages',
            productType: 'Roasted Beans',
            companyName: 'Chikmagalur Estate Roasters',
            brandName: 'Chikmagalur Estate Roasters',
            purchaseCost: 620.0,
            sellingPrice: 0.0,
            openingQuantity: 8.5,
            currentQuantity: 8.5,
            minimumStock: 4,
            criticalStock: 1.5,
            restockTarget: 12,
            reorderQuantity: 10,
            unitId: unitKg.id,
            imageUrl: null,
            storageLocation: 'Dry Espresso Bar Rack',
          },
          {
            name: 'Farmhouse Whole Buffalo Milk',
            sku: 'RLK-0003',
            categoryId: catFood.id,
            subcategoryId: subDairy?.id ?? null,
            subcategory: subDairy?.name ?? 'Dairy',
            productType: 'Fresh Dairy',
            companyName: 'Sangareddy Creamery',
            brandName: 'Sangareddy Creamery',
            purchaseCost: 68.0,
            sellingPrice: 0.0,
            openingQuantity: 18,
            currentQuantity: 18,
            minimumStock: 10,
            criticalStock: 4,
            restockTarget: 25,
            reorderQuantity: 20,
            unitId: unitLitres.id,
            imageUrl: null,
            storageLocation: 'Walk-in Milk Cooler',
          },
          {
            name: 'Brioche Burger Buns',
            sku: 'RLK-0004',
            categoryId: catFood.id,
            subcategoryId: subBakery?.id ?? null,
            subcategory: subBakery?.name ?? 'Bakery',
            productType: 'Fresh Bakery',
            companyName: 'Hyderabad Artisan Bakehouse',
            brandName: 'Hyderabad Artisan Bakehouse',
            purchaseCost: 14.0,
            sellingPrice: 0.0,
            openingQuantity: 4,
            currentQuantity: 4,
            minimumStock: 6,
            criticalStock: 2,
            restockTarget: 24,
            reorderQuantity: 24,
            unitId: unitPcs.id,
            imageUrl: null,
            storageLocation: 'Bakery Shelf B2',
          },
          {
            name: 'Assam Orthodox Loose Tea',
            sku: 'RLK-0005',
            categoryId: catFood.id,
            subcategoryId: subBeverages?.id ?? null,
            subcategory: subBeverages?.name ?? 'Beverages',
            productType: 'Tea Leaves',
            companyName: 'Dibrugarh Tea Estates',
            brandName: 'Dibrugarh Tea Estates',
            purchaseCost: 480.0,
            sellingPrice: 0.0,
            openingQuantity: 3,
            currentQuantity: 3,
            minimumStock: 2,
            criticalStock: 1,
            restockTarget: 6,
            reorderQuantity: 5,
            unitId: unitKg.id,
            imageUrl: null,
            storageLocation: 'Beverage Dry Store',
          },
          {
            name: 'Double-Wall Kraft Coffee Cups (250ml)',
            sku: 'RLK-0006',
            categoryId: catNonFood.id,
            subcategoryId: subPack?.id ?? null,
            subcategory: subPack?.name ?? 'Packaging & Disposables',
            productType: 'Takeaway Packaging',
            companyName: 'GreenLeaf EcoPack',
            brandName: 'GreenLeaf EcoPack',
            purchaseCost: 165.0,
            sellingPrice: 0.0,
            openingQuantity: 0,
            currentQuantity: 0,
            minimumStock: 4,
            criticalStock: 1,
            restockTarget: 12,
            reorderQuantity: 10,
            unitId: unitPkts.id,
            imageUrl: null,
            storageLocation: 'Dispatch Counter Cabinet',
          },
        ];

        for (const item of starterItems) {
          const product = await db.inventoryProduct.create({
            data: {
              ...item,
              branchId: KUKATPALLY_BRANCH_ID,
              lastPurchasePrice: item.purchaseCost,
              averagePurchaseCost: item.purchaseCost,
              primarySupplierId: supplier.id,
              lastStockUpdatedAt: new Date(),
              createdById: anyActor?.id ?? null,
              lastEditedById: anyActor?.id ?? null,
            },
          });

          if (anyActor && hasModel(db, 'inventoryStockMovement', 'create')) {
            await db.inventoryStockMovement.create({
              data: {
                branchId: KUKATPALLY_BRANCH_ID,
                productId: product.id,
                productNameSnapshot: product.name,
                companyNameSnapshot: product.companyName,
                productNumberSnapshot: product.productNumber,
                movementType: StockMovementType.OPENING_STOCK,
                previousQuantity: 0,
                quantityChange: item.openingQuantity,
                finalQuantity: item.currentQuantity,
                unitCostAtTime: item.purchaseCost,
                reason: 'Initial opening inventory balance',
                employeeId: anyActor.id,
                employeeEmail: anyActor.email,
              },
            });
          }

          if (hasModel(db, 'inventoryAlert', 'create')) {
            if (item.currentQuantity === 0) {
              await db.inventoryAlert.create({
                data: {
                  branchId: KUKATPALLY_BRANCH_ID,
                  productId: product.id,
                  alertType: 'OUT_OF_STOCK',
                  thresholdValue: item.minimumStock,
                  currentQuantity: 0,
                  message: `${item.name} is completely out of stock (0 remaining). Reorder recommended: ${item.reorderQuantity}.`,
                  status: 'ACTIVE',
                },
              });
            } else if (item.currentQuantity <= item.minimumStock) {
              await db.inventoryAlert.create({
                data: {
                  branchId: KUKATPALLY_BRANCH_ID,
                  productId: product.id,
                  alertType:
                    item.currentQuantity <= item.criticalStock ? 'CRITICAL_STOCK' : 'LOW_STOCK',
                  thresholdValue: item.minimumStock,
                  currentQuantity: item.currentQuantity,
                  message: `Only ${item.currentQuantity} ${item.name} remaining. Minimum required: ${item.minimumStock}. Replenishment needed.`,
                  status: 'ACTIVE',
                },
              });
            }
          }
        }
      }
    }
  }
}
