// 坐标系与全局常量（构建脚本、主线程、Worker 共用）
// x 向东，z 向南，y 向上，单位米；原点在维港中央

export const LAT0 = 22.294;
export const LON0 = 114.1675;
export const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
export const KZ = 110740;

export const HALF = 3456;          // 精细世界范围 [-HALF, HALF]
export const SIZE = HALF * 2;
export const CHUNK = 384;          // 区块边长
export const NCHUNK = SIZE / CHUNK;

export const HSTEP = 4;            // 高程网格间距
export const HN = SIZE / HSTEP + 1;

export const FAR_STEP = 64;        // 远景地形间距
export const FAR_X0 = -19200, FAR_Z0 = -17920, FAR_W = 600, FAR_H = 560;

export const llToXZ = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];

// 地表类型
export const G = {
  WATER: 0, PAVE: 1, ROAD: 2, LINE_W: 3, LINE_Y: 4, SIDEWALK: 5, GRASS: 6, FOREST: 7,
  SCRUB: 8, PIER: 9, SAND: 10, PITCH: 11, TRACK: 12, POOL: 13, POND: 14, CEMETERY: 15,
  SITE: 16, TRAM: 17, RAIL: 18, PATH: 19, FOOTPRINT: 20, PROMENADE: 21, ZEBRA: 22,
  PLAZA: 23, ROCK: 24,
};

export const isWater = (t) => t === G.WATER;

// 建筑风格
export const S = {
  GLASS: 0, RESIDENTIAL: 1, COMMERCIAL: 2, PODIUM: 3, HERITAGE: 4, CIVIC: 5,
  INDUSTRIAL: 6, HOTEL: 7, LOWRISE: 8,
  // 以下仅地标使用
  PLAIN: 9, METAL: 10, BOC: 11, HSBC: 12, JARDINE: 13, CENTER: 14, PLAZA: 15,
  ICC: 16, IFC: 17, GOLD: 18, SCREEN: 19, ROOF: 20, CLOCK: 21, BRICK: 22,
  LAMP: 23, CKC: 24, TILE: 25, DECK: 26, FOLIAGE: 27, TRIM: 28, BEACON: 29,
};
