import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mydoc_app/api/api.dart';

void main() {
  test('a read that fails before reaching the server is sent once more', () async {
    var calls = 0;
    final api = Api('http://gw', client: MockClient((req) async {
      calls++;
      if (calls == 1) throw http.ClientException('Connection closed before full header was received');
      return http.Response('{"ok":true}', 200);
    }));
    expect(await api.get('/patient/visits'), {'ok': true});
    expect(calls, 2);
  });

  test('a write is never repeated: a second booking must not appear by accident', () async {
    var calls = 0;
    final api = Api('http://gw', client: MockClient((req) async {
      calls++;
      throw http.ClientException('Connection reset');
    }));
    await expectLater(api.post('/patient/clinics/samal/appointments', {'time': '10:00'}), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'network')));
    expect(calls, 1);
  });

  test('a read that keeps failing ends with a clear network error', () async {
    var calls = 0;
    final api = Api('http://gw', client: MockClient((req) async {
      calls++;
      throw http.ClientException('No route to host');
    }));
    await expectLater(api.get('/patient/visits'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'network')));
    expect(calls, 2);
  });
}
