/**
 * The buildings (workstream C): lots to Storey buildings, massing cells, colliders, anchors and LOD streaming.
 * README.md in this directory documents the API for the app shell.
 */
export { generateCityBuildings, generateCityBuildingsSync, type CityBuildings, type CityBuildingsOptions } from './city';
export { buildingForLot, planLot, lotFrame, LOT_REACH, type BuildingForLotOptions, type LandmarkSpec, type LotFrame, type LotPlan } from './lot';
export { buildCityData, placementOf, unpackAnchors, CELL_SIZE, type BuildingRecord, type CellData, type CityData } from './massing';
export { BuildingLod, hiddenByHorizon, type BuildingLodOptions, type BuildingLodStats, type ShellSource } from './lod';
export { DISTRICT_PALETTES } from './districts';
