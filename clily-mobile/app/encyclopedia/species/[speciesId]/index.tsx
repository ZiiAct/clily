import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';

import { SpeciesDetailScreen } from '../../../../src/screens/encyclopedia/SpeciesDetailScreen';

export default function SpeciesRoute() {
  const { speciesId, scanId } = useLocalSearchParams<{ speciesId: string; scanId?: string }>();
  return (
    <SpeciesDetailScreen
      speciesId={speciesId}
      scanId={scanId}
      onOpenDistribution={() =>
        router.push({
          pathname: '/encyclopedia/species/[speciesId]/distribution',
          params: scanId ? { speciesId, scanId } : { speciesId },
        })
      }
    />
  );
}
