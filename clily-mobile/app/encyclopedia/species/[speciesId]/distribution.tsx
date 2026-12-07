import React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { DistributionScreen } from '../../../../src/screens/encyclopedia/DistributionScreen';

export default function DistributionRoute() {
  const { speciesId, scanId } = useLocalSearchParams<{ speciesId: string; scanId?: string }>();
  return <DistributionScreen speciesId={speciesId} scanId={scanId} />;
}
