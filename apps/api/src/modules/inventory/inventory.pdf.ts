import PDFDocument from 'pdfkit';
import { resolveAuthorizedBranchScope } from '../../lib/branchScope';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { listInventoryProducts } from './inventory.service';

function formatBranchLocationLabel(branch: { address?: string | null; locationLabel?: string | null }): string {
  return branch.locationLabel?.trim() || branch.address?.trim() || 'Hyderabad, Telangana';
}

// Note: pdfkit imports cleanly with external_node_modules + included_files afm data on Netlify.
function formatIstTimestamp(date: Date): string {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date) + ' IST'
  );
}

function formatHealthLabel(health: string): string {
  switch (health) {
    case 'HEALTHY':
      return 'Healthy';
    case 'LOW':
      return 'Low Stock';
    case 'CRITICAL':
      return 'Critical';
    case 'OUT_OF_STOCK':
      return 'Out of Stock';
    default:
      return health;
  }
}

export async function generateInventoryCatalogPdf(
  actor: AuthenticatedRequestUser,
  params: {
    branchId?: string;
    categoryId?: string;
    groupKind?: string;
    health?: string;
    search?: string;
    searchMode?: 'exact' | 'starts_with';
    startsWithLetter?: string;
    active?: 'all' | 'active' | 'archived';
    sort?: string;
  }
): Promise<{ buffer: Buffer; filename: string; branchName: string; count: number }> {
  // Enforce exact same RBAC + branch scope as /products endpoint
  const listRes = await listInventoryProducts(actor, {
    page: 1,
    pageSize: 100,
    branchId: params.branchId,
    categoryId: params.categoryId,
    groupKind: params.groupKind,
    health: params.health,
    search: params.search,
    searchMode: params.searchMode,
    startsWithLetter: params.startsWithLetter,
    active: params.active ?? 'active',
    sort: params.sort ?? 'name',
  });

  // Load up to 2000 items if paginated above 100
  let items = [...listRes.items];
  if (listRes.totalPages > 1) {
    for (let p = 2; p <= Math.min(listRes.totalPages, 20); p++) {
      const nextPage = await listInventoryProducts(actor, {
        page: p,
        pageSize: 100,
        branchId: params.branchId,
        categoryId: params.categoryId,
        groupKind: params.groupKind,
        health: params.health,
        search: params.search,
        searchMode: params.searchMode,
        startsWithLetter: params.startsWithLetter,
        active: params.active ?? 'active',
        sort: params.sort ?? 'name',
      });
      items = items.concat(nextPage.items);
    }
  }

  const branchInfo = await runWithRbacContext(actor, async (tx) => {
    const scope = await resolveBranchDisplayInfo(tx, actor, params.branchId);
    let categoryLabel = 'All Categories';
    if (params.groupKind === 'FOOD_BEVERAGES') categoryLabel = 'Food & Beverages';
    else if (params.groupKind === 'NON_FOOD') categoryLabel = 'Cleaning & Housekeeping';
    else if (params.categoryId) {
      const cat = await tx.inventoryCategory.findUnique({
        where: { id: params.categoryId },
        select: { name: true },
      });
      if (cat?.name) categoryLabel = cat.name;
    }
    return { ...scope, categoryLabel };
  });

  const now = new Date();
  const istStamp = formatIstTimestamp(now);
  const showBranchCol = branchInfo.isAllBranches;

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: 36,
    bufferPages: true,
    info: {
      Title: `Ruchiloka Café — Inventory Export (${branchInfo.branchName})`,
      Author: actor.email,
      Subject: `Inventory Snapshot — ${branchInfo.branchName}`,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageWidth = doc.page.width - 72; // 595.28 - 72 = 523.28

  const drawHeader = (isContinuation: boolean) => {
    // Warm cream banner
    doc.save();
    doc.rect(36, 36, pageWidth, isContinuation ? 48 : 82).fill('#FBF5E6');
    doc.rect(36, 36, pageWidth, isContinuation ? 48 : 82).strokeColor('#DFD1B8').lineWidth(0.75).stroke();

    doc.fillColor('#24160E').font('Helvetica-Bold').fontSize(isContinuation ? 13 : 17);
    doc.text('RUCHILOKA CAFÉ', 48, 46);

    doc.fillColor('#B46233').font('Helvetica-Bold').fontSize(9);
    doc.text(
      `INVENTORY CATALOGUE  •  ${branchInfo.branchName.toUpperCase()}`,
      48,
      isContinuation ? 63 : 66
    );

    if (!isContinuation) {
      doc.fillColor('#5C4333').font('Helvetica').fontSize(8.5);
      doc.text(branchInfo.locationText, 48, 81, { width: 300 });
      doc.text(`Category: ${branchInfo.categoryLabel}`, 48, 95, { width: 300 });
      if (params.search?.trim()) {
        doc.text(
          `Filter: "${params.search.trim()}" (${params.searchMode === 'starts_with' ? 'Starts With' : 'Exact Match'})`,
          48,
          106,
          { width: 300 }
        );
      } else if (params.startsWithLetter) {
        doc.text(`Filter: Starting with "${params.startsWithLetter.toUpperCase()}"`, 48, 106, {
          width: 300,
        });
      }

      doc.fillColor('#24160E').font('Helvetica-Bold').fontSize(8.5);
      doc.text(`Exported: ${istStamp}`, 355, 50, { width: 192, align: 'right' });
      doc.font('Helvetica').fillColor('#5C4333').fontSize(8.5);
      doc.text(`Items Listed: ${items.length}`, 355, 64, { width: 192, align: 'right' });
      doc.text(`Prepared by: ${actor.name || actor.email}`, 355, 78, { width: 192, align: 'right' });
    }
    doc.restore();
  };

  const columns = showBranchCol
    ? [
        { key: 'num', label: '#', width: 28, align: 'left' as const },
        { key: 'name', label: 'Product Name', width: 122, align: 'left' as const },
        { key: 'branch', label: 'Branch', width: 64, align: 'left' as const },
        { key: 'company', label: 'Company / Supplier', width: 92, align: 'left' as const },
        { key: 'category', label: 'Category', width: 76, align: 'left' as const },
        { key: 'qty', label: 'Qty & Unit', width: 58, align: 'right' as const },
        { key: 'status', label: 'Status', width: 47, align: 'center' as const },
        { key: 'min', label: 'Min', width: 36, align: 'right' as const },
      ]
    : [
        { key: 'num', label: '#', width: 32, align: 'left' as const },
        { key: 'name', label: 'Product Name', width: 145, align: 'left' as const },
        { key: 'company', label: 'Company / Supplier', width: 112, align: 'left' as const },
        { key: 'category', label: 'Category', width: 88, align: 'left' as const },
        { key: 'qty', label: 'Qty & Unit', width: 62, align: 'right' as const },
        { key: 'status', label: 'Status', width: 48, align: 'center' as const },
        { key: 'min', label: 'Min Stock', width: 36, align: 'right' as const },
      ];

  const drawTableHeader = (yPos: number): number => {
    doc.save();
    doc.rect(36, yPos, pageWidth, 22).fill('#24160E');
    doc.fillColor('#FEFBF3').font('Helvetica-Bold').fontSize(8);
    let x = 40;
    for (const col of columns) {
      doc.text(col.label, x, yPos + 7, { width: col.width - 4, align: col.align });
      x += col.width;
    }
    doc.restore();
    return yPos + 24;
  };

  drawHeader(false);
  let y = drawTableHeader(128);

  if (items.length === 0) {
    doc.save();
    doc.rect(36, y + 8, pageWidth, 64).fill('#FEFBF3').strokeColor('#DFD1B8').stroke();
    doc.fillColor('#24160E').font('Helvetica-Bold').fontSize(11);
    doc.text('No inventory items match the selected filters.', 36, y + 24, {
      width: pageWidth,
      align: 'center',
    });
    doc.fillColor('#7B5E48').font('Helvetica').fontSize(9);
    doc.text(
      `Branch: ${branchInfo.branchName}  •  Category: ${branchInfo.categoryLabel}`,
      36,
      y + 44,
      { width: pageWidth, align: 'center' }
    );
    doc.restore();
  } else {
    items.forEach((item, index) => {
      const rowHeight = 24;
      if (y + rowHeight > doc.page.height - 54) {
        doc.addPage();
        drawHeader(true);
        y = drawTableHeader(94);
      }

      if (index % 2 === 1) {
        doc.save();
        doc.rect(36, y, pageWidth, rowHeight).fill('#FAF3E6');
        doc.restore();
      }

      doc.save();
      doc
        .moveTo(36, y + rowHeight)
        .lineTo(36 + pageWidth, y + rowHeight)
        .strokeColor('#E9DCC8')
        .lineWidth(0.5)
        .stroke();

      const companyOrSupplier = item.primarySupplierName || item.companyName || '—';
      const categoryDisplay =
        item.subcategory ? `${item.categoryName} / ${item.subcategory}` : item.categoryName;
      const qtyDisplay =
        item.currentQuantity === null
          ? 'Hidden'
          : `${item.currentQuantity} ${item.unitAbbreviation}`;
      const minDisplay = `${item.minimumStock} ${item.unitAbbreviation}`;

      const rowValues: Record<string, string> = {
        num: `#${item.productNumber || index + 1}`,
        name: item.name,
        branch: item.branchName ?? branchInfo.branchName,
        company: companyOrSupplier,
        category: categoryDisplay,
        qty: qtyDisplay,
        status: formatHealthLabel(item.stockHealth),
        min: minDisplay,
      };

      doc.font('Helvetica').fontSize(8);
      let x = 40;
      for (const col of columns) {
        const val = rowValues[col.key] ?? '';
        if (col.key === 'status') {
          const color =
            item.stockHealth === 'OUT_OF_STOCK' || item.stockHealth === 'CRITICAL'
              ? '#9E2A2B'
              : item.stockHealth === 'LOW'
                ? '#B46233'
                : '#2E6F40';
          doc.fillColor(color).font('Helvetica-Bold');
        } else if (col.key === 'name') {
          doc.fillColor('#24160E').font('Helvetica-Bold');
        } else {
          doc.fillColor('#4A3325').font('Helvetica');
        }
        doc.text(val, x, y + 7, {
          width: col.width - 4,
          align: col.align,
          ellipsis: true,
          lineBreak: false,
        });
        x += col.width;
      }
      doc.restore();
      y += rowHeight;
    });
  }

  // Stamp page numbers on every buffered page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const footerY = doc.page.height - 32;
    doc.save();
    doc.fillColor('#7B5E48').font('Helvetica').fontSize(8);
    doc.text(
      `Ruchiloka Café Inventory Operations  •  ${branchInfo.branchName}  •  ${istStamp}`,
      36,
      footerY,
      { width: 340 }
    );
    doc.text(`Page ${i + 1} of ${range.count}`, 380, footerY, {
      width: pageWidth - 344,
      align: 'right',
    });
    doc.restore();
  }

  doc.end();
  const buffer = await finished;
  const slugSafe = branchInfo.branchName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const stamp = now.toISOString().slice(0, 10);

  return {
    buffer,
    filename: `ruchiloka-inventory-${slugSafe}-${stamp}.pdf`,
    branchName: branchInfo.branchName,
    count: items.length,
  };
}

async function resolveBranchDisplayInfo(
  tx: Parameters<Parameters<typeof runWithRbacContext>[1]>[0],
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<{ branchName: string; locationText: string; isAllBranches: boolean }> {
  const scope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  if (!scope.branchId) {
    return {
      branchName: 'All Branches (Kukatpally & Miyapur)',
      locationText: 'Combined Hyderabad Operations — Kukatpally & Miyapur',
      isAllBranches: true,
    };
  }
  const hasBranchModel =
    typeof (tx as { branch?: { findUnique?: unknown } }).branch?.findUnique === 'function';
  const branch = hasBranchModel
    ? await tx.branch.findUnique({ where: { id: scope.branchId } })
    : null;
  return {
    branchName: branch?.name ?? actor.staff?.branchName ?? 'Ruchiloka Branch',
    locationText: branch ? formatBranchLocationLabel(branch) : 'Hyderabad, Telangana',
    isAllBranches: false,
  };
}
