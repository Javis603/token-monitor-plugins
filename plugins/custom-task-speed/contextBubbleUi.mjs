// Exact font stack used by Token Monitor's native trayTypography.js for doubleInfo
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';

const COLORS = {
  track: 'rgba(255, 255, 255, 0.22)',
  ringNormal: '#38bdf8',
  ringWarn: '#fbbf24',
  ringCritical: '#f87171',
  textNormal: 'rgba(255, 255, 255, 0.92)',
  textWarn: '#fbbf24',
  textCritical: '#f87171',
  textMuted: 'rgba(255, 255, 255, 0.92)'
};

function toFiniteNonNegative(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toFinitePositive(value) {
  const n = toFiniteNonNegative(value);
  return n !== null && n > 0 ? n : null;
}

export function formatCompactTokens(tokens) {
  const n = toFiniteNonNegative(tokens);
  if (n === null) return '--';
  if (n >= 990_000 && n <= 1_060_000) return '1M';
  if (n >= 10_000_000) return `${Math.round(n / 1_000_000)}M`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function formatContextLines(summary) {
  const ctx = summary && typeof summary === 'object' && summary.context && typeof summary.context === 'object'
    ? summary.context
    : null;

  const usedTokens = ctx ? toFiniteNonNegative(ctx.usedTokens) : null;
  const limitTokens = ctx ? toFinitePositive(ctx.limitTokens) : null;
  let percent = ctx ? toFiniteNonNegative(ctx.percent) : null;

  if (percent === null && usedTokens !== null && limitTokens !== null) {
    percent = (usedTokens / limitTokens) * 100;
  }

  const hasData = percent !== null;
  const clampedPercent = hasData ? Math.max(0, Math.min(100, percent)) : 0;

  let topLine = '--%';
  if (hasData) {
    topLine = percent > 0 && percent < 0.5 ? '<1%' : `${Math.round(percent)}%`;
  }

  let bottomLine = '--';
  if (usedTokens !== null && limitTokens !== null) {
    bottomLine = `${formatCompactTokens(usedTokens)}/${formatCompactTokens(limitTokens)}`;
  } else if (usedTokens !== null) {
    bottomLine = `${formatCompactTokens(usedTokens)}/--`;
  }

  let level = 'empty';
  let ringColor = COLORS.ringNormal;
  let topTextColor = COLORS.textNormal;

  if (hasData) {
    if (percent >= 85) {
      level = 'critical';
      ringColor = COLORS.ringCritical;
      topTextColor = COLORS.textCritical;
    } else if (percent >= 70) {
      level = 'warn';
      ringColor = COLORS.ringWarn;
      topTextColor = COLORS.textWarn;
    } else {
      level = 'normal';
    }
  }

  return {
    hasData,
    percent,
    clampedPercent,
    topLine,
    bottomLine,
    level,
    ringColor,
    topTextColor,
    bottomTextColor: COLORS.textMuted
  };
}

export function renderContextTray(canvas, context, fallbackSummary) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;

  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) return null;

  const rawHeight = Number(context?.height);
  const h = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.max(16, Math.round(rawHeight)) : 36;
  const summary = context?.data ?? fallbackSummary ?? null;
  const lines = formatContextLines(summary);
  const nativeTextColor = context?.textColor || COLORS.textNormal;
  const nativeTrackColor = context?.trackColor || COLORS.track;

  // Match Block 1's visual geometry pixel-for-pixel:
  // - Optical icon height: ~0.80h (matches white squircle App icon)
  // - Outer padX: 0.04h (exact match to native doubleInfo & liveTokenRate so dots are 100% centered)
  // - Icon-to-text gap: 0.19h (exact match to App icon -> quota stack gap)
  // - Both text lines: 600 weight, round(h * 0.43) px, baselines at 0.28h and 0.72h + 0.025h
  const ringSize = Math.max(14, Math.round(h * 0.80));
  const strokeWidth = Math.max(2.6, h * 0.115);
  const radius = Math.max(2, (ringSize - strokeWidth) / 2);

  const padLeft = Math.max(1, Math.round(h * 0.04));
  const padRight = Math.max(1, Math.round(h * 0.04));
  const gap = Math.max(4, Math.round(h * 0.19));

  const fontSize = Math.max(8, Math.round(h * 0.43));
  const textFont = `600 ${fontSize}px ${FONT_FAMILY}`;

  ctx2d.font = textFont;
  const topWidth = Math.ceil(ctx2d.measureText(lines.topLine).width);
  const bottomWidth = Math.ceil(ctx2d.measureText(lines.bottomLine).width);
  const maxTextWidth = Math.max(topWidth, bottomWidth);

  const totalWidth = Math.ceil(padLeft + ringSize + gap + maxTextWidth + padRight);
  canvas.width = Math.max(h, totalWidth);
  canvas.height = h;

  ctx2d.clearRect(0, 0, canvas.width, canvas.height);

  const ringCx = padLeft + ringSize / 2;
  const ringCy = h / 2;

  ctx2d.save();
  ctx2d.lineWidth = strokeWidth;
  ctx2d.strokeStyle = nativeTrackColor;
  ctx2d.beginPath();
  ctx2d.arc(ringCx, ringCy, radius, 0, Math.PI * 2);
  ctx2d.stroke();

  if (lines.hasData && lines.clampedPercent > 0) {
    const startAngle = -Math.PI / 2;
    const minSweep = Math.PI * 2 * 0.035;
    const sweep = lines.clampedPercent >= 100
      ? Math.PI * 2
      : Math.max(minSweep, (lines.clampedPercent / 100) * Math.PI * 2);

    ctx2d.strokeStyle = lines.ringColor;
    ctx2d.lineCap = 'round';
    ctx2d.beginPath();
    ctx2d.arc(ringCx, ringCy, radius, startAngle, startAngle + sweep, false);
    ctx2d.stroke();
  }
  ctx2d.restore();

  const textX = padLeft + ringSize + gap;
  const textBaselineOffset = Math.max(1, Math.round(h * 0.025));
  const topY = h * 0.28 + textBaselineOffset;
  const bottomY = h * 0.72 + textBaselineOffset;

  ctx2d.save();
  ctx2d.textAlign = 'left';
  ctx2d.textBaseline = 'middle';
  ctx2d.font = textFont;

  ctx2d.fillStyle = lines.level === 'warn' || lines.level === 'critical'
    ? lines.topTextColor
    : (lines.hasData ? nativeTextColor : nativeTrackColor);
  ctx2d.fillText(lines.topLine, textX, topY);

  ctx2d.fillStyle = lines.hasData ? nativeTextColor : nativeTrackColor;
  ctx2d.fillText(lines.bottomLine, textX, bottomY);
  ctx2d.restore();

  return {
    width: canvas.width,
    height: canvas.height,
    lines
  };
}
