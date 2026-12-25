export interface LayoutOptionItem {
  value: string;
  label: string;
}

export const LAYOUT_OPTIONS: LayoutOptionItem[] = [
  { value: '', label: 'זיהוי אוטומטי' },
  { value: '3x4', label: '3x4 (12 לידים)' },
  { value: '3x4+1', label: '3x4+1 (עם רצועת קצב)' },
  { value: '6x2', label: '6x2 (גפיים + חזה)' },
  { value: '6x2+1', label: '6x2+1 (עם רצועת קצב)' },
  { value: '6x1', label: '6x1 (גפיים I–aVF)' },
  { value: '6x1V', label: '6x1V (חזה V1–V6)' },
  { value: '3x1-limb', label: '3x1 (גפיים I, II, III)' },
  { value: '3x1-aug', label: '3x1 (גפיים aVR, aVL, aVF)' },
  { value: '3x1-v13', label: '3x1 (חזה V1, V2, V3)' },
  { value: '3x1-v46', label: '3x1 (חזה V4, V5, V6)' },
  { value: '12x1', label: '12x1 (12 שורות)' },
  { value: '12x1+1', label: '12x1+1 (12 שורות + רצועה)' },
];

const LABEL_MAP: Record<string, string> = Object.fromEntries(
  LAYOUT_OPTIONS.map((o) => [o.value, o.label])
);

export function formatLayoutLabel(layout: string | null | undefined): string {
  if (!layout) return 'זיהוי אוטומטי';
  return LABEL_MAP[layout] || layout;
}
