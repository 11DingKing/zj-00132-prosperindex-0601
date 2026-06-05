const db = require('../db');
const { INDICATORS } = require('../config/indicators');

function saveMonthSurvey(yearMonth, indicatorValues) {
  const validCodes = INDICATORS.map(i => i.code);
  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO monthly_survey (year_month, indicator_code, raw_value)
    VALUES (?, ?, ?)
  `);

  const transaction = db.transaction((entries) => {
    for (const entry of entries) {
      insertStmt.run(entry.yearMonth, entry.code, entry.value);
    }
  });

  const entries = [];
  for (const [code, value] of Object.entries(indicatorValues)) {
    if (!validCodes.includes(code)) {
      throw new Error(`无效的指标代码: ${code}`);
    }
    if (typeof value !== 'number' || isNaN(value)) {
      throw new Error(`指标 ${code} 的值必须是数字`);
    }
    if (value < 0 || value > 100) {
      throw new Error(`指标 ${code} 的值必须在 0-100 之间`);
    }
    entries.push({ yearMonth, code, value });
  }

  transaction(entries);

  return {
    yearMonth,
    savedCount: entries.length,
    savedIndicators: entries.map(e => ({ code: e.code, value: e.value }))
  };
}

function getMonthSurvey(yearMonth) {
  const stmt = db.prepare(`
    SELECT s.indicator_code, s.raw_value, i.name, i.weight, i.direction, i.description
    FROM monthly_survey s
    JOIN indicators i ON s.indicator_code = i.code
    WHERE s.year_month = ?
    ORDER BY i.weight DESC
  `);
  return stmt.all(yearMonth);
}

function deleteMonthSurvey(yearMonth) {
  const stmt = db.prepare('DELETE FROM monthly_survey WHERE year_month = ?');
  const result = stmt.run(yearMonth);
  return { deletedCount: result.changes };
}

module.exports = {
  saveMonthSurvey,
  getMonthSurvey,
  deleteMonthSurvey
};
