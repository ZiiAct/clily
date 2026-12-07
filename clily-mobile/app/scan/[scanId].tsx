import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';

import { ScanResultScreen } from '../../src/screens/scan/ScanResultScreen';

export default function ScanResultRoute() {
  const { scanId } = useLocalSearchParams<{ scanId: string }>();
  return (
    <ScanResultScreen
      scanId={scanId}
      onOpenDistribution={(id) =>
        router.push({ pathname: '/encyclopedia/species/[speciesId]/distribution', params: { speciesId: id, scanId } })
      }
      onOpenSpecies={(id) =>
        router.push({ pathname: '/encyclopedia/species/[speciesId]', params: { speciesId: id, scanId } })
      }
    />
  );
}
