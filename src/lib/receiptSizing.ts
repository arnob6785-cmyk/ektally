export const FONT_SCALE_MIN = 75;
export const FONT_SCALE_MAX = 185;
export const LOGO_SCALE_MIN = 60;
export const LOGO_SCALE_MAX = 180;

export function isValidFontSizeValue(val: string): boolean {
  const clean = String(val || '').trim().toLowerCase();
  if (clean === 'sm' || clean === 'md' || clean === 'lg' || clean === 'xl') {
    return true;
  }
  if (/^\d{2,3}$/.test(clean)) {
    const num = Number(clean);
    return num >= FONT_SCALE_MIN && num <= FONT_SCALE_MAX;
  }
  return false;
}

export function isValidLogoSizeValue(val: string): boolean {
  const clean = String(val || '').trim().toLowerCase();
  if (clean === 'sm' || clean === 'md' || clean === 'lg' || clean === 'xl') {
    return true;
  }
  if (/^\d{2,3}$/.test(clean)) {
    const num = Number(clean);
    return num >= LOGO_SCALE_MIN && num <= LOGO_SCALE_MAX;
  }
  return false;
}

export function resolveFontScalePercent(val?: string | null): number {
  const clean = String(val || 'md').trim().toLowerCase();
  if (clean === 'sm') return 90;
  if (clean === 'md') return 100;
  if (clean === 'lg') return 120;
  if (clean === 'xl') return 140;
  const parsed = Number(clean);
  if (Number.isFinite(parsed) && parsed >= FONT_SCALE_MIN && parsed <= FONT_SCALE_MAX) {
    return Math.round(parsed);
  }
  return 100;
}

export function resolveFontScaleFactor(val?: string | null): number {
  return resolveFontScalePercent(val) / 100;
}

export function resolveLogoScalePercent(val?: string | null): number {
  const clean = String(val || 'md').trim().toLowerCase();
  if (clean === 'sm') return 75;
  if (clean === 'md') return 100;
  if (clean === 'lg') return 135;
  if (clean === 'xl') return 165;
  const parsed = Number(clean);
  if (Number.isFinite(parsed) && parsed >= LOGO_SCALE_MIN && parsed <= LOGO_SCALE_MAX) {
    return Math.round(parsed);
  }
  return 100;
}

export function resolveLogoScaleFactor(val?: string | null): number {
  return resolveLogoScalePercent(val) / 100;
}
