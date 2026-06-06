const db = require("../db");
const {
  INDICATORS,
  REGIONS,
  DEFAULT_REGION_WEIGHTS,
} = require("../config/indicators");

function isValidRegionCode(regionCode) {
  return REGIONS.some((r) => r.code === regionCode);
}

function validateIndicatorWeights(weights) {
  const validCodes = INDICATORS.map((i) => i.code);

  for (const [code, weight] of Object.entries(weights)) {
    if (!validCodes.includes(code)) {
      throw new Error(`无效的指标代码: ${code}`);
    }
    if (typeof weight !== "number" || isNaN(weight)) {
      throw new Error(`指标 ${code} 的权重必须是数字`);
    }
    if (weight < 0 || weight > 1) {
      throw new Error(`指标 ${code} 的权重必须在 0-1 之间`);
    }
  }

  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);
  if (Math.abs(totalWeight - 1.0) > 0.0001) {
    throw new Error(
      `分项权重之和必须等于1.0（100%），当前为: ${totalWeight.toFixed(4)}（${(totalWeight * 100).toFixed(2)}%）`,
    );
  }

  return true;
}

function updateIndicatorWeights(weights) {
  validateIndicatorWeights(weights);

  const updateStmt = db.prepare(`
    UPDATE indicators 
    SET weight = ?
    WHERE code = ?
  `);

  const transaction = db.transaction((weightEntries) => {
    for (const entry of weightEntries) {
      const result = updateStmt.run(entry.weight, entry.code);
      if (result.changes === 0) {
        throw new Error(`指标 ${entry.code} 不存在`);
      }
    }
  });

  const weightEntries = Object.entries(weights).map(([code, weight]) => ({
    code,
    weight,
  }));

  transaction(weightEntries);

  const updatedIndicators = db
    .prepare("SELECT code, name, weight FROM indicators ORDER BY weight DESC")
    .all();

  return {
    updatedCount: weightEntries.length,
    totalWeight: Object.values(weights).reduce((sum, w) => sum + w, 0),
    indicators: updatedIndicators,
  };
}

function saveMonthSurvey(yearMonth, indicatorValues, regionCode = "national") {
  if (!isValidRegionCode(regionCode)) {
    throw new Error(`无效的区域代码: ${regionCode}`);
  }

  const validCodes = INDICATORS.map((i) => i.code);
  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO monthly_survey (year_month, region_code, indicator_code, raw_value)
    VALUES (?, ?, ?, ?)
  `);

  const transaction = db.transaction((entries) => {
    for (const entry of entries) {
      insertStmt.run(
        entry.yearMonth,
        entry.regionCode,
        entry.code,
        entry.value,
      );
    }
  });

  const entries = [];
  for (const [code, value] of Object.entries(indicatorValues)) {
    if (!validCodes.includes(code)) {
      throw new Error(`无效的指标代码: ${code}`);
    }
    if (typeof value !== "number" || isNaN(value)) {
      throw new Error(`指标 ${code} 的值必须是数字`);
    }
    if (value < 0 || value > 100) {
      throw new Error(`指标 ${code} 的值必须在 0-100 之间`);
    }
    entries.push({ yearMonth, regionCode, code, value });
  }

  transaction(entries);

  return {
    yearMonth,
    regionCode,
    savedCount: entries.length,
    savedIndicators: entries.map((e) => ({ code: e.code, value: e.value })),
  };
}

function getMonthSurvey(yearMonth, regionCode = "national") {
  if (!isValidRegionCode(regionCode)) {
    throw new Error(`无效的区域代码: ${regionCode}`);
  }

  const stmt = db.prepare(`
    SELECT s.indicator_code, s.raw_value, i.name, i.weight, i.direction, i.description
    FROM monthly_survey s
    JOIN indicators i ON s.indicator_code = i.code
    WHERE s.year_month = ? AND s.region_code = ?
    ORDER BY i.weight DESC
  `);
  return stmt.all(yearMonth, regionCode);
}

function deleteMonthSurvey(yearMonth, regionCode = "national") {
  if (!isValidRegionCode(regionCode)) {
    throw new Error(`无效的区域代码: ${regionCode}`);
  }

  const stmt = db.prepare(
    "DELETE FROM monthly_survey WHERE year_month = ? AND region_code = ?",
  );
  const result = stmt.run(yearMonth, regionCode);
  return { deletedCount: result.changes };
}

function validateRegionWeights(weights) {
  const validRegionCodes = REGIONS.filter((r) => !r.isNational).map(
    (r) => r.code,
  );

  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);
  if (Math.abs(totalWeight - 1.0) > 0.0001) {
    throw new Error(
      `区域权重之和必须等于1.0（100%），当前为: ${totalWeight.toFixed(4)}（${(totalWeight * 100).toFixed(2)}%）`,
    );
  }

  for (const [code, weight] of Object.entries(weights)) {
    if (!validRegionCodes.includes(code)) {
      throw new Error(`无效的区域代码: ${code}`);
    }
    if (typeof weight !== "number" || isNaN(weight)) {
      throw new Error(`区域 ${code} 的权重必须是数字`);
    }
    if (weight < 0 || weight > 1) {
      throw new Error(`区域 ${code} 的权重必须在 0-1 之间`);
    }
  }

  return true;
}

function saveRegionWeights(yearMonth, weights, applyToAllHistory = false) {
  validateRegionWeights(weights);

  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO region_weights (year_month, region_code, weight)
    VALUES (?, ?, ?)
  `);

  const transaction = db.transaction((weightEntries) => {
    for (const entry of weightEntries) {
      insertStmt.run(entry.yearMonth, entry.regionCode, entry.weight);
    }
  });

  let targetMonths = [yearMonth];

  if (applyToAllHistory) {
    const allMonthsStmt = db.prepare(
      "SELECT DISTINCT year_month FROM monthly_survey ORDER BY year_month",
    );
    const allMonths = allMonthsStmt.all().map((r) => r.year_month);

    if (allMonths.length > 0) {
      targetMonths = allMonths;
    }
  }

  const weightEntries = [];
  for (const targetMonth of targetMonths) {
    for (const [code, weight] of Object.entries(weights)) {
      weightEntries.push({ yearMonth: targetMonth, regionCode: code, weight });
    }
  }

  transaction(weightEntries);

  return {
    yearMonth,
    savedCount: weightEntries.length,
    affectedMonths: targetMonths.length,
    applyToAllHistory,
    months: targetMonths,
    weights: Object.entries(weights).map(([code, weight]) => ({
      regionCode: code,
      weight,
    })),
  };
}

function getRegionWeights(yearMonth) {
  const stmt = db.prepare(`
    SELECT region_code, weight
    FROM region_weights
    WHERE year_month = ?
  `);
  const rows = stmt.all(yearMonth);

  if (rows.length === 0) {
    return DEFAULT_REGION_WEIGHTS;
  }

  const weights = {};
  for (const row of rows) {
    weights[row.region_code] = row.weight;
  }
  return weights;
}

function getAllRegions() {
  const stmt = db.prepare(
    "SELECT * FROM regions ORDER BY is_national DESC, code",
  );
  return stmt.all().map((r) => ({
    ...r,
    isNational: r.is_national === 1,
  }));
}

function getAvailableMonths(regionCode = null) {
  let sql = "SELECT DISTINCT year_month FROM monthly_survey";
  const params = [];

  if (regionCode) {
    sql += " WHERE region_code = ?";
    params.push(regionCode);
  }

  sql += " ORDER BY year_month";

  const stmt = db.prepare(sql);
  return stmt.all(...params).map((r) => r.year_month);
}

module.exports = {
  saveMonthSurvey,
  getMonthSurvey,
  deleteMonthSurvey,
  saveRegionWeights,
  getRegionWeights,
  getAllRegions,
  getAvailableMonths,
  isValidRegionCode,
  updateIndicatorWeights,
  validateIndicatorWeights,
  validateRegionWeights,
};
