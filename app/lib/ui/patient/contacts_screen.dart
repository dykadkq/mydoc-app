import 'package:flutter/foundation.dart' show defaultTargetPlatform;
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Opens a link in the app that handles it: 2GIS, maps, the phone dialer, WhatsApp.
Future<void> openExternal(BuildContext context, Uri uri) async {
  var ok = false;
  try {
    ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    ok = false;
  }
  if (!ok && context.mounted) showMessage(context, tr('Не получилось открыть ссылку на этом телефоне.'), error: true);
}

String _dialable(String phone) => phone.replaceAll(RegExp(r'[^\d+]'), '');

/// Route to a branch from where you are: 2GIS first (the most used in Kazakhstan), then Yandex, Google
/// and, on iPhone, Apple Maps. Each link opens the app when it is installed, the website otherwise.
Future<void> showRouteSheet(BuildContext context, Branch b) {
  final lat = b.lat!, lon = b.lon!;
  final options = <(String, String, Uri)>[
    (tr('2ГИС'), tr('Пешком, на машине или общественном транспорте'), Uri.parse('https://2gis.kz/directions/points/%7C$lon%2C$lat')),
    (tr('Яндекс Карты'), tr('Маршрут от вашего места'), Uri.parse('https://yandex.kz/maps/?rtext=~$lat%2C$lon&rtt=auto')),
    ('Google Maps', tr('Маршрут от вашего места'), Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$lat%2C$lon')),
    if (defaultTargetPlatform == TargetPlatform.iOS) (tr('Apple Карты'), tr('Встроенные карты iPhone'), Uri.parse('https://maps.apple.com/?daddr=$lat,$lon')),
  ];
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(tr('Как добраться'), style: T.title.copyWith(fontSize: 21)),
          const SizedBox(height: 2),
          Text(b.address ?? b.name, style: T.caption),
          const SizedBox(height: 8),
          for (final (title, hint, uri) in options)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: TintIcon(Icons.directions_rounded, size: 42, round: false),
              title: Text(title),
              subtitle: Text(hint),
              trailing: Icon(Icons.open_in_new_rounded, color: Brand.mist, size: 20),
              onTap: () {
                Navigator.pop(sheet);
                openExternal(context, uri);
              },
            ),
        ]),
      ),
    ),
  );
}

/// A small, still map with the branch pin. OpenStreetMap tiles, credited in the corner.
class BranchMap extends StatelessWidget {
  const BranchMap({super.key, required this.b, this.height = 170, this.onTap});

  final Branch b;
  final double height;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final point = LatLng(b.lat!, b.lon!);
    return Semantics(
      label: tr('Карта: {0}', [b.address ?? b.name]),
      button: onTap != null,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(18),
        child: SizedBox(
          height: height,
          child: Stack(children: [
            FlutterMap(
              options: MapOptions(
                initialCenter: point,
                initialZoom: 16,
                // A still picture: the page scrolls under the finger, a tap opens the route.
                interactionOptions: const InteractionOptions(flags: InteractiveFlag.none),
                backgroundColor: Brand.surfaceAlt,
              ),
              children: [
                TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'kz.hackathon.mydoc_app'),
                MarkerLayer(markers: [
                  Marker(
                    point: point,
                    width: 46,
                    height: 46,
                    alignment: Alignment.topCenter,
                    child: Icon(Icons.location_on_rounded, color: Brand.primary, size: 46, shadows: const [Shadow(color: Color(0x55000000), blurRadius: 6)]),
                  ),
                ]),
                SimpleAttributionLayer.singleLink(text: '© OpenStreetMap'),
              ],
            ),
            if (onTap != null) Positioned.fill(child: Material(color: Colors.transparent, child: InkWell(onTap: onTap))),
          ]),
        ),
      ),
    );
  }
}

/// A branch: address, hours, map, and buttons for the route, a call and WhatsApp.
class BranchCard extends StatelessWidget {
  const BranchCard({super.key, required this.b, this.clinicName, this.demo = false});

  final Branch b;
  final String? clinicName;
  final bool demo;

  @override
  Widget build(BuildContext context) {
    final demo = this.demo || b.demo;
    Widget line(IconData icon, String text) => Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, size: 18, color: Brand.primaryInk),
            const SizedBox(width: 8),
            Expanded(child: Text(text, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, height: 1.35))),
          ]),
        );
    return Panel(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (clinicName != null) Text(clinicName!, style: T.small),
              Text(b.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16.5)),
            ]),
          ),
          if (demo) const DemoBadge(),
        ]),
        if (b.address != null) line(Icons.place_outlined, b.address!),
        if (b.hours != null) line(Icons.schedule_rounded, b.hours!),
        if (b.phone != null) line(Icons.call_outlined, prettyPhone(b.phone!)),
        if (demo && b.address != null) ...[
          const SizedBox(height: 8),
          Text(tr('Демо: клиники по этому адресу нет, телефон не настоящий.'), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Brand.amberInk)),
        ],
        if (b.hasPoint) ...[
          const SizedBox(height: 12),
          BranchMap(b: b, onTap: () => showRouteSheet(context, b)),
        ],
        if (b.address == null) ...[
          const SizedBox(height: 8),
          Text(tr('Клиника ещё не указала адрес и телефон этого филиала. Уточните их в регистратуре.'), style: T.caption),
        ],
        if (b.hasPoint || b.phone != null || b.whatsapp != null) ...[
          const SizedBox(height: 12),
          Row(children: [
            if (b.hasPoint)
              Expanded(
                child: FilledButton.icon(
                  onPressed: () => showRouteSheet(context, b),
                  icon: const Icon(Icons.directions_rounded),
                  label: Text(tr('Маршрут')),
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                ),
              ),
            if (b.phone != null) ...[
              const SizedBox(width: 8),
              IconButton.filledTonal(
                tooltip: tr('Позвонить'),
                onPressed: () => openExternal(context, Uri(scheme: 'tel', path: _dialable(b.phone!))),
                icon: const Icon(Icons.call_rounded),
                style: IconButton.styleFrom(minimumSize: const Size(50, 50), backgroundColor: Brand.primaryTint, foregroundColor: Brand.primaryInk),
              ),
            ],
            if (b.whatsapp != null) ...[
              const SizedBox(width: 8),
              IconButton.filledTonal(
                tooltip: tr('Написать в WhatsApp'),
                onPressed: () => openExternal(context, Uri.parse('https://wa.me/${_dialable(b.whatsapp!).replaceAll('+', '')}')),
                icon: const Icon(Icons.chat_outlined),
                style: IconButton.styleFrom(minimumSize: const Size(50, 50), backgroundColor: Brand.emeraldTint, foregroundColor: Brand.emeraldInk),
              ),
            ],
          ]),
        ],
      ]),
    );
  }
}

/// Every clinic of the signed-in person, with its branches.
class ContactsScreen extends StatelessWidget {
  const ContactsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.read(context);
    final clinics = app.session?.clinics ?? const <ClinicRef>[];
    return Scaffold(
      appBar: AppBar(title: Text(tr('Контакты и как добраться'))),
      body: Loadable<List<(ClinicRef, List<Branch>)>>(
        loadingText: tr('Загружаем адреса филиалов…'),
        load: () async => [
          for (final c in clinics)
            (c, ((await app.api.get('/clinics/${c.id}/branches')) as List).map((e) => Branch.fromJson(Json.from(e as Map))).toList()),
        ],
        builder: (context, list, _) => ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
          children: [
            for (final (c, branches) in list)
              for (final b in branches) ...[
                BranchCard(b: b, clinicName: c.name, demo: c.mode == 'demo'),
                const SizedBox(height: 12),
              ],
          ],
        ),
      ),
    );
  }
}

/// The branch of a visit in a sheet: where it is and how to get there.
Future<void> showBranchSheet(BuildContext context, {required String clinicId, required String clinicName, required int branchId}) async {
  final app = AppScope.read(context);
  final demo = app.session?.clinics.any((c) => c.id == clinicId && c.mode == 'demo') ?? false;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Loadable<Branch?>(
          compact: true,
          load: () async => ((await app.api.get('/clinics/$clinicId/branches')) as List)
              .map((e) => Branch.fromJson(Json.from(e as Map)))
              .where((b) => b.id == branchId)
              .firstOrNull,
          builder: (context, b, _) => b == null
              ? EmptyState(icon: Icons.place_outlined, title: tr('Филиал не найден'), subtitle: tr('Уточните адрес в регистратуре клиники.'))
              : SingleChildScrollView(child: BranchCard(b: b, clinicName: clinicName, demo: demo)),
        ),
      ),
    ),
  );
}
