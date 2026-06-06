const express = require("express");
const router = express.Router();
const {
  saveMonthSurvey,
  getMonthSurvey,
  deleteMonthSurvey,
  saveRegionWeights,
  getRegionWeights,
  getAllRegions,
} = require("../services/dataService");
const { calculateMonthDetail } = require("../services/calculator");
const { REGIONS } = require("../config/indicators");

function validateYearMonth(ym) {
  return /^\d{4}-\d{2}$/.test(ym);
}

function getRegionName(code) {
  const region = REGIONS.find((r) => r.code === code);
  return region ? region.name : code;
}

router.get("/regions", (req, res) => {
  try {
    const regions = getAllRegions();
    res.json({
      success: true,
      data: regions.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        isNational: r.isNational,
        description: r.description,
      })),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/:yearMonth", (req, res) => {
  try {
    const { yearMonth } = req.params;
    const { region = "national" } = req.query;

    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const indicatorValues = req.body;
    if (!indicatorValues || Object.keys(indicatorValues).length === 0) {
      return res.status(400).json({
        success: false,
        error: "请提供至少一个分项指标值",
      });
    }

    const result = saveMonthSurvey(yearMonth, indicatorValues, region);
    const calculated = calculateMonthDetail(yearMonth, region);

    const responseData = {
      ...result,
      regionName: getRegionName(region),
      calculatedIndex: {
        compositeIndex: calculated.compositeIndex,
        status: calculated.status,
        statusText: calculated.status === "expanding" ? "扩张" : "收缩",
        momChange: calculated.momChange,
        consecutiveStatusMonths: calculated.consecutiveStatusMonths,
        consecutiveRising: calculated.consecutiveRising,
        riskPoints: calculated.riskPoints,
      },
    };

    if (region === "national" && calculated.weightedNational) {
      responseData.weightedNational = {
        compositeIndex: calculated.weightedNational.compositeIndex,
        weights: calculated.weightedNational.weights,
        regionResults: calculated.weightedNational.regionResults,
        validation: calculated.weightedNational.validation,
      };
    }

    res.json({
      success: true,
      message: `${getRegionName(region)}数据录入成功`,
      data: responseData,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

router.get("/:yearMonth", (req, res) => {
  try {
    const { yearMonth } = req.params;
    const { region = "national" } = req.query;

    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const survey = getMonthSurvey(yearMonth, region);
    const calculated = calculateMonthDetail(yearMonth, region);

    if (!calculated) {
      return res.status(404).json({
        success: false,
        error: `${yearMonth} ${getRegionName(region)}数据不存在`,
      });
    }

    const responseData = {
      survey,
      calculation: {
        ...calculated,
        statusText: calculated.status === "expanding" ? "扩张" : "收缩",
        consecutiveDirectionText:
          calculated.consecutiveDirection === "expanding" ? "扩张" : "收缩",
      },
      regionCode: region,
      regionName: getRegionName(region),
    };

    if (region === "national" && calculated.weightedNational) {
      responseData.calculation.weightedNational = {
        ...calculated.weightedNational,
        regionResults: Object.entries(
          calculated.weightedNational.regionResults,
        ).map(([code, result]) => ({
          regionCode: code,
          regionName: getRegionName(code),
          compositeIndex: result?.compositeIndex,
          status: result?.status,
          statusText: result?.status === "expanding" ? "扩张" : "收缩",
        })),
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

router.delete("/:yearMonth", (req, res) => {
  try {
    const { yearMonth } = req.params;
    const { region = "national" } = req.query;

    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const result = deleteMonthSurvey(yearMonth, region);
    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        error: `${yearMonth} ${getRegionName(region)}数据不存在`,
      });
    }

    res.json({
      success: true,
      message: `${yearMonth} ${getRegionName(region)}数据已删除`,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

router.post("/:yearMonth/weights", (req, res) => {
  try {
    const { yearMonth } = req.params;
    const { applyToAllHistory = false } = req.query;

    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const weights = req.body;
    if (!weights || Object.keys(weights).length === 0) {
      return res.status(400).json({
        success: false,
        error: "请提供区域权重",
      });
    }

    const applyAll =
      applyToAllHistory === true ||
      applyToAllHistory === "true" ||
      applyToAllHistory === "1";
    const result = saveRegionWeights(yearMonth, weights, applyAll);

    let message = `${yearMonth} 区域权重保存成功`;
    if (applyAll) {
      message = `区域权重保存成功，已同步应用到所有 ${result.affectedMonths} 个历史月份`;
    }

    res.json({
      success: true,
      message,
      data: {
        ...result,
        weights: result.weights.map((w) => ({
          ...w,
          weightPercent: `${(w.weight * 100).toFixed(2)}%`,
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

router.post("/:yearMonth/weights/validate", (req, res) => {
  try {
    const weights = req.body;

    if (!weights || Object.keys(weights).length === 0) {
      return res.status(400).json({
        success: false,
        error: "请提供区域权重",
      });
    }

    const { validateRegionWeights } = require("../services/dataService");
    validateRegionWeights(weights);
    const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);

    res.json({
      success: true,
      message: "区域权重校验通过",
      data: {
        valid: true,
        totalWeight,
        totalWeightPercent: `${(totalWeight * 100).toFixed(2)}%`,
        regionCount: Object.keys(weights).length,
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

router.get("/:yearMonth/weights", (req, res) => {
  try {
    const { yearMonth } = req.params;

    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: "月份格式错误，应为 YYYY-MM，如 2024-05",
      });
    }

    const weights = getRegionWeights(yearMonth);

    res.json({
      success: true,
      data: {
        yearMonth,
        weights: Object.entries(weights).map(([code, weight]) => ({
          regionCode: code,
          regionName: getRegionName(code),
          weight,
          weightPercent: `${(weight * 100).toFixed(1)}%`,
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

module.exports = router;
