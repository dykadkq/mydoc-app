// Renders the launcher icon from the BrandMark widget: `flutter test tool/render_icon_test.dart`.
// Writes tool/icon/app_icon.png (a full square, iOS rounds it itself) and tool/icon/app_icon_round.png
// (the rounded tile, for Android). Sizes for both platforms are cut from these with `sips`.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mydoc_app/ui/theme.dart';

Future<void> _render(WidgetTester tester, Widget child, String path) async {
  final key = GlobalKey();
  await tester.pumpWidget(Directionality(
    textDirection: TextDirection.ltr,
    child: Center(child: RepaintBoundary(key: key, child: SizedBox(width: 1024, height: 1024, child: child))),
  ));
  await tester.runAsync(() async {
    final boundary = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await boundary.toImage(pixelRatio: 1);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    final file = File(path);
    await file.create(recursive: true);
    await file.writeAsBytes(bytes!.buffer.asUint8List());
  });
}

void main() {
  testWidgets('render the launcher icon', (tester) async {
    tester.view.physicalSize = const Size(1024, 1024);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await _render(tester, Container(color: Brand.turquoise, alignment: Alignment.center, child: const BrandMark(size: 1024)), 'tool/icon/app_icon.png');
    await _render(tester, const BrandMark(size: 1024), 'tool/icon/app_icon_round.png');
  });
}
