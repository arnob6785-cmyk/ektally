import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { AppMode, AppUser, ExpenseCategoryItem } from '../../types';
import { useMode } from '../../context/ModeContext';
import { dbService } from '../../lib/api/db';
import { parseExpensesCsvText } from '../../lib/businessCalc';
import {
  downloadExpenseImportSampleCsv,
  formatMoney,
} from '../../lib/utils';
import {
  ExpenseImportRowInput,
  expenseImportRowSchema,
} from '../../lib/validators/schemas';
import { Button, Modal } from '../ui';

interface ExpenseCsvImportModalProps {
  open: boolean;
  user: AppUser;
  defaultMode: AppMode;
  categories: ExpenseCategoryItem[];
  onClose: () => void;
  onImported: (importedCount: number) => void;
}

interface ParsedExpensePreview {
  rowIndex: number;
  title: string;
  date: string;
  category: string;
  amount: number;
  currency: 'BDT' | 'USD';
  paymentStatus: string;
  valid: boolean;
  error?: string;
  data?: ExpenseImportRowInput;
}

export const ExpenseCsvImportModal: React.FC<ExpenseCsvImportModalProps> = ({
  open,
  user,
  defaultMode,
  categories,
  onClose,
  onImported,
}) => {
  const { activeBusinessId } = useMode();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const preview = useMemo(() => {
    if (!csvText.trim()) {
      return { rows: [] as ParsedExpensePreview[], skippedErrors: [] as Array<{ rowNumber: number; reason: string }> };
    }
    const parsed = parseExpensesCsvText(csvText, defaultMode, categories);
    const rows: ParsedExpensePreview[] = parsed.rows.map((candidate, idx) => {
      const checked = expenseImportRowSchema.safeParse(candidate);
      if (checked.success) {
        return {
          rowIndex: idx + 1,
          title: checked.data.title,
          date: checked.data.date,
          category: checked.data.category,
          amount: checked.data.amount,
          currency: checked.data.currency,
          paymentStatus: checked.data.paymentStatus || 'paid',
          valid: true,
          data: checked.data,
        };
      }
      return {
        rowIndex: idx + 1,
        title: candidate.title || '(Missing Title)',
        date: candidate.date || '—',
        category: candidate.category || '—',
        amount: candidate.amount || 0,
        currency: candidate.currency || 'BDT',
        paymentStatus: candidate.paymentStatus || 'paid',
        valid: false,
        error: checked.error.issues[0]?.message || 'Invalid expense row',
      };
    });
    return {
      rows,
      skippedErrors: parsed.skippedErrors,
    };
  }, [csvText, defaultMode, categories]);

  const validRows = useMemo(
    () =>
      preview.rows
        .filter((r): r is ParsedExpensePreview & { data: ExpenseImportRowInput } =>
          Boolean(r.valid && r.data)
        )
        .map((r) => r.data),
    [preview.rows]
  );

  const invalidCount = preview.rows.length - validRows.length + preview.skippedErrors.length;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFileName(file.name);
    const text = await file.text();
    setCsvText(text);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0) return;
    if (validRows.length > 500) {
      setErrorMsg('Maximum 500 expense rows per CSV batch. Please split larger files.');
      return;
    }
    setImporting(true);
    setErrorMsg(null);
    try {
      const count = await dbService.importExpensesCsv(user, validRows, activeBusinessId);
      setCsvText('');
      setFileName('');
      onImported(count);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to import expense CSV.');
    } finally {
      setImporting(false);
    }
  };

  const handleResetAndClose = () => {
    if (importing) return;
    setCsvText('');
    setFileName('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleResetAndClose}
      maxWidthClass="max-w-4xl"
      title="Import Expenses from CSV"
      subtitle="Upload an EkTally Expense CSV export or custom spreadsheet with Date, Title, Category, and Total Amount."
    >
      <div className="p-4 sm:p-6 space-y-4">
        {errorMsg && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a]">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose CSV File</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={downloadExpenseImportSampleCsv}
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              <span>Download Sample CSV</span>
            </Button>
          </div>
          {fileName && (
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700 dark:text-[#4ade80]">
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[220px]">{fileName}</span>
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Paste Expense CSV Data (or choose file above)
          </label>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={`Mode,Date,Title,CategoryKey,Quantity,Per Piece Price,Total Amount,Paid Amount,Due Amount,Payment Status,Currency,Payment Method,Description\nbusiness,2026-04-01,Polybag & Packaging,operations_packaging,500,12,6000,6000,0,Paid,BDT,bKash,500 branded mailers`}
            className="w-full px-3 py-2 text-xs font-mono bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
          />
        </div>

        {(preview.rows.length > 0 || preview.skippedErrors.length > 0) && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-[#4ade80]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{validRows.length} Ready to Import</span>
                </span>
                {invalidCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{invalidCount} Skipped (invalid row)</span>
                  </span>
                )}
              </div>
            </div>

            {preview.skippedErrors.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                {preview.skippedErrors.slice(0, 5).map((err) => (
                  <p key={`${err.rowNumber}-${err.reason}`} className="font-mono text-[11px]">
                    Row #{err.rowNumber}: {err.reason}
                  </p>
                ))}
                {preview.skippedErrors.length > 5 && (
                  <p className="text-[11px] opacity-80">
                    +{preview.skippedErrors.length - 5} more skipped rows
                  </p>
                )}
              </div>
            )}

            {preview.rows.length > 0 && (
              <div className="max-h-64 overflow-y-auto overflow-x-auto rounded-xl border border-zinc-200 dark:border-[#27272a]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-zinc-100 dark:bg-[#121214] border-b border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400">
                    <tr>
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Title</th>
                      <th className="py-2 px-3">Category</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-[#27272a]">
                    {preview.rows.slice(0, 100).map((row) => (
                      <tr
                        key={row.rowIndex}
                        className={row.valid ? '' : 'bg-red-500/5 text-red-700 dark:text-red-300'}
                      >
                        <td className="py-2 px-3 font-mono text-zinc-500">#{row.rowIndex}</td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap">{row.date}</td>
                        <td className="py-2 px-3 font-medium max-w-[180px] truncate">{row.title}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">{row.category}</td>
                        <td className="py-2 px-3 capitalize">{row.paymentStatus}</td>
                        <td className="py-2 px-3 font-mono text-right whitespace-nowrap">
                          {formatMoney(row.amount, row.currency)}
                        </td>
                        <td className="py-2 px-3">
                          {row.valid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-[#4ade80] font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Ready</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-red-600 dark:text-red-400">
                              {row.error}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2 border-t border-zinc-200 dark:border-[#27272a]">
          <Button
            type="button"
            variant="ghost"
            onClick={handleResetAndClose}
            disabled={importing}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={importing || validRows.length === 0}
            onClick={() => void handleConfirmImport()}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {importing
                ? 'Importing...'
                : `Import ${validRows.length} Expense${validRows.length === 1 ? '' : 's'}`}
            </span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
