'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { BulkUploadMode, BulkUploadRecordDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { canUser } from '@/lib/auth/permissions';
import { emitInventoryChanged } from '@/lib/inventorySync';
import { AdminShell } from '@/components/admin/AdminShell';
import { StockHealthBadge } from '@/components/admin/StockHealthBadge';

export function BulkUploadView() {
  const { user, pushToast } = useApp();
  const canApprove = canUser(user, 'inventory.upload.approve');
  const canCreateProducts = canUser(user, 'inventory.create');

  const [uploadMode, setUploadMode] = useState<BulkUploadMode>('REPLACEMENT');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [previewUpload, setPreviewUpload] = useState<BulkUploadRecordDto | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [createMissingProducts, setCreateMissingProducts] = useState(canCreateProducts);
  const [resolutions, setResolutions] = useState<
    Record<string, { action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP'; productId?: string }>
  >({});

  const [history, setHistory] = useState<BulkUploadRecordDto[]>([]);
  const [confirmedBatch, setConfirmedBatch] = useState<BulkUploadRecordDto | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const list = await api.inventory.listUploads();
      setHistory(list);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handlePreviewFile = async (fileToUpload: File, mode = uploadMode) => {
    setSelectedFile(fileToUpload);
    setConfirmedBatch(null);
    setPreviewing(true);
    try {
      const res = await api.inventory.previewBulkUpload(fileToUpload, mode);
      setPreviewUpload(res.upload);
      setDuplicateWarning(res.duplicateWarning);

      // Default ambiguity selections smoothly to the first candidate if present
      const initRes: Record<string, { action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP'; productId?: string }> = {};
      for (const r of res.upload.rows ?? []) {
        if (r.matchStatus === 'AMBIGUOUS' && r.candidates.length > 0) {
          initRes[r.id] = { action: 'USE_EXISTING', productId: r.candidates[0].productId };
        }
      }
      setResolutions(initRes);
      pushToast({
        title: `Scanned ${res.upload.totalRows} rows cleanly. Review below before confirming.`,
        tone: 'accent',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to read spreadsheet',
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
      setPreviewUpload(null);
      setSelectedFile(null);
      pushToast({
        title: `Stock updated cleanly for ${result.successfulRows} row(s).`,
        tone: 'accent',
      });
      emitInventoryChanged('bulk-upload');
      await loadHistory();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to apply upload',
        tone: 'error',
      });
    } finally {
      setConfirming(false);
    }
  };

  return (
    <AdminShell
      title="Excel & CSV Upload"
      subtitle="Upload your kitchen stock sheet by Company Name and Product Name — no technical codes needed. Preview every change before applying."
      requiredPermission="inventory.upload"
      breadcrumbs={[{ label: 'Excel Upload' }]}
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
            <span>Download Sample Excel</span>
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
      {/* Step 1 & 2: Mode Selector & Upload Dropzone */}
      <div className="rounded-3xl glass-panel p-6 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
            Step 1 · How should quantities from your file apply?
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setUploadMode('REPLACEMENT');
                if (selectedFile) void handlePreviewFile(selectedFile, 'REPLACEMENT');
              }}
              className={`rounded-2xl border p-4 text-left transition-all ${
                uploadMode === 'REPLACEMENT'
                  ? 'border-dark-brown bg-dark-brown text-cream shadow-xs'
                  : 'border-[#DECDB6] bg-white/75 text-dark-brown hover:border-cognac'
              }`}
            >
              <div className="font-serif text-lg font-semibold">Replace Existing Stock</div>
              <p className={`mt-1 text-xs ${uploadMode === 'REPLACEMENT' ? 'text-cream/80' : 'text-coffee-muted'}`}>
                Daily closing stock sheet — replaces current shelf quantities with the exact count in your file.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setUploadMode('ADDITION');
                if (selectedFile) void handlePreviewFile(selectedFile, 'ADDITION');
              }}
              className={`rounded-2xl border p-4 text-left transition-all ${
                uploadMode === 'ADDITION'
                  ? 'border-dark-brown bg-dark-brown text-cream shadow-xs'
                  : 'border-[#DECDB6] bg-white/75 text-dark-brown hover:border-cognac'
              }`}
            >
              <div className="font-serif text-lg font-semibold">Add Newly Received Stock</div>
              <p className={`mt-1 text-xs ${uploadMode === 'ADDITION' ? 'text-cream/80' : 'text-coffee-muted'}`}>
                Incoming stock sheet — adds the uploaded numbers on top of what is already in stock.
              </p>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-cognac">
            Step 2 · Choose your .xlsx or .csv file
          </p>
          <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CBB497] bg-white/60 px-6 py-8 cursor-pointer hover:border-cognac hover:bg-white/85 transition-all text-center">
            {previewing ? (
              <Loader2 className="h-7 w-7 animate-spin text-cognac" />
            ) : (
              <Upload className="h-7 w-7 text-cognac" />
            )}
            <span className="font-serif text-xl font-semibold text-dark-brown">
              {selectedFile ? selectedFile.name : 'Drop your spreadsheet here or click to browse'}
            </span>
            <span className="text-xs text-coffee-muted max-w-md">
              Columns expected: <strong>Company Name</strong>, <strong>Product Name</strong>, <strong>Quantity</strong> (plus optional Category, Subcategory, Unit, Minimum Quantity). Blank optional cells keep existing values safely untouched.
            </span>
            <input
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handlePreviewFile(file);
              }}
            />
          </label>
        </div>
      </div>

      {/* Confirmation Banner if Just Applied */}
      {confirmedBatch && (
        <div className="rounded-3xl border border-[#B6D0BD] bg-[#F5FAF6] p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[#2B5838]">
              <CheckCircle2 className="h-6 w-6 shrink-0" />
              <div>
                <h3 className="font-serif text-xl font-semibold">
                  Upload Applied ({confirmedBatch.uploadCode})
                </h3>
                <p className="text-xs">
                  {confirmedBatch.successfulRows} products updated ({confirmedBatch.stockIncreasesCount} increased, {confirmedBatch.stockDecreasesCount} decreased), {confirmedBatch.failedRows} skipped.
                </p>
              </div>
            </div>
            <a
              href={api.inventory.getUploadReportUrl(confirmedBatch.id, 'xlsx')}
              className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Summary Sheet</span>
            </a>
          </div>
        </div>
      )}

      {/* Step 3: Interactive Preview & Ambiguity Resolver */}
      {previewUpload && (
        <div className="rounded-3xl glass-panel p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#DECDB6]/70 pb-4">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-dark-brown">
                Step 3 · Preview Before Applying ({previewUpload.uploadCode})
              </h2>
              <p className="text-xs text-coffee-muted mt-0.5">
                <strong>{previewUpload.matchedRows}</strong> matched ·{' '}
                <strong>{previewUpload.newProductsCount}</strong> new products ·{' '}
                <strong>{previewUpload.ambiguousRowsCount}</strong> need selection ·{' '}
                <strong>{previewUpload.invalidRows + previewUpload.duplicateSkuRows}</strong> skipped/errors
              </p>
            </div>

            {canCreateProducts && (previewUpload.newProductsCount > 0 || previewUpload.unmatchedRows > 0) && (
              <label className="inline-flex items-center gap-2 rounded-full border border-[#DECDB6] bg-white/85 px-4 py-2 text-xs font-medium text-dark-brown cursor-pointer">
                <input
                  type="checkbox"
                  checked={createMissingProducts}
                  onChange={(e) => setCreateMissingProducts(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBB497] text-cognac"
                />
                <span>Automatically create new products</span>
              </label>
            )}
          </div>

          {duplicateWarning && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#EEACA5] bg-[#FFF0EE] p-4 text-xs text-[#A82419]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{duplicateWarning}</span>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-[#DECDB6]/75">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F7F0DF]/90 border-b border-[#DECDB6] text-xs font-semibold text-coffee-muted">
                  <th className="py-3 px-3">Row</th>
                  <th className="py-3 px-3">Sheet company &amp; product</th>
                  <th className="py-3 px-3">Match result</th>
                  <th className="py-3 px-3 text-right">Current</th>
                  <th className="py-3 px-3 text-right">Uploaded</th>
                  <th className="py-3 px-3 text-right">After save</th>
                  <th className="py-3 px-3">Details / action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DECDB6]/60 bg-white/75">
                {(previewUpload.rows ?? []).map((r) => {
                  const resVal = resolutions[r.id];
                  return (
                    <tr
                      key={r.id}
                      className={
                        r.matchStatus === 'INVALID' || r.matchStatus === 'DUPLICATE_ROW' || r.matchStatus === 'DUPLICATE_SKU'
                          ? 'bg-[#FFF0EE]/75'
                          : r.matchStatus === 'AMBIGUOUS'
                            ? 'bg-[#FFF8EB]'
                            : r.matchStatus === 'NEW_PRODUCT'
                              ? 'bg-[#E6F0F5]/60'
                              : ''
                      }
                    >
                      <td className="py-3 px-3 font-mono text-coffee-muted">{r.rowNumber}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-dark-brown">{r.rawName || r.rawSku}</div>
                        <div className="text-[11px] text-coffee-muted">
                          {r.rawCompany || 'No Company Specified'}
                          {r.rawCategory ? ` · ${r.rawCategory}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                            r.matchStatus === 'MATCHED'
                              ? 'bg-[#E8F2EA] text-[#2B5838]'
                              : r.matchStatus === 'NEW_PRODUCT' || r.matchStatus === 'UNMATCHED'
                                ? 'bg-[#E6F0F5] text-[#2F5B73]'
                                : r.matchStatus === 'AMBIGUOUS'
                                  ? 'bg-[#FDF1DE] text-[#8E5316]'
                                  : 'bg-[#FDE2DF] text-[#A82419]'
                          }`}
                        >
                          {r.matchStatus.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {r.existingQuantity !== null ? r.existingQuantity : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                        {r.uploadedQuantity !== null ? r.uploadedQuantity : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                        {r.proposedQuantity !== null ? r.proposedQuantity : '—'}
                      </td>
                      <td className="py-3 px-3">
                        {r.matchStatus === 'AMBIGUOUS' && r.candidates.length > 0 ? (
                          <select
                            value={
                              resVal?.action === 'USE_EXISTING'
                                ? resVal.productId
                                : resVal?.action ?? r.candidates[0]?.productId
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__CREATE_NEW__') {
                                setResolutions((prev) => ({ ...prev, [r.id]: { action: 'CREATE_NEW' } }));
                              } else if (val === '__SKIP__') {
                                setResolutions((prev) => ({ ...prev, [r.id]: { action: 'SKIP' } }));
                              } else {
                                setResolutions((prev) => ({
                                  ...prev,
                                  [r.id]: { action: 'USE_EXISTING', productId: val },
                                }));
                              }
                            }}
                            className="w-full rounded-xl border border-[#C9822B] bg-white px-2.5 py-1 text-[11px] text-dark-brown"
                          >
                            {r.candidates.map((cand) => (
                              <option key={cand.productId} value={cand.productId}>
                                Match: #{cand.productNumber} {cand.companyName} — {cand.name}
                              </option>
                            ))}
                            {canCreateProducts && (
                              <option value="__CREATE_NEW__">+ Add as New Product</option>
                            )}
                            <option value="__SKIP__">Skip Row</option>
                          </select>
                        ) : r.validationError ? (
                          <span className="text-[#A82419]">{r.validationError}</span>
                        ) : r.proposedHealth ? (
                          <StockHealthBadge health={r.proposedHealth} compact />
                        ) : (
                          <span className="text-coffee-muted">Ready</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setPreviewUpload(null);
                setSelectedFile(null);
              }}
              className="rounded-full border border-[#DECDB6] bg-white px-5 py-2.5 text-xs font-semibold text-coffee"
            >
              Discard Preview
            </button>
            {canApprove && (
              <button
                type="button"
                disabled={confirming || Boolean(duplicateWarning)}
                onClick={() => void handleConfirm()}
                className="inline-flex items-center gap-2 rounded-full bg-dark-brown px-6 py-2.5 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-50"
              >
                {confirming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-cognac-light" />
                )}
                <span>Confirm &amp; Update Stock</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Past Uploads History */}
      <div className="rounded-3xl glass-panel p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-cognac" />
            <h2 className="font-serif text-xl font-semibold text-dark-brown">
              Recent Spreadsheet Uploads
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
          <p className="py-6 text-center text-xs text-coffee-muted">No spreadsheets uploaded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 10).map((u) => (
              <div
                key={u.id}
                className="rounded-2xl border border-[#DECDB6]/75 bg-white/75 p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-dark-brown">{u.uploadCode}</span>
                    <span className="font-semibold text-coffee">{u.fileName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        u.status === 'CONFIRMED'
                          ? 'bg-[#E8F2EA] text-[#2B5838]'
                          : 'bg-beige text-coffee-muted'
                      }`}
                    >
                      {u.status}
                    </span>
                  </div>
                  <p className="mt-1 text-coffee-muted">
                    {u.uploadMode === 'REPLACEMENT' ? 'Daily Closing Replace' : 'Added Received Stock'} ·{' '}
                    {u.successfulRows}/{u.totalRows} updated · Uploaded by {u.uploadedByEmail} ·{' '}
                    {new Date(u.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
                <a
                  href={api.inventory.getUploadReportUrl(u.id, 'xlsx')}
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
