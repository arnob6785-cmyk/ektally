import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { AppUser, WebsiteIntegration, WebsitePlatform } from '../../types';
import { useWebsiteIntegrations } from '../../hooks/useBusinessData';
import { dbService } from '../../lib/api/db';
import { websiteIntegrationSchema } from '../../lib/validators/schemas';
import { Button, Card, Input, Select } from '../ui';

interface WebsiteIntegrationsCardProps {
  user: AppUser;
  activeBusinessId: string;
}

const PLATFORM_LABELS: Record<WebsitePlatform, string> = {
  woocommerce: 'WooCommerce (WordPress)',
  shopify: 'Shopify Webhook',
  custom_webhook: 'Custom Website / JSON API',
};

export const WebsiteIntegrationsCard: React.FC<WebsiteIntegrationsCardProps> = ({
  user,
  activeBusinessId,
}) => {
  const { websites, loading } = useWebsiteIntegrations(user, Boolean(user));

  const businessWebsites = useMemo(
    () =>
      websites.filter(
        (w) => !w.businessId || !activeBusinessId || w.businessId === activeBusinessId
      ),
    [websites, activeBusinessId]
  );

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<WebsiteIntegration | null>(null);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<WebsitePlatform>('woocommerce');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [simulatingId, setSimulatingId] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [revealedSecret, setRevealedSecret] = useState<{
    siteName: string;
    secret: string;
    endpoint: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPlatform('woocommerce');
    setWebsiteUrl('');
    setAutoApprove(false);
    setIsActive(true);
    setShowForm(true);
    setFeedback(null);
  };

  const openEdit = (integ: WebsiteIntegration) => {
    setEditing(integ);
    setName(integ.name);
    setPlatform(integ.platform);
    setWebsiteUrl(integ.websiteUrl || '');
    setAutoApprove(Boolean(integ.autoApprove));
    setIsActive(Boolean(integ.isActive));
    setShowForm(true);
    setFeedback(null);
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Fallback ignored inside restricted iframe contexts
    }
  };

  const buildWebhookUrl = (integrationId: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/api/public/website-orders/${integrationId}`;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed = websiteIntegrationSchema.safeParse({
      name,
      businessId: activeBusinessId || editing?.businessId || '',
      platform,
      websiteUrl,
      autoApprove,
      isActive,
    });
    if (!parsed.success) {
      setFeedback({
        type: 'err',
        text: parsed.error.issues[0]?.message || 'Check website integration fields.',
      });
      return;
    }
    setSaving(true);
    try {
      const result = await dbService.saveWebsiteIntegration(
        user,
        parsed.data,
        editing || undefined
      );
      if (result.webhookSecretOnce) {
        setRevealedSecret({
          siteName: result.integration.name,
          secret: result.webhookSecretOnce,
          endpoint: buildWebhookUrl(result.integration.id),
        });
      }
      setShowForm(false);
      setEditing(null);
      setFeedback({
        type: 'ok',
        text: editing
          ? `Updated website store "${result.integration.name}".`
          : `Connected "${result.integration.name}". Copy your webhook URL and secret key above.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save website connection.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRotateSecret = async (integ: WebsiteIntegration) => {
    setFeedback(null);
    setRotatingId(integ.id);
    try {
      const res = await dbService.rotateWebsiteSecret(user, integ);
      setRevealedSecret({
        siteName: integ.name,
        secret: res.webhookSecretOnce,
        endpoint: buildWebhookUrl(integ.id),
      });
      setFeedback({ type: 'ok', text: `Generated a new webhook secret for ${integ.name}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to rotate webhook secret.',
      });
    } finally {
      setRotatingId(null);
    }
  };

  const handleSimulateOrder = async (integ: WebsiteIntegration) => {
    setFeedback(null);
    setSimulatingId(integ.id);
    try {
      await dbService.simulateWebsiteOrder(user, integ);
      setFeedback({
        type: 'ok',
        text: integ.autoApprove
          ? `Test order added from ${integ.name} (auto-approved in Customer Orders).`
          : `Test order added from ${integ.name} and queued for approval in Notification Center & Customer Orders.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send test website order.',
      });
    } finally {
      setSimulatingId(null);
    }
  };

  const handleDelete = async (integ: WebsiteIntegration) => {
    setFeedback(null);
    try {
      await dbService.deleteWebsiteIntegration(user, integ);
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: `Disconnected ${integ.name}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete integration.',
      });
    }
  };

  return (
    <Card className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-[#27272a] pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Globe className="w-4 h-4 text-emerald-600 dark:text-[#4ade80] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Website Store Order Sync (WooCommerce / Shopify / Webhook)
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Connect an online store so incoming website orders automatically land in Customer (Order) and Notification Center for review.
            </p>
          </div>
        </div>
        <Button type="button" size="sm" onClick={openCreate}>
          <Plus className="w-3.5 h-3.5" />
          <span>Connect Website</span>
        </Button>
      </div>

      {feedback && (
        <div
          className={`text-xs px-3 py-2.5 rounded-lg border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
              : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {revealedSecret && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-[#22c55e]/10 border border-emerald-200 dark:border-[#22c55e]/30 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-emerald-800 dark:text-[#4ade80]">
              One-Time Webhook Secret for {revealedSecret.siteName}
            </p>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-[11px] text-zinc-700 dark:text-zinc-300">
            Send POST requests with header <code className="font-mono">x-website-secret</code> using this secret (shown once):
          </p>
          <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-[#09090b] border border-emerald-200 dark:border-[#27272a] rounded-lg px-3 py-2">
            <code className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100 break-all flex-1">
              {revealedSecret.secret}
            </code>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void copyText(revealedSecret.secret, 'secret')}
            >
              {copiedId === 'secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'secret' ? 'Copied' : 'Copy Secret'}</span>
            </Button>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-[#27272a] space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Website / Store Label *"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Dhakaiya Storefront"
            />
            <Select
              label="Platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as WebsitePlatform)}
            >
              <option value="woocommerce">WooCommerce (WordPress)</option>
              <option value="shopify">Shopify Webhook</option>
              <option value="custom_webhook">Custom Website / REST API</option>
            </Select>
          </div>

          <Input
            label="Website URL (Optional)"
            type="url"
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            placeholder="https://yourstore.com"
          />

          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={autoApprove}
                onChange={(e) => setAutoApprove(e.target.checked)}
                className="accent-[#22c55e] w-4 h-4 rounded"
              />
              <span>Auto-approve incoming orders (skip pending approval notification)</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-[#22c55e] w-4 h-4 rounded"
              />
              <span>Active</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Update Store' : 'Create Webhook'}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-16 rounded-lg bg-zinc-100 dark:bg-zinc-900 animate-pulse" />
      ) : businessWebsites.length === 0 ? (
        <div className="p-6 text-center rounded-xl border border-dashed border-zinc-300 dark:border-[#27272a] text-xs text-zinc-500 dark:text-zinc-400">
          No website storefront connected yet. Click &quot;Connect Website&quot; to receive live orders with optional approval queue.
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 dark:divide-[#27272a] border border-zinc-200 dark:border-[#27272a] rounded-xl bg-zinc-50 dark:bg-[#09090b]">
          {businessWebsites.map((site) => {
            const endpoint = buildWebhookUrl(site.id);
            return (
              <div key={site.id} className="p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {site.name}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-medium rounded border bg-white dark:bg-[#121214] border-zinc-200 dark:border-[#27272a] text-zinc-700 dark:text-zinc-300">
                        {PLATFORM_LABELS[site.platform]}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-medium rounded border ${
                          site.isActive
                            ? 'bg-emerald-50 dark:bg-[#22c55e]/10 border-emerald-200 dark:border-[#22c55e]/30 text-emerald-700 dark:text-[#4ade80]'
                            : 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-500'
                        }`}
                      >
                        {site.isActive ? 'Active' : 'Paused'}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        {site.autoApprove ? 'Auto-Approve' : 'Manual Approval'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-1 break-all">
                      Endpoint: {endpoint} · Key: {site.webhookTokenPreview} · Orders synced: {site.orderCount}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void copyText(endpoint, `url-${site.id}`)}
                    >
                      {copiedId === `url-${site.id}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === `url-${site.id}` ? 'Copied URL' : 'Copy URL'}</span>
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={simulatingId === site.id || !site.isActive}
                      onClick={() => void handleSimulateOrder(site)}
                    >
                      <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-[#4ade80]" />
                      <span>{simulatingId === site.id ? 'Sending...' : 'Test Order'}</span>
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={rotatingId === site.id}
                      onClick={() => void handleRotateSecret(site)}
                      title="Generate new webhook secret"
                    >
                      {rotatingId === site.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5" />
                      )}
                      <span>Rotate Key</span>
                    </Button>

                    <button
                      type="button"
                      onClick={() => openEdit(site)}
                      aria-label={`Edit ${site.name}`}
                      className="p-2 text-zinc-500 hover:text-emerald-600 dark:hover:text-[#4ade80] rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    {confirmDeleteId === site.id ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-lg px-2 py-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(site)}
                          className="text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-xs text-zinc-500 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(site.id)}
                        aria-label={`Delete ${site.name}`}
                        className="p-2 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
