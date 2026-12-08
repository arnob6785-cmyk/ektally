import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useMode } from '../../context/ModeContext';
import { useCourierIntegrations } from '../../hooks/useBusinessData';
import { dbService, PathaoStoreOption } from '../../lib/api/db';
import { COURIER_PROVIDER_LABELS } from '../../lib/utils';
import { courierIntegrationSchema } from '../../lib/validators/schemas';
import {
  AppUser,
  CourierEnvironment,
  CourierIntegration,
  CourierProvider,
} from '../../types';
import { Button, Card, Input, Select } from '../ui';

interface CourierIntegrationsManagerProps {
  user: AppUser;
  activeBusinessId?: string;
  compact?: boolean;
  onIntegrationSaved?: (integration: CourierIntegration) => void;
}

export const CourierIntegrationsManager: React.FC<CourierIntegrationsManagerProps> = ({
  user,
  activeBusinessId,
  compact = false,
  onIntegrationSaved,
}) => {
  const { t } = useLanguage();
  const { businesses } = useMode();
  const { integrations, loading } = useCourierIntegrations(user, Boolean(user));

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CourierIntegration | null>(null);

  const [provider, setProvider] = useState<CourierProvider>('pathao');
  const [label, setLabel] = useState('');
  const [scopeBusinessId, setScopeBusinessId] = useState('');
  const [environment, setEnvironment] = useState<CourierEnvironment>('production');
  const [isDefault, setIsDefault] = useState(true);
  const [baseUrl, setBaseUrl] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [storeName, setStoreName] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');

  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingDraft, setTestingDraft] = useState(false);
  const [discoveredStores, setDiscoveredStores] = useState<PathaoStoreOption[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const visibleIntegrations = useMemo(() => {
    if (!activeBusinessId) return integrations;
    return integrations.filter(
      (item) => !item.businessId || item.businessId === activeBusinessId
    );
  }, [integrations, activeBusinessId]);

  const resetForm = (nextProvider: CourierProvider = 'pathao') => {
    setEditing(null);
    setProvider(nextProvider);
    setLabel('');
    setScopeBusinessId(activeBusinessId || '');
    setEnvironment('production');
    setIsDefault(visibleIntegrations.length === 0);
    setBaseUrl('');
    setMerchantId('');
    setStoreId('');
    setStoreName('');
    setClientId('');
    setClientSecret('');
    setUsername('');
    setPassword('');
    setApiKey('');
    setApiSecret('');
    setDiscoveredStores([]);
    setFeedback(null);
  };

  const openEdit = (item: CourierIntegration) => {
    setEditing(item);
    setProvider(item.provider);
    setLabel(item.label);
    setScopeBusinessId(item.businessId || '');
    setEnvironment(item.environment || 'production');
    setIsDefault(item.isDefault);
    setBaseUrl(item.baseUrl || '');
    setMerchantId(item.merchantId || '');
    setStoreId(item.storeId ? String(item.storeId) : '');
    setStoreName(item.storeName || '');
    setClientId(item.clientId || '');
    setClientSecret('');
    setUsername(item.username || '');
    setPassword('');
    setApiKey('');
    setApiSecret('');
    setDiscoveredStores([]);
    setFeedback(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsed = courierIntegrationSchema.safeParse({
      provider,
      label: label.trim() || COURIER_PROVIDER_LABELS[provider],
      businessId: scopeBusinessId,
      isDefault,
      isActive: true,
      environment,
      baseUrl: baseUrl.trim(),
      merchantId: merchantId.trim(),
      storeId: Number(storeId) || 0,
      storeName: storeName.trim(),
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim(),
      username: username.trim(),
      password: password.trim(),
      apiKey: apiKey.trim(),
      apiSecret: apiSecret.trim(),
    });

    if (!parsed.success) {
      setFeedback({
        type: 'err',
        text: parsed.error.issues[0]?.message || 'Check your courier credentials.',
      });
      return;
    }

    setSaving(true);
    try {
      const saved = await dbService.saveCourierIntegration(
        user,
        parsed.data,
        editing || undefined,
        false
      );
      setFormOpen(false);
      resetForm();
      setFeedback({
        type: 'ok',
        text: `Saved ${saved.label} (${COURIER_PROVIDER_LABELS[saved.provider]}).`,
      });
      if (onIntegrationSaved) onIntegrationSaved(saved);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save courier integration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestDraft = async () => {
    setFeedback(null);
    setTestingDraft(true);
    try {
      const result = await dbService.testCourierIntegration({
        integrationId: editing?.id,
        provider,
        environment,
        baseUrl: baseUrl.trim() || undefined,
        clientId: clientId.trim() || undefined,
        clientSecret: clientSecret.trim() || undefined,
        username: username.trim() || undefined,
        password: password.trim() || undefined,
        apiKey: apiKey.trim() || undefined,
        apiSecret: apiSecret.trim() || undefined,
      });
      if (Array.isArray(result.stores) && result.stores.length > 0) {
        setDiscoveredStores(result.stores);
        if (!storeId) {
          const def = result.stores.find((s) => s.is_default_store) || result.stores[0];
          if (def) {
            setStoreId(String(def.store_id));
            if (!storeName) setStoreName(def.store_name);
          }
        }
      }
      setFeedback({
        type: result.ok ? 'ok' : 'err',
        text: result.message,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingDraft(false);
    }
  };

  const handleTestSaved = async (item: CourierIntegration) => {
    setFeedback(null);
    setTestingId(item.id);
    try {
      const result = await dbService.testCourierIntegration({ integrationId: item.id });
      setFeedback({
        type: result.ok ? 'ok' : 'err',
        text: `${item.label}: ${result.message}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleSetDefault = async (item: CourierIntegration) => {
    setFeedback(null);
    try {
      await dbService.saveCourierIntegration(
        user,
        {
          provider: item.provider,
          label: item.label,
          businessId: item.businessId || '',
          isDefault: true,
          isActive: true,
          environment: item.environment || 'production',
          baseUrl: item.baseUrl || '',
          merchantId: item.merchantId || '',
          storeId: item.storeId || 0,
          storeName: item.storeName || '',
          clientId: item.clientId || '',
          clientSecret: '',
          username: item.username || '',
          password: '',
          apiKey: '',
          apiSecret: '',
        },
        item,
        false
      );
      setFeedback({ type: 'ok', text: `${item.label} set as default courier account.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to set default courier.',
      });
    }
  };

  const handleDelete = async (item: CourierIntegration) => {
    setFeedback(null);
    try {
      await dbService.deleteCourierIntegration(user, item);
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: `Removed ${item.label}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete courier integration.',
      });
    }
  };

  return (
    <Card className={compact ? 'p-4 space-y-4' : 'p-4 sm:p-6 space-y-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-[#27272a] pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Truck className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {t.pathao.courierIntegrationsTitle}
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              Connect your own Pathao, Steadfast, RedX, or custom courier API keys per account or business.
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            if (formOpen && !editing) {
              setFormOpen(false);
            } else {
              resetForm('pathao');
              setFormOpen(true);
            }
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          {formOpen && !editing ? t.common.close : t.pathao.addCourierBtn}
        </Button>
      </div>

      {feedback && (
        <div
          className={`text-xs px-3 py-2.5 rounded-lg border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'border-emerald-200 dark:border-[#22c55e]/30 bg-emerald-50 dark:bg-[#22c55e]/10 text-emerald-800 dark:text-[#4ade80]'
              : 'border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="flex-1">{feedback.text}</span>
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSave}
          className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              {editing ? `Edit ${editing.label}` : 'New Courier API Integration'}
            </h3>
            {editing && (
              <span className="text-[11px] text-zinc-500">
                Leave secret/password fields blank to keep existing saved keys.
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Select
              label={t.pathao.providerLabel}
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as CourierProvider);
                setDiscoveredStores([]);
              }}
            >
              <option value="pathao">Pathao Courier</option>
              <option value="steadfast">Steadfast Courier</option>
              <option value="redx">RedX</option>
              <option value="custom">Custom / Manual Courier</option>
            </Select>

            <Input
              label="Account Label *"
              required
              maxLength={100}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`e.g., My ${COURIER_PROVIDER_LABELS[provider]}`}
            />

            <Select
              label="Account Scope"
              value={scopeBusinessId}
              onChange={(e) => setScopeBusinessId(e.target.value)}
            >
              <option value="">All Businesses (Account-Wide)</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  Business: {b.name}
                </option>
              ))}
            </Select>
          </div>

          {provider === 'pathao' && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select
                  label="Environment"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as CourierEnvironment)}
                >
                  <option value="production">Production (api-hermes.pathao.com)</option>
                  <option value="sandbox">Sandbox / Staging</option>
                </Select>
                <Input
                  label="Pathao Client ID *"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="Pathao merchant client_id"
                  className="font-mono"
                />
                <Input
                  label={
                    editing?.hasClientSecret
                      ? 'Client Secret (saved — blank keeps current)'
                      : 'Pathao Client Secret *'
                  }
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={editing?.hasClientSecret ? '••••••••••••' : 'client_secret'}
                  className="font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Input
                  label="Pathao Username / Email *"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="merchant@domain.com"
                />
                <Input
                  label={
                    editing?.hasPassword
                      ? 'Password (saved — blank keeps current)'
                      : 'Pathao Password *'
                  }
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editing?.hasPassword ? '••••••••••••' : 'Merchant password'}
                />
                {discoveredStores.length > 0 ? (
                  <Select
                    label="Default Pickup Store"
                    value={storeId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setStoreId(nextId);
                      const found = discoveredStores.find(
                        (s) => String(s.store_id) === nextId
                      );
                      if (found) setStoreName(found.store_name);
                    }}
                  >
                    <option value="">Select store...</option>
                    {discoveredStores.map((st) => (
                      <option key={st.store_id} value={String(st.store_id)}>
                        {st.store_name} (#{st.store_id})
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    label="Default Store ID"
                    type="number"
                    min="0"
                    value={storeId}
                    onChange={(e) => setStoreId(e.target.value)}
                    placeholder="e.g. 12345"
                    className="font-mono"
                  />
                )}
                <Input
                  label="Store Name (Optional)"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Main Warehouse"
                />
              </div>
            </div>
          )}

          {provider === 'steadfast' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Input
                label={
                  editing?.hasApiKey
                    ? 'Steadfast Api-Key (saved — blank keeps current)'
                    : 'Steadfast Api-Key *'
                }
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editing?.hasApiKey ? '••••••••••••' : 'portal.packzy.com Api-Key'}
                className="font-mono"
              />
              <Input
                label={
                  editing?.hasApiSecret
                    ? 'Steadfast Secret-Key (saved — blank keeps current)'
                    : 'Steadfast Secret-Key *'
                }
                type="password"
                value={apiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                placeholder={editing?.hasApiSecret ? '••••••••••••' : 'Secret-Key'}
                className="font-mono"
              />
            </div>
          )}

          {provider === 'redx' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <Select
                label="Environment"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as CourierEnvironment)}
              >
                <option value="production">Production (openapi.redx.com.bd)</option>
                <option value="sandbox">Sandbox (sandbox.redx.com.bd)</option>
              </Select>
              <Input
                label={
                  editing?.hasApiKey
                    ? 'RedX Access Token (saved — blank keeps current)'
                    : 'RedX Access Token *'
                }
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editing?.hasApiKey ? '••••••••••••' : 'Bearer API token'}
                className="font-mono sm:col-span-2"
              />
              <Input
                label="Pickup Store ID (Optional)"
                type="number"
                min="0"
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
                placeholder="0"
                className="font-mono"
              />
              <Input
                label="Pickup Store Name"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Main Store"
              />
            </div>
          )}

          {provider === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Input
                label="Custom Courier Portal / Base URL"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://merchant.example.com"
              />
              <Input
                label="Merchant ID"
                value={merchantId}
                onChange={(e) => setMerchantId(e.target.value)}
                placeholder="Optional merchant ID"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-[#27272a]">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-700 text-[#22c55e] focus:ring-[#22c55e]"
              />
              Make this my default courier for parcel dispatch
            </label>

            <div className="flex flex-wrap items-center gap-2">
              {provider !== 'custom' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={testingDraft || saving}
                  onClick={handleTestDraft}
                >
                  {testingDraft ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                  )}
                  {t.pathao.testConnectionBtn}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? t.common.saving : editing ? 'Update Courier API' : 'Save Courier API'}
              </Button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-16 bg-zinc-100 dark:bg-[#09090b] rounded-lg animate-pulse" />
      ) : visibleIntegrations.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-zinc-300 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#09090b]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-zinc-800 dark:text-zinc-200 block">
              No personal courier API credentials added yet.
            </span>
            Each account can attach its own Pathao, Steadfast, or RedX credentials so every shop dispatches under its own merchant account.
          </div>
          {!formOpen && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                resetForm('pathao');
                setFormOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
              Connect Pathao / Courier
            </Button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-xl bg-zinc-50 dark:bg-[#09090b] overflow-hidden">
          {visibleIntegrations.map((item) => {
            const bizName = item.businessId
              ? businesses.find((b) => b.id === item.businessId)?.name || 'Specific Business'
              : 'All Businesses';
            const hasCreds =
              item.provider === 'pathao'
                ? Boolean(item.clientId && item.hasClientSecret && item.username && item.hasPassword)
                : item.provider === 'steadfast'
                ? Boolean(item.hasApiKey && item.hasApiSecret)
                : item.provider === 'redx'
                ? Boolean(item.hasApiKey)
                : true;

            return (
              <div
                key={item.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {item.label}
                    </span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]">
                      {COURIER_PROVIDER_LABELS[item.provider]}
                    </span>
                    {item.isDefault && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        {t.pathao.defaultCourierBadge}
                      </span>
                    )}
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white dark:bg-[#18181b] border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400">
                      {item.environment}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>Scope: {bizName}</span>
                    {item.storeId > 0 && (
                      <span className="font-mono">
                        Store #{item.storeId}
                        {item.storeName ? ` (${item.storeName})` : ''}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-[#4ade80]">
                      <ShieldCheck className="w-3 h-3" />
                      {hasCreds ? 'Credentials saved & encrypted' : 'Incomplete credentials'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {item.provider !== 'custom' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={testingId === item.id}
                      onClick={() => handleTestSaved(item)}
                    >
                      {testingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                      )}
                      {t.pathao.testConnectionBtn}
                    </Button>
                  )}
                  {!item.isDefault && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSetDefault(item)}
                    >
                      Set Default
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    title={t.common.edit}
                    className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-md cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {confirmDeleteId === item.id ? (
                    <div className="inline-flex items-center gap-2 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded px-2 py-1">
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        {t.common.delete}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer"
                      >
                        {t.common.no}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      title={t.common.delete}
                      className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
