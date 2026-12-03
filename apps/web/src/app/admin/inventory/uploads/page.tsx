'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  BulkUploadMode,
  BulkUploadRecordDto,
  InventoryCategoryDto,
  InventoryUnitDto,
} from '@ruchiloka/shared';
import { formatStockQuantity } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { downloadAuthenticatedFile } from '@/lib/api/download';
import { canUser } from '@/lib/auth/permissions';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';

const MATCH_STATUS_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  MATCHED: {
    label: 'Matched',
    badgeClass: 'bg-[#E7EFE9] text-[#2F5839] border-[#B7CEBD]',
  },
  UNMATCHED: {
    label: 'Missing SKU',
    badgeClass: 'bg-[#FAF0DF] text-[#8E5316] border-[#DFBE8C]',
  },
  DUPLICATE_SKU: {
    label: 'Duplicate SKU',
    badgeClass: 'bg-[#F8E7DF] text-[#963C1A] border-[#E0A992]',
  },
  INVALID: {
    label: 'Invalid Row',
    badgeClass: 'bg-[#F4DFDC] text-[#7D2218] border-[#D99D94]',
  },
};

export default function InventoryBulkUploadsPage() {
  const { user, pushToast } = useApp();
  const canCreateMissing = canUser(user, 'inventory.create');
  const canImport = canUser(user, 'inventory.upload');
  const canApproveImport = canUser(user, 'inventory.upload.approve');

  const [uploadMode, setUploadMode] = useState<BulkUploadMode>('REPLACEMENT');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewUpload, setPreviewUpload] = useState<BulkUploadRecordDto | null>(null);
  const [detectedHeaders, setDetectedHeaders] = useState<string[]>([]);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [skuColOverride, setSkuColOverride] = useState('');
  const [qtyColOverride, setQtyColOverride] = useState('');
  const [nameColOverride, setNameColOverride] = useState('');

  const [createMissingProducts, setCreateMissingProducts] = useState(false);
  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [units, setUnits] = useState<InventoryUnitDto[]>([]);
  const [defaultCategoryId, setDefaultCategoryId] = useState('');
  const [defaultUnitId, setDefaultUnitId] = useState('');

  const [uploads, setUploads] = useState<BulkUploadRecordDto[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const loadInitialData = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const [historyList, meta] = await Promise.all([
        api.inventory.listUploads(),
        api.inventory.meta().catch(() => ({ categories: [], units: [] })),
      ]);
      const catList = meta.categories;
      const unitList = meta.units;
      setUploads(historyList);
      setCategories(catList);
      setUnits(unitList);
      if (catList.length > 0 && !defaultCategoryId) {
        setDefaultCategoryId(catList[0].id);
      }
      if (unitList.length > 0 && !defaultUnitId) {
        const pieceUnit = unitList.find((u) => u.code === 'PCS' || u.abbreviation === 'pcs');
        setDefaultUnitId((pieceUnit ?? unitList[0]).id);
      }
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Unable to load upload history', tone: 'error' });
    } finally {
      setLoadingHistory(false);
    }
  }, [defaultCategoryId, defaultUnitId, pushToast]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleDownload = async (url: string, filename: string, key: string) => {
    setDownloadingKey(key);
    try {
      await downloadAuthenticatedFile(url, filename);
      pushToast({ title: `Downloaded ${filename}`, tone: 'accent' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Download failed', tone: 'error' });
    } finally {
      setDownloadingKey(null);
    }
  };

  const runPreview = async (fileToUpload: File, withOverrides = false) => {
    setPreviewing(true);
    setDuplicateWarning(null);
    try {
      const mapping: Record<string, string> = {};
      if (withOverrides) {
        if (skuColOverride) mapping.sku = skuColOverride;
        if (qtyColOverride) mapping.quantity = qtyColOverride;
        if (nameColOverride) mapping.name = nameColOverride;
      }

      const result = await api.inventory.previewBulkUpload(
        fileToUpload,
        uploadMode,
        Object.keys(mapping).length > 0 ? mapping : undefined
      );
      setPreviewUpload(result.upload);
      setDetectedHeaders(result.detectedHeaders || []);
      setDuplicateWarning(result.duplicateWarning);
      if (!withOverrides) {
        setSkuColOverride('');
        setQtyColOverride('');
        setNameColOverride('');
      }
      pushToast({ title: `Parsed ${result.upload.totalRows} row(s) — review preview before confirming.`, tone: 'info' });
      void api.inventory.listUploads().then(setUploads).catch(() => undefined);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to parse spreadsheet', tone: 'error' });
    } finally {
      setPreviewing(false);
    }
  };

  const handleFileSelected = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    void runPreview(file, false);
  };

  const handleConfirmImport = async () => {
    if (!previewUpload) return;
    setConfirming(true);
    try {
      const committed = await api.inventory.confirmBulkUpload({
        uploadId: previewUpload.id,
        createMissingProducts: canCreateMissing && createMissingProducts,
        defaultCategoryId: createMissingProducts ? defaultCategoryId || undefined : undefined,
        defaultUnitId: createMissingProducts ? defaultUnitId || undefined : undefined,
      });
      setPreviewUpload(committed);
      setCreateMissingProducts(false);
      pushToast({ title: `Upload ${committed.uploadCode} confirmed! ${committed.successfulRows} product(s) updated.`, tone: 'accent' });
      await loadInitialData();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Failed to apply stock changes', tone: 'error' });
    } finally {
      setConfirming(false);
    }
  };

  const resetWizard = () => {
    setSelectedFile(null);
    setPreviewUpload(null);
    setDetectedHeaders([]);
    setDuplicateWarning(null);
    setCreateMissingProducts(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <AdminShell
      title="Bulk Excel & CSV Stock Upload"
      subtitle="Upload daily closing stock counts or newly received stock deliveries with full row-by-row diff previews and immutable ledger logging."
      breadcrumbs={[
        { label: 'Inventory', href: '/admin/inventory' },
        { label: 'Bulk Uploads' },
      ]}
      requiredAnyPermissions={['inventory.upload', 'inventory.upload.approve']}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloadingKey === 'tpl-xlsx'}
            onClick={() =>
              void handleDownload(
                api.inventory.getTemplateUrl('xlsx'),
                'ruchiloka-stock-template.xlsx',
                'tpl-xlsx'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-3.5 py-2 font-sans text-xs font-medium text-[#4B2E1E] transition-colors hover:border-[#B46233] hover:text-[#B46233] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Excel Template (.xlsx)
          </button>
          <button
            type="button"
            disabled={downloadingKey === 'tpl-csv'}
            onClick={() =>
              void handleDownload(
                api.inventory.getTemplateUrl('csv'),
                'ruchiloka-stock-template.csv',
                'tpl-csv'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-3.5 py-2 font-sans text-xs font-medium text-[#4B2E1E] transition-colors hover:border-[#B46233] hover:text-[#B46233] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV Template (.csv)
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Step 1: Select Upload Mode + Upload Zone */}
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B46233]">
                Method C · Structured Import
              </p>
              <h2 className="mt-1 font-serif text-xl font-semibold text-[#24160E]">
                Choose Stock Counting Mode
              </h2>
            </div>
            {previewUpload && (
              <button
                type="button"
                onClick={resetWizard}
                className="inline-flex items-center gap-1.5 self-start rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3 py-1.5 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233] hover:text-[#B46233]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Start Another Upload
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <button
              type="button"
              disabled={Boolean(previewUpload && previewUpload.status === 'CONFIRMED')}
              onClick={() => setUploadMode('REPLACEMENT')}
              className={`rounded-xl border p-4 text-left transition-all ${
                uploadMode === 'REPLACEMENT'
                  ? 'border-[#B46233] bg-[#FBF5E6] ring-1 ring-[#B46233]/30'
                  : 'border-[#DECDB6] bg-[#FEFBF3] hover:border-[#CBB497]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B46233]">
                  Mode A · Closing Stock Count
                </span>
                {uploadMode === 'REPLACEMENT' && (
                  <CheckCircle2 className="h-4 w-4 text-[#3F6A4A]" />
                )}
              </div>
              <p className="mt-1.5 font-serif text-lg font-semibold text-[#24160E]">
                Replace Current Quantity
              </p>
              <p className="mt-1 font-sans text-xs leading-relaxed text-[#755746]">
                Sets each matched product&apos;s stock directly to the uploaded closing figure (ideal
                for end-of-day physical counts).
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(previewUpload && previewUpload.status === 'CONFIRMED')}
              onClick={() => setUploadMode('ADDITION')}
              className={`rounded-xl border p-4 text-left transition-all ${
                uploadMode === 'ADDITION'
                  ? 'border-[#B46233] bg-[#FBF5E6] ring-1 ring-[#B46233]/30'
                  : 'border-[#DECDB6] bg-[#FEFBF3] hover:border-[#CBB497]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#3F6A4A]">
                  Mode B · Newly Received Stock
                </span>
                {uploadMode === 'ADDITION' && (
                  <CheckCircle2 className="h-4 w-4 text-[#3F6A4A]" />
                )}
              </div>
              <p className="mt-1.5 font-serif text-lg font-semibold text-[#24160E]">
                Add to Existing Quantity
              </p>
              <p className="mt-1 font-sans text-xs leading-relaxed text-[#755746]">
                Adds the uploaded delivery quantities on top of existing shelf stock (ideal for
                incoming supplier shipments).
              </p>
            </button>
          </div>

          {/* Drag and Drop Area */}
          {canImport && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const dropped = e.dataTransfer.files?.[0] || null;
                handleFileSelected(dropped);
              }}
              className={`mt-5 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
                dragging
                  ? 'border-[#B46233] bg-[#F1E6D2]/60'
                  : 'border-[#DECDB6] bg-[#FBF5E6]/65 hover:border-[#CBB497]'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#DECDB6] bg-[#FEFBF3] text-[#B46233]">
                {previewing ? (
                  <RefreshCw className="h-5 w-5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-5 w-5" />
                )}
              </div>
              <p className="mt-3 font-serif text-lg font-semibold text-[#24160E]">
                {selectedFile ? selectedFile.name : 'Drop your .xlsx or .csv stock sheet here'}
              </p>
              <p className="mt-1 max-w-lg font-sans text-xs text-[#755746]">
                Supports <span className="font-mono">.xlsx</span> and{' '}
                <span className="font-mono">.csv</span> files up to 5 MB. Columns like{' '}
                <span className="font-mono">SKU</span>,{' '}
                <span className="font-mono">Product Name</span>, and{' '}
                <span className="font-mono">Quantity</span> are detected automatically.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
                className="hidden"
                id="bulk-stock-file-input"
              />
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <label
                  htmlFor="bulk-stock-file-input"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#24160E] px-5 py-2.5 font-sans text-xs font-medium uppercase tracking-wider text-[#FBF5E6] transition-colors hover:bg-[#B46233]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {selectedFile ? 'Choose Different File' : 'Select Spreadsheet'}
                </label>
                {selectedFile && previewUpload?.status === 'PREVIEWED' && (
                  <button
                    type="button"
                    disabled={previewing}
                    onClick={() => void runPreview(selectedFile, false)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-4 py-2.5 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${previewing ? 'animate-spin' : ''}`} />
                    Re-preview as {uploadMode === 'REPLACEMENT' ? 'Replacement' : 'Addition'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Column Mapping & Preview Section */}
        {previewUpload && (
          <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5 sm:p-6">
            <div className="flex flex-col gap-4 border-b border-[#DECDB6]/70 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#B46233]">
                    {previewUpload.uploadCode}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                      previewUpload.status === 'CONFIRMED'
                        ? 'border-[#B7CEBD] bg-[#E7EFE9] text-[#2F5839]'
                        : 'border-[#DFBE8C] bg-[#FAF0DF] text-[#8E5316]'
                    }`}
                  >
                    {previewUpload.status === 'CONFIRMED'
                      ? 'Committed to Ledger'
                      : 'Awaiting Confirmation'}
                  </span>
                  <span className="rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#755746]">
                    Mode: {previewUpload.uploadMode}
                  </span>
                </div>
                <h3 className="mt-1.5 font-serif text-xl font-semibold text-[#24160E]">
                  {previewUpload.fileName} — Change Preview
                </h3>
              </div>

              {previewUpload.status === 'CONFIRMED' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleDownload(
                        api.inventory.getUploadReportUrl(previewUpload.id, 'xlsx'),
                        `${previewUpload.uploadCode}-report.xlsx`,
                        `rep-xlsx-${previewUpload.id}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3.5 py-2 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Report (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleDownload(
                        api.inventory.getUploadReportUrl(previewUpload.id, 'csv'),
                        `${previewUpload.uploadCode}-report.csv`,
                        `rep-csv-${previewUpload.id}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-[#FBF5E6] px-3.5 py-2 font-sans text-xs font-medium text-[#24160E] hover:border-[#B46233]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV Report
                  </button>
                </div>
              )}
            </div>

            {duplicateWarning && (
              <div className="mt-4 flex items-start gap-3 rounded-lg border border-[#DFBE8C] bg-[#FAF0DF] px-4 py-3 text-[#75420F]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="font-sans text-xs leading-relaxed">{duplicateWarning}</p>
              </div>
            )}

            {/* Preview KPI strip */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-[#DECDB6]/80 bg-[#FBF5E6] p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  Total Rows
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#24160E]">
                  {previewUpload.totalRows}
                </p>
              </div>
              <div className="rounded-lg border border-[#B7CEBD] bg-[#E7EFE9]/70 p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#2F5839]">
                  Matched
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#2F5839]">
                  {previewUpload.matchedRows}
                </p>
              </div>
              <div className="rounded-lg border border-[#DFBE8C] bg-[#FAF0DF]/70 p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#8E5316]">
                  Missing SKUs
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#8E5316]">
                  {previewUpload.unmatchedRows}
                </p>
              </div>
              <div className="rounded-lg border border-[#D99D94] bg-[#F4DFDC]/60 p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#7D2218]">
                  Invalid / Dup
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#7D2218]">
                  {previewUpload.invalidRows + previewUpload.duplicateSkuRows}
                </p>
              </div>
              <div className="rounded-lg border border-[#DECDB6]/80 bg-[#FBF5E6] p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#3F6A4A]">
                  Increases
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#3F6A4A]">
                  {previewUpload.stockIncreasesCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#DECDB6]/80 bg-[#FBF5E6] p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#963C1A]">
                  Decreases
                </p>
                <p className="mt-1 font-serif text-2xl font-semibold text-[#963C1A]">
                  {previewUpload.stockDecreasesCount}
                </p>
              </div>
            </div>

            {/* Optional column mapping override while still PREVIEWED */}
            {previewUpload.status === 'PREVIEWED' && detectedHeaders.length > 0 && selectedFile && (
              <details className="mt-4 rounded-lg border border-[#DECDB6] bg-[#FBF5E6]/60 px-4 py-3">
                <summary className="cursor-pointer font-sans text-xs font-medium text-[#4B2E1E]">
                  Customize column mapping ({detectedHeaders.length} column(s) detected)
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                      SKU Column
                    </label>
                    <select
                      value={skuColOverride}
                      onChange={(e) => setSkuColOverride(e.target.value)}
                      className="w-full rounded-lg border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-sans text-xs text-[#24160E]"
                    >
                      <option value="">Auto-detect</option>
                      {detectedHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                      Quantity Column
                    </label>
                    <select
                      value={qtyColOverride}
                      onChange={(e) => setQtyColOverride(e.target.value)}
                      className="w-full rounded-lg border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-sans text-xs text-[#24160E]"
                    >
                      <option value="">Auto-detect</option>
                      {detectedHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                      Name Column (Optional)
                    </label>
                    <select
                      value={nameColOverride}
                      onChange={(e) => setNameColOverride(e.target.value)}
                      className="w-full rounded-lg border border-[#DECDB6] bg-[#FEFBF3] px-2.5 py-1.5 font-sans text-xs text-[#24160E]"
                    >
                      <option value="">Auto-detect</option>
                      {detectedHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={previewing}
                      onClick={() => void runPreview(selectedFile, true)}
                      className="w-full rounded-lg border border-[#B46233] bg-[#FEFBF3] px-3 py-1.5 font-sans text-xs font-medium text-[#B46233] hover:bg-[#B46233] hover:text-[#FEFBF3]"
                    >
                      Re-map &amp; Preview
                    </button>
                  </div>
                </div>
              </details>
            )}

            {/* Preview Table */}
            <div className="mt-5 overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-3.5 py-2.5">#</th>
                    <th className="px-3.5 py-2.5">SKU &amp; Product</th>
                    <th className="px-3.5 py-2.5">Match Status</th>
                    <th className="px-3.5 py-2.5 text-right">Existing</th>
                    <th className="px-3.5 py-2.5 text-right">Uploaded</th>
                    <th className="px-3.5 py-2.5 text-right">Proposed Final</th>
                    <th className="px-3.5 py-2.5 text-right">Delta</th>
                    <th className="px-3.5 py-2.5">Proposed Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 bg-[#FEFBF3] font-sans text-xs">
                  {(previewUpload.rows || []).map((row) => {
                    const meta = MATCH_STATUS_META[row.matchStatus] || MATCH_STATUS_META.INVALID;
                    const unit = row.unitAbbreviation || '';
                    return (
                      <tr key={row.id} className="hover:bg-[#FBF5E6]/60">
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#755746]">
                          {row.rowNumber}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-mono text-xs font-semibold text-[#24160E]">
                            {row.rawSku || '—'}
                          </div>
                          <div className="text-xs text-[#755746]">
                            {row.matchedProductName || row.rawName || 'Unnamed item'}
                          </div>
                          {row.validationError && (
                            <div className="mt-0.5 text-[11px] text-[#963C1A]">
                              {row.validationError}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[#4B2E1E]">
                          {row.existingQuantity !== null
                            ? formatStockQuantity(row.existingQuantity, unit)
                            : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[#24160E]">
                          {row.uploadedQuantity !== null
                            ? formatStockQuantity(row.uploadedQuantity, unit)
                            : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-[#24160E]">
                          {row.proposedQuantity !== null
                            ? formatStockQuantity(row.proposedQuantity, unit)
                            : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold">
                          {row.deltaQuantity !== null ? (
                            <span
                              className={
                                row.deltaQuantity > 0
                                  ? 'text-[#3F6A4A]'
                                  : row.deltaQuantity < 0
                                    ? 'text-[#963C1A]'
                                    : 'text-[#755746]'
                              }
                            >
                              {row.deltaQuantity > 0 ? `+${row.deltaQuantity}` : row.deltaQuantity}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {row.proposedHealth ? (
                            <StockHealthBadge health={row.proposedHealth} />
                          ) : (
                            <span className="text-[#967865]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Confirm Commit Action Bar */}
            {previewUpload.status === 'PREVIEWED' && (
              <div className="mt-5 rounded-xl border border-[#DECDB6] bg-[#FBF5E6] p-4">
                {previewUpload.unmatchedRows > 0 && canCreateMissing && (
                  <div className="mb-4 space-y-3 border-b border-[#DECDB6]/70 pb-4">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={createMissingProducts}
                        onChange={(e) => setCreateMissingProducts(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#CBB497] text-[#B46233] focus:ring-[#B46233]"
                      />
                      <span className="font-sans text-xs text-[#24160E]">
                        <strong>
                          Automatically create {previewUpload.unmatchedRows} unmatched SKU(s)
                        </strong>{' '}
                        as active catalog items during this import (leave unchecked to skip missing
                        SKUs).
                      </span>
                    </label>
                    {createMissingProducts && (
                      <div className="grid grid-cols-1 gap-3 pl-6 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                            Default Category for New SKUs
                          </label>
                          <select
                            value={defaultCategoryId}
                            onChange={(e) => setDefaultCategoryId(e.target.value)}
                            className="w-full rounded-lg border border-[#DECDB6] bg-[#FEFBF3] px-3 py-1.5 font-sans text-xs text-[#24160E]"
                          >
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block font-mono text-[10px] uppercase text-[#755746]">
                            Default Unit for New SKUs
                          </label>
                          <select
                            value={defaultUnitId}
                            onChange={(e) => setDefaultUnitId(e.target.value)}
                            className="w-full rounded-lg border border-[#DECDB6] bg-[#FEFBF3] px-3 py-1.5 font-sans text-xs text-[#24160E]"
                          >
                            {units.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.abbreviation})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="font-sans text-xs text-[#4B2E1E]">
                    Confirming records one immutable stock movement per affected SKU and updates live
                    stock alerts atomically.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={resetWizard}
                      className="rounded-full border border-[#DECDB6] bg-[#FEFBF3] px-4 py-2 font-sans text-xs font-medium text-[#4B2E1E] hover:border-[#B46233]"
                    >
                      Discard Preview
                    </button>
                    <button
                      type="button"
                      disabled={
                        !canApproveImport ||
                        confirming ||
                        (previewUpload.matchedRows === 0 &&
                          !(createMissingProducts && previewUpload.unmatchedRows > 0))
                      }
                      onClick={() => void handleConfirmImport()}
                      className="inline-flex items-center gap-2 rounded-full bg-[#3F6A4A] px-5 py-2 font-sans text-xs font-medium uppercase tracking-wider text-[#FEFBF3] transition-colors hover:bg-[#2F5839] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {!canApproveImport
                        ? 'Approval Permission Required'
                        : confirming
                          ? 'Applying Stock Changes...'
                          : 'Confirm & Commit Stock'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Recent Upload History */}
        <div className="rounded-xl border border-[#DECDB6] bg-[#FEFBF3] p-5 sm:p-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#B46233]" />
              <h2 className="font-serif text-xl font-semibold text-[#24160E]">
                Upload Audit History
              </h2>
            </div>
            <Link
              href="/admin/inventory/movements"
              className="font-sans text-xs font-medium text-[#B46233] hover:underline"
            >
              View Stock Movement Ledger →
            </Link>
          </div>

          {loadingHistory ? (
            <div className="py-10 text-center font-sans text-xs text-[#755746]">
              Loading upload audit trail...
            </div>
          ) : uploads.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DECDB6] bg-[#FBF5E6]/50 py-10 text-center font-sans text-xs text-[#755746]">
              No spreadsheets uploaded yet. Download the template above to test your first import.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#DECDB6]">
              <table className="min-w-full divide-y divide-[#DECDB6]/70 text-left">
                <thead className="bg-[#F1E6D2]/65 font-mono text-[10px] uppercase tracking-wider text-[#755746]">
                  <tr>
                    <th className="px-3.5 py-2.5">Code &amp; File</th>
                    <th className="px-3.5 py-2.5">Mode</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5 text-right">Updated / Total</th>
                    <th className="px-3.5 py-2.5">Uploaded By</th>
                    <th className="px-3.5 py-2.5 text-right">Reports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DECDB6]/50 font-sans text-xs">
                  {uploads.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FBF5E6]/55">
                      <td className="px-3.5 py-2.5">
                        <div className="font-mono text-xs font-semibold text-[#24160E]">
                          {item.uploadCode}
                        </div>
                        <div className="max-w-[240px] truncate text-[11px] text-[#755746]">
                          {item.fileName}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#4B2E1E]">
                        {item.uploadMode}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {item.status === 'CONFIRMED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#B7CEBD] bg-[#E7EFE9] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#2F5839]">
                            <CheckCircle2 className="h-3 w-3" /> Confirmed
                          </span>
                        ) : item.status === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#D99D94] bg-[#F4DFDC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7D2218]">
                            <XCircle className="h-3 w-3" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-[#DFBE8C] bg-[#FAF0DF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#8E5316]">
                            {item.status}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[#24160E]">
                        {item.successfulRows} / {item.totalRows}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="text-[#24160E]">{item.uploadedByEmail}</div>
                        <div className="font-mono text-[10px] text-[#755746]">
                          {new Date(item.createdAt).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownload(
                                api.inventory.getUploadReportUrl(item.id, 'xlsx'),
                                `${item.uploadCode}.xlsx`,
                                `hist-xlsx-${item.id}`
                              )
                            }
                            className="rounded border border-[#DECDB6] bg-[#FBF5E6] px-2 py-1 font-mono text-[10px] text-[#4B2E1E] hover:border-[#B46233]"
                          >
                            XLSX
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownload(
                                api.inventory.getUploadReportUrl(item.id, 'csv'),
                                `${item.uploadCode}.csv`,
                                `hist-csv-${item.id}`
                              )
                            }
                            className="rounded border border-[#DECDB6] bg-[#FBF5E6] px-2 py-1 font-mono text-[10px] text-[#4B2E1E] hover:border-[#B46233]"
                          >
                            CSV
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
