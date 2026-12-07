import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

type WindyWebViewRef = {
  injectJavaScript: (script: string) => void;
};

type ScrollViewRef = React.ComponentRef<typeof ScrollView>;
const WebViewComponent = RNWebView as unknown as React.ComponentType<Record<string, unknown>>;

import SearchSquare from '../../assets/icons/search-square.svg';
import {
  DEFAULT_HEATMAP_COORDS,
  buildWindyEmbedUrl,
  buildWindyMapForecastHtml,
  getHeatmapConfig,
  getPointForecast,
  type HeatmapConfig,
  type PointForecastData,
} from '../../api/heatmapApi';
import { DesignCanvas } from '../../components/DesignCanvas';
import { ScreenHeader } from '../../components/ScreenHeader';
import { colors, fonts, gradients, shadows, temperatureScaleStops, textShadows } from '../../theme/tokens';

const FALLBACK_MAP = require('../../assets/images/temperature-map.png');

/** Figma Heatmap is 917px tall; the 102px header sits outside the canvas (Figma y − 102). */
const CANVAS_HEIGHT = 917 - 102;
const VIEWPORT = { x: 21, y: 76, w: 371, h: 575, border: 3 };
const INNER = { w: VIEWPORT.w - VIEWPORT.border * 2, h: VIEWPORT.h - VIEWPORT.border * 2 };
const MAP_SIZE = { w: 1228, h: 581.684 };
const STATIC_ZOOM = 1723 / 1228;
const INITIAL_OFFSET = { x: 351, y: 13 };
const LEGEND = ['-30', '-20', '-10', '0', '10', '20', '30', '40', '50'];

/** Sebaran suhu iklim dunia (Figma: Heatmap) terintegrasi dengan Windy API (https://api.windy.com/). */
export function HeatmapScreen() {
  const [zoomed, setZoomed] = useState(false);
  const [config, setConfig] = useState<HeatmapConfig | null>(null);
  const [pointForecast, setPointForecast] = useState<PointForecastData | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const [webError, setWebError] = useState(false);

  const webViewRef = useRef<WindyWebViewRef | null>(null);
  const hScroll = useRef<ScrollViewRef>(null);
  const vScroll = useRef<ScrollViewRef>(null);
  const offset = useRef({ ...INITIAL_OFFSET });

  useEffect(() => {
    let active = true;
    (async () => {
      const cfg = await getHeatmapConfig({
        lat: DEFAULT_HEATMAP_COORDS.lat,
        lon: DEFAULT_HEATMAP_COORDS.lon,
        zoom: DEFAULT_HEATMAP_COORDS.zoom,
        overlay: 'temp',
      });
      if (!active) return;
      setConfig(cfg);

      if (cfg.pointForecastEnabled) {
        const forecast = await getPointForecast(cfg.defaults.lat, cfg.defaults.lon);
        if (active && forecast) {
          setPointForecast(forecast);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const targetZoom = zoomed ? DEFAULT_HEATMAP_COORDS.zoomedIn : DEFAULT_HEATMAP_COORDS.zoom;

  const windySource = useMemo(() => {
    if (!config) return null;
    if (config.mode === 'map-forecast-api' && config.mapApiKey) {
      return {
        type: 'html' as const,
        html: buildWindyMapForecastHtml({
          apiKey: config.mapApiKey,
          lat: config.defaults.lat,
          lon: config.defaults.lon,
          zoom: DEFAULT_HEATMAP_COORDS.zoom,
          overlay: config.defaults.overlay,
          bootScript: config.mapBootScript,
        }),
      };
    }
    return {
      type: 'uri' as const,
      uri: buildWindyEmbedUrl({
        lat: config.defaults.lat,
        lon: config.defaults.lon,
        zoom: targetZoom,
        overlay: config.defaults.overlay,
      }),
    };
  }, [config, targetZoom]);

  const toggleZoom = () => {
    const nextZoomed = !zoomed;
    setZoomed(nextZoomed);

    if (webError) {
      const factor = zoomed ? 1 / STATIC_ZOOM : STATIC_ZOOM;
      const cx = (offset.current.x + INNER.w / 2) * factor - INNER.w / 2;
      const cy = (offset.current.y + INNER.h / 2) * factor - INNER.h / 2;
      requestAnimationFrame(() => {
        hScroll.current?.scrollTo({ x: Math.max(cx, 0), animated: false });
        vScroll.current?.scrollTo({ y: Math.max(cy, 0), animated: false });
      });
      return;
    }

    if (config?.mode === 'map-forecast-api') {
      const nextZoomLevel = nextZoomed ? DEFAULT_HEATMAP_COORDS.zoomedIn : DEFAULT_HEATMAP_COORDS.zoom;
      webViewRef.current?.injectJavaScript(`window.setWindyZoom && window.setWindyZoom(${nextZoomLevel}); true;`);
    } else {
      setWebLoading(true);
    }
  };

  const retryLiveMap = () => {
    setWebError(false);
    setWebLoading(true);
  };

  const staticScale = zoomed ? STATIC_ZOOM : 1;
  const staticMapW = MAP_SIZE.w * staticScale;
  const staticMapH = MAP_SIZE.h * staticScale;

  const currentTemp = pointForecast?.current?.temperatureC;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <LinearGradient
        colors={gradients.heatmapScreen}
        start={{ x: 0.3, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <ScreenHeader title="Peta Suhu" />

      <ScrollView showsVerticalScrollIndicator={false}>
        <DesignCanvas height={CANVAS_HEIGHT}>
          <View style={[styles.abs, { left: 48.5, top: 23, width: 315 }]}>
            <Text accessibilityRole="header" style={styles.title}>
              Sebaran suhu iklim dunia
            </Text>
          </View>

          <View style={styles.viewport}>
            {!webError && windySource ? (
              Platform.OS === 'web' ? (
                <View style={styles.webFill}>
                  {windySource.type === 'html' ? (
                    <iframe
                      title="Peta Suhu Windy"
                      srcDoc={windySource.html}
                      style={{ width: '100%', height: '100%', border: 0 }}
                      onLoad={() => setWebLoading(false)}
                    />
                  ) : (
                    <iframe
                      title="Peta Suhu Windy"
                      src={windySource.uri}
                      style={{ width: '100%', height: '100%', border: 0 }}
                      onLoad={() => setWebLoading(false)}
                    />
                  )}
                </View>
              ) : (
                <WebViewComponent
                  ref={webViewRef}
                  source={
                    windySource.type === 'html'
                      ? { html: windySource.html, baseUrl: 'https://api.windy.com/' }
                      : { uri: windySource.uri }
                  }
                  style={styles.webFill}
                  javaScriptEnabled
                  domStorageEnabled
                  originWhitelist={['*']}
                  mixedContentMode="compatibility"
                  nestedScrollEnabled
                  onLoadStart={() => setWebLoading(true)}
                  onLoadEnd={() => setWebLoading(false)}
                  onError={() => {
                    setWebLoading(false);
                    setWebError(true);
                  }}
                  onHttpError={() => {
                    setWebLoading(false);
                    setWebError(true);
                  }}
                  onMessage={(event: WebViewMessageEvent) => {
                    try {
                      const msg = JSON.parse(event.nativeEvent.data);
                      if (msg.type === 'ready') setWebLoading(false);
                      if (msg.type === 'error') {
                        setWebLoading(false);
                        setWebError(true);
                      }
                    } catch {
                      // Ignore non-JSON messages from Windy scripts
                    }
                  }}
                />
              )
            ) : (
              <ScrollView
                ref={hScroll}
                horizontal
                bounces={false}
                showsHorizontalScrollIndicator={false}
                contentOffset={{ x: INITIAL_OFFSET.x, y: 0 }}
                onScroll={(e) => (offset.current.x = e.nativeEvent.contentOffset.x)}
                scrollEventThrottle={32}
              >
                <ScrollView
                  ref={vScroll}
                  nestedScrollEnabled
                  bounces={false}
                  showsVerticalScrollIndicator={false}
                  contentOffset={{ x: 0, y: INITIAL_OFFSET.y }}
                  onScroll={(e) => (offset.current.y = e.nativeEvent.contentOffset.y)}
                  scrollEventThrottle={32}
                  style={{ width: staticMapW, height: INNER.h }}
                >
                  <Image
                    source={FALLBACK_MAP}
                    style={{ width: staticMapW, height: staticMapH }}
                    resizeMode="cover"
                    accessibilityLabel="Peta sebaran suhu dunia (mode offline)"
                  />
                </ScrollView>
              </ScrollView>
            )}

            {webLoading && !webError && (
              <View style={styles.loadingOverlay} pointerEvents="none">
                <ActivityIndicator size="large" color={colors.white} />
                <Text style={styles.loadingText}>Memuat peta suhu Windy...</Text>
              </View>
            )}

            {webError && (
              <Pressable style={styles.offlineBanner} onPress={retryLiveMap} accessibilityRole="button">
                <Text style={styles.offlineText}>Mode offline • Ketuk untuk muat ulang Windy</Text>
              </Pressable>
            )}

            {!webError && currentTemp !== null && currentTemp !== undefined && (
              <View style={styles.tempBadge} pointerEvents="none">
                <Text style={styles.tempBadgeText}>Windy • {currentTemp}°C</Text>
              </View>
            )}
          </View>

          <Pressable
            onPress={toggleZoom}
            accessibilityRole="button"
            accessibilityLabel={zoomed ? 'Perkecil peta' : 'Perbesar peta'}
            hitSlop={4}
            style={[styles.abs, { left: 341, top: 597 }]}
          >
            <SearchSquare width={37} height={37} />
          </Pressable>

          <View style={[styles.abs, { left: 21, top: 667 }]}>
            <Text style={styles.legendTitle}>Suhu dalam °C</Text>
          </View>
          <View
            style={[styles.abs, styles.legend]}
            accessible
            accessibilityLabel="Skala suhu dari minus 30 sampai 50 derajat Celsius"
          >
            <LinearGradient
              colors={gradients.temperatureScale}
              locations={temperatureScaleStops}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={[StyleSheet.absoluteFill, styles.legendBar]}
            />
            {LEGEND.map((label) => (
              <Text key={label} style={styles.legendLabel}>
                {label}
              </Text>
            ))}
          </View>
        </DesignCanvas>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  abs: {
    position: 'absolute',
  },
  title: {
    textAlign: 'center',
    color: colors.navy,
    fontFamily: fonts.extraBold,
    fontSize: 24,
  },
  viewport: {
    position: 'absolute',
    left: VIEWPORT.x,
    top: VIEWPORT.y,
    width: VIEWPORT.w,
    height: VIEWPORT.h,
    borderWidth: VIEWPORT.border,
    borderColor: colors.navy,
    borderRadius: 15,
    overflow: 'hidden',
    backgroundColor: colors.navy,
    ...shadows.card,
  },
  webFill: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.navy,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(19, 45, 70, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  offlineBanner: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(19, 45, 70, 0.88)',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  offlineText: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  tempBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(19, 45, 70, 0.85)',
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  tempBadgeText: {
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  legendTitle: {
    color: colors.navy,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  legend: {
    left: 21,
    top: 696,
    width: 371,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 25,
  },
  legendBar: {
    borderRadius: 4,
  },
  legendLabel: {
    color: colors.onDark,
    fontFamily: fonts.extraBold,
    fontSize: 10,
    ...textShadows.legend,
  },
});
