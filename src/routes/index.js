const express = require("express");
const router = express.Router();
const {
  calculateHistory,
  compareTwoMonths,
  getStatistics,
  getAllMonths,
  getRegionalComparison,
  getRegionalExpansionRanking,
} = require("../services/calculator");
const { REGIONS } = require("../config/indicators");

function validateYearMonth(ym) {
  return /^\d{4}-\d{2}$/.test(ym);
}

function getRegionName(code) {
  const region = REGIONS.find(r => r.code === code);
  return region ? region.name : code;
}

router.get("/history", (req, res) => {
  try {
    let { startMonth, endMonth, region = 'national' } = req.query;
    const allMonths = getAllMonths(region);

    if (allMonths.length === 0) {
      return res.json({
        success: true,
        data: [],
      });
    }

    if (!startMonth) startMonth = allMonths[0];
    if (!endMonth) endMonth = allMonths[allMonths.length - 1];

    if (!validateYearMonth(startMonth) || !validateYearMonth(endMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const history = calculateHistory(startMonth, endMonth, region);

    res.json({
      success: true,
      data: {
        period: { startMonth, endMonth, monthCount: history.length },
        regionCode: region,
        regionName: getRegionName(region),
        series: history.map((h) => ({
          yearMonth: h.yearMonth,
          compositeIndex: h.compositeIndex,
          status: h.status,
          statusText: h.status === "expanding" ? "扩张" : "收缩",
          momChange: h.momChange,
          consecutiveStatusMonths: h.consecutiveStatusMonths,
          consecutiveRising: h.consecutiveRising,
          expansionRatio: h.expansionRatio,
        })),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/compare", (req, res) => {
  try {
    const { month1, month2, region = 'national' } = req.query;

    if (!month1 || !month2) {
      return res.status(400).json({
        success: false,
        error: "请提供 month1 和 month2 参数",
      });
    }

    if (!validateYearMonth(month1) || !validateYearMonth(month2)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const comparison = compareTwoMonths(month1, month2, region);

    if (comparison.error) {
      return res.status(404).json({
        success: false,
        error: comparison.error,
      });
    }

    const indicatorList = Object.entries(comparison.indicators).map(
      ([code, ind]) => ({
        code,
        name: ind.name,
        direction: ind.direction,
        directionText: ind.direction === "positive" ? "正向指标" : "逆向指标",
        month1: ind[month1],
        month2: ind[month2],
        rawChange: ind.rawChange,
        adjustedChange: ind.adjustedChange,
        impactChange: ind.impactChange,
        contributionChange: ind.contributionChange,
        trend: ind.trend,
        trendText:
          ind.trend === "improved"
            ? "改善"
            : ind.trend === "declined"
              ? "下滑"
              : "不变",
      }),
    );

    res.json({
      success: true,
      data: {
        month1,
        month2,
        regionCode: region,
        regionName: getRegionName(region),
        compositeIndex: {
          [month1]: comparison.compositeIndex[month1],
          [month2]: comparison.compositeIndex[month2],
          change: comparison.compositeIndex.change,
        },
        indicators: indicatorList,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/statistics", (req, res) => {
  try {
    let { startMonth, endMonth, region = 'national' } = req.query;
    const allMonths = getAllMonths(region);

    if (allMonths.length === 0) {
      return res.json({
        success: true,
        data: null,
      });
    }

    if (!startMonth) startMonth = allMonths[0];
    if (!endMonth) endMonth = allMonths[allMonths.length - 1];

    if (!validateYearMonth(startMonth) || !validateYearMonth(endMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const stats = getStatistics(startMonth, endMonth, region);

    const expansionSurfaceList = Object.entries(stats.expansionSurface)
      .map(([code, es]) => ({
        code,
        name: es.name,
        expansionRate: es.expansionRate,
        expansionMonths: es.expansionMonths,
        totalMonths: es.totalMonths,
      }))
      .sort((a, b) => b.expansionRate - a.expansionRate);

    const responseData = {
      period: stats.period,
      regionCode: stats.regionCode,
      regionName: getRegionName(stats.regionCode),
      avgCompositeIndex: stats.avgCompositeIndex,
      overallExpansion: {
        ...stats.overallExpansion,
        rateText: `${stats.overallExpansion.rate}%`,
      },
      avgExpansionRatio: stats.avgExpansionRatio,
      compositeIndexSeries: stats.compositeIndexSeries.map((s) => ({
        ...s,
        statusText: s.status === "expanding" ? "扩张" : "收缩",
      })),
      expansionSurface: expansionSurfaceList,
      contributionRanking: stats.contributionRanking.map((item) => ({
        ...item,
        contributionTypeText:
          item.contributionType === "pull" ? "拉动" : "拖累",
      })),
    };

    if (stats.regionalComparison) {
      responseData.regionalComparison = {
        yearMonth: stats.regionalComparison.yearMonth,
        national: stats.regionalComparison.national ? {
          ...stats.regionalComparison.national,
          statusText: stats.regionalComparison.national.status === 'expanding' ? '扩张' : '收缩'
        } : null,
        regions: stats.regionalComparison.regions.map(r => ({
          ...r,
          statusText: r.status === 'expanding' ? '扩张' : '收缩'
        })),
        regionCount: stats.regionalComparison.regionCount
      };
    }

    if (stats.expansionRanking) {
      responseData.expansionRanking = {
        period: stats.expansionRanking.period,
        ranking: stats.expansionRanking.ranking
      };
    }

    res.json({
      success: true,
      data: responseData,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/regional-comparison", (req, res) => {
  try {
    let { month } = req.query;
    const allMonths = getAllMonths('national');

    if (allMonths.length === 0) {
      return res.json({
        success: true,
        data: null,
      });
    }

    if (!month) {
      month = allMonths[allMonths.length - 1];
    }

    if (!validateYearMonth(month)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const comparison = getRegionalComparison(month);

    res.json({
      success: true,
      data: {
        yearMonth: comparison.yearMonth,
        national: comparison.national ? {
          ...comparison.national,
          statusText: comparison.national.status === 'expanding' ? '扩张' : '收缩'
        } : null,
        regions: comparison.regions.map(r => ({
          ...r,
          statusText: r.status === 'expanding' ? '扩张' : '收缩'
        })),
        regionCount: comparison.regionCount
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/expansion-ranking", (req, res) => {
  try {
    let { startMonth, endMonth } = req.query;
    const allMonths = getAllMonths('national');

    if (allMonths.length === 0) {
      return res.json({
        success: true,
        data: null,
      });
    }

    if (!startMonth) startMonth = allMonths[0];
    if (!endMonth) endMonth = allMonths[allMonths.length - 1];

    if (!validateYearMonth(startMonth) || !validateYearMonth(endMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const ranking = getRegionalExpansionRanking(startMonth, endMonth);

    res.json({
      success: true,
      data: {
        period: ranking.period,
        ranking: ranking.ranking
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/months", (req, res) => {
  try {
    const { region } = req.query;
    const months = getAllMonths(region || null);
    res.json({
      success: true,
      data: months,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

module.exports = router;
