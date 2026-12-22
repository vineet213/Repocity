import type { CityModel } from '../state/cityModel.ts';

/** What a newcomer has to know. It says nothing about colour when no history was read. */
export const introductionTo = (city: CityModel): string =>
  city.snapshot.coverage.commitsSampled > 0 ? 'Each building is a file. Redder means it changed more often.' : 'Each building is a file.';
