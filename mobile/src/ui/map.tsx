/**
 * A light map of the branches: Leaflet in a WebView with OpenStreetMap tiles. No API key, the same on
 * iPhone and Android, in Expo Go and in a release build. The preview is still (no dragging), so it never fights the
 * page scroll; pins can be tapped.
 */
import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import RNWebView, { type WebViewProps } from 'react-native-webview';

import type { Point } from '@/lib/geo';
import { Skeleton } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export type MapPin = Point & { key: string; label: string };

/**
 * JSON that is safe inside an inline <script>: a «</script>» or «<!--» in a branch name or key must stay a string,
 * and U+2028/U+2029 are line breaks to older JavaScript engines.
 */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Only the page itself loads in the frame; Leaflet and the tiles are sub-resources, not navigations. */
const ownPage = (url: string) => url.startsWith('about:') || url.startsWith('data:');

/** The package types its component as a generic class that newer TypeScript reads as taking no props. */
type WebHandle = { injectJavaScript: (script: string) => void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebHandle> }>;

export function BranchMap({ pins, me, selected, onSelect, height = 220 }: { pins: MapPin[]; me?: Point | null; selected?: string | null; onSelect?: (key: string) => void; height?: number }) {
  const t = useTheme();
  const web = useRef<WebHandle>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const html = useMemo(() => {
    const data = scriptJson({ pins: pins.map((p) => ({ lat: p.lat, lon: p.lon, label: p.label })), me: me ?? null });
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#m{margin:0;height:100%;background:${t.c.surfaceAlt}}
.pin{width:30px;height:30px;border-radius:15px 15px 15px 3px;background:${t.c.primary};transform:rotate(-45deg);border:2px solid #fff;
  box-shadow:0 4px 10px rgba(43,38,96,.35);display:flex;align-items:center;justify-content:center;transition:background .2s,transform .2s}
.pin.sel{background:${t.c.coral};transform:rotate(-45deg) scale(1.18)}
.pin b{transform:rotate(45deg);color:#fff;font:700 12px -apple-system,Roboto,sans-serif}
.me{width:16px;height:16px;border-radius:8px;background:#2F80ED;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,128,237,.25)}
.leaflet-control-attribution{font-size:9px;background:rgba(255,255,255,.7)!important}
${t.dark ? '.leaflet-tile{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9)}' : ''}
</style></head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var d=${data};
var map=L.map('m',{zoomControl:false,dragging:false,touchZoom:false,doubleClickZoom:false,scrollWheelZoom:false,boxZoom:false,keyboard:false});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
var all=[];
d.pins.forEach(function(p,i){
  // Only the pin's number goes into the HTML; keys stay in the app and the page answers with the index.
  var icon=L.divIcon({className:'',html:'<div class="pin" id="p_'+i+'"><b>'+(i+1)+'</b></div>',iconSize:[30,30],iconAnchor:[15,30]});
  L.marker([p.lat,p.lon],{icon:icon,title:String(p.label)}).addTo(map).on('click',function(){window.ReactNativeWebView.postMessage(String(i))});
  all.push([p.lat,p.lon]);
});
if(d.me){L.marker([d.me.lat,d.me.lon],{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map);all.push([d.me.lat,d.me.lon]);}
if(all.length===1)map.setView(all[0],15);else if(all.length)map.fitBounds(all,{padding:[40,40],maxZoom:15});
window.pick=function(i){document.querySelectorAll('.pin').forEach(function(e){e.classList.toggle('sel',e.id==='p_'+i)});};
</script></body></html>`;
  }, [pins, me, t.dark, t.c.primary, t.c.coral, t.c.surfaceAlt]);

  useEffect(() => {
    const i = selected ? pins.findIndex((p) => p.key === selected) : -1;
    if (loaded && i >= 0) web.current?.injectJavaScript(`window.pick && window.pick(${i}); true;`);
  }, [selected, loaded, pins]);

  if (failed || !pins.length) return null;
  return (
    <View style={{ height, borderRadius: 22, overflow: 'hidden', backgroundColor: t.c.surfaceAlt }}>
      <WebView
        ref={web}
        source={{ html }}
        originWhitelist={['*']}
        scrollEnabled={false}
        bounces={false}
        setSupportMultipleWindows={false}
        // Links in the map (the attribution) do not open inside the frame.
        onShouldStartLoadWithRequest={(r) => ownPage(r.url)}
        onMessage={(e) => {
          const pin = pins[Number(e.nativeEvent.data)];
          if (pin) onSelect?.(pin.key);
        }}
        onLoadEnd={() => setLoaded(true)}
        onError={() => setFailed(true)}
        style={{ backgroundColor: 'transparent' }}
      />
      {!loaded ? <Skeleton height={height} radius={0} style={{ position: 'absolute', left: 0, top: 0, right: 0 }} /> : null}
    </View>
  );
}
