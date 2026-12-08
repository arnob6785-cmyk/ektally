import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { AppUser } from '../../types';
import { useMode } from '../../context/ModeContext';
import { dbService } from '../../lib/api/db';
import {
  CustomerImportRowInput,
  customerImportRowSchema,
} from '../../lib/validators/schemas';
import {
  downloadCustomerImportSampleCsv,
  formatMoney,
  getTodayDhakaDate,
  normalizeImportedOrderStatus,
  parseCsvText,
} from '../../lib/utils';
import { Button, Modal } from '../ui';

interface CustomerCsvImportModalProps {
  open: boolean;
  user: AppUser;
  onClose: () => void;
  onImported: (importedCount: number) => void;
}

interface ParsedCsvRowPreview {
  rowIndex: number;
  rawName: string;
  rawPhone: string;
  rawDistrict: string;
  rawProduct: string;
  rawCollect: number;
  valid: boolean;
  error?: string;
  data?: CustomerImportRowInput;
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/\(\*\)/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const COLUMN_ALIASES: Record<string, string[]> = {
  serialNumber: ['serialnumber', 'serial', 'sl', 'slno', 'serialno'],
  orderDate: ['orderdate', 'date'],
  name: ['recipientname', 'customername', 'name', 'customer', 'fullname'],
  phone: ['recipientphone', 'phone', 'phonenumber', 'mobile', 'mobilenumber', 'contact'],
  email: ['email', 'emailaddress'],
  district: ['recipientcity', 'district', 'city', 'location'],
  zone: ['recipientzone', 'zone', 'thana', 'upazila'],
  area: ['recipientarea', 'area'],
  address: ['recipientaddress', 'address', 'deliveryaddress', 'fulladdress'],
  itemType: ['itemtype', 'type'],
  storeName: ['storename', 'store'],
  merchantOrderId: ['merchantorderid', 'orderid', 'invoiceid', 'reference'],
  itemWeight: ['itemweight', 'weight', 'kg'],
  productName: ['productname', 'product', 'item', 'itemdesc', 'itemdescription', 'items'],
  productColor: ['productcolor', 'color', 'colour', 'variant'],
  productSize: ['productsize', 'size'],
  quantity: ['itemquantity', 'quantity', 'qty', 'pcs'],
  unitPrice: ['unitprice', 'price', 'tkperproduct', 'rate'],
  deliveryCharge: ['deliverycharge', 'deliveryfee', 'delivery', 'shipping'],
  amountToCollect: ['amounttocollect', 'cod', 'codamount', 'total', 'ordertotal', 'collect'],
  paidAmount: ['paidtk', 'paidamount', 'paid'],
  dueAmount: ['duetk', 'dueamount', 'due'],
  orderStatus: ['orderstatus', 'status'],
  notes: ['specialinstruction', 'notes', 'note', 'instruction', 'remarks'],
};

function findColumnIndex(normalizedHeaders: string[], targetField: string): number {
  const aliases = COLUMN_ALIASES[targetField] || [];
  for (const alias of aliases) {
    const exactIdx = normalizedHeaders.indexOf(alias);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const alias of aliases) {
    const partialIdx = normalizedHeaders.findIndex((h) => h.includes(alias));
    if (partialIdx !== -1) return partialIdx;
  }
  return -1;
}

function parseNumberLoose(raw: string, fallback = 0): number {
  const cleaned = String(raw || '')
    .replace(/[৳$,\s]/g, '')
    .trim();
  if (!cleaned) return fallback;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeDateLoose(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return getTodayDhakaDate();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return getTodayDhakaDate();
}

function buildCsvPreviewRows(rawCsv: string): {
  headersDetected: string[];
  rows: ParsedCsvRowPreview[];
} {
  const matrix = parseCsvText(rawCsv);
  if (matrix.length < 2) {
    return { headersDetected: matrix[0] || [], rows: [] };
  }

  const rawHeaders = matrix[0];
  const normHeaders = rawHeaders.map(normalizeHeaderKey);
  const idxMap: Record<string, number> = {};
  for (const field of Object.keys(COLUMN_ALIASES)) {
    idxMap[field] = findColumnIndex(normHeaders, field);
  }

  const getCell = (row: string[], field: string): string => {
    const idx = idxMap[field];
    if (idx === undefined || idx < 0 || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  const previews: ParsedCsvRowPreview[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const line = matrix[r];
    if (!line || line.every((cell) => !cell.trim())) continue;

    // Skip summary TOTAL row if re-importing an EkTally export CSV
    const firstColUpper = String(line[0] || '').trim().toUpperCase();
    if (firstColUpper === 'TOTAL' || firstColUpper === 'TOTAL SPENT SUM') {
      continue;
    }

    const rawName = getCell(line, 'name');
    const rawPhone = getCell(line, 'phone');
    const rawDistrict = getCell(line, 'district') || 'Dhaka';
    const rawZone = getCell(line, 'zone');
    const rawArea = getCell(line, 'area');
    const rawAddress = getCell(line, 'address');
    const rawProduct = getCell(line, 'productName');
    const rawColor = getCell(line, 'productColor');
    const rawSize = getCell(line, 'productSize');
    const qty = Math.max(1, Math.round(parseNumberLoose(getCell(line, 'quantity'), 1)));
    const unitPrice = Math.max(0, parseNumberLoose(getCell(line, 'unitPrice'), 0));
    const deliveryCharge = Math.max(0, parseNumberLoose(getCell(line, 'deliveryCharge'), 0));
    const amountToCollectRaw = Math.max(0, parseNumberLoose(getCell(line, 'amountToCollect'), 0));
    const amountToCollect =
      amountToCollectRaw > 0
        ? amountToCollectRaw
        : unitPrice > 0
        ? Math.round((qty * unitPrice + deliveryCharge) * 100) / 100
        : 0;

    const paidRawStr = getCell(line, 'paidAmount');
    const dueRawStr = getCell(line, 'dueAmount');
    const orderStatus = normalizeImportedOrderStatus(getCell(line, 'orderStatus'));
    const rawSerial = Math.max(0, Math.round(parseNumberLoose(getCell(line, 'serialNumber'), 0)));
    const itemTypeRaw = getCell(line, 'itemType').toLowerCase();
    const itemWeight = Math.max(0.1, parseNumberLoose(getCell(line, 'itemWeight'), 0.5));

    const candidate = {
      serialNumber: rawSerial,
      orderDate: normalizeDateLoose(getCell(line, 'orderDate')),
      name: rawName,
      phone: rawPhone,
      numberOption: 'Call / Phone' as const,
      email: getCell(line, 'email'),
      address: rawAddress,
      district: rawDistrict,
      zone: rawZone,
      area: rawArea,
      itemType: itemTypeRaw === 'document' ? ('document' as const) : ('parcel' as const),
      storeName: getCell(line, 'storeName'),
      merchantOrderId: getCell(line, 'merchantOrderId'),
      itemWeight,
      productName: rawProduct,
      productColor: rawColor,
      productSize: rawSize,
      quantity: qty,
      unitPrice,
      deliveryCharge,
      amountToCollect,
      ...(paidRawStr !== '' ? { paidAmount: Math.max(0, parseNumberLoose(paidRawStr, 0)) } : {}),
      ...(dueRawStr !== '' ? { dueAmount: Math.max(0, parseNumberLoose(dueRawStr, 0)) } : {}),
      orderStatus,
      orderDetails: '',
      notes: getCell(line, 'notes'),
    };

    const parsed = customerImportRowSchema.safeParse(candidate);
    if (parsed.success) {
      previews.push({
        rowIndex: r + 1,
        rawName: parsed.data.name,
        rawPhone: parsed.data.phone,
        rawDistrict: parsed.data.district,
        rawProduct: parsed.data.productName || '—',
        rawCollect: parsed.data.amountToCollect,
        valid: true,
        data: parsed.data,
      });
    } else {
      previews.push({
        rowIndex: r + 1,
        rawName: rawName || '(Missing Name)',
        rawPhone: rawPhone || '(Missing Phone)',
        rawDistrict,
        rawProduct: rawProduct || '—',
        rawCollect: amountToCollect,
        valid: false,
        error: parsed.error.issues[0]?.message || 'Invalid customer row',
      });
    }
  }

  return { headersDetected: rawHeaders, rows: previews };
}

export const CustomerCsvImportModal: React.FC<CustomerCsvImportModalProps> = ({
  open,
  user,
  onClose,
  onImported,
}) => {
  const { activeBusinessId } = useMode();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const preview = useMemo(() => buildCsvPreviewRows(csvText), [csvText]);
  const validRows = useMemo(
    () =>
      preview.rows
        .filter((r): r is ParsedCsvRowPreview & { data: CustomerImportRowInput } =>
          Boolean(r.valid && r.data)
        )
        .map((r) => r.data),
    [preview.rows]
  );
  const invalidCount = preview.rows.length - validRows.length;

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
      setErrorMsg('Maximum 500 customers per CSV batch. Please split larger files.');
      return;
    }
    setImporting(true);
    setErrorMsg(null);
    try {
      const count = await dbService.importCustomersCsv(user, validRows, activeBusinessId);
      setCsvText('');
      setFileName('');
      onImported(count);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to import CSV rows.');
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
      title="Import Customers & Orders from CSV"
      subtitle="Upload an EkTally CSV, Pathao/Courier sheet, or custom spreadsheet with customer Name & BD Phone."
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
              onClick={downloadCustomerImportSampleCsv}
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
            Paste CSV Data (or choose file above)
          </label>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={`Name,Phone,District,Zone,Address,ProductName,Quantity,UnitPrice,DeliveryCharge,AmountToCollect,OrderStatus\nNusrat Jahan,01711000001,Dhaka,Uttara,House 12 Road 4,Cotton Panjabi,1,1200,70,1270,pending`}
            className="w-full px-3 py-2 text-xs font-mono bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
          />
        </div>

        {preview.rows.length > 0 && (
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
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                Columns detected: {preview.headersDetected.length}
              </span>
            </div>

            <div className="max-h-64 overflow-y-auto overflow-x-auto rounded-xl border border-zinc-200 dark:border-[#27272a]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-zinc-100 dark:bg-[#121214] border-b border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400">
                  <tr>
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3">BD Phone</th>
                    <th className="py-2 px-3">District</th>
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-3 text-right">COD (৳)</th>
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
                      <td className="py-2 px-3 font-medium">{row.rawName}</td>
                      <td className="py-2 px-3 font-mono">{row.rawPhone}</td>
                      <td className="py-2 px-3">{row.rawDistrict}</td>
                      <td className="py-2 px-3 max-w-[160px] truncate">{row.rawProduct}</td>
                      <td className="py-2 px-3 font-mono text-right">
                        {row.rawCollect > 0 ? formatMoney(row.rawCollect, 'BDT') : '—'}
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
              {preview.rows.length > 100 && (
                <p className="p-2 text-center text-[11px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-200 dark:border-[#27272a]">
                  Showing first 100 preview rows out of {preview.rows.length}.
                </p>
              )}
            </div>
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
                : `Import ${validRows.length} Customer${validRows.length === 1 ? '' : 's'}`}
            </span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
