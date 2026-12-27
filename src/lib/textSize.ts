// Size of the text in messages, kept on this device.
export type TextSize = 'small' | 'normal' | 'large' | 'huge';
export const TEXT_SIZES: Record<TextSize, number> = { small: 13, normal: 15, large: 18, huge: 21 };
const KEY = 'text-size';

export const getTextSize = (): TextSize => {
  const s = localStorage.getItem(KEY);
  return s && s in TEXT_SIZES ? (s as TextSize) : 'normal';
};

export function applyTextSize(size: TextSize = getTextSize()) {
  document.documentElement.style.setProperty('--message-size', `${TEXT_SIZES[size]}px`);
}

export function setTextSize(size: TextSize) {
  localStorage.setItem(KEY, size);
  applyTextSize(size);
}
