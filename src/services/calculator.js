const db = require("../db");
const {
  PROSPERITY_THRESHOLD,
  INDICATORS,
  REGIONS,
} = require("../config/indicators");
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

function adjustForDirection(rawValue, direction) {
  if (direction === "negative") {
    return 100 - rawValue;
  }
  return rawValue;
}

function isExpanding(adjustedValue) {
  return adjustedValue >= PROSPERITY_THRESHOLD;
}

function calculateSingleIndicator(rawValue, direction, weight) {
  const adjustedValue = adjustForDirection(rawValue, direction);
  const weightedValue = adjustedValue * weight;
  const marginalContribution = (adjustedValue - PROSPERITY_THRESHOLD) * weight;
  const expanding = isExpanding(adjustedValue);

  return {
    rawValue,
    adjustedValue,
    weightedValue,
    marginalContribution,
    expanding,
    direction,
    weight,
  };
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

  const indicatorDetails = {};
  let compositeIndex = 0;
  let expandingCount = 0;

  for (const survey of surveyData) {
    const calc = calculateSingleIndicator(
      survey.raw_value,
      survey.direction,
      survey.weight,
    );

    indicatorDetails[survey.indicator_code] = {
      code: survey.indicator_code,
      name: survey.name,
      ...calc,
      contribution: calc.marginalContribution,
    };

    compositeIndex += calc.weightedValue;
    if (calc.expanding) expandingCount++;
  }

  const expansionRatio = (expandingCount / surveyData.length) * 100;
  const status =
    compositeIndex >= PROSPERITY_THRESHOLD ? "expanding" : "contracting";

  return {
    yearMonth,
    regionCode,
    compositeIndex: Math.round(compositeIndex * 100) / 100,
    status,
    expansionRatio: Math.round(expansionRatio * 10) / 10,
    expandingCount,
    totalCount: surveyData.length,
    indicatorDetails,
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
  let weightedComposite = 0;
  let hasAllData = true;

  for (const regionCode of regionCodes) {
    const result = calculateMonthIndex(yearMonth, regionCode);
    if (!result) {
      hasAllData = false;
      regionResults[regionCode] = null;
      continue;
    }
    regionResults[regionCode] = result;
    const weight = weights[regionCode] || 0;
    weightedComposite += result.compositeIndex * weight;
  }

  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);
  if (totalWeight > 0) {
    weightedComposite = weightedComposite / totalWeight;
  }

  const directNational = calculateMonthIndex(yearMonth, "national");

  let validation = null;
  if (directNational && hasAllData) {
    const diff =
      Math.round((weightedComposite - directNational.compositeIndex) * 100) /
      100;
    const diffPercent =
      Math.round((Math.abs(diff) / directNational.compositeIndex) * 10000) /
      100;
    validation = {
      directNationalIndex: directNational.compositeIndex,
      weightedNationalIndex: Math.round(weightedComposite * 100) / 100,
      difference: diff,
      differencePercent: diffPercent,
      isValid: Math.abs(diff) < 2.0,
      status:
        Math.abs(diff) < 2.0
          ? "一致"
          : Math.abs(diff) < 5.0
            ? "基本一致"
            : "差异较大",
    };
  }

  return {
    yearMonth,
    regionCode: "national",
    compositeIndex: Math.round(weightedComposite * 100) / 100,
    status:
      weightedComposite >= PROSPERITY_THRESHOLD ? "expanding" : "contracting",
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

function calculateMoM(currentMonth, previousMonth) {
  if (!previousMonth) {
    return null;
  }
  return Math.round((currentMonth - previousMonth) * 100) / 100;
}

function calculateConsecutiveStatus(
  allMonths,
  targetMonth,
  regionCode = "national",
) {
  const sortedMonths = [...allMonths].sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1) return 0;

  const results = [];
  for (let i = 0; i <= targetIndex; i++) {
    const result = calculateMonthIndex(sortedMonths[i], regionCode);
    results.push({
      month: sortedMonths[i],
      status: result?.status,
      compositeIndex: result?.compositeIndex,
    });
  }

  const targetStatus = results[targetIndex]?.status;
  let count = 0;
  for (let i = targetIndex; i >= 0; i--) {
    if (results[i].status === targetStatus) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

function calculateConsecutiveRising(
  allMonths,
  targetMonth,
  regionCode = "national",
) {
  const sortedMonths = [...allMonths].sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1) return 0;

  const results = [];
  for (let i = 0; i <= targetIndex; i++) {
    const result = calculateMonthIndex(sortedMonths[i], regionCode);
    results.push({
      month: sortedMonths[i],
      compositeIndex: result?.compositeIndex,
    });
  }

  let count = 1;
  for (let i = targetIndex; i > 0; i--) {
    if (results[i].compositeIndex > results[i - 1].compositeIndex) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

function calculateIndicatorConsecutive(
  allMonths,
  targetMonth,
  indicatorCode,
  regionCode = "national",
) {
  const sortedMonths = [...allMonths].sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1)
    return { consecutiveDecline: 0, belowThreshold: false };

  const values = [];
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
      values.push({ month: sortedMonths[i], adjusted, raw: survey.raw_value });
    }
  }

  if (values.length === 0)
    return { consecutiveDecline: 0, belowThreshold: false };

  const latest = values[values.length - 1];
  const belowThreshold = latest.adjusted < PROSPERITY_THRESHOLD;

  let consecutiveDecline = 0;
  for (let i = values.length - 1; i > 0; i--) {
    if (values[i].adjusted < values[i - 1].adjusted) {
      consecutiveDecline++;
    } else {
      break;
    }
  }

  return { consecutiveDecline, belowThreshold };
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
    const consecutiveStatusMonths = calculateConsecutiveStatus(
      allMonths,
      yearMonth,
      "national",
    );
    const consecutiveRising = calculateConsecutiveRising(
      allMonths,
      yearMonth,
      "national",
    );

    const riskPoints = [];
    const indicatorDetails = baseResult.indicatorDetails;

    for (const code of Object.keys(indicatorDetails)) {
      const detail = indicatorDetails[code];
      const indicatorTrend = calculateIndicatorConsecutive(
        allMonths,
        yearMonth,
        code,
        "national",
      );

      detail.consecutiveDecline = indicatorTrend.consecutiveDecline;
      detail.belowThreshold = indicatorTrend.belowThreshold;

      if (indicatorTrend.belowThreshold) {
        riskPoints.push({
          type: "below_threshold",
          indicatorCode: code,
          indicatorName: detail.name,
          message: `${detail.name}跌破荣枯线，当前值${detail.adjustedValue.toFixed(1)}%`,
        });
      }
      if (indicatorTrend.consecutiveDecline >= 2) {
        riskPoints.push({
          type: "consecutive_decline",
          indicatorCode: code,
          indicatorName: detail.name,
          months: indicatorTrend.consecutiveDecline,
          message: `${detail.name}连续${indicatorTrend.consecutiveDecline}个月下滑`,
        });
      }
    }

    const contributionRank = Object.values(indicatorDetails)
      .sort((a, b) => b.contribution - a.contribution)
      .map((item, index) => ({
        rank: index + 1,
        code: item.code,
        name: item.name,
        contribution: Math.round(item.contribution * 100) / 100,
        contributionType: item.contribution >= 0 ? "pull" : "drag",
        weight: item.weight,
        rawValue: item.rawValue,
        adjustedValue: item.adjustedValue,
        direction: item.direction,
      }));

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
  const consecutiveStatusMonths = calculateConsecutiveStatus(
    allMonths,
    yearMonth,
    regionCode,
  );
  const consecutiveRising = calculateConsecutiveRising(
    allMonths,
    yearMonth,
    regionCode,
  );

  const riskPoints = [];
  for (const code of Object.keys(monthResult.indicatorDetails)) {
    const detail = monthResult.indicatorDetails[code];
    const indicatorTrend = calculateIndicatorConsecutive(
      allMonths,
      yearMonth,
      code,
      regionCode,
    );

    detail.consecutiveDecline = indicatorTrend.consecutiveDecline;
    detail.belowThreshold = indicatorTrend.belowThreshold;

    if (indicatorTrend.belowThreshold) {
      riskPoints.push({
        type: "below_threshold",
        indicatorCode: code,
        indicatorName: detail.name,
        message: `${detail.name}跌破荣枯线，当前值${detail.adjustedValue.toFixed(1)}%`,
      });
    }
    if (indicatorTrend.consecutiveDecline >= 2) {
      riskPoints.push({
        type: "consecutive_decline",
        indicatorCode: code,
        indicatorName: detail.name,
        months: indicatorTrend.consecutiveDecline,
        message: `${detail.name}连续${indicatorTrend.consecutiveDecline}个月下滑`,
      });
    }
  }

  const contributionRank = Object.values(monthResult.indicatorDetails)
    .sort((a, b) => b.contribution - a.contribution)
    .map((item, index) => ({
      rank: index + 1,
      code: item.code,
      name: item.name,
      contribution: Math.round(item.contribution * 100) / 100,
      contributionType: item.contribution >= 0 ? "pull" : "drag",
      weight: item.weight,
      rawValue: item.rawValue,
      adjustedValue: item.adjustedValue,
      direction: item.direction,
    }));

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
  const allMonths = getAllMonths(regionCode);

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

  const comparison = {
    month1,
    month2,
    regionCode,
    compositeIndex: {
      [month1]: result1.compositeIndex,
      [month2]: result2.compositeIndex,
      change:
        Math.round((result2.compositeIndex - result1.compositeIndex) * 100) /
        100,
    },
    indicators: {},
  };

  for (const code of Object.keys(result1.indicatorDetails)) {
    const ind1 = result1.indicatorDetails[code];
    const ind2 = result2.indicatorDetails[code];

    if (ind1 && ind2) {
      const rawChange = Math.round((ind2.rawValue - ind1.rawValue) * 100) / 100;
      const adjustedChange =
        Math.round((ind2.adjustedValue - ind1.adjustedValue) * 100) / 100;
      const contributionChange =
        Math.round((ind2.contribution - ind1.contribution) * 100) / 100;

      let impactChange;
      if (ind1.direction === "positive") {
        impactChange = rawChange;
      } else {
        impactChange = Math.round((ind1.rawValue - ind2.rawValue) * 100) / 100;
      }

      comparison.indicators[code] = {
        name: ind1.name,
        direction: ind1.direction,
        [month1]: {
          raw: ind1.rawValue,
          adjusted: ind1.adjustedValue,
          contribution: ind1.contribution,
        },
        [month2]: {
          raw: ind2.rawValue,
          adjusted: ind2.adjustedValue,
          contribution: ind2.contribution,
        },
        rawChange,
        adjustedChange,
        impactChange,
        contributionChange,
        trend:
          adjustedChange > 0
            ? "improved"
            : adjustedChange < 0
              ? "declined"
              : "unchanged",
      };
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

  const regionStats = {};

  for (const regionCode of regionCodes) {
    regionStats[regionCode] = {
      regionCode,
      regionName: REGIONS.find((r) => r.code === regionCode)?.name,
      expansionMonths: 0,
      totalMonths: 0,
      avgIndex: 0,
      indexValues: [],
      latestIndex: null,
    };
  }

  for (const month of months) {
    for (const regionCode of regionCodes) {
      const result = calculateMonthIndex(month, regionCode);
      if (result) {
        const stat = regionStats[regionCode];
        stat.totalMonths++;
        stat.indexValues.push({
          month,
          index: result.compositeIndex,
          expanding: result.status === "expanding",
        });
        if (result.status === "expanding") {
          stat.expansionMonths++;
        }
        stat.latestIndex = result.compositeIndex;
      }
    }
  }

  const ranking = [];
  for (const regionCode of regionCodes) {
    const stat = regionStats[regionCode];
    if (stat.totalMonths > 0) {
      stat.avgIndex =
        Math.round(
          (stat.indexValues.reduce((sum, v) => sum + v.index, 0) /
            stat.totalMonths) *
            100,
        ) / 100;
      stat.expansionRate =
        Math.round((stat.expansionMonths / stat.totalMonths) * 1000) / 10;

      ranking.push({
        regionCode: stat.regionCode,
        regionName: stat.regionName,
        expansionMonths: stat.expansionMonths,
        totalMonths: stat.totalMonths,
        expansionRate: stat.expansionRate,
        avgIndex: stat.avgIndex,
        latestIndex: stat.latestIndex,
      });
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
      expansionMonths: 0,
      totalMonths: 0,
      values: [],
      avgAdjustedValue: 0,
    };
  }

  for (const month of months) {
    const surveyData = getSurveyData(month, regionCode);
    for (const survey of surveyData) {
      const stat = indicatorStats[survey.indicator_code];
      if (stat) {
        const adjusted = adjustForDirection(survey.raw_value, survey.direction);
        stat.values.push({ month, adjusted, raw: survey.raw_value });
        stat.totalMonths++;
        if (adjusted >= PROSPERITY_THRESHOLD) {
          stat.expansionMonths++;
        }
      }
    }
  }

  const expansionSurface = {};
  const contributionStats = [];

  for (const code of Object.keys(indicatorStats)) {
    const stat = indicatorStats[code];
    stat.expansionRate =
      stat.totalMonths > 0
        ? Math.round((stat.expansionMonths / stat.totalMonths) * 1000) / 10
        : 0;
    stat.avgAdjustedValue =
      stat.values.length > 0
        ? Math.round(
            (stat.values.reduce((sum, v) => sum + v.adjusted, 0) /
              stat.values.length) *
              100,
          ) / 100
        : 0;

    expansionSurface[code] = {
      name: stat.name,
      expansionRate: stat.expansionRate,
      expansionMonths: stat.expansionMonths,
      totalMonths: stat.totalMonths,
    };

    const avgMarginalContribution =
      Math.round(
        (stat.avgAdjustedValue - PROSPERITY_THRESHOLD) * stat.weight * 100,
      ) / 100;

    contributionStats.push({
      code,
      name: stat.name,
      weight: stat.weight,
      avgAdjustedValue: stat.avgAdjustedValue,
      avgContribution: avgMarginalContribution,
      contributionType: avgMarginalContribution >= 0 ? "pull" : "drag",
      expansionRate: stat.expansionRate,
    });
  }

  contributionStats.sort((a, b) => b.avgContribution - a.avgContribution);
  contributionStats.forEach((item, index) => {
    item.rank = index + 1;
  });

  const overallExpansionMonths = history.filter(
    (h) => h.compositeIndex >= PROSPERITY_THRESHOLD,
  ).length;
  const overallExpansionRate =
    history.length > 0
      ? Math.round((overallExpansionMonths / history.length) * 1000) / 10
      : 0;

  const avgExpansionRatio =
    history.length > 0
      ? Math.round(
          (history.reduce((sum, h) => sum + h.expansionRatio, 0) /
            history.length) *
            10,
        ) / 10
      : 0;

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
      rate: overallExpansionRate,
      months: overallExpansionMonths,
      totalMonths: history.length,
    },
    avgExpansionRatio,
    expansionSurface,
    contributionRanking: contributionStats,
    avgCompositeIndex:
      history.length > 0
        ? Math.round(
            (history.reduce((sum, h) => sum + h.compositeIndex, 0) /
              history.length) *
              100,
          ) / 100
        : 0,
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
