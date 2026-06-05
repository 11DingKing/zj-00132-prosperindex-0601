const express = require('express');
const router = express.Router();
const { saveMonthSurvey, getMonthSurvey, deleteMonthSurvey } = require('../services/dataService');
const { calculateMonthDetail } = require('../services/calculator');

function validateYearMonth(ym) {
  return /^\d{4}-\d{2}$/.test(ym);
}

router.post('/:yearMonth', (req, res) => {
  try {
    const { yearMonth } = req.params;
    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: '月份格式错误，应为 YYYY-MM，如 2024-05'
      });
    }

    const indicatorValues = req.body;
    if (!indicatorValues || Object.keys(indicatorValues).length === 0) {
      return res.status(400).json({
        success: false,
        error: '请提供至少一个分项指标值'
      });
    }

    const result = saveMonthSurvey(yearMonth, indicatorValues);
    const calculated = calculateMonthDetail(yearMonth);

    res.json({
      success: true,
      message: '数据录入成功',
      data: {
        ...result,
        calculatedIndex: {
          compositeIndex: calculated.compositeIndex,
          status: calculated.status,
          statusText: calculated.status === 'expanding' ? '扩张' : '收缩',
          momChange: calculated.momChange,
          consecutiveStatusMonths: calculated.consecutiveStatusMonths,
          consecutiveRising: calculated.consecutiveRising,
          riskPoints: calculated.riskPoints
        }
      }
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/:yearMonth', (req, res) => {
  try {
    const { yearMonth } = req.params;
    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: '月份格式错误，应为 YYYY-MM，如 2024-05'
      });
    }

    const survey = getMonthSurvey(yearMonth);
    const calculated = calculateMonthDetail(yearMonth);

    if (!calculated) {
      return res.status(404).json({
        success: false,
        error: `${yearMonth} 数据不存在`
      });
    }

    res.json({
      success: true,
      data: {
        survey,
        calculation: calculated
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.delete('/:yearMonth', (req, res) => {
  try {
    const { yearMonth } = req.params;
    if (!validateYearMonth(yearMonth)) {
      return res.status(400).json({
        success: false,
        error: '月份格式错误，应为 YYYY-MM，如 2024-05'
      });
    }

    const result = deleteMonthSurvey(yearMonth);
    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        error: `${yearMonth} 数据不存在`
      });
    }

    res.json({
      success: true,
      message: `${yearMonth} 数据已删除`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
