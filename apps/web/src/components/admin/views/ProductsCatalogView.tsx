'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ClipboardCheck,
  Download,
  Edit3,
  FolderKanban,
  History,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
} from 'lucide-react';
import {
  formatMoneyInr,
  formatStockQuantity,
  type AdjustmentReasonDto,
  type InventoryCategoryDto,
  type InventoryProductDto,
  type InventoryUnitDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { emitInventoryChanged } from '@/lib/inventorySync';
import { AdminShell } from '@/components/admin/AdminShell';
import { getStockHealthStyle, StockHealthBadge } from '@/components/admin/StockHealthBadge';
import {
  CategoryManagerDrawer,
  EveningCountModal,
  ProductDetailDrawer,
  ProductFormModal,
  StockAdjustModal,
} from './ProductModals';

const ALPHABET_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function ProductsCatalogView({ openNewByDefault = false }: { openNewByDefault?: boolean }) {
  const { user, pushToast, effectiveBranchId, activeBranchScope } = useApp();

  const canCreate = canUser(user, 'inventory.create');
  const canEdit = canUser(user, 'inventory.edit');
  const canAdjust = canUser(user, 'inventory.adjust');
  const canArchive = canUser(user, 'inventory.archive');
  const canSeeCosts = canUser(user, 'inventory.cost.view');
  const canHistory = canUser(user, 'inventory.history.view');
  const canPurchase = canUser(user, 'inventory.purchases.manage');
  const isWaiterView =
    Boolean(user?.staff?.roleSlug === 'waiter') &&
    !user?.staff?.isSuperAdmin &&
    !canAdjust &&
    !canCreate &&
    !canEdit;

  const [products, setProducts] = useState<InventoryProductDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [units, setUnits] = useState<InventoryUnitDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [reasons, setReasons] = useState<AdjustmentReasonDto[]>([]);

  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState<'exact' | 'starts_with'>('exact');
  const [startsWithLetter, setStartsWithLetter] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [selectedPrimaryCatId, setSelectedPrimaryCatId] = useState('');
  const [selectedSubCatId, setSelectedSubCatId] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState<'active' | 'archived' | 'all'>('active');

  const [adjustModal, setAdjustModal] = useState<{
    product: InventoryProductDto;
    mode: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT';
  } | null>(null);
  const [formModal, setFormModal] = useState<{
    open: boolean;
    product: InventoryProductDto | null;
  }>({ open: openNewByDefault && canCreate, product: null });
  const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false);
  const [eveningCountOpen, setEveningCountOpen] = useState(false);
  const [historyProductId, setHistoryProductId] = useState<string | null>(null);
  const [runwayDays, setRunwayDays] = useState<Record<string, number | null>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qHealth = sp.get('health');
    const qCat = sp.get('categoryId');
    const qSub = sp.get('subcategoryId');
    const qSearch = sp.get('search');
    const qNew = sp.get('new');
    const qCount = sp.get('quickCount');
    if (qHealth) setHealthFilter(qHealth);
    if (qCat) setSelectedPrimaryCatId(qCat);
    if (qSub) setSelectedSubCatId(qSub);
    if (qSearch) setSearch(qSearch);
    if (qNew === '1' && canCreate) setFormModal({ open: true, product: null });
    if (qCount === '1' && canAdjust && !isWaiterView) setEveningCountOpen(true);
  }, [canCreate, canAdjust, isWaiterView]);

  // If a subcategory ID was navigated via ?categoryId= or ?subcategoryId=, sync primary + subcategory pills cleanly
  useEffect(() => {
    if (categories.length === 0) return;
    if (selectedSubCatId && !selectedPrimaryCatId) {
      const sub = categories.find((c) => c.id === selectedSubCatId);
      if (sub?.parentId) setSelectedPrimaryCatId(sub.parentId);
    } else if (selectedPrimaryCatId) {
      const cat = categories.find((c) => c.id === selectedPrimaryCatId);
      if (cat?.parentId) {
        setSelectedPrimaryCatId(cat.parentId);
        setSelectedSubCatId(cat.id);
      }
    }
  }, [categories, selectedPrimaryCatId, selectedSubCatId]);

  const loadMetaAndSupport = useCallback(async () => {
    try {
      const [metaRes, reasonsRes] = await Promise.all([
        api.inventory.meta(true),
        api.inventory.listReasons().catch(() => []),
      ]);
      setCategories(metaRes.categories);
      setUnits(metaRes.units);
      setReasons(reasonsRes);

      if (canUser(user, 'inventory.suppliers.view')) {
        const supList = await api.inventory.listSuppliers(effectiveBranchId).catch(() => []);
        setSuppliers(supList);
      }
      if (!isWaiterView && canUser(user, 'inventory.view')) {
        api.inventory
          .overview(effectiveBranchId)
          .then((ov) => setRunwayDays(ov.productRunwayDays ?? {}))
          .catch(() => {});
      }
    } catch {
      // ignore optional load errors
    }
  }, [user, isWaiterView, effectiveBranchId]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.inventory.listProducts({
        page,
        pageSize: 30,
        branchId: effectiveBranchId,
        search: search.trim() || undefined,
        searchMode,
        startsWithLetter: startsWithLetter || undefined,
        categoryId: selectedPrimaryCatId || undefined,
        subcategoryId: selectedSubCatId || undefined,
        health: healthFilter || undefined,
        active: isWaiterView ? 'active' : activeFilter,
        sort: 'number',
      });
      setProducts(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load products',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [
    page,
    effectiveBranchId,
    search,
    searchMode,
    startsWithLetter,
    selectedPrimaryCatId,
    selectedSubCatId,
    healthFilter,
    activeFilter,
    isWaiterView,
    pushToast,
  ]);

  useEffect(() => {
    void loadMetaAndSupport();
  }, [loadMetaAndSupport]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProducts();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadProducts]);

  const primaryCategories = useMemo(
    () => categories.filter((c) => !c.parentId && c.isActive),
    [categories]
  );

  const visibleSubcategories = useMemo(() => {
    if (!selectedPrimaryCatId) return [];
    return categories.filter((c) => c.parentId === selectedPrimaryCatId && c.isActive);
  }, [categories, selectedPrimaryCatId]);

  const handleToggleArchive = async (p: InventoryProductDto) => {
    try {
      await api.inventory.archiveProduct(p.id, !p.isActive);
      pushToast({
        title: p.isActive ? `Archived "${p.name}".` : `Restored "${p.name}".`,
        tone: 'accent',
      });
      emitInventoryChanged('product-archive');
      await loadProducts();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Action failed', tone: 'error' });
    }
  };

  const handleRefreshAll = async () => {
    await Promise.all([loadMetaAndSupport(), loadProducts()]);
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const pdfUrl = api.inventory.getProductsPdfUrl({
        branchId: effectiveBranchId,
        search: search.trim() || undefined,
        searchMode,
        startsWithLetter: startsWithLetter || undefined,
        categoryId: selectedSubCatId || selectedPrimaryCatId || undefined,
        health: healthFilter || undefined,
        active: isWaiterView ? 'active' : activeFilter,
        sort: 'name',
      });
      const res = await fetch(pdfUrl, { credentials: 'include' });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const fileMatch = /filename="([^"]+)"/i.exec(cd);
      const filename = fileMatch?.[1] || `ruchiloka-inventory-${new Date().toISOString().slice(0, 10)}.pdf`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      pushToast({ title: 'Inventory PDF downloaded', tone: 'accent' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to generate inventory PDF',
        tone: 'error',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <AdminShell
      title={isWaiterView ? 'Menu & Item Availability' : 'All Products'}
      subtitle={
        isWaiterView
          ? 'Live kitchen availability so floor staff know immediately what is available, running low, or out of stock.'
          : 'Clean tabular view of every product with instant health highlighting and one-click + / - quantity control.'
      }
      requiredPermission="inventory.view"
      breadcrumbs={[{ label: isWaiterView ? 'Menu Availability' : 'All Products' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/90 px-4 py-2 text-xs font-semibold text-dark-brown hover:border-cognac transition-colors disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>{downloadingPdf ? 'Preparing PDF…' : 'Download Inventory PDF'}</span>
          </button>
          {!isWaiterView && (
            <>
              {canAdjust && (
                <button
                  type="button"
                  onClick={() => setEveningCountOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#B6D0BD] bg-[#F4FAF5] px-4 py-2 text-xs font-semibold text-[#2B5838] hover:border-[#3F6A4A] transition-colors"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  <span>60-sec shelf count</span>
                </button>
              )}
              {(canCreate || canEdit) && (
                <button
                  type="button"
                  onClick={() => setCategoryDrawerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
                >
                  <FolderKanban className="h-3.5 w-3.5 text-cognac" />
                  <span>Manage categories</span>
                </button>
              )}
              {canPurchase && (
                <Link
                  href="/admin/purchases"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
                >
                  <ShoppingCart className="h-3.5 w-3.5 text-cognac" />
                  <span>Purchase List</span>
                </Link>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setFormModal({ open: true, product: null })}
                  className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee shadow-xs transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Product</span>
                </button>
              )}
            </>
          )}
        </div>
      }
    >
      {/* Category & Subcategory Strip */}
      <div className="rounded-3xl glass-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedPrimaryCatId('');
              setSelectedSubCatId('');
              setPage(1);
            }}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
              !selectedPrimaryCatId
                ? 'bg-dark-brown text-cream shadow-xs'
                : 'border border-[#DECDB6] bg-white/75 text-coffee hover:border-cognac'
            }`}
          >
            All Categories
          </button>
          {primaryCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSelectedPrimaryCatId(cat.id);
                setSelectedSubCatId('');
                setPage(1);
              }}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                selectedPrimaryCatId === cat.id
                  ? 'bg-dark-brown text-cream shadow-xs'
                  : 'border border-[#DECDB6] bg-white/75 text-coffee hover:border-cognac'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {visibleSubcategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#DECDB6]/60">
            <span className="text-[11px] font-medium text-coffee-muted mr-1">Type:</span>
            <button
              type="button"
              onClick={() => {
                setSelectedSubCatId('');
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                !selectedSubCatId
                  ? 'bg-cognac text-white'
                  : 'bg-cream/80 text-coffee hover:bg-beige'
              }`}
            >
              All
            </button>
            {visibleSubcategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => {
                  setSelectedSubCatId(sub.id);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                  selectedSubCatId === sub.id
                    ? 'bg-cognac text-white'
                    : 'bg-cream/80 text-coffee hover:bg-beige'
                }`}
              >
                {sub.name}
              </button>
            ))}
          </div>
        )}

        {/* Search, Search Mode & Health Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
          <div className="sm:col-span-6 space-y-1.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-coffee-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder={
                    searchMode === 'exact'
                      ? 'Exact product name (e.g. Milk returns only Milk), SKU, or #1 ID...'
                      : 'Products starting with prefix (e.g. Mi returns Milk, Milkshake)...'
                  }
                  className="w-full rounded-2xl border border-[#DECDB6] bg-white/90 pl-10 pr-4 py-2.5 text-sm text-dark-brown placeholder:text-coffee-soft focus:border-cognac focus:outline-none"
                />
              </div>
              <div
                role="group"
                aria-label="Product search matching mode"
                className="inline-flex shrink-0 items-center rounded-2xl border border-[#DECDB6] bg-white/90 p-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('exact');
                    setPage(1);
                  }}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    searchMode === 'exact'
                      ? 'bg-dark-brown text-cream'
                      : 'text-coffee hover:bg-beige-soft'
                  }`}
                >
                  Exact Name
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('starts_with');
                    setPage(1);
                  }}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    searchMode === 'starts_with'
                      ? 'bg-dark-brown text-cream'
                      : 'text-coffee hover:bg-beige-soft'
                  }`}
                >
                  Starts With
                </button>
              </div>
            </div>
          </div>

          <div className="sm:col-span-3">
            <select
              aria-label="Filter by stock health"
              value={healthFilter}
              onChange={(e) => {
                setHealthFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-2xl border border-[#DECDB6] bg-white/90 px-3.5 py-2.5 text-xs font-medium text-dark-brown focus:border-cognac focus:outline-none"
            >
              <option value="">All shelf levels</option>
              <option value="OUT_OF_STOCK">Finished</option>
              <option value="CRITICAL">Almost finished</option>
              <option value="LOW">Getting low</option>
              <option value="HEALTHY">Well stocked</option>
            </select>
          </div>

          {!isWaiterView && (
            <div className="sm:col-span-3">
              <select
                aria-label="Filter active or archived"
                value={activeFilter}
                onChange={(e) => {
                  setActiveFilter(e.target.value as 'active' | 'archived' | 'all');
                  setPage(1);
                }}
                className="w-full rounded-2xl border border-[#DECDB6] bg-white/90 px-3.5 py-2.5 text-xs font-medium text-dark-brown focus:border-cognac focus:outline-none"
              >
                <option value="active">Active Products ({total})</option>
                <option value="archived">Archived Only</option>
                <option value="all">All (Active + Archived)</option>
              </select>
            </div>
          )}
        </div>

        {/* Alphabetical A-Z Filter Strip */}
        <div className="flex flex-wrap items-center gap-1 pt-1">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-coffee-muted">
            Starts with:
          </span>
          <button
            type="button"
            onClick={() => {
              setStartsWithLetter('');
              setPage(1);
            }}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
              startsWithLetter === ''
                ? 'bg-dark-brown text-cream'
                : 'bg-white/75 border border-[#DECDB6]/70 text-coffee hover:border-cognac'
            }`}
          >
            All
          </button>
          {ALPHABET_LETTERS.map((letter) => (
            <button
              key={letter}
              type="button"
              onClick={() => {
                setStartsWithLetter(startsWithLetter === letter ? '' : letter);
                setPage(1);
              }}
              className={`min-w-[26px] rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors ${
                startsWithLetter === letter
                  ? 'bg-cognac text-white'
                  : 'bg-white/75 border border-[#DECDB6]/70 text-coffee hover:border-cognac'
              }`}
            >
              {letter}
            </button>
          ))}
          {(search || startsWithLetter || selectedPrimaryCatId || selectedSubCatId || healthFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStartsWithLetter('');
                setSelectedPrimaryCatId('');
                setSelectedSubCatId('');
                setHealthFilter('');
                setPage(1);
              }}
              className="ml-auto rounded-lg border border-[#DECDB6] bg-white px-2.5 py-1 text-[11px] font-semibold text-cognac hover:bg-beige-soft"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Product Rows (Zero Images, Full-Row Health Highlighting) */}
      <div className="rounded-3xl glass-panel overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-coffee-muted">Loading kitchen inventory…</div>
        ) : products.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="font-serif text-xl text-dark-brown">No products match your filter</p>
            <p className="text-xs text-coffee-muted">
              Try clearing your search or category filter, or add a new item in a few seconds.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Clean Tabular List */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DECDB6]/80 bg-[#F7F0DF]/75 text-xs font-semibold text-coffee-muted">
                    <th className="py-3.5 px-4">#</th>
                    <th className="py-3.5 px-4">Brand</th>
                    <th className="py-3.5 px-4">Item</th>
                    {(!isWaiterView || products.some((p) => p.currentQuantity !== null)) && (
                      <th className="py-3.5 px-4 text-right">On shelf</th>
                    )}
                    {!isWaiterView && <th className="py-3.5 px-4 text-right">Min keep</th>}
                    <th className="py-3.5 px-4">Status</th>
                    {!isWaiterView && canSeeCosts && (
                      <th className="py-3.5 px-4 text-right">Unit cost</th>
                    )}
                    {!isWaiterView && <th className="py-3.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/65 text-sm">
                  {products.map((p) => {
                    const style = getStockHealthStyle(p.stockHealth);
                    const estDays = runwayDays[p.id];
                    return (
                      <tr key={p.id} className={`transition-colors ${style.rowClass}`}>
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-coffee-muted whitespace-nowrap">
                          #{p.productNumber}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-coffee">{p.companyName}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-dark-brown">{p.name}</div>
                          <div className="text-xs text-coffee-muted">
                            {p.categoryName}
                            {p.subcategory ? ` · ${p.subcategory}` : ''}
                            {user?.staff?.isSuperAdmin && activeBranchScope === 'ALL' && p.branchName && (
                              <span className="ml-2 inline-flex rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-2 py-0.5 text-[10px] font-semibold text-cognac">
                                {p.branchName}
                              </span>
                            )}
                            {!isWaiterView &&
                              estDays !== null &&
                              estDays !== undefined &&
                              (p.currentQuantity ?? 0) > 0 && (
                                <span className="ml-2 inline-flex rounded-full bg-white/80 border border-[#DECDB6]/70 px-2 py-0.5 text-[11px] font-medium text-coffee">
                                  ~{estDays}d left
                                </span>
                              )}
                            {!p.isActive && (
                              <span className="ml-2 rounded bg-beige px-1.5 py-0.5 text-[10px] font-semibold">
                                Archived
                              </span>
                            )}
                          </div>
                        </td>
                        {(!isWaiterView || p.currentQuantity !== null) && (
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {canAdjust && !isWaiterView ? (
                              <button
                                type="button"
                                onClick={() => setAdjustModal({ product: p, mode: 'SET_EXACT' })}
                                className={`font-mono text-sm tabular-nums underline decoration-dotted underline-offset-4 ${style.qtyTextClass}`}
                                title="Click to count shelf / set exact stock"
                              >
                                {p.currentQuantity !== null
                                  ? formatStockQuantity(p.currentQuantity, p.unitAbbreviation)
                                  : 'Hidden'}
                              </button>
                            ) : (
                              <span className={`font-mono text-sm tabular-nums ${style.qtyTextClass}`}>
                                {p.currentQuantity !== null
                                  ? formatStockQuantity(p.currentQuantity, p.unitAbbreviation)
                                  : '—'}
                              </span>
                            )}
                          </td>
                        )}
                        {!isWaiterView && (
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-coffee-muted whitespace-nowrap tabular-nums">
                            {formatStockQuantity(p.minimumStock, p.unitAbbreviation)}
                          </td>
                        )}
                        <td className="py-3.5 px-4">
                          <StockHealthBadge health={p.stockHealth} />
                        </td>
                        {!isWaiterView && canSeeCosts && (
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-coffee whitespace-nowrap tabular-nums">
                            {p.purchaseCost !== null ? formatMoneyInr(p.purchaseCost) : '—'}
                          </td>
                        )}
                        {!isWaiterView && (
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              {canAdjust && p.isActive && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setAdjustModal({ product: p, mode: 'DECREMENT' })}
                                    aria-label={`Decrease stock for ${p.name}`}
                                    title="Decrease stock"
                                    className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white/90 flex items-center justify-center text-coffee hover:border-cognac hover:text-cognac"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAdjustModal({ product: p, mode: 'INCREMENT' })}
                                    aria-label={`Increase stock for ${p.name}`}
                                    title="Increase stock"
                                    className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white/90 flex items-center justify-center text-dark-brown hover:border-[#3F6A4A] hover:text-[#2B5838]"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => setFormModal({ open: true, product: p })}
                                  aria-label={`Edit ${p.name}`}
                                  title="Edit product details"
                                  className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white/90 flex items-center justify-center text-coffee hover:border-cognac"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canHistory && (
                                <button
                                  type="button"
                                  onClick={() => setHistoryProductId(p.id)}
                                  aria-label={`History for ${p.name}`}
                                  title="Product history"
                                  className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white/90 flex items-center justify-center text-coffee hover:border-cognac"
                                >
                                  <History className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canArchive && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleArchive(p)}
                                  aria-label={p.isActive ? `Archive ${p.name}` : `Restore ${p.name}`}
                                  title={p.isActive ? 'Archive' : 'Restore'}
                                  className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white/90 flex items-center justify-center text-coffee-muted hover:text-[#A82419]"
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
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Responsive Mobile Cards (Zero Overflow) */}
            <div className="md:hidden divide-y divide-[#DECDB6]/70">
              {products.map((p) => {
                const style = getStockHealthStyle(p.stockHealth);
                return (
                  <div key={p.id} className={`p-4 space-y-3 ${style.mobileCardClass}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-coffee-muted">
                            #{p.productNumber}
                          </span>
                          <span className="text-xs font-medium text-coffee truncate">
                            {p.companyName}
                          </span>
                        </div>
                        <h3 className="font-serif text-lg font-semibold text-dark-brown">{p.name}</h3>
                        <p className="text-[11px] text-coffee-muted">
                          {p.categoryName}
                          {p.subcategory ? ` · ${p.subcategory}` : ''}
                        </p>
                      </div>
                      <StockHealthBadge health={p.stockHealth} compact />
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="text-xs">
                        {p.currentQuantity !== null && (
                          <span className={`font-mono text-base tabular-nums ${style.qtyTextClass}`}>
                            {formatStockQuantity(p.currentQuantity, p.unitAbbreviation)}
                          </span>
                        )}
                        {!isWaiterView && (
                          <span className="ml-2 text-coffee-muted tabular-nums">
                            / Min {formatStockQuantity(p.minimumStock, p.unitAbbreviation)}
                          </span>
                        )}
                      </div>

                      {!isWaiterView && (
                        <div className="flex items-center gap-1.5">
                          {canAdjust && p.isActive && (
                            <>
                              <button
                                type="button"
                                onClick={() => setAdjustModal({ product: p, mode: 'DECREMENT' })}
                                aria-label={`Decrease ${p.name}`}
                                className="h-9 w-9 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setAdjustModal({ product: p, mode: 'INCREMENT' })}
                                aria-label={`Increase ${p.name}`}
                                className="h-9 w-9 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-dark-brown"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setFormModal({ open: true, product: p })}
                              aria-label={`Edit ${p.name}`}
                              className="h-9 w-9 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#DECDB6]/70 px-5 py-3 text-xs text-coffee-muted">
                <span>
                  Page {page} of {totalPages} ({total} items)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-full border border-[#DECDB6] bg-white px-3.5 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-full border border-[#DECDB6] bg-white px-3.5 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modals & Drawers */}
      {adjustModal && (
        <StockAdjustModal
          product={adjustModal.product}
          initialMode={adjustModal.mode}
          reasons={reasons}
          onClose={() => setAdjustModal(null)}
          onSuccess={loadProducts}
        />
      )}

      {formModal.open && (
        <ProductFormModal
          editingProduct={formModal.product}
          categories={categories}
          units={units}
          suppliers={suppliers}
          canSeeCosts={canSeeCosts}
          onClose={() => setFormModal({ open: false, product: null })}
          onSuccess={loadProducts}
        />
      )}

      {categoryDrawerOpen && (
        <CategoryManagerDrawer
          categories={categories}
          canCreate={canCreate}
          canEdit={canEdit}
          onClose={() => setCategoryDrawerOpen(false)}
          onRefresh={handleRefreshAll}
        />
      )}

      {historyProductId && (
        <ProductDetailDrawer
          productId={historyProductId}
          canSeeCosts={canSeeCosts}
          onClose={() => setHistoryProductId(null)}
        />
      )}

      {eveningCountOpen && canAdjust && !isWaiterView && (
        <EveningCountModal
          products={products}
          onClose={() => setEveningCountOpen(false)}
          onSuccess={loadProducts}
        />
      )}
    </AdminShell>
  );
}
