'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Table2,
  Upload,
} from 'lucide-react';
import type {
  BulkUploadMode,
  BulkUploadRecordDto,
  ImportColumnSuggestionDto,
  InventoryImportDuplicateStrategy,
  InventoryImportFieldKey,
  WorkbookAnalysisDto,
} from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { emitInventoryChanged } from '@/lib/inventorySync';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';

type Stage = 'UPLOAD' | 'MAP' | 'PREVIEW' | 'DONE';

const FIELD_OPTIONS: Array<{ key: InventoryImportFieldKey; label: string }> = [
  { key: 'ignore', label: 'Ignore this column' },
  { key: 'name', label: 'Product Name' },
  { key: 'sku', label: 'SKU / Product Code' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'companyName', label: 'Company' },
  { key: 'brandName', label: 'Brand' },
  { key: 'category', label: 'Category' },
  { key: 'subcategory', label: 'Subcategory' },
  { key: 'quantity', label: 'Stock Quantity' },
  { key: 'unit', label: 'Unit' },
  { key: 'purchasePrice', label: 'Purchase Price' },
  { key: 'sellingPrice', label: 'Selling Price / MRP' },
  { key: 'minimumStock', label: 'Minimum Stock' },
  { key: 'restockTarget', label: 'Restock Target' },
  { key: 'supplier', label: 'Supplier' },
  { key: 'batch', label: 'Batch / Lot' },
  { key: 'expiryDate', label: 'Expiry Date' },
  { key: 'description', label: 'Description' },
];

const DUPLICATE_OPTIONS: Array<{
  key: InventoryImportDuplicateStrategy;
  title: string;
  hint: string;
}> = [
  { key: 'REVIEW', title: 'Review them', hint: 'Flag repeats and decide row by row' },
  { key: 'COMBINE', title: 'Combine quantities', hint: 'Add the repeated rows together' },
  { key: 'FIRST', title: 'Keep first row', hint: 'Use the first occurrence only' },
  { key: 'LAST', title: 'Keep last row', hint: 'Use the last occurrence only' },
];

const CONFIDENCE_STYLES: Record<string, string> = {
  HIGH: 'bg-[#E8F2EA] text-[#2B5838]',
  MEDIUM: 'bg-[#FDF1DE] text-[#8E5316]',
  LOW: 'bg-[#FDE2DF] text-[#A82419]',
};

function mappingFromSuggestions(suggestions: ImportColumnSuggestionDto[]) {
  const next: Record<number, InventoryImportFieldKey> = {};
  for (const suggestion of suggestions) next[suggestion.columnIndex] = suggestion.field;
  return next;
}

export function BulkUploadView() {
  const { user, pushToast, effectiveBranchId, branches, activeBranchScope } = useApp();
  const canApprove = canUser(user, 'inventory.upload.approve');
  const canCreateProducts = canUser(user, 'inventory.create');

  const [stage, setStage] = useState<Stage>('UPLOAD');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [analysis, setAnalysis] = useState<WorkbookAnalysisDto | null>(null);
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [headerRowIndex, setHeaderRowIndex] = useState<number | null>(null);
  const [columnFields, setColumnFields] = useState<Record<number, InventoryImportFieldKey>>({});

  const [uploadMode, setUploadMode] = useState<BulkUploadMode | null>(null);
  const [duplicateStrategy, setDuplicateStrategy] =
    useState<InventoryImportDuplicateStrategy>('REVIEW');

  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [replacementAcknowledged, setReplacementAcknowledged] = useState(false);

  const [previewUpload, setPreviewUpload] = useState<BulkUploadRecordDto | null>(null);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [createMissingProducts, setCreateMissingProducts] = useState(canCreateProducts);
  const [resolutions, setResolutions] = useState<
    Record<string, { action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP'; productId?: string }>
  >({});

  const [history, setHistory] = useState<BulkUploadRecordDto[]>([]);
  const [confirmedBatch, setConfirmedBatch] = useState<BulkUploadRecordDto | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const list = await api.inventory.listUploads(effectiveBranchId);
      setHistory(list);
    } catch {
      // silent
    }
  }, [effectiveBranchId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const activeSheet = useMemo(
    () => analysis?.sheets.find((sheet) => sheet.name === sheetName) ?? null,
    [analysis, sheetName]
  );

  const effectiveHeaderRow = activeSheet
    ? Math.min(Math.max(headerRowIndex ?? activeSheet.headerRowIndex, 1), Math.max(activeSheet.rowCount, 1))
    : 1;

  const headers = useMemo(() => {
    if (!activeSheet) return [];
    const raw = activeSheet.previewRows[effectiveHeaderRow - 1] ?? [];
    const columnCount = Math.max(raw.length, activeSheet.columnCount);
    return Array.from({ length: columnCount }, (_unused, index) => {
      const cell = raw[index]?.trim();
      return cell || `Column ${index + 1}`;
    });
  }, [activeSheet, effectiveHeaderRow]);

  const columnMapping = useMemo(() => {
    const mapping: Partial<Record<InventoryImportFieldKey, string>> = {};
    if (!activeSheet) return mapping;
    for (const [rawIndex, field] of Object.entries(columnFields)) {
      if (field === 'ignore') continue;
      const header = headers[Number(rawIndex)];
      if (!header) continue;
      if (mapping[field]) continue;
      mapping[field] = header;
    }
    return mapping;
  }, [activeSheet, columnFields, headers]);

  const mappingIssues = useMemo(() => {
    const issues: string[] = [];
    if (!columnMapping.quantity) issues.push('Map one column to Stock Quantity.');
    if (!columnMapping.name && !columnMapping.sku) {
      issues.push('Map one column to Product Name or SKU.');
    }
    if (!uploadMode) issues.push('Choose how the uploaded quantities should apply.');
    return issues;
  }, [columnMapping, uploadMode]);

  const unresolvedAmbiguities = useMemo(() => {
    const rows = previewUpload?.rows ?? [];
    return rows.filter((row) => row.matchStatus === 'AMBIGUOUS' && !resolutions[row.id]);
  }, [previewUpload, resolutions]);

  const resetFlow = () => {
    setStage('UPLOAD');
    setSelectedFile(null);
    setAnalysis(null);
    setSheetName(null);
    setHeaderRowIndex(null);
    setColumnFields({});
    setUploadMode(null);
    setDuplicateStrategy('REVIEW');
    setPreviewUpload(null);
    setPreviewWarnings([]);
    setDuplicateWarning(null);
    setResolutions({});
    setReplacementAcknowledged(false);
    setConfirmedBatch(null);
  };

  const handleFile = async (file: File) => {
    setSelectedFile(file);
    setConfirmedBatch(null);
    setPreviewUpload(null);
    setInspecting(true);
    try {
      const result = await api.inventory.inspectBulkUpload(file);
      setAnalysis(result);
      const recommendedSheet =
        result.sheets.find((sheet) => sheet.name === result.recommendedSheetName) ?? result.sheets[0];
      setSheetName(recommendedSheet?.name ?? null);
      setHeaderRowIndex(recommendedSheet?.headerRowIndex ?? null);
      setColumnFields(
        recommendedSheet ? mappingFromSuggestions(recommendedSheet.suggestions) : {}
      );
      setStage('MAP');
      pushToast({
        title: `Detected ${result.sheets.length} sheet${result.sheets.length === 1 ? '' : 's'} in ${file.name}`,
        description: `Using “${recommendedSheet?.name ?? 'first sheet'}”. Confirm the header row and column meanings before building the preview.`,
        tone: 'accent',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to read spreadsheet',
        tone: 'error',
      });
      setSelectedFile(null);
    } finally {
      setInspecting(false);
    }
  };

  const selectSheet = (name: string) => {
    const sheet = analysis?.sheets.find((entry) => entry.name === name);
    setSheetName(name);
    setHeaderRowIndex(sheet?.headerRowIndex ?? null);
    setColumnFields(sheet ? mappingFromSuggestions(sheet.suggestions) : {});
  };

  const buildPreview = async () => {
    if (!selectedFile || !analysis || !uploadMode || !sheetName) return;
    setPreviewing(true);
    setConfirmedBatch(null);
    try {
      const targetBranchId =
        effectiveBranchId ??
        (user?.staff?.isSuperAdmin && activeBranchScope === 'ALL' ? branches[0]?.id : undefined);
      const res = await api.inventory.previewBulkUpload(selectedFile, uploadMode, {
        branchId: targetBranchId,
        columnMapping,
        sheetName,
        headerRowIndex: effectiveHeaderRow,
        duplicateStrategy,
      });
      setPreviewUpload(res.upload);
      setPreviewWarnings(res.warnings ?? []);
      setDuplicateWarning(res.duplicateWarning);
      setResolutions({});
      setReplacementAcknowledged(false);
      setStage('PREVIEW');
      pushToast({
        title: `Prepared ${res.upload.totalRows} row${res.upload.totalRows === 1 ? '' : 's'} for review`,
        tone: 'accent',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to build the preview',
        tone: 'error',
      });
    } finally {
      setPreviewing(false);
    }
  };

  const handleConfirm = async () => {
    if (!previewUpload) return;
    setConfirming(true);
    try {
      const result = await api.inventory.confirmBulkUpload({
        uploadId: previewUpload.id,
        createMissingProducts: canCreateProducts ? createMissingProducts : false,
        resolutions: Object.keys(resolutions).length > 0 ? resolutions : undefined,
      });
      setConfirmedBatch(result);
      setStage('DONE');
      pushToast({
        title: `Stock updated for ${result.successfulRows} product(s).`,
        tone: 'accent',
      });
      emitInventoryChanged('bulk-upload');
      await loadHistory();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to apply this import',
        tone: 'error',
      });
    } finally {
      setConfirming(false);
    }
  };

  const updateResolution = (
    rowId: string,
    action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP',
    productId?: string
  ) => {
    setResolutions((prev) => ({ ...prev, [rowId]: { action, productId } }));
  };

  const previewStats = previewUpload
    ? {
        newProducts: previewUpload.newProductsCount,
        updates: previewUpload.matchedRows,
        ambiguous: previewUpload.ambiguousRowsCount,
        skipped: previewUpload.invalidRows + previewUpload.duplicateSkuRows,
        critical: (previewUpload.rows ?? []).filter(
          (row) => row.proposedHealth === 'CRITICAL' || row.proposedHealth === 'OUT_OF_STOCK'
        ).length,
      }
    : null;

  const canConfirm =
    Boolean(previewUpload) &&
    canApprove &&
    !confirming &&
    !duplicateWarning &&
    unresolvedAmbiguities.length === 0 &&
    (uploadMode !== 'REPLACEMENT' || replacementAcknowledged);

  return (
    <AdminShell
      title="Excel & CSV Import"
      subtitle="Upload any reasonably structured supplier, closing-stock or purchase sheet. Ruchiloka reads the columns, prepares every change, and waits for your confirmation before touching stock."
      requiredPermission="inventory.upload"
      breadcrumbs={[{ label: 'Excel Import' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getTemplateUrl('xlsx');
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>Optional Sample Excel</span>
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = api.inventory.getTemplateUrl('csv');
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-cognac" />
            <span>Sample CSV</span>
          </button>
        </div>
      }
    >
      {/* Step 1 — Upload */}
      <div className="rounded-3xl glass-panel p-6 space-y-5">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold uppercase tracking-wider">
          {(['Upload', 'Map columns', 'Choose stock action', 'Review'] as const).map((label, index) => {
            const activeIndex =
              stage === 'UPLOAD' ? 0 : stage === 'MAP' ? 2 : 3;
            const done = index < activeIndex;
            const active = index === activeIndex;
            return (
              <React.Fragment key={label}>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                    active
                      ? 'bg-dark-brown text-cream'
                      : done
                        ? 'bg-[#E8F2EA] text-[#2B5838]'
                        : 'bg-beige/70 text-coffee-muted'
                  }`}
                >
                  {done ? <CheckCircle2 className="h-3 w-3" /> : null}
                  {`${index + 1}. ${label}`}
                </span>
                {index < 3 && <ArrowRight className="h-3 w-3 text-coffee-soft" />}
              </React.Fragment>
            );
          })}
        </div>

        <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CBB497] bg-white/60 px-6 py-10 text-center transition-all hover:border-cognac hover:bg-white/85 cursor-pointer">
          {inspecting ? (
            <Loader2 className="h-8 w-8 animate-spin text-cognac" />
          ) : (
            <Upload className="h-8 w-8 text-cognac" />
          )}
          <span className="font-serif text-xl font-semibold text-dark-brown">
            {selectedFile ? selectedFile.name : 'Drop your inventory spreadsheet here'}
          </span>
          <span className="max-w-lg text-xs leading-relaxed text-coffee-muted">
            .xlsx, .xls or .csv — up to 2,500 product rows. Column names do not have to match our sample:
            the importer recognises common supplier layouts and lets you correct any column it is
            unsure about.
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-cognac">
            Browse files
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.xlsm,.csv,.txt,.tsv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* Step 2 — Sheet & column mapping */}
      {stage !== 'UPLOAD' && analysis && (
        <div className="rounded-3xl glass-panel p-6 space-y-5">
          <div className="flex flex-col gap-2 border-b border-[#DECDB6]/70 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                Step 2 · Understand the spreadsheet
              </h2>
              <p className="mt-0.5 text-xs text-coffee-muted">
                {analysis.fileName}
                {analysis.format === 'csv' ? ' · CSV' : ' · Excel workbook'}
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-coffee">
              <span>Header row</span>
              <input
                type="number"
                min={1}
                value={effectiveHeaderRow}
                onChange={(e) => setHeaderRowIndex(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-xl border border-[#DECDB6] bg-white px-2.5 py-1.5 font-mono text-xs text-dark-brown"
              />
            </label>
          </div>

          {(analysis.warnings ?? []).length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-[#E7D2AE] bg-[#FDF7EA] p-4 text-xs text-[#7A5318]">
              {analysis.warnings.map((warning) => (
                <p key={warning} className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{warning}</span>
                </p>
              ))}
            </div>
          )}

          {analysis.sheets.length > 1 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
                Which sheet holds the inventory?
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {analysis.sheets.map((sheet) => (
                  <button
                    key={sheet.name}
                    type="button"
                    onClick={() => selectSheet(sheet.name)}
                    className={`rounded-2xl border p-3.5 text-left transition-all ${
                      sheet.name === sheetName
                        ? 'border-cognac bg-white shadow-xs'
                        : 'border-[#DECDB6] bg-white/60 hover:border-cognac'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Table2 className="h-3.5 w-3.5 text-cognac" />
                      <span className="truncate text-xs font-semibold text-dark-brown">
                        {sheet.name}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-coffee-muted">
                      {sheet.rowCount} rows · {sheet.columnCount} columns · header row{' '}
                      {sheet.headerRowIndex}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeSheet && (
            <>
              <div className="space-y-1.5">
                <p className="text-[11px] text-coffee-muted">
                  The highlighted row is treated as the header. Change the header row number above
                  if the titles sit lower in the sheet.
                </p>
                <div className="overflow-x-auto rounded-2xl border border-[#DECDB6]/75 bg-white/70">
                  <table className="w-full border-collapse text-left text-xs">
                    <tbody className="divide-y divide-[#DECDB6]/50">
                      {activeSheet.previewRows.slice(0, 8).map((row, rowIndex) => {
                        const isHeader = rowIndex + 1 === effectiveHeaderRow;
                        return (
                          <tr
                            key={rowIndex}
                            className={isHeader ? 'bg-[#FDF1DE] font-semibold text-dark-brown' : ''}
                          >
                            <td className="w-12 px-3 py-2 font-mono text-[10px] text-coffee-muted">
                              {rowIndex + 1}
                            </td>
                            {headers.map((_header, cellIndex) => (
                              <td
                                key={cellIndex}
                                className="max-w-[190px] truncate px-3 py-2 text-coffee"
                              >
                                {row[cellIndex]?.trim() || (
                                  <span className="text-coffee-soft">—</span>
                                )}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
                    Column meanings
                  </p>
                  <p className="text-[11px] text-coffee-muted">
                    {activeSheet.suggestions.filter((entry) => entry.field !== 'ignore').length}{' '}
                    columns recognised · change anything that looks wrong
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {headers.map((header, index) => {
                    const suggestion = activeSheet.suggestions.find(
                      (entry) => entry.columnIndex === index
                    );
                    const field = columnFields[index] ?? 'ignore';
                    const unsaved =
                      effectiveHeaderRow !== activeSheet.headerRowIndex && !suggestion;
                    return (
                      <div
                        key={`${header}-${index}`}
                        className="rounded-2xl border border-[#DECDB6]/80 bg-white/75 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-dark-brown">
                            {header || `Column ${index + 1}`}
                          </span>
                          {suggestion && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                                CONFIDENCE_STYLES[suggestion.confidence] ??
                                'bg-beige text-coffee-muted'
                              }`}
                            >
                              {suggestion.confidence.toLowerCase()} confidence
                            </span>
                          )}
                          {unsaved && (
                            <span className="rounded-full bg-beige px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-coffee-muted">
                              manual
                            </span>
                          )}
                        </div>
                        <select
                          value={field}
                          onChange={(e) =>
                            setColumnFields((prev) => ({
                              ...prev,
                              [index]: e.target.value as InventoryImportFieldKey,
                            }))
                          }
                          className="mt-2 w-full rounded-xl border border-[#DECDB6] bg-cream px-2.5 py-1.5 text-xs text-dark-brown focus:border-cognac focus:outline-none"
                        >
                          {FIELD_OPTIONS.map((option) => (
                            <option key={option.key} value={option.key}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1.5 line-clamp-2 text-[11px] text-coffee-muted">
                          {suggestion?.reason ?? 'No automatic suggestion — choose a field or ignore.'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
                  How should the uploaded quantity apply?
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setUploadMode('REPLACEMENT')}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      uploadMode === 'REPLACEMENT'
                        ? 'border-dark-brown bg-dark-brown text-cream shadow-xs'
                        : 'border-[#DECDB6] bg-white/75 text-dark-brown hover:border-cognac'
                    }`}
                  >
                    <div className="font-serif text-lg font-semibold">Replace existing stock</div>
                    <p
                      className={`mt-1 text-xs ${
                        uploadMode === 'REPLACEMENT' ? 'text-cream/80' : 'text-coffee-muted'
                      }`}
                    >
                      The uploaded count becomes the new closing stock. 10 → 2 becomes 2.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadMode('ADDITION')}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      uploadMode === 'ADDITION'
                        ? 'border-dark-brown bg-dark-brown text-cream shadow-xs'
                        : 'border-[#DECDB6] bg-white/75 text-dark-brown hover:border-cognac'
                    }`}
                  >
                    <div className="font-serif text-lg font-semibold">Add received stock</div>
                    <p
                      className={`mt-1 text-xs ${
                        uploadMode === 'ADDITION' ? 'text-cream/80' : 'text-coffee-muted'
                      }`}
                    >
                      Uploaded quantities are added to what is already on the shelf. 10 + 5 = 15.
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
                  If the same product appears twice
                </p>
                <div className="flex flex-wrap gap-2">
                  {DUPLICATE_OPTIONS.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      title={option.hint}
                      onClick={() => setDuplicateStrategy(option.key)}
                      className={`rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                        duplicateStrategy === option.key
                          ? 'border-cognac bg-cognac text-white'
                          : 'border-[#DECDB6] bg-white/80 text-coffee hover:border-cognac'
                      }`}
                    >
                      {option.title}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-coffee-muted">
                  {DUPLICATE_OPTIONS.find((option) => option.key === duplicateStrategy)?.hint}
                </p>
              </div>

              {mappingIssues.length > 0 && (
                <div className="rounded-2xl border border-[#E7D2AE] bg-[#FDF7EA] p-4 text-xs text-[#7A5318]">
                  {mappingIssues.map((issue) => (
                    <p key={issue} className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{issue}</span>
                    </p>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DECDB6]/70 pt-4">
                <button
                  type="button"
                  onClick={resetFlow}
                  className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee"
                >
                  Start over
                </button>
                <button
                  type="button"
                  disabled={previewing || mappingIssues.length > 0}
                  onClick={() => void buildPreview()}
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream transition-colors hover:bg-coffee disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {previewing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5 text-cognac-light" />
                  )}
                  <span>Build preview</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 3 — Review & confirm */}
      {stage === 'PREVIEW' && previewUpload && previewStats && (
        <div className="rounded-3xl glass-panel p-6 space-y-5">
          <div className="flex flex-col gap-2 border-b border-[#DECDB6]/70 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                Step 3 · Review the exact impact ({previewUpload.uploadCode})
              </h2>
              <p className="mt-0.5 text-xs text-coffee-muted">
                Nothing is saved yet. {previewStats.updates} updates · {previewStats.newProducts} new
                products · {previewStats.ambiguous} possible matches · {previewStats.skipped} rows
                skipped · {previewStats.critical} turning critical
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-beige px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-coffee">
              {uploadMode === 'REPLACEMENT' ? 'Replacing stock' : 'Adding stock'}
            </span>
          </div>

          {duplicateWarning && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#EEACA5] bg-[#FFF0EE] p-4 text-xs text-[#A82419]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{duplicateWarning}</span>
            </div>
          )}

          {previewWarnings.length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-[#E7D2AE] bg-[#FDF7EA] p-4 text-xs text-[#7A5318]">
              {previewWarnings.map((warning) => (
                <p key={warning} className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{warning}</span>
                </p>
              ))}
            </div>
          )}

          {unresolvedAmbiguities.length > 0 && (
            <div className="rounded-2xl border border-[#E7D2AE] bg-[#FDF7EA] p-4 text-xs text-[#7A5318]">
              <p className="flex items-start gap-2 font-semibold">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {unresolvedAmbiguities.length} row(s) look similar to existing products. Choose a
                match, create a new product, or skip each one before importing.
              </p>
            </div>
          )}

          {previewStats.newProducts > 0 && canCreateProducts && (
            <label className="inline-flex items-center gap-2 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-medium text-dark-brown">
              <input
                type="checkbox"
                checked={createMissingProducts}
                onChange={(e) => setCreateMissingProducts(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBB497] text-cognac"
              />
              <span>Create products that are not in the catalogue yet</span>
            </label>
          )}

          <div className="overflow-x-auto rounded-2xl border border-[#DECDB6]/75">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#DECDB6] bg-[#F7F0DF]/90 text-[11px] font-semibold text-coffee-muted">
                  <th className="px-3 py-3">Row</th>
                  <th className="px-3 py-3">Product</th>
                  <th className="px-3 py-3">Result</th>
                  <th className="px-3 py-3 text-right">Current</th>
                  <th className="px-3 py-3 text-right">Uploaded</th>
                  <th className="px-3 py-3 text-right">Final</th>
                  <th className="px-3 py-3">Action / notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DECDB6]/60 bg-white/75">
                {(previewUpload.rows ?? []).map((row) => {
                  const resolution = resolutions[row.id];
                  return (
                    <tr
                      key={row.id}
                      className={
                        row.matchStatus === 'INVALID' ||
                        row.matchStatus === 'DUPLICATE_ROW' ||
                        row.matchStatus === 'DUPLICATE_SKU'
                          ? 'bg-[#FFF0EE]/75'
                          : row.matchStatus === 'AMBIGUOUS'
                            ? 'bg-[#FFF8EB]'
                            : row.matchStatus === 'NEW_PRODUCT'
                              ? 'bg-[#E6F0F5]/60'
                              : ''
                      }
                    >
                      <td className="px-3 py-3 font-mono text-coffee-muted">{row.rowNumber}</td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-dark-brown">
                          {row.rawName || row.rawSku}
                        </div>
                        <div className="text-[11px] text-coffee-muted">
                          {row.rawCompany || 'No company supplied'}
                          {row.rawCategory ? ` · ${row.rawCategory}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                            row.matchStatus === 'MATCHED'
                              ? 'bg-[#E8F2EA] text-[#2B5838]'
                              : row.matchStatus === 'NEW_PRODUCT' || row.matchStatus === 'UNMATCHED'
                                ? 'bg-[#E6F0F5] text-[#2F5B73]'
                                : row.matchStatus === 'AMBIGUOUS'
                                  ? 'bg-[#FDF1DE] text-[#8E5316]'
                                  : 'bg-[#FDE2DF] text-[#A82419]'
                          }`}
                        >
                          {row.matchStatus.replace(/_/g, ' ')}
                        </span>
                        {row.matchedProductName && (
                          <div className="mt-1 text-[11px] text-coffee-muted">
                            #{row.matchedProductNumber} {row.matchedProductName}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {row.existingQuantity !== null ? row.existingQuantity : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        {row.uploadedQuantity !== null ? row.uploadedQuantity : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold tabular-nums">
                        {row.proposedQuantity !== null ? row.proposedQuantity : '—'}
                      </td>
                      <td className="px-3 py-3">
                        {row.matchStatus === 'AMBIGUOUS' ? (
                          <select
                            value={
                              resolution?.action === 'USE_EXISTING'
                                ? resolution.productId ?? ''
                                : resolution?.action ?? ''
                            }
                            onChange={(e) => {
                              const value = e.target.value;
                              if (!value) return;
                              if (value === '__CREATE_NEW__') {
                                updateResolution(row.id, 'CREATE_NEW');
                              } else if (value === '__SKIP__') {
                                updateResolution(row.id, 'SKIP');
                              } else {
                                updateResolution(row.id, 'USE_EXISTING', value);
                              }
                            }}
                            className={`w-full rounded-xl border bg-white px-2.5 py-1 text-[11px] ${
                              resolution
                                ? 'border-[#DECDB6] text-dark-brown'
                                : 'border-[#C9822B] text-[#8E5316]'
                            }`}
                          >
                            <option value="">Choose a product…</option>
                            {row.candidates.map((candidate) => (
                              <option key={candidate.productId} value={candidate.productId}>
                                #{candidate.productNumber} {candidate.companyName} — {candidate.name}
                              </option>
                            ))}
                            {canCreateProducts && (
                              <option value="__CREATE_NEW__">+ Add as new product</option>
                            )}
                            <option value="__SKIP__">Skip this row</option>
                          </select>
                        ) : row.validationError ? (
                          <span className="text-[#A82419]">{row.validationError}</span>
                        ) : (
                          <div className="space-y-1">
                            {row.proposedHealth && (
                              <StockHealthBadge health={row.proposedHealth} compact />
                            )}
                            {(row.proposedFieldChanges ?? []).length > 0 && (
                              <div className="text-[11px] text-coffee-muted">
                                {(row.proposedFieldChanges ?? []).map((change) => (
                                  <div key={change.field}>
                                    {change.field}: {change.from ?? '—'} → {change.to}
                                  </div>
                                ))}
                              </div>
                            )}
                            {!row.proposedHealth &&
                              (row.proposedFieldChanges ?? []).length === 0 && (
                                <span className="text-coffee-muted">Ready</span>
                              )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-[#DECDB6]/80 bg-white/70 p-4 space-y-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
                Final confirmation
              </p>
              <p className="mt-1 text-xs text-coffee">
                You are about to import <strong>{previewUpload.totalRows}</strong> rows:{' '}
                {previewStats.newProducts} new product(s), {previewStats.updates} existing product
                update(s), {previewStats.critical} becoming critical or out of stock.
              </p>
              <p className="mt-1 text-xs font-semibold text-dark-brown">
                {uploadMode === 'REPLACEMENT'
                  ? 'Uploaded quantities will replace existing stock.'
                  : 'Uploaded quantities will be added to existing stock.'}
              </p>
            </div>

            {uploadMode === 'REPLACEMENT' && (
              <label className="flex items-start gap-2 text-xs text-[#A82419]">
                <input
                  type="checkbox"
                  checked={replacementAcknowledged}
                  onChange={(e) => setReplacementAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBB497] text-cognac"
                />
                <span>
                  I understand this replaces shelf quantities and may reduce stock for products in
                  this file.
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setStage('MAP')}
                className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee"
              >
                Back to mapping
              </button>
              {canApprove ? (
                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void handleConfirm()}
                  className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream transition-colors hover:bg-coffee disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {confirming ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-cognac-light" />
                  )}
                  <span>
                    {confirming
                      ? 'Applying import…'
                      : unresolvedAmbiguities.length > 0
                        ? `Resolve ${unresolvedAmbiguities.length} row(s) first`
                        : 'Confirm & update inventory'}
                  </span>
                </button>
              ) : (
                <span className="text-xs text-coffee-muted">
                  You can prepare this import, but an approver must confirm it.
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Completion */}
      {stage === 'DONE' && confirmedBatch && (
        <div className="rounded-3xl border border-[#B6D0BD] bg-[#F5FAF6] p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-[#2B5838]">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
              <div>
                <h3 className="font-serif text-xl font-semibold">
                  Import completed ({confirmedBatch.uploadCode})
                </h3>
                <p className="mt-1 text-xs leading-relaxed">
                  {confirmedBatch.successfulRows} product(s) updated ·{' '}
                  {confirmedBatch.stockIncreasesCount} stock increases ·{' '}
                  {confirmedBatch.stockDecreasesCount} reductions ·{' '}
                  {confirmedBatch.failedRows} row(s) skipped.
                </p>
                <p className="mt-1 text-[11px] text-[#2B5838]/80">
                  Every change was written in one transaction and recorded in the stock movement
                  history.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={api.inventory.getUploadReportUrl(confirmedBatch.id, 'xlsx')}
                className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download report</span>
              </a>
              <a
                href="/admin/inventory"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#B6D0BD] bg-white px-4 py-2 text-xs font-semibold text-[#2B5838]"
              >
                View inventory
              </a>
            </div>
          </div>
          <button
            type="button"
            onClick={resetFlow}
            className="rounded-full border border-[#B6D0BD] bg-white px-5 py-2 text-xs font-semibold text-[#2B5838]"
          >
            Import another spreadsheet
          </button>
        </div>
      )}

      {/* History */}
      <div className="rounded-3xl glass-panel p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-cognac" />
            <h2 className="font-serif text-xl font-semibold text-dark-brown">
              Recent spreadsheet imports
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-coffee hover:text-cognac"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {history.length === 0 ? (
          <p className="py-6 text-center text-xs text-coffee-muted">No spreadsheets imported yet.</p>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DECDB6]/75 bg-white/75 p-4 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-dark-brown">{entry.uploadCode}</span>
                    <span className="font-semibold text-coffee">{entry.fileName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        entry.status === 'CONFIRMED'
                          ? 'bg-[#E8F2EA] text-[#2B5838]'
                          : 'bg-beige text-coffee-muted'
                      }`}
                    >
                      {entry.status}
                    </span>
                    <span className="rounded-full bg-beige/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-coffee-muted">
                      {entry.uploadMode === 'REPLACEMENT' ? 'REPLACE' : 'ADD'}
                    </span>
                  </div>
                  <p className="mt-1 text-coffee-muted">
                    {entry.successfulRows}/{entry.totalRows} applied · {entry.failedRows} skipped ·
                    uploaded by {entry.uploadedByEmail} ·{' '}
                    {new Date(entry.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
                <a
                  href={api.inventory.getUploadReportUrl(entry.id, 'xlsx')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#DECDB6] bg-white px-3.5 py-1.5 font-semibold text-coffee hover:border-cognac"
                >
                  <Download className="h-3.5 w-3.5 text-cognac" />
                  <span>Report</span>
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
