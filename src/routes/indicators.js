const express = require("express");
const router = express.Router();
const { getAllIndicators, getSurveyData } = require("../services/calculator");
const {
  getAllRegions,
  getAvailableMonths,
  updateIndicatorWeights,
  validateIndicatorWeights,
} = require("../services/dataService");
const { REGIONS } = require("../config/indicators");
const {
  adjustForDirection,
  isExpanding,
} = require("../services/indexCalculator");

function getRegionName(code) {
  const region = REGIONS.find((r) => r.code === code);
  return region ? region.name : code;
}

router.get("/", (req, res) => {
  try {
    const { region } = req.query;
    const indicators = getAllIndicators();
    const regions = getAllRegions();

    let dataAvailability = null;
    if (region) {
      const months = getAvailableMonths(region);
      dataAvailability = {
        regionCode: region,
        regionName: getRegionName(region),
        monthCount: months.length,
        earliestMonth: months.length > 0 ? months[0] : null,
        latestMonth: months.length > 0 ? months[months.length - 1] : null,
      };
    }

    res.json({
      success: true,
      data: {
        indicators: indicators.map((i) => ({
          id: i.id,
          code: i.code,
          name: i.name,
          weight: i.weight,
          weightPercent: `${(i.weight * 100).toFixed(0)}%`,
          direction: i.direction,
          directionText: i.direction === "positive" ? "正向指标" : "逆向指标",
          description: i.description,
        })),
        regions: regions.map((r) => ({
          code: r.code,
          name: r.name,
          isNational: r.isNational,
          description: r.description,
        })),
        dataAvailability,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/:code/history", (req, res) => {
  try {
    const { code } = req.params;
    let { region = "national", startMonth, endMonth } = req.query;

    const indicators = getAllIndicators();
    const indicator = indicators.find((i) => i.code === code);

    if (!indicator) {
      return res.status(404).json({
        success: false,
        error: `指标 ${code} 不存在`,
      });
    }

    const allMonths = getAvailableMonths(region);
    if (allMonths.length === 0) {
      return res.json({
        success: true,
        data: [],
      });
    }

    if (!startMonth) startMonth = allMonths[0];
    if (!endMonth) endMonth = allMonths[allMonths.length - 1];

    const months = allMonths.filter((m) => m >= startMonth && m <= endMonth);
    const history = [];

    for (const month of months) {
      const surveyData = getSurveyData(month, region);
      const survey = surveyData.find((s) => s.indicator_code === code);
      if (survey) {
        const adjusted = adjustForDirection(survey.raw_value, survey.direction);
        const expanding = isExpanding(adjusted);
        history.push({
          yearMonth: month,
          rawValue: survey.raw_value,
          adjustedValue: Math.round(adjusted * 100) / 100,
          expanding,
          statusText: expanding ? "扩张" : "收缩",
        });
      }
    }

    res.json({
      success: true,
      data: {
        indicator: {
          code: indicator.code,
          name: indicator.name,
          weight: indicator.weight,
          weightPercent: `${(indicator.weight * 100).toFixed(0)}%`,
          direction: indicator.direction,
          directionText:
            indicator.direction === "positive" ? "正向指标" : "逆向指标",
          description: indicator.description,
        },
        regionCode: region,
        regionName: getRegionName(region),
        period: { startMonth, endMonth, monthCount: history.length },
        history,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.put("/weights", (req, res) => {
  try {
    const weights = req.body;

    if (!weights || Object.keys(weights).length === 0) {
      return res.status(400).json({
        success: false,
        error: "请提供分项权重配置",
      });
    }

    const result = updateIndicatorWeights(weights);
    const allMonths = getAvailableMonths("national");

    res.json({
      success: true,
      message: `分项权重更新成功，所有 ${allMonths.length} 个月的历史数据将自动使用新权重计算`,
      data: {
        updatedCount: result.updatedCount,
        totalWeight: result.totalWeight,
        totalWeightPercent: `${(result.totalWeight * 100).toFixed(2)}%`,
        affectedMonths: allMonths.length,
        indicators: result.indicators.map((i) => ({
          code: i.code,
          name: i.name,
          weight: i.weight,
          weightPercent: `${(i.weight * 100).toFixed(2)}%`,
        })),
      },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/weights/validate", (req, res) => {
  try {
    const weights = req.body;

    if (!weights || Object.keys(weights).length === 0) {
      return res.status(400).json({
        success: false,
        error: "请提供分项权重配置",
      });
    }

    validateIndicatorWeights(weights);
    const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);

    res.json({
      success: true,
      message: "权重校验通过",
      data: {
        valid: true,
        totalWeight,
        totalWeightPercent: `${(totalWeight * 100).toFixed(2)}%`,
        indicatorCount: Object.keys(weights).length,
      },
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
      data: {
        valid: false,
      },
    });
  }
});

module.exports = router;
