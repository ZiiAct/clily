import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';

import MapMinus from '../../assets/icons/map-minus.svg';
import MapPlus from '../../assets/icons/map-plus.svg';
import SearchSquare from '../../assets/icons/search-square.svg';
import { Button } from '../../components/Button';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Skeleton, SkeletonGroup } from '../../components/Skeleton';
import { StateMessage, errorMessage } from '../../components/StateMessage';
import { CommunityPhotosSheet } from '../../components/encyclopedia/CommunityPhotosSheet';
import { useSpeciesDetail } from '../../hooks/useEncyclopediaQueries';
import { useGalleryStore } from '../../store/galleryStore';
import { colors, fonts } from '../../theme/tokens';
import { useDesignScale } from '../../theme/useDesignScale';
import type { DistributionPoint } from '../../types/species.types';

type Props = {
  speciesId: string;
  scanId?: string;
};

type ScrollViewRef = React.ComponentRef<typeof ScrollView>;
type LeafletWebViewRef = { injectJavaScript: (script: string) => void };
const WebViewComponent = RNWebView as unknown as React.ComponentType<Record<string, unknown>>;

// Figma "sebaran spesies 2": map box 371 × 536 with a 3px border; hotspots are in inner-box pixels.
const BOX = { w: 371, h: 536, border: 3 };
const INNER = { w: BOX.w - BOX.border * 2, h: BOX.h - BOX.border * 2 };
const ZOOM_STEPS = [1, 1.5, 2, 3];

function buildDistributionMapHtml({
  scientificName,
  points,
  center,
}: {
  scientificName: string;
  points: DistributionPoint[];
  center: { lat: number; lon: number };
}): string {
  const safePoints = JSON.stringify(points);
  const safeName = JSON.stringify(scientificName);
  const initialZoom = points.length > 1 ? 3 : 5;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #e8f5ee; }
    .leaflet-control-zoom { display: none; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var points = ${safePoints};
    var defaultCenter = [${Number(center.lat)}, ${Number(center.lon)}];
    var map = L.map('map', { zoomControl: false, attributionControl: false }).setView(defaultCenter, ${initialZoom});
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 16 }).addTo(map);

    var bounds = [];
    if (points.length > 0) {
      points.forEach(function (pt) {
        L.circleMarker([pt.lat, pt.lon], {
          radius: 16,
          color: '#D32F2F',
          weight: 1.5,
          fillColor: '#E53935',
          fillOpacity: 0.35
        }).bindPopup('<strong>' + ${safeName} + '</strong><br/>' + (pt.place || '')).addTo(map);
        bounds.push([pt.lat, pt.lon]);
      });
      if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 7 });
      }
    } else {
      L.circleMarker(defaultCenter, {
        radius: 26,
        color: '#D32F2F',
        weight: 1.5,
        fillColor: '#E53935',
        fillOpacity: 0.3
      }).bindPopup('<strong>' + ${safeName} + '</strong>').addTo(map);
    }

    window.mapZoomIn = function () { map.zoomIn(); };
    window.mapZoomOut = function () { map.zoomOut(); };
    window.mapRecenter = function () {
      if (bounds.length > 1) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 7 });
      else map.setView(defaultCenter, ${initialZoom});
    };
  </script>
</body>
</html>`;
}

/** Peta Sebaran Spesies — menampilkan peta interaktif dinamis untuk spesies hasil scan AI & peta Figma untuk mock. */
export function DistributionScreen({ speciesId, scanId }: Props) {
  const insets = useSafeAreaInsets();
  const { sx } = useDesignScale();
  const scannedDetail = useGalleryStore((s) =>
    scanId ? s.items.find((i) => i.id === scanId)?.scannedDetail : undefined,
  );
  const { data: fetchedSpecies, isPending, isError, refetch } = useSpeciesDetail(speciesId);
  const species = scannedDetail ?? fetchedSpecies;

  const [zoomIndex, setZoomIndex] = useState(0);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapFailed, setMapFailed] = useState(false);

  const webViewRef = useRef<LeafletWebViewRef | null>(null);
  const hScroll = useRef<ScrollViewRef>(null);
  const vScroll = useRef<ScrollViewRef>(null);
  const offset = useRef({ x: 0, y: 0 });

  const viewW = INNER.w * sx;
  const viewH = INNER.h * sx;
  const zoom = ZOOM_STEPS[zoomIndex];

  const dist = species?.distribution;
  const isDynamic = Boolean(dist?.isDynamic);
  const dynamicPoints = dist?.points ?? [];
  const dynamicCenter =
    dist?.center ??
    (dynamicPoints.length > 0 ? { lat: dynamicPoints[0].lat, lon: dynamicPoints[0].lon } : null);
  const dynamicRegions = dist?.regions ?? [];

  const leafletHtml = useMemo(() => {
    if (!species || !isDynamic || !dynamicCenter) return null;
    return buildDistributionMapHtml({
      scientificName: species.scientificName,
      points: dynamicPoints,
      center: dynamicCenter,
    });
  }, [species, isDynamic, dynamicPoints, dynamicCenter]);

  const setStaticZoom = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(ZOOM_STEPS.length - 1, nextIndex));
    const factor = ZOOM_STEPS[clamped] / zoom;
    const cx = (offset.current.x + viewW / 2) * factor - viewW / 2;
    const cy = (offset.current.y + viewH / 2) * factor - viewH / 2;
    setZoomIndex(clamped);
    requestAnimationFrame(() => {
      hScroll.current?.scrollTo({ x: Math.max(0, cx), animated: false });
      vScroll.current?.scrollTo({ y: Math.max(0, cy), animated: false });
    });
  };

  const handleZoomOut = () => {
    if (isDynamic && leafletHtml && !mapFailed) {
      webViewRef.current?.injectJavaScript('window.mapZoomOut && window.mapZoomOut(); true;');
      return;
    }
    setStaticZoom(zoomIndex - 1);
  };

  const handleZoomIn = () => {
    if (isDynamic && leafletHtml && !mapFailed) {
      webViewRef.current?.injectJavaScript('window.mapZoomIn && window.mapZoomIn(); true;');
      return;
    }
    setStaticZoom(zoomIndex + 1);
  };

  const handleRecenter = () => {
    if (isDynamic && leafletHtml && !mapFailed) {
      webViewRef.current?.injectJavaScript('window.mapRecenter && window.mapRecenter(); true;');
      return;
    }
    setZoomIndex(0);
    requestAnimationFrame(() => {
      hScroll.current?.scrollTo({ x: 0, animated: true });
      vScroll.current?.scrollTo({ y: 0, animated: true });
    });
  };

  const contentScale = sx * zoom;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScreenHeader title="Ensiklopedia" />

      {!species ? (
        isError && !isPending ? (
          <StateMessage message={errorMessage('Peta sebaran')} actionLabel="Coba lagi" onAction={() => refetch()} />
        ) : (
          <SkeletonGroup label="Memuat peta sebaran" style={styles.skeleton}>
            <Skeleton width={260} height={30} radius={8} />
            <Skeleton width={BOX.w * sx} height={BOX.h * sx} style={styles.skeletonMap} />
          </SkeletonGroup>
        )
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
          <Text accessibilityRole="header" style={styles.title}>
            Peta Sebaran Spesies
          </Text>
          <Text style={styles.speciesSubtitle}>{species.scientificName}</Text>

          <View style={[styles.mapBox, { width: BOX.w * sx, height: BOX.h * sx }]}>
            {isDynamic ? (
              leafletHtml && !mapFailed ? (
                <>
                  {Platform.OS === 'web' ? (
                    <iframe
                      title={`Peta Sebaran ${species.scientificName}`}
                      srcDoc={leafletHtml}
                      style={{ width: '100%', height: '100%', border: 0 }}
                      onLoad={() => setMapLoading(false)}
                    />
                  ) : (
                    <WebViewComponent
                      ref={webViewRef}
                      source={{ html: leafletHtml, baseUrl: 'https://unpkg.com/' }}
                      style={styles.webFill}
                      javaScriptEnabled
                      domStorageEnabled
                      originWhitelist={['*']}
                      nestedScrollEnabled
                      onLoadEnd={() => setMapLoading(false)}
                      onError={() => {
                        setMapLoading(false);
                        setMapFailed(true);
                      }}
                    />
                  )}
                  {mapLoading && (
                    <View style={styles.loadingOverlay} pointerEvents="none">
                      <ActivityIndicator size="large" color={colors.navy} />
                      <Text style={styles.loadingText}>Memuat peta sebaran {species.scientificName}...</Text>
                    </View>
                  )}
                </>
              ) : (
                <View style={styles.dynamicFallback}>
                  <Text style={styles.fallbackTitle}>Informasi Wilayah Sebaran</Text>
                  <Text style={styles.fallbackBody}>
                    {dist?.summary ||
                      `Data titik koordinat komunitas untuk ${species.scientificName} belum tersedia.`}
                  </Text>
                  {dynamicRegions.length > 0 && (
                    <View style={styles.regionWrap}>
                      {dynamicRegions.map((region) => (
                        <View key={region} style={styles.regionChip}>
                          <Text style={styles.regionChipText}>{region}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              )
            ) : (
              <ScrollView
                ref={hScroll}
                horizontal
                bounces={false}
                scrollEnabled={zoom > 1}
                showsHorizontalScrollIndicator={false}
                onScroll={(e) => (offset.current.x = e.nativeEvent.contentOffset.x)}
                scrollEventThrottle={32}
              >
                <ScrollView
                  ref={vScroll}
                  nestedScrollEnabled
                  bounces={false}
                  scrollEnabled={zoom > 1}
                  showsVerticalScrollIndicator={false}
                  onScroll={(e) => (offset.current.y = e.nativeEvent.contentOffset.y)}
                  scrollEventThrottle={32}
                  style={{ width: viewW * zoom, height: viewH }}
                >
                  <View
                    style={{ width: viewW * zoom, height: viewH * zoom }}
                    accessible
                    accessibilityLabel={`Peta sebaran ${species.scientificName} dengan ${species.distribution.hotspots.length} area penampakan`}
                  >
                    <Image source={species.distribution.map} style={styles.staticMapImage} resizeMode="cover" />
                    {species.distribution.hotspots.map((h, i) => (
                      <View
                        key={i}
                        style={[
                          styles.hotspot,
                          {
                            left: h.x * contentScale,
                            top: h.y * contentScale,
                            width: h.w * contentScale,
                            height: h.h * contentScale,
                            borderRadius: (Math.max(h.w, h.h) * contentScale) / 2,
                          },
                        ]}
                      />
                    ))}
                  </View>
                </ScrollView>
              </ScrollView>
            )}

            {(!isDynamic || (leafletHtml && !mapFailed)) && (
              <View style={[styles.controls, { bottom: 10 * sx }]} pointerEvents="box-none">
                <View style={styles.zoomButtons}>
                  <MapButton
                    label="Perkecil peta"
                    onPress={handleZoomOut}
                    disabled={!isDynamic && zoomIndex === 0}
                  >
                    <MapMinus width={37} height={37} />
                  </MapButton>
                  <MapButton
                    label="Perbesar peta"
                    onPress={handleZoomIn}
                    disabled={!isDynamic && zoomIndex === ZOOM_STEPS.length - 1}
                  >
                    <MapPlus width={37} height={37} />
                  </MapButton>
                </View>
                <MapButton label="Pusatkan peta" onPress={handleRecenter}>
                  <SearchSquare width={37} height={37} />
                </MapButton>
              </View>
            )}
          </View>

          <Text style={styles.note}>
            {isDynamic
              ? `*Berdasarkan data observasi iNaturalist & identifikasi AI (${dist?.totalObservations ?? 0} catatan)`
              : '*Peta ini berdasarkan foto yang dikirimkan banyak Pengguna'}
          </Text>

          {isDynamic && (dist?.summary || dynamicRegions.length > 0) && (
            <View style={[styles.regionCard, { width: BOX.w * sx }]}>
              <Text style={styles.regionCardTitle}>Wilayah Sebaran Utama</Text>
              {!!dist?.summary && <Text style={styles.regionCardSummary}>{dist.summary}</Text>}
              {dynamicRegions.length > 0 && (
                <View style={styles.regionWrap}>
                  {dynamicRegions.map((region) => (
                    <View key={region} style={styles.regionChip}>
                      <Text style={styles.regionChipText}>{region}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {species.communityPhotos.length > 0 && (
            <Button label="Lihat Foto Lainnya" onPress={() => setPhotosOpen(true)} style={styles.cta} />
          )}
        </ScrollView>
      )}

      {species && (
        <CommunityPhotosSheet visible={photosOpen} photos={species.communityPhotos} onClose={() => setPhotosOpen(false)} />
      )}
    </View>
  );
}

function MapButton({ label, onPress, disabled, children }: { label: string; onPress: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={4}
      style={({ pressed }) => [pressed && { opacity: 0.8 }, disabled && { opacity: 0.5 }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.mint,
  },
  skeleton: {
    alignItems: 'center',
    paddingTop: 25,
  },
  skeletonMap: {
    marginTop: 25,
  },
  title: {
    marginTop: 20,
    textAlign: 'center',
    color: colors.navy,
    fontFamily: fonts.extraBold,
    fontSize: 24,
  },
  speciesSubtitle: {
    marginTop: 4,
    marginBottom: 18,
    textAlign: 'center',
    color: colors.navy,
    fontFamily: fonts.italic,
    fontSize: 15,
  },
  mapBox: {
    alignSelf: 'center',
    borderWidth: BOX.border,
    borderColor: colors.mapBorder,
    borderRadius: 15,
    overflow: 'hidden',
    backgroundColor: colors.onDark,
  },
  webFill: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  staticMapImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(232, 245, 238, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 10,
  },
  loadingText: {
    color: colors.navy,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    textAlign: 'center',
  },
  dynamicFallback: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  fallbackTitle: {
    color: colors.navy,
    fontFamily: fonts.extraBold,
    fontSize: 18,
    textAlign: 'center',
  },
  fallbackBody: {
    color: colors.navy,
    fontFamily: fonts.regular,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  hotspot: {
    position: 'absolute',
    backgroundColor: colors.hotspot,
  },
  controls: {
    position: 'absolute',
    left: 13,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  zoomButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  note: {
    marginTop: 8,
    paddingHorizontal: 20,
    textAlign: 'center',
    color: colors.navy,
    fontFamily: fonts.regular,
    fontSize: 10,
  },
  regionCard: {
    alignSelf: 'center',
    marginTop: 14,
    padding: 16,
    borderRadius: 15,
    backgroundColor: colors.onDark,
    gap: 8,
  },
  regionCardTitle: {
    color: colors.navy,
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  regionCardSummary: {
    color: colors.navy,
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
  },
  regionWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  regionChip: {
    backgroundColor: colors.mint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  regionChipText: {
    color: colors.navy,
    fontFamily: fonts.semiBold,
    fontSize: 12,
  },
  cta: {
    marginTop: 20,
    marginHorizontal: 41,
  },
});
