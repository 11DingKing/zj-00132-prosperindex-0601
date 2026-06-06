const db = require("../db");
const {
  PROSPERITY_THRESHOLD,
  INDICATORS,
  REGIONS,
} = require("../config/indicators");
const {
  adjustForDirection,
  calculateSingleIndicator,
  calculateMonthIndexFromSurveyData,
  calculateWeightedNationalIndexFromRegions,
  calculateNationalValidation,
  calculateMoM,
  calculateConsecutiveStatus,
  calculateConsecutiveRising,
  calculateIndicatorConsecutive,
  calculateRiskPoints,
  calculateContributionRank,
  calculateTwoMonthIndicatorComparison,
  calculateCompositeChange,
  calculateIndicatorStats,
  calculateOverallExpansion,
  calculateRegionStats,
} = require("./indexCalculator");
const {
  getRegionWeights,
  isValidRegionCode,
  getAvailableMonths,
  validateIndicatorWeights,
  validateRegionWeights,
} = require("./dataService");

function checkIndicatorWeights(indicators) {
  const weights = {};
  for (const ind of indicators) {
    weights[ind.code] = ind.weight;
  }
  try {
    validateIndicatorWeights(weights);
    return {
      valid: true,
      totalWeight: Object.values(weights).reduce((sum, w) => sum + w, 0),
    };
  } catch (error) {
    return {
      valid: false,
      error: error.message,
      totalWeight: Object.values(weights).reduce((sum, w) => sum + w, 0),
    };
  }
}

function checkRegionWeights(weights) {
  try {
    validateRegionWeights(weights);
    return {
      valid: true,
      totalWeight: Object.values(weights).reduce((sum, w) => sum + w, 0),
    };
  } catch (error) {
    return {
      valid: false,
      error: error.message,
      totalWeight: Object.values(weights).reduce((sum, w) => sum + w, 0),
    };
  }
}

function getAllIndicators() {
  const stmt = db.prepare("SELECT * FROM indicators ORDER BY weight DESC");
  return stmt.all();
}

function getSurveyData(yearMonth, regionCode = "national") {
  if (!isValidRegionCode(regionCode)) {
    throw new Error(`无效的区域代码: ${regionCode}`);
  }

  const stmt = db.prepare(`
    SELECT s.indicator_code, s.raw_value, i.name, i.weight, i.direction
    FROM monthly_survey s
    JOIN indicators i ON s.indicator_code = i.code
    WHERE s.year_month = ? AND s.region_code = ?
  `);
  return stmt.all(yearMonth, regionCode);
}

function getMonthSequence(startMonth, endMonth, regionCode = null) {
  const allMonths = getAvailableMonths(regionCode);
  return allMonths.filter((m) => m >= startMonth && m <= endMonth);
}

function getAllMonths(regionCode = null) {
  return getAvailableMonths(regionCode);
}

function calculateMonthIndex(yearMonth, regionCode = "national") {
  const surveyData = getSurveyData(yearMonth, regionCode);
  if (surveyData.length === 0) {
    return null;
  }

  const indicators = getAllIndicators();
  const weightCheck = checkIndicatorWeights(indicators);
  const missingIndicators = indicators.filter(
    (ind) => !surveyData.find((s) => s.indicator_code === ind.code),
  );

  const calcResult = calculateMonthIndexFromSurveyData(surveyData);

  return {
    yearMonth,
    regionCode,
    compositeIndex: calcResult.compositeIndex,
    status: calcResult.status,
    expansionRatio: calcResult.expansionRatio,
    expandingCount: calcResult.expandingCount,
    totalCount: calcResult.totalCount,
    indicatorDetails: calcResult.indicatorDetails,
    missingIndicators: missingIndicators.map((i) => ({
      code: i.code,
      name: i.name,
    })),
    weightValidation: {
      valid: weightCheck.valid,
      totalWeight: weightCheck.totalWeight,
      totalWeightPercent: `${(weightCheck.totalWeight * 100).toFixed(2)}%`,
      error: weightCheck.error || null,
    },
  };
}

function calculateWeightedNationalIndex(yearMonth) {
  const regionCodes = REGIONS.filter((r) => !r.isNational).map((r) => r.code);
  const weights = getRegionWeights(yearMonth);
  const weightCheck = checkRegionWeights(weights);

  const regionResults = {};
  let hasAllData = true;

  for (const regionCode of regionCodes) {
    const result = calculateMonthIndex(yearMonth, regionCode);
    if (!result) {
      hasAllData = false;
      regionResults[regionCode] = null;
      continue;
    }
    regionResults[regionCode] = result;
  }

  const weightedResult = calculateWeightedNationalIndexFromRegions(regionResults, weights);

  const directNational = calculateMonthIndex(yearMonth, "national");

  let validation = null;
  if (directNational && hasAllData) {
    validation = calculateNationalValidation(
      directNational.compositeIndex,
      weightedResult.compositeIndex,
    );
  }

  return {
    yearMonth,
    regionCode: "national",
    compositeIndex: weightedResult.compositeIndex,
    status: weightedResult.status,
    weights,
    regionResults,
    validation,
    hasAllRegionData: hasAllData,
    weightValidation: {
      valid: weightCheck.valid,
      totalWeight: weightCheck.totalWeight,
      totalWeightPercent: `${(weightCheck.totalWeight * 100).toFixed(2)}%`,
      error: weightCheck.error || null,
    },
  };
}

function buildMonthlyResultsMap(allMonths, regionCode, targetMonth) {
  const sortedMonths = [...allMonths].sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  const results = {};
  for (let i = 0; i <= targetIndex; i++) {
    const result = calculateMonthIndex(sortedMonths[i], regionCode);
    if (result) {
      results[sortedMonths[i]] = {
        status: result.status,
        compositeIndex: result.compositeIndex,
      };
    }
  }
  return results;
}

function buildIndicatorHistory(allMonths, targetMonth, indicatorCode, regionCode) {
  const sortedMonths = [...allMonths].sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  const history = {};
  for (let i = 0; i <= targetIndex; i++) {
    const survey = db
      .prepare(
        `
      SELECT raw_value, i.direction 
      FROM monthly_survey s 
      JOIN indicators i ON s.indicator_code = i.code
      WHERE s.year_month = ? AND s.indicator_code = ? AND s.region_code = ?
    `,
      )
      .get(sortedMonths[i], indicatorCode, regionCode);

    if (survey) {
      const adjusted = adjustForDirection(survey.raw_value, survey.direction);
      history[sortedMonths[i]] = { adjusted, raw: survey.raw_value };
    }
  }
  return history;
}

function calculateMonthDetail(yearMonth, regionCode = "national") {
  if (regionCode === "national") {
    const weightedResult = calculateWeightedNationalIndex(yearMonth);
    const directResult = calculateMonthIndex(yearMonth, "national");

    if (!weightedResult && !directResult) return null;

    const allMonths = getAllMonths("national");
    const sortedMonths = [...allMonths].sort();
    const currentIndex = sortedMonths.indexOf(yearMonth);
    const prevMonth = currentIndex > 0 ? sortedMonths[currentIndex - 1] : null;
    const prevResult = prevMonth
      ? calculateMonthIndex(prevMonth, "national")
      : null;

    const baseResult = directResult || weightedResult;
    const momChange = calculateMoM(
      baseResult.compositeIndex,
      prevResult?.compositeIndex,
    );

    const monthlyResults = buildMonthlyResultsMap(allMonths, "national", yearMonth);
    const consecutiveStatusMonths = calculateConsecutiveStatus(monthlyResults, yearMonth);
    const consecutiveRising = calculateConsecutiveRising(monthlyResults, yearMonth);

    const riskPoints = [];
    const indicatorDetails = baseResult.indicatorDetails;
    const indicatorTrends = {};

    for (const code of Object.keys(indicatorDetails)) {
      const detail = indicatorDetails[code];
      const indicatorHistory = buildIndicatorHistory(allMonths, yearMonth, code, "national");
      const indicatorTrend = calculateIndicatorConsecutive(indicatorHistory, yearMonth);
      indicatorTrends[code] = indicatorTrend;

      detail.consecutiveDecline = indicatorTrend.consecutiveDecline;
      detail.belowThreshold = indicatorTrend.belowThreshold;
    }

    const calculatedRiskPoints = calculateRiskPoints(indicatorDetails, indicatorTrends);
    riskPoints.push(...calculatedRiskPoints);

    const contributionRank = calculateContributionRank(indicatorDetails);

    return {
      ...baseResult,
      previousMonth: prevMonth
        ? {
            yearMonth: prevMonth,
            compositeIndex: prevResult.compositeIndex,
          }
        : null,
      momChange,
      consecutiveStatusMonths,
      consecutiveRising,
      consecutiveDirection:
        baseResult.status === "expanding" ? "expanding" : "contracting",
      riskPoints,
      contributionRank,
      weightedNational: weightedResult,
    };
  }

  const monthResult = calculateMonthIndex(yearMonth, regionCode);
  if (!monthResult) return null;

  const allMonths = getAllMonths(regionCode);
  const sortedMonths = [...allMonths].sort();
  const currentIndex = sortedMonths.indexOf(yearMonth);
  const prevMonth = currentIndex > 0 ? sortedMonths[currentIndex - 1] : null;
  const prevResult = prevMonth
    ? calculateMonthIndex(prevMonth, regionCode)
    : null;

  const momChange = calculateMoM(
    monthResult.compositeIndex,
    prevResult?.compositeIndex,
  );

  const monthlyResults = buildMonthlyResultsMap(allMonths, regionCode, yearMonth);
  const consecutiveStatusMonths = calculateConsecutiveStatus(monthlyResults, yearMonth);
  const consecutiveRising = calculateConsecutiveRising(monthlyResults, yearMonth);

  const riskPoints = [];
  const indicatorTrends = {};

  for (const code of Object.keys(monthResult.indicatorDetails)) {
    const detail = monthResult.indicatorDetails[code];
    const indicatorHistory = buildIndicatorHistory(allMonths, yearMonth, code, regionCode);
    const indicatorTrend = calculateIndicatorConsecutive(indicatorHistory, yearMonth);
    indicatorTrends[code] = indicatorTrend;

    detail.consecutiveDecline = indicatorTrend.consecutiveDecline;
    detail.belowThreshold = indicatorTrend.belowThreshold;
  }

  const calculatedRiskPoints = calculateRiskPoints(monthResult.indicatorDetails, indicatorTrends);
  riskPoints.push(...calculatedRiskPoints);

  const contributionRank = calculateContributionRank(monthResult.indicatorDetails);

  return {
    ...monthResult,
    previousMonth: prevMonth
      ? {
          yearMonth: prevMonth,
          compositeIndex: prevResult.compositeIndex,
        }
      : null,
    momChange,
    consecutiveStatusMonths,
    consecutiveRising,
    consecutiveDirection:
      monthResult.status === "expanding" ? "expanding" : "contracting",
    riskPoints,
    contributionRank,
  };
}

function calculateHistory(startMonth, endMonth, regionCode = "national") {
  const months = getMonthSequence(startMonth, endMonth, regionCode);
  const results = [];

  for (const month of months) {
    const detail = calculateMonthDetail(month, regionCode);
    if (detail) {
      results.push({
        yearMonth: month,
        regionCode,
        compositeIndex: detail.compositeIndex,
        status: detail.status,
        momChange: detail.momChange,
        consecutiveStatusMonths: detail.consecutiveStatusMonths,
        consecutiveRising: detail.consecutiveRising,
        expansionRatio: detail.expansionRatio,
      });
    }
  }

  return results;
}

function compareTwoMonths(month1, month2, regionCode = "national") {
  const result1 = calculateMonthDetail(month1, regionCode);
  const result2 = calculateMonthDetail(month2, regionCode);

  if (!result1 || !result2) {
    return { error: "数据不足" };
  }

  const compositeChange = calculateCompositeChange(
    result1.compositeIndex,
    result2.compositeIndex,
  );

  const comparison = {
    month1,
    month2,
    regionCode,
    compositeIndex: {
      [month1]: result1.compositeIndex,
      [month2]: result2.compositeIndex,
      change: compositeChange,
    },
    indicators: {},
  };

  for (const code of Object.keys(result1.indicatorDetails)) {
    const ind1 = result1.indicatorDetails[code];
    const ind2 = result2.indicatorDetails[code];

    if (ind1 && ind2) {
      comparison.indicators[code] = calculateTwoMonthIndicatorComparison(
        ind1,
        ind2,
        month1,
        month2,
      );
    }
  }

  return comparison;
}

function getRegionalComparison(yearMonth) {
  const regionCodes = REGIONS.filter((r) => !r.isNational).map((r) => r.code);
  const results = {};

  for (const regionCode of regionCodes) {
    const detail = calculateMonthDetail(yearMonth, regionCode);
    if (detail) {
      results[regionCode] = {
        regionCode,
        regionName: REGIONS.find((r) => r.code === regionCode)?.name,
        compositeIndex: detail.compositeIndex,
        status: detail.status,
        expansionRatio: detail.expansionRatio,
        momChange: detail.momChange,
        consecutiveRising: detail.consecutiveRising,
      };
    }
  }

  const sorted = Object.values(results).sort(
    (a, b) => b.compositeIndex - a.compositeIndex,
  );
  sorted.forEach((item, index) => {
    item.rank = index + 1;
  });

  const national = calculateMonthDetail(yearMonth, "national");

  return {
    yearMonth,
    national: national
      ? {
          compositeIndex: national.compositeIndex,
          status: national.status,
          expansionRatio: national.expansionRatio,
          momChange: national.momChange,
        }
      : null,
    regions: sorted,
    regionCount: Object.keys(results).length,
  };
}

function getRegionalExpansionRanking(startMonth, endMonth) {
  const months = getMonthSequence(startMonth, endMonth);
  const regionCodes = REGIONS.filter((r) => !r.isNational).map((r) => r.code);

  const ranking = [];

  for (const regionCode of regionCodes) {
    const regionMonthlyData = [];
    for (const month of months) {
      const result = calculateMonthIndex(month, regionCode);
      if (result) {
        regionMonthlyData.push({
          month,
          compositeIndex: result.compositeIndex,
          status: result.status,
        });
      }
    }

    if (regionMonthlyData.length > 0) {
      const regionMeta = REGIONS.find((r) => r.code === regionCode);
      const stat = calculateRegionStats(regionMonthlyData, regionMeta);
      ranking.push(stat);
    }
  }

  ranking.sort((a, b) => {
    if (b.expansionRate !== a.expansionRate) {
      return b.expansionRate - a.expansionRate;
    }
    return b.avgIndex - a.avgIndex;
  });

  ranking.forEach((item, index) => {
    item.rank = index + 1;
  });

  return {
    period: { startMonth, endMonth, monthCount: months.length },
    ranking,
  };
}

function getStatistics(startMonth, endMonth, regionCode = "national") {
  const history = calculateHistory(startMonth, endMonth, regionCode);
  const months = getMonthSequence(startMonth, endMonth, regionCode);

  const indicatorStats = {};
  const indicators = getAllIndicators();

  for (const ind of indicators) {
    indicatorStats[ind.code] = {
      code: ind.code,
      name: ind.name,
      weight: ind.weight,
      direction: ind.direction,
      values: [],
    };
  }

  for (const month of months) {
    const surveyData = getSurveyData(month, regionCode);
    for (const survey of surveyData) {
      const stat = indicatorStats[survey.indicator_code];
      if (stat) {
        const adjusted = adjustForDirection(survey.raw_value, survey.direction);
        stat.values.push({ month, adjusted, raw: survey.raw_value });
      }
    }
  }

  const expansionSurface = {};
  const contributionStats = [];

  for (const code of Object.keys(indicatorStats)) {
    const stat = indicatorStats[code];
    const indicatorMeta = {
      code: stat.code,
      name: stat.name,
      weight: stat.weight,
      direction: stat.direction,
    };

    const calculated = calculateIndicatorStats(stat.values, indicatorMeta);

    stat.expansionMonths = calculated.expansionMonths;
    stat.totalMonths = calculated.totalMonths;
    stat.expansionRate = calculated.expansionRate;
    stat.avgAdjustedValue = calculated.avgAdjustedValue;

    expansionSurface[code] = {
      name: stat.name,
      expansionRate: stat.expansionRate,
      expansionMonths: stat.expansionMonths,
      totalMonths: stat.totalMonths,
    };

    contributionStats.push({
      code,
      name: stat.name,
      weight: stat.weight,
      avgAdjustedValue: stat.avgAdjustedValue,
      avgContribution: calculated.avgContribution,
      contributionType: calculated.contributionType,
      expansionRate: stat.expansionRate,
    });
  }

  contributionStats.sort((a, b) => b.avgContribution - a.avgContribution);
  contributionStats.forEach((item, index) => {
    item.rank = index + 1;
  });

  const overall = calculateOverallExpansion(history);

  let regionalComparison = null;
  let expansionRanking = null;

  if (regionCode === "national") {
    const latestMonth = months.length > 0 ? months[months.length - 1] : null;
    if (latestMonth) {
      regionalComparison = getRegionalComparison(latestMonth);
    }
    expansionRanking = getRegionalExpansionRanking(startMonth, endMonth);
  }

  return {
    period: { startMonth, endMonth, monthCount: history.length },
    regionCode,
    compositeIndexSeries: history.map((h) => ({
      yearMonth: h.yearMonth,
      compositeIndex: h.compositeIndex,
      status: h.status,
      momChange: h.momChange,
      expansionRatio: h.expansionRatio,
    })),
    overallExpansion: {
      rate: overall.expansionRate,
      months: overall.expansionMonths,
      totalMonths: history.length,
    },
    avgExpansionRatio: overall.avgExpansionRatio,
    expansionSurface,
    contributionRanking: contributionStats,
    avgCompositeIndex: overall.avgCompositeIndex,
    regionalComparison,
    expansionRanking,
  };
}

module.exports = {
  adjustForDirection,
  calculateSingleIndicator,
  calculateMonthIndex,
  calculateMonthDetail,
  calculateHistory,
  calculateWeightedNationalIndex,
  compareTwoMonths,
  getRegionalComparison,
  getRegionalExpansionRanking,
  getStatistics,
  getAllIndicators,
  getSurveyData,
  getAllMonths,
  getMonthSequence,
  checkIndicatorWeights,
  checkRegionWeights,
};
