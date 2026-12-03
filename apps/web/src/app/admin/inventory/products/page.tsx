'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  Edit3,
  Eye,
  History,
  ImagePlus,
  Loader2,
  PlusSquare,
  RotateCcw,
  Search,
  Sliders,
  X,
} from 'lucide-react';
import {
  formatMoneyInr,
  formatStockQuantity,
  type InventoryBatchDto,
  type InventoryCategoryDto,
  type InventoryProductDto,
  type InventoryUnitDto,
  type StockMovementDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';
import { TraditionalFramedCard } from '@/components/brand/TraditionalOrnaments';

export default function InventoryProductsDirectoryPage() {
  const { user, pushToast } = useApp();

  const canCreate = canUser(user, 'inventory.create');
  const canEdit = canUser(user, 'inventory.edit');
  const canArchive = canUser(user, 'inventory.archive');
  const canAdjust = canUser(user, 'inventory.adjust');
  const canViewCost = canUser(user, 'inventory.cost.view');
  const canExport = canUser(user, 'inventory.reports.view');

  const [items, setItems] = useState<InventoryProductDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [units, setUnits] = useState<InventoryUnitDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [sort, setSort] = useState('name');

  // Column visibility menu
  const [colsOpen, setColsOpen] = useState(false);
  const [showCols, setShowCols] = useState({
    companyBrand: true,
    category: true,
    purchaseCost: true,
    sellingPrice: true,
    minStock: true,
    updatedAt: true,
  });

  // View / History Drawer
  const [inspectProduct, setInspectProduct] = useState<InventoryProductDto | null>(null);
  const [inspectDetail, setInspectDetail] = useState<{
    batches: InventoryBatchDto[];
    movements: StockMovementDto[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Direct Product Edit Drawer (Method B)
  const [editTarget, setEditTarget] = useState<InventoryProductDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editSku, setEditSku] = useState('');
  const [editCompany, setEditCompany] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editUnitId, setEditUnitId] = useState('');
  const [editSupplierId, setEditSupplierId] = useState('');
  const [editPurchaseCost, setEditPurchaseCost] = useState('0');
  const [editSellingPrice, setEditSellingPrice] = useState('0');
  const [editMinStock, setEditMinStock] = useState('5');
  const [editCritStock, setEditCritStock] = useState('2');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploadingEditImg, setUploadingEditImg] = useState(false);

  useEffect(() => {
    Promise.all([
      api.inventory.meta(),
      api.inventory.listSuppliers().catch(() => [] as SupplierDto[]),
    ])
      .then(([meta, supps]) => {
        setCategories(meta.categories);
        setUnits(meta.units);
        setSuppliers(supps);
      })
      .catch(() => undefined);
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.inventory.listProducts({
        page,
        pageSize: 20,
        search: search || undefined,
        categoryId: categoryId || undefined,
        health: healthFilter || undefined,
        active: activeFilter,
        sort,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      pushToast({
        title: 'Failed to load products',
        description: err instanceof Error ? err.message : 'Retry shortly.',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryId, healthFilter, activeFilter, sort, pushToast]);

  useEffect(() => {
    if (user) void loadProducts();
  }, [user, loadProducts]);

  const openInspectDrawer = async (p: InventoryProductDto) => {
    setInspectProduct(p);
    setLoadingDetail(true);
    try {
      const detail = await api.inventory.getProduct(p.id);
      setInspectDetail({ batches: detail.batches, movements: detail.movements });
    } catch (err) {
      pushToast({
        title: 'Could not load product history',
        description: err instanceof Error ? err.message : 'Check permissions.',
        tone: 'error',
      });
    } finally {
      setLoadingDetail(false);
    }
  };

  const openEditDrawer = (p: InventoryProductDto) => {
    setEditTarget(p);
    setEditName(p.name);
    setEditSku(p.sku);
    setEditCompany(p.companyName);
    setEditBrand(p.brandName);
    setEditCategoryId(p.categoryId);
    setEditUnitId(p.unitId);
    setEditSupplierId(p.primarySupplierId ?? '');
    setEditPurchaseCost(String(p.purchaseCost ?? 0));
    setEditSellingPrice(String(p.sellingPrice));
    setEditMinStock(String(p.minimumStock));
    setEditCritStock(String(p.criticalStock));
    setEditImageUrl(p.imageUrl ?? '');
    setEditDesc(p.description ?? '');
  };

  const handleUploadEditImg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingEditImg(true);
    try {
      const res = await api.inventory.uploadProductImage(file);
      setEditImageUrl(res.imageUrl);
      pushToast({ title: 'Image uploaded', tone: 'accent' });
    } catch (err) {
      pushToast({
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'Try URL instead.',
        tone: 'error',
      });
    } finally {
      setUploadingEditImg(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const payload: Record<string, unknown> = {
        name: editName.trim(),
        sku: editSku.trim().toUpperCase(),
        companyName: editCompany.trim(),
        brandName: editBrand.trim(),
        categoryId: editCategoryId,
        unitId: editUnitId,
        primarySupplierId: editSupplierId || null,
        sellingPrice: Number(editSellingPrice),
        minimumStock: Number(editMinStock),
        criticalStock: Number(editCritStock),
        imageUrl: editImageUrl.trim() || null,
        description: editDesc.trim() || null,
        expectedVersion: editTarget.version,
      };
      if (canViewCost) {
        payload.purchaseCost = Number(editPurchaseCost);
      }

      await api.inventory.updateProduct(editTarget.id, payload);
      pushToast({ title: `Updated ${editName.trim()}`, tone: 'accent' });
      setEditTarget(null);
      await loadProducts();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save metadata.',
        tone: 'error',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleArchiveToggle = async (p: InventoryProductDto) => {
    const actionLabel = p.isActive ? 'Archive' : 'Restore';
    if (!window.confirm(`${actionLabel} product "${p.name}" (${p.sku})?`)) return;
    try {
      await api.inventory.archiveProduct(p.id, !p.isActive);
      pushToast({
        title: p.isActive ? 'Product archived' : 'Product restored',
        description: p.name,
        tone: 'info',
      });
      await loadProducts();
    } catch (err) {
      pushToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to change status.',
        tone: 'error',
      });
    }
  };

  return (
    <AdminShell
      title="Inventory Product Catalog"
      subtitle="Search, inspect, directly edit product details (Method B), view batch history, and export real-time catalog sheets."
      breadcrumbs={[
        { label: 'Admin', href: '/admin/dashboard' },
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'All Products' },
      ]}
      requiredPermission="inventory.view"
      actions={
        <>
          {canAdjust && (
            <Link
              href="/admin/inventory"
              className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-4 py-2 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
            >
              <Sliders className="h-3.5 w-3.5 text-cognac" />
              <span>Quick Stock (+/-)</span>
            </Link>
          )}
          {canExport && (
            <a
              href={api.inventory.getReportExportUrl({ type: 'current_inventory', format: 'xlsx' })}
              className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-4 py-2 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-cognac" />
              <span>Export XLSX</span>
            </a>
          )}
          {canCreate && (
            <Link
              href="/admin/inventory/products/new"
              className="inline-flex items-center gap-2 rounded-full bg-coffee px-5 py-2 text-xs font-semibold uppercase tracking-wider text-cream hover:bg-dark-brown transition-colors"
            >
              <PlusSquare className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </Link>
          )}
        </>
      }
    >
      {/* Filters & Controls */}
      <TraditionalFramedCard className="p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-12 items-center">
          <div className="md:col-span-4 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-coffee-soft" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Name, SKU, barcode, company, brand…"
              className="w-full rounded-xl border border-beige-border bg-cream/70 pl-10 pr-4 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-beige-border bg-cream/70 px-3 py-2.5 text-xs text-dark-brown"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={healthFilter}
              onChange={(e) => {
                setHealthFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-beige-border bg-cream/70 px-3 py-2.5 text-xs text-dark-brown"
            >
              <option value="">All Stock States</option>
              <option value="HEALTHY">Healthy</option>
              <option value="LOW">Low Stock</option>
              <option value="CRITICAL">Critical</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value as 'active' | 'archived' | 'all');
                setPage(1);
              }}
              className="w-full rounded-xl border border-beige-border bg-cream/70 px-3 py-2.5 text-xs text-dark-brown"
            >
              <option value="active">Active Items</option>
              <option value="archived">Archived Only</option>
              <option value="all">All Statuses</option>
            </select>
          </div>

          <div className="md:col-span-2 flex gap-2 relative">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="Sort products"
              className="flex-1 rounded-xl border border-beige-border bg-cream/70 px-3 py-2.5 text-xs text-dark-brown"
            >
              <option value="name">Sort: Name</option>
              <option value="sku">Sort: SKU</option>
              <option value="stock_asc">Stock: Low → High</option>
              <option value="stock_desc">Stock: High → Low</option>
              <option value="updated">Recently Updated</option>
            </select>

            <button
              type="button"
              onClick={() => setColsOpen((v) => !v)}
              title="Toggle columns"
              className="inline-flex items-center justify-center rounded-xl border border-beige-border bg-cream px-2.5 text-coffee hover:border-cognac"
            >
              <Columns className="h-4 w-4" />
            </button>

            {colsOpen && (
              <div className="absolute right-0 top-full mt-2 w-52 rounded-2xl border border-beige-dark bg-ivory p-3 shadow-modal z-30 space-y-2 text-xs">
                <p className="font-mono text-[10px] uppercase tracking-wider text-coffee-soft">
                  Column Visibility
                </p>
                {Object.entries({
                  companyBrand: 'Company & Brand',
                  category: 'Category',
                  purchaseCost: 'Purchase Cost',
                  sellingPrice: 'Selling Price',
                  minStock: 'Minimum Stock',
                  updatedAt: 'Last Updated',
                }).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCols[key as keyof typeof showCols]}
                      onChange={(e) =>
                        setShowCols((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="rounded border-beige-dark text-cognac"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </TraditionalFramedCard>

      {/* Product Table */}
      <TraditionalFramedCard className="overflow-hidden">
        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-cognac" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="font-serif text-2xl text-dark-brown">No Products Match Your Filters</p>
            <p className="text-xs text-coffee-muted">
              Try clearing search or filter dropdowns.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-beige-soft/90 border-b border-beige-border text-[10px] font-mono uppercase tracking-wider text-coffee">
                <tr>
                  <th className="py-3.5 px-4">Product &amp; SKU</th>
                  {showCols.companyBrand && <th className="py-3.5 px-3">Company &amp; Brand</th>}
                  {showCols.category && <th className="py-3.5 px-3">Category</th>}
                  {canViewCost && showCols.purchaseCost && (
                    <th className="py-3.5 px-3 text-right">Cost Price</th>
                  )}
                  {showCols.sellingPrice && <th className="py-3.5 px-3 text-right">Sell Price</th>}
                  <th className="py-3.5 px-3 text-right">Stock Qty</th>
                  {showCols.minStock && <th className="py-3.5 px-3 text-right">Min</th>}
                  <th className="py-3.5 px-3">Status</th>
                  {showCols.updatedAt && <th className="py-3.5 px-3">Updated</th>}
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-border/60">
                {items.map((p) => (
                  <tr key={p.id} className="hover:bg-beige-soft/45 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-beige-border bg-beige flex items-center justify-center">
                          {p.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <span className="font-serif text-sm font-bold text-coffee">
                              {p.name.slice(0, 1)}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-sm text-dark-brown truncate max-w-[200px]">
                            {p.name}
                          </p>
                          <p className="font-mono text-[10px] text-coffee-soft">{p.sku}</p>
                        </div>
                      </div>
                    </td>
                    {showCols.companyBrand && (
                      <td className="py-3 px-3">
                        <p className="font-medium text-dark-brown">{p.companyName}</p>
                        <p className="text-[11px] text-coffee-soft">{p.brandName}</p>
                      </td>
                    )}
                    {showCols.category && (
                      <td className="py-3 px-3 text-coffee-muted">{p.categoryName}</td>
                    )}
                    {canViewCost && showCols.purchaseCost && (
                      <td className="py-3 px-3 text-right font-mono text-coffee">
                        {p.purchaseCost !== null ? formatMoneyInr(p.purchaseCost) : '—'}
                      </td>
                    )}
                    {showCols.sellingPrice && (
                      <td className="py-3 px-3 text-right font-mono text-dark-brown">
                        {formatMoneyInr(p.sellingPrice)}
                      </td>
                    )}
                    <td className="py-3 px-3 text-right font-mono font-bold text-dark-brown">
                      {p.currentQuantity !== null
                        ? formatStockQuantity(p.currentQuantity, p.unitAbbreviation)
                        : '—'}
                    </td>
                    {showCols.minStock && (
                      <td className="py-3 px-3 text-right font-mono text-coffee-soft">
                        {formatStockQuantity(p.minimumStock, p.unitAbbreviation)}
                      </td>
                    )}
                    <td className="py-3 px-3">
                      <StockHealthBadge health={p.stockHealth} />
                    </td>
                    {showCols.updatedAt && (
                      <td className="py-3 px-3 font-mono text-[10px] text-coffee-soft">
                        {new Date(p.updatedAt).toLocaleDateString()}
                      </td>
                    )}
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void openInspectDrawer(p)}
                          title="View Details & History"
                          className="rounded-lg border border-beige-border bg-cream p-1.5 text-coffee hover:border-cognac hover:text-cognac"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditDrawer(p)}
                            title="Edit Product Metadata"
                            className="rounded-lg border border-beige-border bg-cream p-1.5 text-coffee hover:border-cognac hover:text-cognac"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canArchive && (
                          <button
                            type="button"
                            onClick={() => void handleArchiveToggle(p)}
                            title={p.isActive ? 'Archive Product' : 'Restore Product'}
                            className="rounded-lg border border-beige-border bg-cream p-1.5 text-coffee hover:border-cognac hover:text-cognac"
                          >
                            {p.isActive ? (
                              <Archive className="h-3.5 w-3.5" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-beige-border/75 bg-cream/60 px-5 py-3 text-xs text-coffee-muted">
          <span>
            Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} products)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-full border border-beige-border bg-ivory px-3 py-1 disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-full border border-beige-border bg-ivory px-3 py-1 disabled:opacity-45"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </TraditionalFramedCard>

      {/* Drawer 1: Direct Product Metadata Editor (Method B — Never touches quantity) */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex justify-end bg-dark-brown/45 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-ivory h-full overflow-y-auto shadow-modal border-l border-beige-dark p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-beige-border pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-cognac">
                  Direct Product Editing · Metadata Only
                </p>
                <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                  {editTarget.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-full p-2 text-coffee hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold uppercase tracking-wider text-coffee">
                  Product Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    SKU
                  </label>
                  <input
                    type="text"
                    required
                    value={editSku}
                    onChange={(e) => setEditSku(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 font-mono text-sm uppercase text-dark-brown"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Category
                  </label>
                  <select
                    value={editCategoryId}
                    onChange={(e) => setEditCategoryId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-sm text-dark-brown"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Company Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editCompany}
                    onChange={(e) => setEditCompany(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-sm text-dark-brown"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Brand Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editBrand}
                    onChange={(e) => setEditBrand(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-sm text-dark-brown"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {canViewCost && (
                  <div>
                    <label className="block font-semibold uppercase tracking-wider text-coffee">
                      Purchase Price (INR)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editPurchaseCost}
                      onChange={(e) => setEditPurchaseCost(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 font-mono text-sm text-dark-brown"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Selling Price (INR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editSellingPrice}
                    onChange={(e) => setEditSellingPrice(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 font-mono text-sm text-dark-brown"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Unit
                  </label>
                  <select
                    value={editUnitId}
                    onChange={(e) => setEditUnitId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-2.5 py-2 text-xs text-dark-brown"
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.abbreviation})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Min Stock
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={editMinStock}
                    onChange={(e) => setEditMinStock(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 font-mono text-sm text-dark-brown"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-coffee">
                    Critical
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={editCritStock}
                    onChange={(e) => setEditCritStock(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 font-mono text-sm text-dark-brown"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider text-coffee">
                  Primary Supplier
                </label>
                <select
                  value={editSupplierId}
                  onChange={(e) => setEditSupplierId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-sm text-dark-brown"
                >
                  <option value="">None assigned</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.company}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider text-coffee">
                  Product Image
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    className="flex-1 rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs text-dark-brown"
                  />
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded-xl border border-beige-dark bg-beige-soft px-3 py-2 font-semibold">
                    {uploadingEditImg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5 text-cognac" />}
                    <span>Upload</span>
                    <input type="file" accept="image/*" onChange={handleUploadEditImg} className="hidden" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider text-coffee">
                  Notes / Description
                </label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-sm text-dark-brown"
                />
              </div>

              <div className="rounded-xl bg-beige-soft/75 border border-beige-border p-3 text-[11px] text-coffee-muted">
                Note: Live quantity ({editTarget.currentQuantity} {editTarget.unitAbbreviation}) is
                isolated from metadata edits to preserve stock ledger integrity.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-full border border-beige-dark px-5 py-2.5 font-semibold uppercase tracking-wider text-coffee"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 font-semibold uppercase tracking-wider text-cream hover:bg-coffee"
                >
                  {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Metadata Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Drawer 2: Product Detail, Batches & Movement Timeline */}
      {inspectProduct && (
        <div className="fixed inset-0 z-50 flex justify-end bg-dark-brown/45 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-ivory h-full overflow-y-auto shadow-modal border-l border-beige-dark p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-beige-border pb-4">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-cognac">
                  {inspectProduct.sku} · {inspectProduct.categoryName}
                </span>
                <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                  {inspectProduct.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className="rounded-full p-2 text-coffee hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl border border-beige-border bg-cream/70 p-3">
                <p className="text-coffee-soft font-mono text-[10px] uppercase">Current Stock</p>
                <p className="mt-1 font-serif text-xl font-bold text-dark-brown">
                  {inspectProduct.currentQuantity !== null
                    ? formatStockQuantity(inspectProduct.currentQuantity, inspectProduct.unitAbbreviation)
                    : 'Restricted'}
                </p>
              </div>
              <div className="rounded-2xl border border-beige-border bg-cream/70 p-3">
                <p className="text-coffee-soft font-mono text-[10px] uppercase">Company / Brand</p>
                <p className="mt-1 font-medium text-dark-brown">{inspectProduct.companyName}</p>
                <p className="text-[11px] text-coffee-muted">{inspectProduct.brandName}</p>
              </div>
              {canViewCost && inspectProduct.inventoryValuation !== null && (
                <div className="rounded-2xl border border-beige-border bg-cream/70 p-3">
                  <p className="text-coffee-soft font-mono text-[10px] uppercase">Stock Value</p>
                  <p className="mt-1 font-mono text-base font-bold text-dark-brown">
                    {formatMoneyInr(inspectProduct.inventoryValuation)}
                  </p>
                </div>
              )}
            </div>

            {loadingDetail ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-cognac" />
              </div>
            ) : (
              inspectDetail && (
                <>
                  {inspectDetail.batches.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="font-serif text-lg font-semibold text-dark-brown">
                        Active Batches &amp; Expiry
                      </h3>
                      <div className="space-y-2">
                        {inspectDetail.batches.map((b) => (
                          <div
                            key={b.id}
                            className="rounded-xl border border-beige-border bg-cream/60 p-3 text-xs flex justify-between items-center"
                          >
                            <div>
                              <p className="font-mono font-semibold text-dark-brown">
                                Batch: {b.batchNumber || 'Standard'}
                              </p>
                              <p className="text-coffee-muted">
                                Expiry: {b.expiryDate ? b.expiryDate.slice(0, 10) : 'No expiry'}
                              </p>
                            </div>
                            <span className="font-mono font-bold text-coffee">
                              {b.quantityRemaining} remaining
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4 text-cognac" />
                      <h3 className="font-serif text-lg font-semibold text-dark-brown">
                        Immutable Movement History
                      </h3>
                    </div>
                    {inspectDetail.movements.length === 0 ? (
                      <p className="text-xs text-coffee-muted">No stock movements recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {inspectDetail.movements.map((m) => (
                          <div
                            key={m.id}
                            className="rounded-xl border border-beige-border/75 bg-cream/60 p-3 text-xs"
                          >
                            <div className="flex justify-between font-medium">
                              <span className="text-dark-brown">{m.reason}</span>
                              <span
                                className={`font-mono font-bold ${
                                  m.quantityChange >= 0 ? 'text-[#2F5839]' : 'text-[#963C1A]'
                                }`}
                              >
                                {m.quantityChange >= 0 ? `+${m.quantityChange}` : m.quantityChange}{' '}
                                {m.unitAbbreviation}
                              </span>
                            </div>
                            <p className="mt-1 text-coffee-muted">
                              {m.previousQuantity} → {m.finalQuantity} {m.unitAbbreviation} ({m.movementType})
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-coffee-soft">
                              {m.employeeEmail} · {new Date(m.createdAt).toLocaleString()}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
