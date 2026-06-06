const { PROSPERITY_THRESHOLD } = require('../config/indicators');

function adjustForDirection(rawValue, direction) {
  if (direction === 'negative') {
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

function calculateCompositeIndex(indicatorResults) {
  let compositeIndex = 0;
  let expandingCount = 0;

  for (const result of indicatorResults) {
    compositeIndex += result.weightedValue;
    if (result.expanding) expandingCount++;
  }

  const expansionRatio = (expandingCount / indicatorResults.length) * 100;
  const status = compositeIndex >= PROSPERITY_THRESHOLD ? 'expanding' : 'contracting';

  return {
    compositeIndex: Math.round(compositeIndex * 100) / 100,
    status,
    expansionRatio: Math.round(expansionRatio * 10) / 10,
    expandingCount,
    totalCount: indicatorResults.length,
  };
}

function calculateMonthIndexFromSurveyData(surveyData) {
  if (surveyData.length === 0) {
    return null;
  }

  const indicatorDetails = {};
  const indicatorResults = [];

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

    indicatorResults.push(calc);
  }

  const composite = calculateCompositeIndex(indicatorResults);

  return {
    indicatorDetails,
    ...composite,
  };
}

function calculateWeightedNationalIndexFromRegions(regionResults, weights) {
  let weightedComposite = 0;
  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);

  for (const [regionCode, result] of Object.entries(regionResults)) {
    if (result) {
      const weight = weights[regionCode] || 0;
      weightedComposite += result.compositeIndex * weight;
    }
  }

  if (totalWeight > 0) {
    weightedComposite = weightedComposite / totalWeight;
  }

  const weightedIndex = Math.round(weightedComposite * 100) / 100;
  const status = weightedComposite >= PROSPERITY_THRESHOLD ? 'expanding' : 'contracting';

  return {
    compositeIndex: weightedIndex,
    status,
  };
}

function calculateNationalValidation(directNationalIndex, weightedNationalIndex) {
  const diff = Math.round((weightedNationalIndex - directNationalIndex) * 100) / 100;
  const diffPercent = Math.round((Math.abs(diff) / directNationalIndex) * 10000) / 100;

  return {
    directNationalIndex,
    weightedNationalIndex,
    difference: diff,
    differencePercent: diffPercent,
    isValid: Math.abs(diff) < 2.0,
    status:
      Math.abs(diff) < 2.0
        ? '一致'
        : Math.abs(diff) < 5.0
          ? '基本一致'
          : '差异较大',
  };
}

function calculateMoM(currentMonth, previousMonth) {
  if (!previousMonth) {
    return null;
  }
  return Math.round((currentMonth - previousMonth) * 100) / 100;
}

function calculateConsecutiveStatus(monthlyResults, targetMonth) {
  const sortedMonths = Object.keys(monthlyResults).sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1) return 0;

  const targetStatus = monthlyResults[targetMonth]?.status;
  let count = 0;
  for (let i = targetIndex; i >= 0; i--) {
    if (monthlyResults[sortedMonths[i]]?.status === targetStatus) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

function calculateConsecutiveRising(monthlyResults, targetMonth) {
  const sortedMonths = Object.keys(monthlyResults).sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1) return 0;

  let count = 1;
  for (let i = targetIndex; i > 0; i--) {
    const current = monthlyResults[sortedMonths[i]]?.compositeIndex;
    const previous = monthlyResults[sortedMonths[i - 1]]?.compositeIndex;
    if (current !== undefined && previous !== undefined && current > previous) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

function calculateIndicatorConsecutive(indicatorHistory, targetMonth) {
  const sortedMonths = Object.keys(indicatorHistory).sort();
  const targetIndex = sortedMonths.indexOf(targetMonth);
  if (targetIndex === -1) return { consecutiveDecline: 0, belowThreshold: false };

  const values = [];
  for (let i = 0; i <= targetIndex; i++) {
    const month = sortedMonths[i];
    const data = indicatorHistory[month];
    if (data) {
      values.push({ month, adjusted: data.adjusted, raw: data.raw });
    }
  }

  if (values.length === 0) return { consecutiveDecline: 0, belowThreshold: false };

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

function calculateRiskPoints(indicatorDetails, indicatorTrends) {
  const riskPoints = [];

  for (const code of Object.keys(indicatorDetails)) {
    const detail = indicatorDetails[code];
    const trend = indicatorTrends[code];

    if (trend?.belowThreshold) {
      riskPoints.push({
        type: 'below_threshold',
        indicatorCode: code,
        indicatorName: detail.name,
        message: `${detail.name}跌破荣枯线，当前值${detail.adjustedValue.toFixed(1)}%`,
      });
    }
    if (trend?.consecutiveDecline >= 2) {
      riskPoints.push({
        type: 'consecutive_decline',
        indicatorCode: code,
        indicatorName: detail.name,
        months: trend.consecutiveDecline,
        message: `${detail.name}连续${trend.consecutiveDecline}个月下滑`,
      });
    }
  }

  return riskPoints;
}

function calculateContributionRank(indicatorDetails) {
  return Object.values(indicatorDetails)
    .sort((a, b) => b.contribution - a.contribution)
    .map((item, index) => ({
      rank: index + 1,
      code: item.code,
      name: item.name,
      contribution: Math.round(item.contribution * 100) / 100,
      contributionType: item.contribution >= 0 ? 'pull' : 'drag',
      weight: item.weight,
      rawValue: item.rawValue,
      adjustedValue: item.adjustedValue,
      direction: item.direction,
    }));
}

function calculateTwoMonthIndicatorComparison(ind1, ind2, month1, month2) {
  const rawChange = Math.round((ind2.rawValue - ind1.rawValue) * 100) / 100;
  const adjustedChange = Math.round((ind2.adjustedValue - ind1.adjustedValue) * 100) / 100;
  const contributionChange = Math.round((ind2.contribution - ind1.contribution) * 100) / 100;

  let impactChange;
  if (ind1.direction === 'positive') {
    impactChange = rawChange;
  } else {
    impactChange = Math.round((ind1.rawValue - ind2.rawValue) * 100) / 100;
  }

  return {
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
        ? 'improved'
        : adjustedChange < 0
          ? 'declined'
          : 'unchanged',
  };
}

function calculateCompositeChange(index1, index2) {
  return Math.round((index2 - index1) * 100) / 100;
}

function calculateIndicatorStats(indicatorValues, indicatorMeta) {
  const expansionMonths = indicatorValues.filter(
    (v) => v.adjusted >= PROSPERITY_THRESHOLD
  ).length;
  const totalMonths = indicatorValues.length;
  const avgAdjustedValue =
    totalMonths > 0
      ? Math.round(
          (indicatorValues.reduce((sum, v) => sum + v.adjusted, 0) / totalMonths) * 100
        ) / 100
      : 0;
  const expansionRate =
    totalMonths > 0
      ? Math.round((expansionMonths / totalMonths) * 1000) / 10
      : 0;
  const avgMarginalContribution =
    Math.round((avgAdjustedValue - PROSPERITY_THRESHOLD) * indicatorMeta.weight * 100) / 100;

  return {
    code: indicatorMeta.code,
    name: indicatorMeta.name,
    weight: indicatorMeta.weight,
    direction: indicatorMeta.direction,
    expansionMonths,
    totalMonths,
    avgAdjustedValue,
    expansionRate,
    avgContribution: avgMarginalContribution,
    contributionType: avgMarginalContribution >= 0 ? 'pull' : 'drag',
  };
}

function calculateOverallExpansion(history) {
  const expansionMonths = history.filter(
    (h) => h.compositeIndex >= PROSPERITY_THRESHOLD
  ).length;
  const totalMonths = history.length;
  const expansionRate =
    totalMonths > 0
      ? Math.round((expansionMonths / totalMonths) * 1000) / 10
      : 0;
  const avgExpansionRatio =
    totalMonths > 0
      ? Math.round(
          (history.reduce((sum, h) => sum + h.expansionRatio, 0) / totalMonths) * 10
        ) / 10
      : 0;
  const avgCompositeIndex =
    totalMonths > 0
      ? Math.round(
          (history.reduce((sum, h) => sum + h.compositeIndex, 0) / totalMonths) * 100
        ) / 100
      : 0;

  return {
    expansionMonths,
    totalMonths,
    expansionRate,
    avgExpansionRatio,
    avgCompositeIndex,
  };
}

function calculateRegionStats(regionMonthlyData, regionMeta) {
  const indexValues = regionMonthlyData.map((item) => ({
    month: item.month,
    index: item.compositeIndex,
    expanding: item.status === 'expanding',
  }));
  const totalMonths = indexValues.length;
  const expansionMonths = indexValues.filter((v) => v.expanding).length;
  const latestIndex = totalMonths > 0 ? indexValues[indexValues.length - 1].index : null;
  const avgIndex =
    totalMonths > 0
      ? Math.round(
          (indexValues.reduce((sum, v) => sum + v.index, 0) / totalMonths) * 100
        ) / 100
      : 0;
  const expansionRate =
    totalMonths > 0
      ? Math.round((expansionMonths / totalMonths) * 1000) / 10
      : 0;

  return {
    regionCode: regionMeta.code,
    regionName: regionMeta.name,
    expansionMonths,
    totalMonths,
    expansionRate,
    avgIndex,
    latestIndex,
  };
}

module.exports = {
  adjustForDirection,
  isExpanding,
  calculateSingleIndicator,
  calculateCompositeIndex,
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
  PROSPERITY_THRESHOLD,
};
