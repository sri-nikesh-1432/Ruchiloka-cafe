'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ImagePlus, Loader2, Plus } from 'lucide-react';
import type {
  InventoryCategoryDto,
  InventoryUnitDto,
  SupplierDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { isActiveStaff } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { TraditionalFramedCard } from '@/components/brand/TraditionalOrnaments';

export default function NewInventoryProductPage() {
  const router = useRouter();
  const { user, pushToast } = useApp();

  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [units, setUnits] = useState<InventoryUnitDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  // Basic
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [productType, setProductType] = useState('Finished Item');
  const [isActive, setIsActive] = useState(true);

  // Manufacturer
  const [companyName, setCompanyName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [variant, setVariant] = useState('');
  const [manufacturerRef, setManufacturerRef] = useState('');

  // Pricing
  const [purchaseCost, setPurchaseCost] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [taxRatePercent, setTaxRatePercent] = useState('5');

  // Stock
  const [openingQuantity, setOpeningQuantity] = useState('0');
  const [minimumStock, setMinimumStock] = useState('5');
  const [criticalStock, setCriticalStock] = useState('2');
  const [maximumStock, setMaximumStock] = useState('');
  const [reorderQuantity, setReorderQuantity] = useState('10');
  const [unitId, setUnitId] = useState('');

  // Supplier & Batch
  const [primarySupplierId, setPrimarySupplierId] = useState('');
  const [storageLocation, setStorageLocation] = useState('');
  const [trackBatchExpiry, setTrackBatchExpiry] = useState(false);
  const [initialBatchNumber, setInitialBatchNumber] = useState('');
  const [initialInvoiceNumber, setInitialInvoiceNumber] = useState('');
  const [initialPurchaseDate, setInitialPurchaseDate] = useState('');
  const [initialManufacturingDate, setInitialManufacturingDate] = useState('');
  const [initialExpiryDate, setInitialExpiryDate] = useState('');

  // Custom Category / Unit quick creation
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitAbbr, setNewUnitAbbr] = useState('');
  const [addingUnit, setAddingUnit] = useState(false);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isActiveStaff(user)) return;
    Promise.all([
      api.inventory.meta(),
      api.inventory.listSuppliers().catch(() => [] as SupplierDto[]),
    ])
      .then(([meta, supps]) => {
        setCategories(meta.categories);
        setUnits(meta.units);
        setSuppliers(supps);
        if (meta.categories[0]) setCategoryId(meta.categories[0].id);
        if (meta.units[0]) setUnitId(meta.units[0].id);
      })
      .catch((err) => {
        pushToast({
          title: 'Unable to load product options',
          description: err instanceof Error ? err.message : 'Please retry.',
          tone: 'error',
        });
      })
      .finally(() => setLoadingMeta(false));
  }, [user, pushToast]);

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await api.inventory.uploadProductImage(file);
      setImageUrl(res.imageUrl);
      pushToast({ title: 'Product image uploaded', tone: 'accent' });
    } catch (err) {
      pushToast({
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'You can paste an image URL instead.',
        tone: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddCustomUnit = async () => {
    if (!newUnitName.trim() || !newUnitAbbr.trim()) return;
    const code = newUnitName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
    try {
      const created = await api.inventory.createUnit({
        code,
        name: newUnitName.trim(),
        abbreviation: newUnitAbbr.trim(),
        allowDecimal: true,
      });
      setUnits((prev) => [...prev, created]);
      setUnitId(created.id);
      setNewUnitName('');
      setNewUnitAbbr('');
      setAddingUnit(false);
      pushToast({ title: `Added unit "${created.name}"`, tone: 'accent' });
    } catch (err) {
      pushToast({
        title: 'Could not add unit',
        description: err instanceof Error ? err.message : 'Check unit code.',
        tone: 'error',
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.inventory.createProduct({
        name: name.trim(),
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim() || null,
        description: description.trim() || null,
        imageUrl: imageUrl.trim() || null,
        categoryId,
        subcategory: subcategory.trim() || null,
        productType: productType.trim() || null,
        isActive,
        companyName: companyName.trim(),
        brandName: brandName.trim(),
        variant: variant.trim() || null,
        manufacturerRef: manufacturerRef.trim() || null,
        purchaseCost: Number(purchaseCost),
        sellingPrice: Number(sellingPrice),
        taxRatePercent: Number(taxRatePercent),
        openingQuantity: Number(openingQuantity),
        minimumStock: Number(minimumStock),
        criticalStock: Number(criticalStock),
        maximumStock: maximumStock.trim() ? Number(maximumStock) : null,
        reorderQuantity: Number(reorderQuantity),
        unitId,
        primarySupplierId: primarySupplierId || null,
        storageLocation: storageLocation.trim() || null,
        trackBatchExpiry,
        initialBatchNumber: initialBatchNumber.trim() || null,
        initialInvoiceNumber: initialInvoiceNumber.trim() || null,
        initialPurchaseDate: initialPurchaseDate || null,
        initialManufacturingDate: initialManufacturingDate || null,
        initialExpiryDate: initialExpiryDate || null,
      });

      pushToast({
        title: 'Inventory Product Created',
        description: `${name.trim()} (${sku.trim().toUpperCase()}) saved with opening balance.`,
        tone: 'accent',
      });
      router.push('/admin/inventory/products');
    } catch (err) {
      pushToast({
        title: 'Unable to save product',
        description: err instanceof Error ? err.message : 'Verify required fields and unique SKU.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminShell
      title="Add Inventory Product"
      subtitle="Register a new SKU with manufacturer identity, pricing precision, opening quantity, stock thresholds, and optional batch/expiry tracking."
      breadcrumbs={[
        { label: 'Admin', href: '/admin/dashboard' },
        { label: 'Products', href: '/admin/inventory/products' },
        { label: 'New Product' },
      ]}
      requiredPermission="inventory.create"
      actions={
        <Link
          href="/admin/inventory/products"
          className="inline-flex items-center gap-2 rounded-full border border-beige-dark bg-ivory px-4 py-2 text-xs font-semibold uppercase tracking-wider text-dark-brown hover:border-cognac transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Catalog</span>
        </Link>
      }
    >
      {loadingMeta ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-cognac" />
        </div>
      ) : (
        <form onSubmit={handleCreate} className="space-y-6">
          {/* 1. Basic Details */}
          <TraditionalFramedCard className="p-6 space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-dark-brown border-b border-beige-border/70 pb-3">
              1. Basic Product Identity
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Sitafal Delight"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Unique SKU *
                </label>
                <input
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder="RLK-DES-002"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm uppercase text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Barcode / EAN (Optional)
                </label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Category *
                </label>
                <select
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Product Type
                </label>
                <input
                  type="text"
                  value={productType}
                  onChange={(e) => setProductType(e.target.value)}
                  placeholder="Raw Ingredient / Dessert / Beverage"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Subcategory
                </label>
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Product Image URL or Upload
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://... or upload image"
                    className="flex-1 rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                  />
                  <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-beige-dark bg-beige-soft px-4 py-2.5 text-xs font-semibold text-dark-brown hover:border-cognac">
                    {uploadingImage ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImagePlus className="h-4 w-4 text-cognac" />
                    )}
                    <span>Upload</span>
                    <input type="file" accept="image/*" onChange={handleImageFile} className="hidden" />
                  </label>
                </div>
              </div>

              <div className="lg:col-span-3">
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Description / Handling Notes
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-coffee cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-beige-dark text-cognac focus:ring-cognac"
              />
              <span>Active &amp; visible in daily stock operations</span>
            </label>
          </TraditionalFramedCard>

          {/* 2. Manufacturer & Company */}
          <TraditionalFramedCard className="p-6 space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-dark-brown border-b border-beige-border/70 pb-3">
              2. Manufacturer &amp; Brand Separation
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Company Name *
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Chikmagalur Estates Pvt Ltd"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Brand Name *
                </label>
                <input
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Malnad Gold"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Variant / Pack Size
                </label>
                <input
                  type="text"
                  value={variant}
                  onChange={(e) => setVariant(e.target.value)}
                  placeholder="e.g. 250g Cup / Dark Roast"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Manufacturer Ref Code
                </label>
                <input
                  type="text"
                  value={manufacturerRef}
                  onChange={(e) => setManufacturerRef(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
            </div>
          </TraditionalFramedCard>

          {/* 3. Pricing & Stock Thresholds */}
          <TraditionalFramedCard className="p-6 space-y-5">
            <h2 className="font-serif text-2xl font-semibold text-dark-brown border-b border-beige-border/70 pb-3">
              3. Fixed-Point Pricing &amp; Stock Thresholds
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Purchase Cost (INR) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={purchaseCost}
                  onChange={(e) => setPurchaseCost(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Selling Price (INR) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  GST / Tax Rate (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={taxRatePercent}
                  onChange={(e) => setTaxRatePercent(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Opening Qty *
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  value={openingQuantity}
                  onChange={(e) => setOpeningQuantity(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                    Measurement Unit *
                  </label>
                  <button
                    type="button"
                    onClick={() => setAddingUnit((v) => !v)}
                    className="text-[11px] font-semibold text-cognac hover:underline inline-flex items-center gap-0.5"
                  >
                    <Plus className="h-3 w-3" /> Custom unit
                  </button>
                </div>
                <select
                  required
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.abbreviation})
                    </option>
                  ))}
                </select>
                {addingUnit && (
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      placeholder="Unit name (e.g. Trays)"
                      value={newUnitName}
                      onChange={(e) => setNewUnitName(e.target.value)}
                      className="flex-1 rounded-lg border border-beige-border bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Abbr (trays)"
                      value={newUnitAbbr}
                      onChange={(e) => setNewUnitAbbr(e.target.value)}
                      className="w-20 rounded-lg border border-beige-border bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomUnit}
                      className="rounded-lg bg-coffee px-3 py-1.5 text-xs font-semibold text-cream"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Min Stock *
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  value={minimumStock}
                  onChange={(e) => setMinimumStock(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Critical Stock
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={criticalStock}
                  onChange={(e) => setCriticalStock(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Reorder Qty
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={reorderQuantity}
                  onChange={(e) => setReorderQuantity(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
            </div>
          </TraditionalFramedCard>

          {/* 4. Supplier & Optional Batch/Expiry */}
          <TraditionalFramedCard className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-beige-border/70 pb-3 gap-2">
              <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                4. Supplier &amp; Batch / Expiry Settings
              </h2>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-coffee cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackBatchExpiry}
                  onChange={(e) => setTrackBatchExpiry(e.target.checked)}
                  className="rounded border-beige-dark text-cognac focus:ring-cognac"
                />
                <span>Track batch &amp; expiry dates for this item</span>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Primary Supplier
                </label>
                <select
                  value={primarySupplierId}
                  onChange={(e) => setPrimarySupplierId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                >
                  <option value="">No supplier assigned yet</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.company}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Storage Location
                </label>
                <input
                  type="text"
                  value={storageLocation}
                  onChange={(e) => setStorageLocation(e.target.value)}
                  placeholder="e.g. Display Chiller A1 / Dry Store"
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-coffee">
                  Max Capacity (Optional)
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={maximumStock}
                  onChange={(e) => setMaximumStock(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 font-mono text-sm text-dark-brown focus:border-cognac focus:outline-none"
                />
              </div>
            </div>

            {trackBatchExpiry && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 pt-2 border-t border-beige-border/60">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-coffee">
                    Initial Batch #
                  </label>
                  <input
                    type="text"
                    value={initialBatchNumber}
                    onChange={(e) => setInitialBatchNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-coffee">
                    Invoice #
                  </label>
                  <input
                    type="text"
                    value={initialInvoiceNumber}
                    onChange={(e) => setInitialInvoiceNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-coffee">
                    Purchase Date
                  </label>
                  <input
                    type="date"
                    value={initialPurchaseDate}
                    onChange={(e) => setInitialPurchaseDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-coffee">
                    Mfg Date
                  </label>
                  <input
                    type="date"
                    value={initialManufacturingDate}
                    onChange={(e) => setInitialManufacturingDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-coffee">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={initialExpiryDate}
                    onChange={(e) => setInitialExpiryDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}
          </TraditionalFramedCard>

          <div className="flex items-center justify-end gap-3">
            <Link
              href="/admin/inventory/products"
              className="rounded-full border border-beige-dark bg-ivory px-6 py-3 text-xs font-semibold uppercase tracking-wider text-coffee"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-7 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-cream shadow-card hover:bg-coffee disabled:opacity-60 transition-colors"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-cognac-light" />
              )}
              <span>Create Product &amp; Opening Ledger</span>
            </button>
          </div>
        </form>
      )}
    </AdminShell>
  );
}
