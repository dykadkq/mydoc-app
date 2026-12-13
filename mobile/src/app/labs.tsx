import type { LabOrder } from '@/api/types';
import { tr } from '@/i18n';
import { useLoad } from '@/lib/useLoad';
import { useApp } from '@/state/app';
import { Async, Screen } from '@/ui/kit';
import { LabResults } from '@/ui/lab-results';

export default function Labs() {
  const { api } = useApp();
  const list = useLoad(() => api.get<LabOrder[]>('/patient/labs'), []);
  return (
    <Screen title={tr('Анализы')} back onRefresh={() => void list.refresh()} refreshing={list.refreshing}>
      <Async state={list}>{(orders) => <LabResults orders={orders} />}</Async>
    </Screen>
  );
}
