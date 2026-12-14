/** HTTP routes of the gateway. Runtime-neutral: takes a Web `Request`, returns a `Response`. */

import { CORS_HEADERS, HttpError, errorResponse, int, json, readJson, str } from './http.ts';
import type { Body } from './http.ts';
import { MyDocError } from './mydoc/api.ts';
import { triage } from './triage.ts';
import type { Gateway, Session } from './service.ts';

type Ctx = { req: Request; url: URL; p: string[]; gw: Gateway; session: () => Promise<Session>; body: () => Promise<Body> };
type Route = [method: string, pattern: RegExp, handler: (ctx: Ctx) => Promise<unknown>];

const n = (s: string) => {
  const v = Number(s);
  if (!Number.isInteger(v) || v <= 0) throw new HttpError(400, 'Неверный идентификатор.', 'validation');
  return v;
};

async function outageStaff(ctx: Ctx) {
  const s = await ctx.session();
  if (s.role !== ctx.p[0]) throw new HttpError(403, 'Нет доступа к оборудованию.', 'forbidden');
  return s;
}

const routes: Route[] = [
  ['GET', /^\/health$/, async () => ({ ok: true })],
  ['GET', /^\/meta$/, async ({ gw }) => gw.meta()],
  // The app starts: read the clinic's data before anyone signs in (throttled, answers nothing private).
  ['POST', /^\/warm$/, async ({ gw }) => gw.warmClinics()],

  ['GET', /^\/patient\/clinics\/([\w-]+)\/queue\/(\d+)$/, async ({ gw, p, session }) =>
    gw.patientQueue(await session(), p[0], n(p[1]))],
  ['POST', /^\/patient\/clinics\/([\w-]+)\/queue\/(\d+)$/, async ({ gw, p, session, body }) =>
    gw.patientQueue(await session(), p[0], n(p[1]), await body())],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/queue\/(\d+)\/(\d{4}-\d\d-\d\d)$/, async ({ gw, p, session }) =>
    gw.doctorQueue(await session(), p[0], n(p[1]), p[2])],
  ['POST', /^\/doctor\/clinics\/([\w-]+)\/queue\/(\d+)\/(\d{4}-\d\d-\d\d)$/, async ({ gw, p, session, body }) =>
    gw.doctorQueue(await session(), p[0], n(p[1]), p[2], await body())],

  // ---- auth ----
  // One sign-in for every role: phone or e-mail plus password, or a WhatsApp code.
  ['POST', /^\/auth\/login$/, async ({ gw, body }) => {
    const b = await body();
    return gw.login(b.login, b.password, b.as);
  }],
  ['POST', /^\/auth\/guest$/, async ({ gw }) => gw.guestSession()],
  ['POST', /^\/auth\/code$/, async ({ gw, body }) => {
    const b = await body();
    return gw.requestCode(b.login, b.as);
  }],
  ['POST', /^\/auth\/register$/, async ({ gw, body }) => {
    const b = await body();
    return gw.register({ ticket: b.ticket, fio: b.fio, birthDate: b.birthDate, sex: b.sex, iin: b.iin, consent: b.consent });
  }],
  ['POST', /^\/auth\/code\/verify$/, async ({ gw, body }) => {
    const b = await body();
    return gw.verifyCode(b.login, b.code, b.as);
  }],
  // Role-specific sign-ins, kept for builds of the app made before the shared one.
  ['POST', /^\/auth\/patient\/login$/, async ({ gw, body }) => {
    const b = await body();
    return gw.patientLogin(b.phone, b.password);
  }],
  ['POST', /^\/auth\/patient\/password$/, async ({ gw, body }) => gw.requestPatientPassword((await body()).phone)],
  ['POST', /^\/auth\/doctor\/login$/, async ({ gw, body }) => {
    const b = await body();
    return gw.doctorLogin(b.phone, b.password);
  }],
  ['POST', /^\/auth\/doctor\/code$/, async ({ gw, body }) => gw.requestDoctorCode((await body()).phone)],
  ['POST', /^\/auth\/doctor\/code\/verify$/, async ({ gw, body }) => {
    const b = await body();
    return gw.verifyDoctorCode(b.phone, b.code);
  }],
  ['POST', /^\/auth\/manager\/login$/, async ({ gw, body }) => {
    const b = await body();
    return gw.managerLogin(b.phone, b.password);
  }],
  ['POST', /^\/auth\/switch-to-patient$/, async ({ gw, session }) => gw.switchToPatient(await session())],
  ['POST', /^\/auth\/switch-to-staff$/, async ({ gw, session }) => gw.switchToStaff(await session())],
  ['GET', /^\/me$/, async ({ gw, session }) => gw.me(await session())],

  // ---- catalogue (any signed-in user) ----
  ['GET', /^\/clinics\/([\w-]+)\/branches$/, async ({ gw, p, session }) => {
    await session();
    return gw.branches(p[0]);
  }],
  ['GET', /^\/clinics\/([\w-]+)\/branches\/(\d+)\/services$/, async ({ gw, p, url, session }) => {
    await session();
    return gw.services(p[0], n(p[1]), int(url.searchParams, 'doctorId', false));
  }],
  ['GET', /^\/clinics\/([\w-]+)\/branches\/(\d+)\/doctors$/, async ({ gw, p, url, session }) => {
    await session();
    return gw.doctors(p[0], n(p[1]), int(url.searchParams, 'serviceId', false));
  }],
  ['GET', /^\/clinics\/([\w-]+)\/branches\/(\d+)\/slots$/, async ({ gw, p, url, session }) => {
    await session();
    const q = url.searchParams;
    return gw.slots(p[0], n(p[1]), int(q, 'serviceId')!, int(q, 'doctorId')!, q.get('date') || undefined);
  }],

  // ---- patient ----
  ['GET', /^\/patient\/clinics$/, async ({ gw, session }) => gw.patientClinics(await session())],
  ['GET', /^\/patient\/labs$/, async ({ gw, session }) => gw.patientLabs(await session())],
  ['GET', /^\/patient\/documents$/, async ({ gw, session }) => gw.patientDocuments(await session())],
  ['GET', /^\/patient\/appointments$/, async ({ gw, url, session }) =>
    gw.patientAppointments(await session(), url.searchParams.get('scope') === 'past' ? 'past' : 'upcoming')],
  ['POST', /^\/patient\/clinics\/([\w-]+)\/appointments(\/check)?$/, async ({ gw, p, req, body, session }) => {
    const s = await session();
    const b = await body();
    const when = {
      date: str(b, 'date', { required: true }),
      time: str(b, 'time', { required: true }),
      travelMin: b.travelMin === 0 ? 0 : int(b, 'travelMin', false),
    };
    const moveId = p[1] ? int(b, 'moveId', false) : undefined;
    if (moveId) return gw.previewBooking(s, p[0], { ...when, moveId, doctorId: int(b, 'doctorId', false) });
    const booking = {
      ...when, branchId: int(b, 'branchId')!, serviceId: int(b, 'serviceId')!,
      doctorId: int(b, 'doctorId')!, patientId: int(b, 'patientId', false),
    };
    return p[1] ? gw.previewBooking(s, p[0], booking) : gw.book(s, p[0], booking, req.headers.get('idempotency-key'));
  }],
  ['GET', /^\/patient\/clinics\/([\w-]+)\/appointments\/(\d+)\/alternatives$/, async ({ gw, p, session }) =>
    gw.alternativesFor(await session(), p[0], n(p[1]))],
  ['POST', /^\/patient\/clinics\/([\w-]+)\/appointments\/(\d+)\/transfer$/, async ({ gw, p, session, body }) =>
    gw.transfer(await session(), p[0], n(p[1]), str(await body(), 'offer', { required: true, max: 4096 }))],
  ['DELETE', /^\/patient\/clinics\/([\w-]+)\/appointments\/(\d+)$/, async ({ gw, p, session }) => gw.cancelByPatient(await session(), p[0], n(p[1]))],
  ['PATCH', /^\/patient\/clinics\/([\w-]+)\/appointments\/(\d+)$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.moveByPatient(s, p[0], n(p[1]), {
      date: str(b, 'date', { required: true }), time: str(b, 'time', { required: true }),
      doctorId: int(b, 'doctorId', false), travelMin: b.travelMin === 0 ? 0 : int(b, 'travelMin', false),
    });
  }],
  ['POST', /^\/patient\/clinics\/([\w-]+)\/appointments\/(\d+)\/review$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.reviewVisit(s, p[0], n(p[1]), { rating: b.rating, tags: b.tags, comment: b.comment });
  }],
  ['GET', /^\/patient\/news$/, async ({ gw, session }) => gw.patientNews(await session())],
  // «Что беспокоит?»: free text in, the doctors to look for out. No session needed: guests browse doctors too.
  ['POST', /^\/triage$/, async ({ body }) => triage(str(await body(), 'text', { required: true, max: 1000 }))],
  ['GET', /^\/patient\/family$/, async ({ gw, session }) => gw.familyList(await session())],
  ['POST', /^\/patient\/family\/lookup$/, async ({ gw, body, session }) => gw.familyLookup(await session(), (await body()).iin)],
  ['POST', /^\/patient\/family$/, async ({ gw, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.familyAdd(s, { iin: b.iin, relation: b.relation });
  }],
  ['POST', /^\/patient\/family\/(\d+)\/confirm$/, async ({ gw, p, body, session }) => gw.familyConfirm(await session(), n(p[0]), (await body()).code)],
  ['POST', /^\/patient\/family\/(\d+)\/resend$/, async ({ gw, p, session }) => gw.familyResend(await session(), n(p[0]))],
  ['DELETE', /^\/patient\/family\/(\d+)$/, async ({ gw, p, session }) => gw.familyRemove(await session(), n(p[0]))],
  // «Обследование для семьи»: recommendations from the patient's conclusions, sent only to relatives they pick.
  ['GET', /^\/patient\/screening$/, async ({ gw, session }) => gw.screeningList(await session())],
  ['POST', /^\/patient\/screening\/share$/, async ({ gw, body, session }) => {
    const b = await body();
    return gw.screeningShare(await session(), { key: b.key, memberIds: b.memberIds, withReason: b.withReason });
  }],
  ['GET', /^\/patient\/screening\/invites$/, async ({ gw, session }) => gw.screeningInvites(await session())],
  ['DELETE', /^\/patient\/screening\/invites\/(\d+)$/, async ({ gw, p, session }) => gw.screeningDismiss(await session(), n(p[0]))],
  ['GET', /^\/patient\/children$/, async ({ gw, session }) => gw.patientChildren(await session())],
  ['POST', /^\/patient\/children\/([\w-]+)\/(\d+)\/access$/, async ({ gw, p, session }) => gw.requestChildAccess(await session(), p[0], n(p[1]))],
  ['GET', /^\/patient\/children\/([\w-]+)\/(\d+)\/visits$/, async ({ gw, p, session }) => gw.childVisits(await session(), p[0], n(p[1]))],
  ['GET', /^\/patient\/visits$/, async ({ gw, session }) => gw.patientVisits(await session())],
  ['GET', /^\/patient\/followups$/, async ({ gw, session }) => gw.patientFollowUps(await session())],
  ['GET', /^\/patient\/waitlist$/, async ({ gw, session }) => gw.myWaitlist(await session())],
  ['POST', /^\/patient\/waitlist$/, async ({ gw, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.joinWaitlist(s, {
      clinicId: str(b, 'clinicId', { required: true }),
      branchId: int(b, 'branchId')!,
      doctorId: int(b, 'doctorId')!,
      serviceId: int(b, 'serviceId')!,
      date: str(b, 'date', { required: true }),
    });
  }],
  ['DELETE', /^\/patient\/waitlist\/([\w-]+)$/, async ({ gw, p, session }) => gw.leaveWaitlist(await session(), p[0])],

  // ---- doctor ----
  ['GET', /^\/doctor\/clinics$/, async ({ gw, session }) => gw.doctorClinics(await session())],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/schedule$/, async ({ gw, p, url, session }) =>
    gw.doctorSchedule(await session(), p[0], url.searchParams.get('date') ?? '', int(url.searchParams, 'branchId', false))],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/dates$/, async ({ gw, p, url, session }) =>
    gw.doctorDates(await session(), p[0], int(url.searchParams, 'branchId', false))],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/patients$/, async ({ gw, p, url, session }) => {
    const rawOffset = url.searchParams.get('offset');
    let offset = 0;
    if (rawOffset !== null && rawOffset !== '') {
      offset = Number(rawOffset);
      if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'Поле «offset» должно быть целым неотрицательным числом.', 'validation');
    }
    return gw.doctorPatients(await session(), p[0], {
      branchId: int(url.searchParams, 'branchId', false),
      limit: int(url.searchParams, 'limit', false),
      offset,
    });
  }],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/patients\/search$/, async ({ gw, p, url, session }) =>
    gw.doctorSearch(await session(), p[0], url.searchParams.get('q') ?? '')],
  ['GET', /^\/doctor\/clinics\/([\w-]+)\/patients\/(\d+)$/, async ({ gw, p, session }) => gw.doctorPatient(await session(), p[0], n(p[1]))],
  ['GET', /^\/doctor\/templates$/, async ({ gw, session }) => {
    const s = await session();
    if (s.role !== 'doctor') throw new HttpError(403, 'Доступно в режиме врача.', 'forbidden');
    return gw.templates();
  }],
  ['POST', /^\/doctor\/clinics\/([\w-]+)\/protocols\/draft$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.draftProtocol(s, p[0], { appointmentId: int(b, 'appointmentId')!, templateId: str(b, 'templateId', { required: true }), text: str(b, 'text', { required: true, max: 6000 }) });
  }],
  ['POST', /^\/doctor\/clinics\/([\w-]+)\/protocols$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    const values = b.values && typeof b.values === 'object' ? (b.values as Record<string, unknown>) : {};
    return gw.saveProtocol(s, p[0], { appointmentId: int(b, 'appointmentId')!, templateId: str(b, 'templateId', { required: true }), values });
  }],
  // ---- chats: every role, access is checked per thread ----
  ['GET', /^\/chats$/, async ({ gw, session }) => gw.chats.list(await session())],
  ['GET', /^\/chats\/thread$/, async ({ gw, url, session }) => {
    const q = url.searchParams;
    return gw.chats.thread(await session(), { id: q.get('id'), clinicId: q.get('clinicId'), doctorId: int(q, 'doctorId', false), patientId: int(q, 'patientId', false), kind: q.get('kind') });
  }],
  ['GET', /^\/chats\/([\w.-]+)\/messages$/, async ({ gw, p, url, session }) => gw.chats.messages(await session(), p[0], int(url.searchParams, 'after', false) ?? 0)],
  ['POST', /^\/chats\/([\w.-]+)\/messages$/, async ({ gw, p, body, session }) => {
    const s = await session();
    return gw.chats.send(s, p[0], (await body()).text);
  }],
  // ---- clinic owner ----
  ['GET', /^\/manager\/clinics$/, async ({ gw, session }) => gw.managerClinics(await session())],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/pulse$/, async ({ gw, p, url, session }) => {
    const s = await session();
    const q = url.searchParams;
    return gw.clinicPulse(s, p[0], q.get('date') || undefined, int(q, 'branchId', false));
  }],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/dates$/, async ({ gw, p, url, session }) =>
    gw.managerDates(await session(), p[0], int(url.searchParams, 'branchId', false))],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/guardians$/, async ({ gw, p, session }) => gw.clinicGuardians(await session(), p[0])],
  ['POST', /^\/manager\/clinics\/([\w-]+)\/guardians\/(\d+)$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.decideGuardian(s, p[0], n(p[1]), b.decision);
  }],
  ['GET', /^\/(doctor|manager)\/clinics\/([\w-]+)\/outages$/, async (ctx) => ctx.gw.clinicOutages(await outageStaff(ctx), ctx.p[1])],
  ['GET', /^\/(doctor|manager)\/clinics\/([\w-]+)\/outages\/equipment$/, async (ctx) =>
    ctx.gw.outageEquipment(await outageStaff(ctx), ctx.p[1], int(ctx.url.searchParams, 'branchId')!)],
  ['POST', /^\/(doctor|manager)\/clinics\/([\w-]+)\/outages(\/preview)?$/, async (ctx) => {
    const { gw, p } = ctx;
    const s = await outageStaff(ctx);
    const b = await ctx.body();
    const ids = Array.isArray(b.serviceIds) ? b.serviceIds.map(Number).filter((x: number) => Number.isInteger(x) && x > 0).slice(0, 200) : [];
    const input = {
      branchId: int(b, 'branchId')!, equipment: str(b, 'equipment', { required: true, max: 80 }), serviceIds: ids,
      dateFrom: str(b, 'dateFrom', { required: true }), dateTo: str(b, 'dateTo', { required: true }), reason: str(b, 'reason', { max: 300 }),
    };
    return p[2] ? gw.outagePreview(s, p[1], input) : gw.announceOutage(s, p[1], input);
  }],
  ['DELETE', /^\/manager\/clinics\/([\w-]+)\/outages\/(\d+)$/, async ({ gw, p, session }) => gw.resolveOutage(await session(), p[0], n(p[1]))],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/news$/, async ({ gw, p, session }) => gw.clinicNews(await session(), p[0])],
  ['POST', /^\/manager\/clinics\/([\w-]+)\/news$/, async ({ gw, p, body, session }) => {
    const s = await session();
    const b = await body();
    return gw.publishNews(s, p[0], { title: b.title, body: b.body });
  }],
  ['DELETE', /^\/manager\/clinics\/([\w-]+)\/news\/([\w-]+)$/, async ({ gw, p, session }) => gw.deleteNews(await session(), p[0], p[1])],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/reviews$/, async ({ gw, p, url, session }) =>
    gw.clinicReviews(await session(), p[0], int(url.searchParams, 'days', false) ?? 30)],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/audit$/, async ({ gw, p, url, session }) =>
    gw.clinicAudit(await session(), p[0], url.searchParams.get('date') || undefined)],
  ['GET', /^\/manager\/clinics\/([\w-]+)\/week$/, async ({ gw, p, url, session }) => {
    const s = await session();
    const q = url.searchParams;
    return gw.clinicWeek(s, p[0], q.get('to') || undefined, int(q, 'branchId', false));
  }],
];

function fromMyDoc(e: MyDocError): HttpError {
  if (e.status === 501) return new HttpError(501, e.message, 'not_supported');
  if (e.status === 409) return new HttpError(409, e.message, 'conflict');
  if (e.status === 400 || e.status === 422) return new HttpError(422, e.message, 'rejected');
  if (e.status === 403 || e.status === 404) return new HttpError(e.status, e.message, e.status === 403 ? 'forbidden' : 'not_found');
  if (e.status === 503) return new HttpError(503, e.message, 'mydoc_unavailable');
  return new HttpError(502, e.message, 'mydoc_error');
}

/** Strips the function prefix: "/api/..." on Supabase, "/functions/v1/api/..." behind some proxies. */
function routePath(url: URL): string {
  return url.pathname.replace(/^\/(functions\/v1\/)?api(?=\/|$)/, '').replace(/\/+$/, '') || '/';
}

export function createHandler(gw: Gateway, ready: () => Promise<void> = () => Promise.resolve()) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    try {
      await ready();
      const url = new URL(req.url);
      const path = routePath(url);
      let matchedPath = false;
      for (const [method, pattern, handler] of routes) {
        const m = path.match(pattern);
        if (!m) continue;
        matchedPath = true;
        if (method !== req.method) continue;
        let cachedBody: Body | undefined;
        let cachedSession: Session | undefined;
        const ctx: Ctx = {
          req,
          url,
          p: m.slice(1),
          gw,
          body: async () => (cachedBody ??= await readJson(req)),
          session: async () => (cachedSession ??= await gw.authenticate(req.headers.get('authorization'))),
        };
        return json(await handler(ctx));
      }
      throw matchedPath ? new HttpError(405, 'Метод не поддерживается.', 'method_not_allowed') : new HttpError(404, 'Маршрут не найден.', 'not_found');
    } catch (e) {
      return errorResponse(e instanceof MyDocError ? fromMyDoc(e) : e);
    }
  };
}
