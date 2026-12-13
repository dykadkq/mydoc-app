/** Building blocks shared by every screen: text, cards, buttons, chips, avatars, states and sheets. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, errorText } from '@/api/client';
import { tr } from '@/i18n';
import { chipDay, initials } from '@/lib/format';
import * as Haptics from 'expo-haptics';
import { FadeIn, Tap, useMotionTarget, usePresence, useSkeletonOpacity } from '@/ui/motion';
import { ANDROID_TEXT, MAX_FONT_SCALE, tintAt, useTheme, type Variant } from '@/ui/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export const Icon = Ionicons;

// ---------------------------------------------------------------- text

/** Every text of the shared components: no Android font padding, and the phone's text size capped so layouts hold. */
function Text({ style, ...rest }: ComponentProps<typeof RNText>) {
  return <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} {...rest} style={[ANDROID_TEXT, style]} />;
}

export function Txt({
  v = 'body',
  color,
  style,
  children,
  lines,
  center,
  selectable,
}: {
  v?: Variant;
  color?: string;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  lines?: number;
  center?: boolean;
  selectable?: boolean;
}) {
  const t = useTheme();
  return (
    <Text
      numberOfLines={lines}
      selectable={selectable}
      style={[t.text(v, color ? { color } : undefined), center ? { textAlign: 'center' } : null, style]}
    >
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------- layout

/** Extra bottom space so content clears the floating tab bar. */
export const TAB_SPACE = 110;

export function TopBar({ title, back = true, right, onBack }: { title?: string; back?: boolean; right?: ReactNode; onBack?: () => void }) {
  const router = useRouter();
  const t = useTheme();
  const goBack = () => {
    if (onBack) return onBack();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8, marginBottom: 6 }}>
      {back ? <IconButton icon="chevron-back" onPress={goBack} label={tr('Назад')} /> : null}
      <View style={{ flex: 1 }}>
        {title ? (
          <Text numberOfLines={1} style={t.text('heading', { fontSize: 20 })}>
            {title}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Screen({
  title,
  back,
  right,
  header,
  children,
  refreshing,
  onRefresh,
  scroll = true,
  tabs = false,
  keyboard = false,
  footer,
  contentStyle,
}: {
  title?: string;
  back?: boolean;
  right?: ReactNode;
  /** Replaces the top bar. */
  header?: ReactNode;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
  /** A tab screen: leaves room for the floating tab bar. */
  tabs?: boolean;
  keyboard?: boolean;
  /** Pinned under the content, e.g. a main button. */
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bar = header ?? (title !== undefined || back !== undefined || right ? <TopBar title={title} back={back ?? true} right={right} /> : null);
  const bottom = (tabs ? TAB_SPACE : 24) + (footer ? 0 : insets.bottom);
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[{ paddingHorizontal: 20, paddingBottom: bottom, paddingTop: 4 }, contentStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.c.primary} colors={[t.c.primary]} /> : undefined}
    >
      {bar}
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: 20 }, contentStyle]}>
      {bar}
      {children}
    </View>
  );
  const inner = (
    <View style={{ flex: 1, backgroundColor: t.c.bg, paddingTop: insets.top + 4 }}>
      {body}
      {footer ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: t.c.bg, borderTopWidth: 1, borderTopColor: t.c.line }}>
          {footer}
        </View>
      ) : null}
    </View>
  );
  if (!keyboard) return inner;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {inner}
    </KeyboardAvoidingView>
  );
}

export function Card({
  children,
  onPress,
  style,
  padding = 16,
  tone,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  padding?: number;
  /** A tinted card instead of the plain surface. */
  tone?: 'primary' | 'coral' | 'emerald' | 'amber';
}) {
  const t = useTheme();
  const bg =
    tone === 'primary' ? t.c.primaryTint : tone === 'coral' ? t.c.coralTint : tone === 'emerald' ? t.c.emeraldTint : tone === 'amber' ? t.c.amberTint : t.c.surface;
  const base: ViewStyle = { backgroundColor: bg, borderRadius: 22, padding };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Tap onPress={onPress} scaleTo={0.985} style={[base, style]}>
      {children}
    </Tap>
  );
}

export function Row({ children, gap = 10, style, align = 'center' }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; align?: ViewStyle['alignItems'] }) {
  return <View style={[{ flexDirection: 'row', alignItems: align, gap }, style]}>{children}</View>;
}

export function Gap({ h = 12 }: { h?: number }) {
  return <View style={{ height: h }} />;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height: 1, backgroundColor: t.c.line, marginVertical: 12 }, style]} />;
}

export function Section({ title, action, onAction, style }: { title: string; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 12 }, style]}>
      <Text style={[t.text('heading'), { flex: 1 }]}>{title}</Text>
      {action && onAction ? (
        <Tap onPress={onAction} hitSlop={10} scaleTo={0.94}>
          <Text style={t.text('label', { color: t.c.primaryInk })}>{action}</Text>
        </Tap>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- controls

type ButtonVariant = 'primary' | 'secondary' | 'tint' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const h = size === 'lg' ? 56 : size === 'md' ? 46 : 38;
  const colors: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: t.c.primary, fg: '#FFFFFF' },
    secondary: { bg: 'transparent', fg: t.c.graphite, border: t.c.line },
    tint: { bg: t.c.primaryTint, fg: t.c.primaryInk },
    ghost: { bg: 'transparent', fg: t.c.primaryInk },
    danger: { bg: t.c.coralTint, fg: t.c.coralInk },
  };
  const k = colors[variant];
  const off = disabled || loading;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={off ? undefined : onPress}
      disabled={off}
      scaleTo={size === 'lg' ? 0.975 : 0.95}
      style={[
        {
          height: h,
          borderRadius: h / 2,
          paddingHorizontal: size === 'sm' ? 16 : 22,
          backgroundColor: k.bg,
          borderWidth: k.border ? 1.2 : 0,
          borderColor: k.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          opacity: off ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={k.fg} /> : icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 20} color={k.fg} /> : null}
      <Text numberOfLines={1} style={t.text('label', { color: k.fg, fontSize: size === 'lg' ? 16.5 : size === 'md' ? 15 : 14 })}>
        {title}
      </Text>
    </Tap>
  );
}

export function IconButton({
  icon,
  onPress,
  badge,
  label,
  size = 44,
  filled = true,
  color,
}: {
  icon: IconName;
  onPress?: () => void;
  badge?: number;
  label?: string;
  size?: number;
  filled?: boolean;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      scaleTo={0.88}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: filled ? t.c.surface : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name={icon} size={size * 0.5} color={color ?? t.c.graphite} />
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: t.c.coral,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#fff', fontSize: 10.5, fontFamily: t.font(600) }}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </Tap>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  style,
  sub,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  /** Second line, e.g. the day of month under a weekday. */
  sub?: string;
}) {
  const t = useTheme();
  const fg = selected ? '#FFFFFF' : t.c.graphite;
  return (
    <Tap
      onPress={onPress}
      scaleTo={0.94}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={[
        {
          paddingHorizontal: sub ? 12 : 16,
          paddingVertical: sub ? 8 : 10,
          minWidth: sub ? 58 : undefined,
          borderRadius: sub ? 18 : 22,
          backgroundColor: selected ? t.c.primary : t.c.surface,
          flexDirection: sub ? 'column' : 'row',
          alignItems: 'center',
          gap: sub ? 2 : 6,
        },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
      <Text numberOfLines={1} style={t.text(sub ? 'small' : 'label', { color: selected ? '#FFFFFFCC' : sub ? t.c.slate : fg })}>
        {label}
      </Text>
      {sub ? <Text style={t.text('heading', { color: fg, fontSize: 17 })}>{sub}</Text> : null}
    </Tap>
  );
}

/** Long date strips only need to repaint the two days whose selection changed. */
export const DayChip = memo(function DayChip({ day, selected, onSelect }: { day: string; selected: boolean; onSelect: (day: string) => void }) {
  const c = chipDay(day);
  return <Chip label={c.top} sub={c.bottom} selected={selected} onPress={() => !selected && onSelect(day)} />;
});

/** Keep the previous grid's footprint while changing days. All placeholders share one animation. */
export function TimePlaceholder({ count }: { count: number }) {
  const t = useTheme();
  const opacity = useSkeletonOpacity();
  return (
    <Animated.View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, opacity }}>
      {Array.from({ length: count || 4 }, (_, i) => (
        <View key={i} style={{ width: 70, height: 38, borderRadius: 14, backgroundColor: t.c.line }} />
      ))}
    </Animated.View>
  );
}

/** A free time to book, as in the reference: a light pill that fills when chosen. */
export function TimeChip({ time, selected, onPress, onTint }: { time: string; selected?: boolean; onPress?: () => void; /** On a tinted card: a white pill stands out better. */ onTint?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      onPress={() => {
        void Haptics.selectionAsync().catch(() => {});
        onPress?.();
      }}
      scaleTo={0.92}
      accessibilityRole="button"
      accessibilityLabel={time}
      accessibilityState={{ selected: !!selected }}
      style={{
        paddingHorizontal: 14,
        height: 38,
        minWidth: 70,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: selected ? t.c.primary : onTint ? t.c.surface : t.c.primaryTint,
      }}
    >
      <Text style={t.text('label', { color: selected ? '#FFFFFF' : t.c.primaryInk, fontSize: 14.5 })}>{time}</Text>
    </Tap>
  );
}

export function Segmented<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const x = useMotionTarget(index);
  const seg = width ? (width - 8) / options.length : 0;
  const translateX = useMemo(() => Animated.multiply(x, seg), [x, seg]);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', backgroundColor: t.c.surfaceAlt, borderRadius: 22, padding: 4 }}>
      {seg ? (
        // The white thumb slides under the chosen option instead of jumping.
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', top: 4, left: 4, width: seg, height: 38, borderRadius: 19, backgroundColor: t.c.surface, transform: [{ translateX }] }}
        />
      ) : null}
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{ flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: !seg && on ? t.c.surface : 'transparent' }}
          >
            <Text style={t.text('label', { color: on ? t.c.graphite : t.c.slate })}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({
  label,
  error,
  right,
  style,
  inputRef,
  ...input
}: TextInputProps & { label?: string; error?: string | null; right?: ReactNode; style?: StyleProp<ViewStyle>; inputRef?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={style}>
      {label ? <Text style={t.text('small', { marginBottom: 6, marginLeft: 4 })}>{label}</Text> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: t.c.surface,
          borderRadius: 18,
          borderWidth: 1.6,
          borderColor: error ? t.c.red : focus ? t.c.primary : 'transparent',
          paddingHorizontal: 16,
        }}
      >
        <TextInput
          ref={inputRef}
          placeholderTextColor={t.c.mist}
          selectionColor={t.c.primary}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          {...input}
          onFocus={(e) => {
            setFocus(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            input.onBlur?.(e);
          }}
          style={[
            {
              flex: 1,
              minHeight: input.multiline ? 96 : 54,
              paddingVertical: input.multiline ? 14 : 0,
              textAlignVertical: input.multiline ? 'top' : 'center',
              fontFamily: t.font(600),
              fontSize: 16,
              color: t.c.graphite,
            },
          ]}
        />
        {right}
      </View>
      {error ? <Text style={t.text('small', { color: t.c.red, marginTop: 6, marginLeft: 4 })}>{error}</Text> : null}
    </View>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  onPress,
  right,
  danger,
  tint,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
  tint?: [string, string];
}) {
  const t = useTheme();
  const [bg, fg] = tint ?? [danger ? t.c.coralTint : t.c.primaryTint, danger ? t.c.coralInk : t.c.primaryInk];
  return (
    <Tap onPress={onPress} disabled={!onPress} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 }}>
      {icon ? (
        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={20} color={fg} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={t.text('bodyStrong', danger ? { color: t.c.coralInk } : undefined)}>{title}</Text>
        {subtitle ? <Text style={t.text('caption')}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={t.c.mist} /> : null)}
    </Tap>
  );
}

// ---------------------------------------------------------------- media

const DEMO_IMAGES: Record<string, ImageSourcePropType> = {
  'doctors/akhmetova.jpg': require('../../assets/images/doctors/akhmetova.jpg'),
  'doctors/kim.jpg': require('../../assets/images/doctors/kim.jpg'),
  'doctors/nurlanova.jpg': require('../../assets/images/doctors/nurlanova.jpg'),
  'doctors/petrova.jpg': require('../../assets/images/doctors/petrova.jpg'),
  'doctors/zhumabaev.jpg': require('../../assets/images/doctors/zhumabaev.jpg'),
};

/** Demo clinics point at pictures bundled with the app: demo://doctors/kim.jpg. Live ones send a URL from MyDoc. */
function photoSource(photo?: string | null): ImageSourcePropType | null {
  if (!photo) return null;
  if (photo.startsWith('demo://')) return DEMO_IMAGES[photo.slice(7)] ?? null;
  return { uri: photo };
}

export function Avatar({ name, photo, size = 48, radius, tint }: { name: string; photo?: string | null; size?: number; radius?: number; tint?: [string, string] }) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const src = photoSource(photo);
  const r = radius ?? size * 0.32;
  const [bg, fg] = tint ?? [t.c.primaryTint, t.c.primaryInk];
  if (src && !failed) {
    return <Image source={src} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: r, backgroundColor: bg }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: r, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontFamily: t.font(600), fontSize: size * 0.34 }}>{initials(name)}</Text>
    </View>
  );
}

const CATEGORY_IMAGES: [RegExp, ImageSourcePropType][] = [
  [/узи/i, require('../../assets/images/categories/ultrasound.png')],
  [/кардио|экг/i, require('../../assets/images/categories/cardio.png')],
  [/педиат|дет/i, require('../../assets/images/categories/pediatrics.png')],
  [/гинек|акуш/i, require('../../assets/images/categories/gynecology.png')],
  [/справк/i, require('../../assets/images/categories/certificate.png')],
  [/терап/i, require('../../assets/images/categories/therapy.png')],
];

export function categoryIcon(name: string): IconName {
  const n = name.toLowerCase();
  if (n.includes('узи')) return 'radio-outline';
  if (n.includes('кардио') || n.includes('экг')) return 'heart-outline';
  if (n.includes('педиат') || n.includes('дет')) return 'happy-outline';
  if (n.includes('гинек') || n.includes('акуш')) return 'female-outline';
  if (n.includes('справк')) return 'document-text-outline';
  if (n.includes('стомат') || n.includes('зуб')) return 'happy-outline';
  if (n.includes('анализ') || n.includes('лаборат')) return 'flask-outline';
  if (n.includes('невро')) return 'pulse-outline';
  if (n.includes('офтальм') || n.includes('окулист')) return 'eye-outline';
  return 'medkit-outline';
}

/** The 3D picture of a direction, or a tinted icon when there is none for this name. */
export function CategoryArt({ name, index, size = 56 }: { name: string; index: number; size?: number }) {
  const t = useTheme();
  const img = CATEGORY_IMAGES.find(([re]) => re.test(name))?.[1];
  const [tint, ink] = tintAt(t.c, index);
  if (img) return <Image source={img} style={{ width: size, height: size, borderRadius: size * 0.28 }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={categoryIcon(name)} size={size * 0.46} color={ink} />
    </View>
  );
}

// ---------------------------------------------------------------- badges

export type Tone = 'primary' | 'coral' | 'emerald' | 'amber' | 'muted';

export function Badge({ label, tone = 'primary', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = useTheme();
  const map: Record<Tone, [string, string]> = {
    primary: [t.c.primaryTint, t.c.primaryInk],
    coral: [t.c.coralTint, t.c.coralInk],
    emerald: [t.c.emeraldTint, t.c.emeraldInk],
    amber: [t.c.amberTint, t.c.amberInk],
    muted: [t.c.surfaceAlt, t.c.slate],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 }}>
      {icon ? <Ionicons name={icon} size={13} color={fg} /> : null}
      <Text style={t.text('small', { color: fg, fontFamily: t.font(600), fontSize: 11.5 })}>{label}</Text>
    </View>
  );
}

/** Demo clinics are no longer marked in the interface: the app should read as released. Kept so callers stay simple. */
export function DemoBadge() {
  return null;
}

export function statusTone(status: string): Tone {
  switch (status) {
    case 'confirmed':
    case 'prepaid':
      return 'emerald';
    case 'arrived':
      return 'muted';
    case 'no_show':
      return 'amber';
    case 'cancelled':
      return 'coral';
    default:
      return 'primary';
  }
}

// ---------------------------------------------------------------- states

export function Loading({ compact, label }: { compact?: boolean; label?: string }) {
  const t = useTheme();
  return (
    <View style={{ paddingVertical: compact ? 18 : 60, alignItems: 'center', gap: 12 }}>
      <ActivityIndicator color={t.c.primary} />
      {label ? <Text style={t.text('caption')}>{label}</Text> : null}
    </View>
  );
}

export function Skeleton({ height = 18, width = '100%', radius = 12, style }: { height?: number; width?: ViewStyle['width']; radius?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const pulse = useSkeletonOpacity();
  return <Animated.View style={[{ height, width, borderRadius: radius, backgroundColor: t.c.surfaceAlt, opacity: pulse }, style]} />;
}

export function Empty({ icon = 'leaf-outline', title, text, action }: { icon?: IconName; title: string; text?: string; action?: { title: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <FadeIn style={{ alignItems: 'center', paddingVertical: 36, paddingHorizontal: 16, gap: 10 }}>
      <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: t.c.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={30} color={t.c.primaryInk} />
      </View>
      <Text style={[t.text('heading', { fontSize: 17 }), { textAlign: 'center' }]}>{title}</Text>
      {text ? <Text style={[t.text('caption'), { textAlign: 'center' }]}>{text}</Text> : null}
      {action ? <Button title={action.title} onPress={action.onPress} size="md" variant="tint" style={{ marginTop: 6 }} /> : null}
    </FadeIn>
  );
}

export function ErrorBox({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const t = useTheme();
  const network = error instanceof ApiError && error.isNetwork;
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? 14 : 40, gap: 10 }}>
      <Ionicons name={network ? 'cloud-offline-outline' : 'alert-circle-outline'} size={compact ? 26 : 34} color={t.c.coralInk} />
      <Text style={[t.text('caption'), { textAlign: 'center' }]}>{errorText(error)}</Text>
      {onRetry ? <Button title={tr('Повторить')} onPress={onRetry} size="sm" variant="tint" icon="refresh" /> : null}
    </View>
  );
}

/** Renders the loading, error or data state of a `useLoad` result. */
export function Async<T>({
  state,
  children,
  compact,
  skeleton,
}: {
  state: { data: T | undefined; error: unknown; loading: boolean; reload: () => void | Promise<void> };
  children: (data: T) => ReactNode;
  compact?: boolean;
  skeleton?: ReactNode;
}) {
  if (state.data !== undefined) return <>{children(state.data)}</>;
  if (state.error) return <ErrorBox error={state.error} onRetry={() => void state.reload()} compact={compact} />;
  return <>{skeleton ?? <Loading compact={compact} />}</>;
}

// ---------------------------------------------------------------- sheets and messages

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { value: v, mounted, level } = usePresence(visible, 310, 190);
  const translateY = useMemo(() => v.interpolate({ inputRange: [0, 1], outputRange: [48, 0] }), [v]);

  if (!mounted) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={visible ? onClose : undefined} statusBarTranslucent>
      <Animated.View style={{ flex: 1, backgroundColor: 'rgba(17,15,26,0.45)', opacity: level === 'off' ? 1 : v }}>
        <Pressable style={{ flex: 1 }} disabled={!visible} onPress={onClose} accessibilityLabel={tr('Закрыть')} />
      </Animated.View>
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: t.c.surface,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          paddingHorizontal: 20,
          paddingTop: 10,
          paddingBottom: insets.bottom + 16,
          maxHeight: '86%',
          transform: level === 'full' ? [{ translateY }] : undefined,
          opacity: level === 'off' ? 1 : v,
        }}
      >
        <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: t.c.line, marginBottom: 14 }} />
        {title ? <Text style={[t.text('title', { fontSize: 20 }), { marginBottom: 12 }]}>{title}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/** A yes/no question in the system dialog. */
export function ask(title: string, message: string, ok: string, destructive = false): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: tr('Отмена'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}

type ToastFn = (text: string, opts?: { error?: boolean }) => void;
const ToastContext = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [visible, setVisible] = useState(false);
  const { value: anim, mounted, level } = usePresence(visible, 240, 160);
  const translateY = useMemo(() => anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }), [anim]);
  const show = useCallback<ToastFn>((text, opts) => {
    setMsg({ text, error: opts?.error });
    setVisible(true);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setVisible(false), 3200);
    return () => clearTimeout(timer);
  }, [msg]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {mounted && msg ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            top: insets.top + 8,
            opacity: level === 'off' ? 1 : anim,
            transform: level === 'full' ? [{ translateY }] : undefined,
          }}
        >
          <View style={{ backgroundColor: msg.error ? t.c.red : t.c.night, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Ionicons name={msg.error ? 'alert-circle' : 'checkmark-circle'} size={20} color="#fff" />
            <Text style={[t.text('label', { color: '#fff', fontSize: 14.5 }), { flex: 1 }]}>{msg.text}</Text>
          </View>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

// ---------------------------------------------------------------- numbers

export function ProgressBar({ value, color, trackColor, height = 8, animate = false, index = 0 }: {
  value: number;
  color?: string;
  trackColor?: string;
  height?: number;
  animate?: boolean;
  index?: number;
}) {
  const t = useTheme();
  const v = Math.max(0, Math.min(1, value));
  const fill = { height, borderRadius: height / 2, backgroundColor: color ?? t.c.primary };
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: trackColor ?? t.c.surfaceAlt, overflow: 'hidden' }}>
      {animate ? <ProgressFill value={v} style={fill} index={index} /> : <View style={[fill, { width: `${v * 100}%` }]} />}
    </View>
  );
}

function ProgressFill({ value, style, index }: { value: number; style: ViewStyle; index: number }) {
  const scaleX = useMotionTarget(value, 420, index * 36);
  return <Animated.View style={[style, { transformOrigin: 'left', transform: [{ scaleX }] }]} />;
}

export function Stat({ label, value, hint, tone = 'primary', icon }: { label: string; value: string; hint?: string; tone?: Tone; icon?: IconName }) {
  const t = useTheme();
  const map: Record<Tone, [string, string]> = {
    primary: [t.c.primaryTint, t.c.primaryInk],
    coral: [t.c.coralTint, t.c.coralInk],
    emerald: [t.c.emeraldTint, t.c.emeraldInk],
    amber: [t.c.amberTint, t.c.amberInk],
    muted: [t.c.surfaceAlt, t.c.slate],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flex: 1, backgroundColor: t.c.surface, borderRadius: 20, padding: 14, gap: 6 }}>
      {icon ? (
        <View style={{ width: 32, height: 32, borderRadius: 11, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={17} color={fg} />
        </View>
      ) : null}
      <Text style={t.text('title', { fontSize: 22 })}>{value}</Text>
      <Text style={t.text('small')}>{label}</Text>
      {hint ? <Text style={t.text('small', { color: fg })}>{hint}</Text> : null}
    </View>
  );
}
