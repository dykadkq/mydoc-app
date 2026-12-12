import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';

import { errorText } from '@/api/client';
import type { DemoAccount, SessionDto } from '@/api/types';
import { tr } from '@/i18n';
import { clearCache } from '@/lib/cache';
import { prettyPhone } from '@/lib/format';
import { stash } from '@/lib/stash';
import { useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { Badge, Button, Card, Field, Gap, Icon, Row, Screen, Segmented, Txt, useToast } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const ROLE_LABEL: Record<string, string> = { patient: 'Пациент', doctor: 'Врач', manager: 'Руководитель' };

export default function Login() {
  const router = useRouter();
  const t = useTheme();
  const toast = useToast();
  const { api, signIn, meta, loadMeta, hasPin, setPinPrompt } = useApp();
  // `as`: the way in the person chose: «Войти в кабинет» (patient), «Войти как врач», «Войти как руководитель».
  // Each opens on the WhatsApp code; a password stays one tap away for those who have one.
  const params = useLocalSearchParams<{ via?: string; as?: string }>();
  const as = params.as === 'patient' || params.as === 'doctor' || params.as === 'manager' ? params.as : undefined;
  const staffEntry = as === 'doctor' || as === 'manager';
  // Patients have no password to type: only the WhatsApp code. Passwords stay for staff and the quick test logins.
  const patientEntry = as === 'patient';
  const [email, setEmail] = useState(false);
  const [byCode, setByCode] = useState(params.via === 'code' || !!as);
  const [codeSent, setCodeSent] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!meta) void loadMeta();
  }, [meta, loadMeta]);

  const value = login.trim();

  /** The gateway accepts +7…, 8… or 10 digits, so only the length is checked here. */
  const problem = (): string | null => {
    if (!value) return email ? tr('Введите почту.') : tr('Введите номер телефона.');
    if (email || value.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : tr('Проверьте адрес почты.');
    const d = value.replace(/\D/g, '');
    const ok = d.length === 10 || (d.length === 11 && (d.startsWith('7') || d.startsWith('8')));
    return ok ? null : tr('Номер: 10 цифр после +7.');
  };

  const run = async (action: () => Promise<void>) => {
    Keyboard.dismiss();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (s: SessionDto, knownTest?: boolean) => {
    // Someone may come here from a test account: its records must not flash on the screens of the real one.
    clearCache();
    // Test accounts are for looking around: no code of their own, and Profile keeps the way to a real account.
    const digits = (x: string) => x.replace(/\D/g, '').slice(-10);
    const test = knownTest ?? (meta?.demo ? meta.demoAccounts : []).some((a) =>
      value.includes('@') ? a.email?.toLowerCase() === value.toLowerCase() : digits(a.phone) === digits(value),
    );
    await signIn(test ? { ...s, guest: true } : s);
    // One's own account: offer to make up a code, so next time the app opens without WhatsApp.
    if (!test && !hasPin) setPinPrompt('setup');
    router.replace('/');
  };

  const submit = () => {
    const p = problem();
    if (p) return setError(p);
    if (byCode && !codeSent) {
      return run(async () => {
        const r = await api.post<{ sent: boolean; demoCode?: string }>('/auth/code', { login: value, as });
        setCodeSent(true);
        if (r.demoCode) {
          setCode(r.demoCode);
          toast(tr('Код {0} подставлен автоматически.', r.demoCode));
        } else {
          toast(value.includes('@') ? tr('Если почта есть в системе, код придёт в WhatsApp.') : tr('Код отправлен в WhatsApp.'));
        }
      });
    }
    if (byCode) {
      if (code.trim().length < 6) return setError(tr('Введите код из WhatsApp.'));
      return run(async () => {
        const r = await api.post<SessionDto | { register: true; ticket: string; phone: string }>('/auth/code/verify', { login: value, code: code.trim(), as });
        // A number nobody knows yet: the code proved it, now the short registration form.
        if ('register' in r) router.replace({ pathname: '/register', params: { key: stash({ ticket: r.ticket, phone: r.phone }) } });
        else await finish(r);
      });
    }
    if (!password) return setError(tr('Введите пароль.'));
    return run(async () => finish(await api.post<SessionDto>('/auth/login', { login: value, password, as })));
  };

  /** Staff demo logins fill the e-mail, patients the phone: both ways get shown. */
  const fillDemo = (a: DemoAccount) => {
    // «Вход в кабинет» has no password field: a test patient goes straight in.
    if (patientEntry) {
      void run(async () => finish(await api.post<SessionDto>('/auth/login', { login: a.phone, password: a.password, as }), true));
      return;
    }
    setEmail(!!a.email);
    setByCode(false);
    setCodeSent(false);
    setError(null);
    setLogin(a.email ?? prettyPhone(a.phone));
    setPassword(a.password);
  };

  const demo = (meta?.demo ? meta.demoAccounts : []).filter((a) => !as || a.role === as);
  const title = as === 'patient' ? tr('Вход в кабинет') : as === 'doctor' ? tr('Вход для врача') : as === 'manager' ? tr('Вход для руководителя') : tr('Вход');
  const lead =
    as === 'patient'
      ? tr('По номеру телефона и коду из WhatsApp. Если номера ещё нет в приложении, сразу после кода предложим зарегистрироваться.')
      : staffEntry
        ? tr('Номер телефона, который указан в клинике. Код придёт в WhatsApp.')
        : tr('Для пациентов, врачей и руководителей клиник. Выбирать роль не нужно: приложение узнает вас по номеру или почте. Нет аккаунта? Войдите по коду из WhatsApp, и регистрация займёт минуту.');

  return (
    <Screen back keyboard>
      <BrandMark size={52} />
      <Txt v="display" style={{ marginTop: 18 }}>
        {title}
      </Txt>
      <Txt v="caption" style={{ marginTop: 6, fontSize: 14.5, lineHeight: 20 }}>
        {lead}
      </Txt>
      <Gap h={22} />

      {patientEntry ? null : (
        <>
          <Segmented
            options={[
              { key: 'code', label: tr('Код в WhatsApp') },
              { key: 'password', label: tr('Пароль') },
            ]}
            value={byCode ? 'code' : 'password'}
            onChange={(k) => {
              setByCode(k === 'code');
              setCodeSent(false);
              setError(null);
            }}
          />
          <Gap h={16} />
        </>
      )}

      <Field
        key={email ? 'email' : 'phone'}
        label={email ? tr('Почта') : tr('Номер телефона')}
        value={login}
        onChangeText={(v) => {
          setLogin(v);
          setCodeSent(false);
        }}
        placeholder={email ? 'name@clinic.kz' : '+7 700 000 00 00'}
        keyboardType={email ? 'email-address' : 'phone-pad'}
        autoCapitalize="none"
        autoComplete={email ? 'email' : 'tel'}
        textContentType={email ? 'emailAddress' : 'telephoneNumber'}
        returnKeyType="next"
      />
      {/* Patients sign in by phone only; staff may use the e-mail their clinic knows. */}
      {as === 'patient' ? null : (
        <Pressable
          onPress={() => {
            setEmail(!email);
            setLogin('');
            setCodeSent(false);
            setError(null);
          }}
          hitSlop={8}
          style={{ alignSelf: 'flex-start', marginTop: 8, marginLeft: 4 }}
        >
          <Txt v="label" color={t.c.primaryInk}>
            {email ? tr('Войти по номеру телефона') : staffEntry ? tr('Войти по почте') : tr('Врач или руководитель? Войти по почте')}
          </Txt>
        </Pressable>
      )}
      <Gap h={14} />

      {byCode ? (
        codeSent ? (
          <Field
            label={tr('Код из WhatsApp')}
            value={code}
            onChangeText={setCode}
            placeholder="000000"
            keyboardType="number-pad"
            maxLength={6}
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
          />
        ) : (
          <Card tone="primary" padding={14}>
            <Row align="flex-start">
              <Icon name="logo-whatsapp" size={20} color={t.c.primaryInk} />
              <Txt v="caption" color={t.c.primaryInk} style={{ flex: 1 }}>
                {staffEntry
                  ? tr('Пришлём одноразовый код в WhatsApp, он действует 5 минут.')
                  : tr('Пришлём одноразовый код в WhatsApp, он действует 5 минут. Номер новый? После кода попросим ФИО и дату рождения.')}
              </Txt>
            </Row>
          </Card>
        )
      ) : (
        <Field
          label={tr('Пароль')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          textContentType="password"
          autoComplete="password"
          returnKeyType="go"
          onSubmitEditing={submit}
          right={
            <Pressable onPress={() => setShowPassword(!showPassword)} hitSlop={10}>
              <Icon name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={t.c.slate} />
            </Pressable>
          }
        />
      )}

      {error ? (
        <Txt v="caption" color={t.c.red} style={{ marginTop: 12 }}>
          {error}
        </Txt>
      ) : null}

      <Gap h={18} />
      <Button title={byCode && !codeSent ? tr('Получить код') : tr('Войти')} onPress={submit} loading={busy} />
      <Pressable onPress={() => router.push('/privacy')} accessibilityRole="link" style={{ marginTop: 12, paddingVertical: 4 }}>
        <Txt v="small" center>
          {tr('Входя, вы соглашаетесь с')} <Txt v="small" color={t.c.primaryInk}>{tr('политикой конфиденциальности')}</Txt>
        </Txt>
      </Pressable>
      {!byCode && !as ? (
        <Pressable onPress={() => setByCode(true)} style={{ alignSelf: 'center', marginTop: 14 }} hitSlop={8}>
          <Txt v="label" color={t.c.primaryInk}>
            {tr('Нет пароля или забыли? Войти по коду')}
          </Txt>
        </Pressable>
      ) : null}

      {demo.length ? (
        <View style={{ marginTop: 30 }}>
          <Row style={{ marginBottom: 10 }}>
            <Txt v="heading" style={{ fontSize: 16, flex: 1 }}>
              {tr('Быстрый вход')}
            </Txt>
          </Row>
          <View style={{ gap: 8 }}>
            {demo.map((a) => (
              <Card key={`${a.role}${a.phone}`} onPress={() => fillDemo(a)} padding={14}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyStrong">{a.label}</Txt>
                    <Txt v="small">
                      {tr(ROLE_LABEL[a.role] ?? a.role)} · {a.email ?? prettyPhone(a.phone)}
                    </Txt>
                  </View>
                  <Icon name="arrow-forward-circle" size={26} color={t.c.primary} />
                </Row>
              </Card>
            ))}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
