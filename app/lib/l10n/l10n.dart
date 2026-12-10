import 'kk.dart';

/// The interface language: Russian (the language of the clinics' own records) or Kazakh.
/// Set by the app root right before every rebuild, like the theme.
class L {
  static String _lang = 'ru';

  static String get lang => _lang;
  static bool get isKk => _lang == 'kk';

  static void use(String lang) => _lang = lang == 'kk' ? 'kk' : 'ru';
}

/// The Russian text in the code is the key: in Kazakh it is looked up in [kk], and a missing one stays
/// Russian. `{0}`, `{1}`… are filled with [args] after the lookup, so word order may change in a translation.
String tr(String ru, [List<Object?> args = const []]) {
  var s = L.isKk ? (kk[ru] ?? ru) : ru;
  for (var i = 0; i < args.length; i++) {
    s = s.replaceAll('{$i}', '${args[i]}');
  }
  return s;
}
