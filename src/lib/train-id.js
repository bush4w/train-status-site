// 车次实例唯一键
// 同一车次号可能同时存在两个实例：今日班次（startOffset 0）与前一日发车、今天仍在途的班次（-1）。
// 地图标记、路径缓存、选中态等需要唯一键的地方统一用这个函数；展示仍用 t.no。
export const trainId = (t) => t.id ?? t.no

/** 是否为前一日发车、今天仍在途的班次 */
export const isPrevDayInstance = (t) => (t.startOffset ?? 0) < 0
