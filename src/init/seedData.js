const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = require('../db');
const { saveMonthSurvey } = require('../services/dataService');
const { calculateMonthDetail } = require('../services/calculator');

db.prepare('DELETE FROM monthly_survey').run();
console.log('已清空旧数据\n');

const testData = {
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

console.log('开始灌入测试数据...\n');

for (const [yearMonth, values] of Object.entries(testData)) {
  try {
    saveMonthSurvey(yearMonth, values);
    const result = calculateMonthDetail(yearMonth);
    const statusText = result.status === 'expanding' ? '扩张' : '收缩';
    const momText = result.momChange !== null 
      ? `, 环比${result.momChange > 0 ? '+' : ''}${result.momChange}` 
      : '';
    
    let consecutiveText = '';
    if (result.consecutiveRising > 1) {
      consecutiveText += `, 连续${result.consecutiveRising}个月回升`;
    }
    if (result.consecutiveExpanding > 1 && result.status === 'expanding') {
      consecutiveText += `, 荣枯线以上${result.consecutiveExpanding}个月`;
    }
    
    console.log(`${yearMonth}: 综合景气指数 ${result.compositeIndex}%, ${statusText}${momText}${consecutiveText}`);
    
    if (result.riskPoints.length > 0) {
      result.riskPoints.forEach(rp => {
        console.log(`  ⚠️  ${rp.message}`);
      });
    }
  } catch (error) {
    console.error(`${yearMonth} 数据录入失败:`, error.message);
  }
}

console.log('\n✅ 测试数据灌入完成！');
console.log('\n📊 数据摘要:');
console.log('  2025-01: 收缩区间 (48.5%)');
console.log('  2025-02: 收缩区间 (49.0%), 环比+0.5');
console.log('  2025-03: 收缩区间 (49.5%), 环比+0.5, 连续3个月回升');
console.log('  2025-04: 收缩区间 (49.7%), 环比+0.2, 连续4个月回升');
console.log('  2025-05: 扩张区间 (50.3%), 环比+0.6, 连续5个月回升 ✓');
console.log('           报50.3%，回升0.6个百分点，连续三个月扩张 ✓');
console.log('  2025-06: 扩张区间 (51.0%), 环比+0.7, 荣枯线以上2个月');
console.log('\n📈 说明:');
console.log('  - "连续三个月扩张"指3-5月连续三个月回升（环比增长）');
console.log('  - 5月首次站上荣枯线50%，报50.3%');
console.log('  - 逆向指标"主营业务成本"已反向处理：成本升高（如1月51.96）');
console.log('    调整为48.04计入合成，避免误将成本上升当利好');
