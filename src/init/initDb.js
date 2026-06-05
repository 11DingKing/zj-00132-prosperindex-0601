const fs = require('fs');
const path = require('path');
const { INDICATORS } = require('../config/indicators');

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

  CREATE TABLE IF NOT EXISTS monthly_survey (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_month TEXT NOT NULL,
    indicator_code TEXT NOT NULL,
    raw_value REAL NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(year_month, indicator_code),
    FOREIGN KEY (indicator_code) REFERENCES indicators(code)
  );

  CREATE INDEX IF NOT EXISTS idx_survey_month ON monthly_survey(year_month);
  CREATE INDEX IF NOT EXISTS idx_survey_indicator ON monthly_survey(indicator_code);
`);

const insertIndicator = db.prepare(`
  INSERT OR REPLACE INTO indicators (code, name, weight, direction, description)
  VALUES (?, ?, ?, ?, ?)
`);

const transaction = db.transaction((indicators) => {
  for (const ind of indicators) {
    insertIndicator.run(ind.code, ind.name, ind.weight, ind.direction, ind.description);
  }
});

transaction(INDICATORS);

console.log('数据库初始化完成');
console.log(`已录入 ${INDICATORS.length} 个分项指标：`);
INDICATORS.forEach(ind => {
  const dir = ind.direction === 'positive' ? '正向' : '逆向';
  console.log(`  ${ind.name} (${ind.code}) - 权重: ${(ind.weight * 100).toFixed(0)}%, ${dir}指标`);
});
