import Svg, { Path, Rect } from 'react-native-svg';
import { View } from 'react-native';

import { useTheme } from '@/ui/theme';

/** The MyDoc mark: an "M" with a small coral cross above its notch. On a violet tile, like the app icon. */
export function BrandMark({ size = 48, onTile = true, letterColor }: { size?: number; onTile?: boolean; letterColor?: string }) {
  const t = useTheme();
  const w = size;
  const letter = letterColor ?? (onTile ? '#FFFFFF' : t.c.primary);
  const stroke = w * 0.115;
  const arm = w * 0.085;
  const thick = w * 0.045;
  const cx = w * 0.5;
  const cy = w * 0.27;
  const mark = (
    <Svg width={w} height={w}>
      <Path
        d={`M ${w * 0.27} ${w * 0.76} L ${w * 0.27} ${w * 0.36} L ${w * 0.5} ${w * 0.6} L ${w * 0.73} ${w * 0.36} L ${w * 0.73} ${w * 0.76}`}
        stroke={letter}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Rect x={cx - arm} y={cy - thick} width={arm * 2} height={thick * 2} rx={thick * 0.6} fill={t.c.coral} />
      <Rect x={cx - thick} y={cy - arm} width={thick * 2} height={arm * 2} rx={thick * 0.6} fill={t.c.coral} />
    </Svg>
  );
  if (!onTile) return mark;
  return <View style={{ width: w, height: w, borderRadius: w * 0.3, backgroundColor: t.c.primary }}>{mark}</View>;
}
