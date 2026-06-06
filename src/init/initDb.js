const fs = require('fs');
const path = require('path');
const { INDICATORS, REGIONS } = require('../config/indicators');

const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = require('../db');

db.exec(`
  CREATE TABLE IF NOT EXISTS indicators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    weight REAL NOT NULL,
    direction TEXT NOT NULL CHECK(direction IN ('positive', 'negative')),
    description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS regions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    is_national INTEGER DEFAULT 0,
    description TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS monthly_survey (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_month TEXT NOT NULL,
    region_code TEXT NOT NULL DEFAULT 'national',
    indicator_code TEXT NOT NULL,
    raw_value REAL NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(year_month, region_code, indicator_code),
    FOREIGN KEY (indicator_code) REFERENCES indicators(code),
    FOREIGN KEY (region_code) REFERENCES regions(code)
  );

  CREATE TABLE IF NOT EXISTS region_weights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_month TEXT NOT NULL,
    region_code TEXT NOT NULL,
    weight REAL NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(year_month, region_code),
    FOREIGN KEY (region_code) REFERENCES regions(code)
  );

  CREATE INDEX IF NOT EXISTS idx_survey_month ON monthly_survey(year_month);
  CREATE INDEX IF NOT EXISTS idx_survey_region ON monthly_survey(region_code);
  CREATE INDEX IF NOT EXISTS idx_survey_indicator ON monthly_survey(indicator_code);
  CREATE INDEX IF NOT EXISTS idx_survey_month_region ON monthly_survey(year_month, region_code);
  CREATE INDEX IF NOT EXISTS idx_weights_month ON region_weights(year_month);
`);

const insertIndicator = db.prepare(`
  INSERT OR REPLACE INTO indicators (code, name, weight, direction, description)
  VALUES (?, ?, ?, ?, ?)
`);

const insertRegion = db.prepare(`
  INSERT OR REPLACE INTO regions (code, name, is_national, description)
  VALUES (?, ?, ?, ?)
`);

const transaction = db.transaction((indicators, regions) => {
  for (const ind of indicators) {
    insertIndicator.run(ind.code, ind.name, ind.weight, ind.direction, ind.description);
  }
  for (const reg of regions) {
    insertRegion.run(reg.code, reg.name, reg.isNational ? 1 : 0, reg.description);
  }
});

transaction(INDICATORS, REGIONS);

console.log('数据库初始化完成');
console.log(`已录入 ${INDICATORS.length} 个分项指标：`);
INDICATORS.forEach(ind => {
  const dir = ind.direction === 'positive' ? '正向' : '逆向';
  console.log(`  ${ind.name} (${ind.code}) - 权重: ${(ind.weight * 100).toFixed(0)}%, ${dir}指标`);
});
console.log(`\n已录入 ${REGIONS.length} 个区域：`);
REGIONS.forEach(reg => {
  const type = reg.isNational ? '综合口径' : '区域口径';
  console.log(`  ${reg.name} (${reg.code}) - ${type}`);
});
