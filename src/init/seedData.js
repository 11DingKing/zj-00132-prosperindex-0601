const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = require('../db');
const { saveMonthSurvey, saveRegionWeights } = require('../services/dataService');
const { calculateMonthDetail, calculateWeightedNationalIndex } = require('../services/calculator');
const { DEFAULT_REGION_WEIGHTS } = require('../config/indicators');

db.prepare('DELETE FROM monthly_survey').run();
db.prepare('DELETE FROM region_weights').run();
console.log('已清空旧数据\n');

const baseData = {
  '2025-01': {
    business_volume: 49.04,
    new_orders: 48.54,
    inventory_turnover: 48.04,
    equipment_utilization: 48.54,
    capital_turnover: 48.24,
    operating_cost: 51.96,
    employees: 48.54,
    fixed_asset_investment: 47.54,
    business_activity_expectation: 48.84
  },
  '2025-02': {
    business_volume: 49.54,
    new_orders: 49.04,
    inventory_turnover: 48.54,
    equipment_utilization: 49.04,
    capital_turnover: 48.74,
    operating_cost: 51.46,
    employees: 49.04,
    fixed_asset_investment: 48.04,
    business_activity_expectation: 49.34
  },
  '2025-03': {
    business_volume: 49.88,
    new_orders: 49.58,
    inventory_turnover: 49.18,
    equipment_utilization: 49.38,
    capital_turnover: 49.18,
    operating_cost: 50.62,
    employees: 49.38,
    fixed_asset_investment: 48.88,
    business_activity_expectation: 49.88
  },
  '2025-04': {
    business_volume: 50.01,
    new_orders: 49.71,
    inventory_turnover: 49.41,
    equipment_utilization: 49.61,
    capital_turnover: 49.41,
    operating_cost: 50.29,
    employees: 49.51,
    fixed_asset_investment: 49.21,
    business_activity_expectation: 50.21
  },
  '2025-05': {
    business_volume: 50.75,
    new_orders: 50.25,
    inventory_turnover: 49.95,
    equipment_utilization: 50.15,
    capital_turnover: 49.75,
    operating_cost: 49.75,
    employees: 50.05,
    fixed_asset_investment: 49.75,
    business_activity_expectation: 51.25
  },
  '2025-06': {
    business_volume: 51.58,
    new_orders: 51.08,
    inventory_turnover: 50.58,
    equipment_utilization: 50.78,
    capital_turnover: 50.38,
    operating_cost: 49.22,
    employees: 50.58,
    fixed_asset_investment: 50.38,
    business_activity_expectation: 52.08
  }
};

function adjustData(baseData, eastOffset, centralOffset, westOffset) {
  const adjustValues = (data, offset) => {
    const result = {};
    for (const [key, value] of Object.entries(data)) {
      if (key === 'operating_cost') {
        result[key] = Math.max(0, Math.min(100, value - offset));
      } else {
        result[key] = Math.max(0, Math.min(100, value + offset));
      }
    }
    return result;
  };

  return {
    national: baseData,
    east: adjustValues(baseData, eastOffset),
    central: adjustValues(baseData, centralOffset),
    west: adjustValues(baseData, westOffset)
  };
}

const regionalOffsets = {
  '2025-01': { east: 1.5, central: 0.5, west: -2.0 },
  '2025-02': { east: 1.5, central: 0.5, west: -2.0 },
  '2025-03': { east: 1.8, central: 0.6, west: -1.8 },
  '2025-04': { east: 2.0, central: 0.8, west: -1.5 },
  '2025-05': { east: 2.2, central: 1.0, west: -1.0 },
  '2025-06': { east: 2.5, central: 1.2, west: -0.5 }
};

console.log('开始灌入区域测试数据...\n');

for (const [yearMonth, baseValues] of Object.entries(baseData)) {
  const offsets = regionalOffsets[yearMonth];
  const regionalData = adjustData(
    baseValues,
    offsets.east,
    offsets.central,
    offsets.west
  );

  for (const [region, values] of Object.entries(regionalData)) {
    try {
      saveMonthSurvey(yearMonth, values, region);
    } catch (error) {
      console.error(`${yearMonth} ${region} 数据录入失败:`, error.message);
    }
  }

  try {
    saveRegionWeights(yearMonth, DEFAULT_REGION_WEIGHTS);
  } catch (error) {
    console.error(`${yearMonth} 区域权重保存失败:`, error.message);
  }
}

console.log('✅ 数据录入完成，开始验证计算...\n');

const regions = ['national', 'east', 'central', 'west'];
const regionNames = { national: '全国', east: '东部', central: '中部', west: '西部' };

for (const [yearMonth] of Object.entries(baseData)) {
  console.log(`=== ${yearMonth} ===`);
  
  for (const region of regions) {
    const result = calculateMonthDetail(yearMonth, region);
    if (result) {
      const statusText = result.status === 'expanding' ? '扩张' : '收缩';
      const momText = result.momChange !== null 
        ? `, 环比${result.momChange > 0 ? '+' : ''}${result.momChange}` 
        : '';
      console.log(`  ${regionNames[region]}: ${result.compositeIndex}%, ${statusText}${momText}`);
    }
  }

  const weighted = calculateWeightedNationalIndex(yearMonth);
  if (weighted.validation) {
    const v = weighted.validation;
    console.log(`  校验: 直接录${v.directNationalIndex} vs 加权${v.weightedNationalIndex}, 差异${v.difference > 0 ? '+' : ''}${v.difference} (${v.status})`);
  }
  
  console.log('');
}

console.log('\n✅ 测试数据灌入完成！');
console.log('\n📊 数据摘要:');
console.log('  包含 6 个月数据，4 个区域（全国、东部、中部、西部）');
console.log('  区域权重: 东部 55%, 中部 30%, 西部 15%');
console.log('  东部最强，西部最弱，中部居中');
console.log('  2025-05 起全国指数站上荣枯线 50%');
console.log('\n📈 计算规则:');
console.log('  1. 各区域独立按相同折算规则计算分区域景气指数');
console.log('  2. 按区域业务总量占比加权汇总成全国指数');
console.log('  3. 直接录入的全国值与区域加权汇总值互相校验');
console.log('  4. 差异 < 2% 为一致，< 5% 为基本一致，否则差异较大');
console.log('\n🔍 新增统计:');
console.log('  - GET /api/index/regional-comparison: 各区域景气对比');
console.log('  - GET /api/index/expansion-ranking: 区域扩张面排名');
console.log('  - GET /api/index/statistics: 自动包含区域对比和扩张排名');
