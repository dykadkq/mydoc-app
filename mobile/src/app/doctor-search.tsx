import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { errorText } from '@/api/client';
import type { DoctorClinic } from '@/api/types';
import { tr } from '@/i18n';
import { years } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Avatar, Card, Chip, Empty, Field, Loading, Row, Screen, Txt } from '@/ui/kit';

type Found = { id: number; fio: string; age: number | null; phone: string | null; iin: string | null };

/** The doctor finds a patient by IIN, phone or surname, among the people ever booked to them. */
export default function DoctorSearch() {
  const router = useRouter();
  const { api } = useApp();
  const clinics = useLoad(() => api.get<DoctorClinic[]>('/doctor/clinics'), []);
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clinic = clinicId ?? clinics.data?.[0]?.id ?? null;

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    setError(null);
    const text = q.trim();
    if (!clinic || text.length < 3) {
      setFound(null);
      return;
    }
    // Waits until the doctor stops typing: a live clinic allows one request every two seconds.
    timer.current = setTimeout(async () => {
      setBusy(true);
      try {
        setFound(await api.get<Found[]>(`/doctor/clinics/${clinic}/patients/search`, { q: text }));
      } catch (e) {
        setFound(null);
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    }, 600);
  }, [q, clinic, api]);

  return (
    <Screen title={tr('Поиск пациента')} back keyboard>
      {clinics.data && clinics.data.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginBottom: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {clinics.data.map((c) => (
            <Chip key={c.id} label={c.name} selected={c.id === clinic} onPress={() => setClinicId(c.id)} />
          ))}
        </ScrollView>
      ) : null}
      <Field value={q} onChangeText={setQ} placeholder={tr('ИИН, телефон или фамилия')} autoFocus autoCorrect={false} accessibilityLabel={tr('Поиск пациента')} />
      <Txt v="small" style={{ marginTop: 8, marginLeft: 4 }}>
        {tr('Ищем среди ваших пациентов: тех, кто хоть раз был к вам записан.')}
      </Txt>
      <View style={{ marginTop: 14, gap: 10 }}>
        {busy ? <Loading compact /> : null}
        {error ? <Txt v="caption">{error}</Txt> : null}
        {found && !found.length && !busy ? <Empty icon="search-outline" title={tr('Никого не нашли')} text={tr('Проверьте ИИН или фамилию.')} /> : null}
        {found?.map((p) => (
          <Card key={p.id} padding={14} onPress={() => router.push({ pathname: '/patient-card', params: { clinicId: clinic ?? '', patientId: String(p.id), appointmentId: '' } })}>
            <Row gap={12}>
              <Avatar name={p.fio} size={44} radius={14} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong">{p.fio}</Txt>
                <Txt v="small">{[p.age !== null ? years(p.age) : null, p.iin ? tr('ИИН {0}', p.iin) : null, p.phone].filter(Boolean).join(' · ')}</Txt>
              </View>
            </Row>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
